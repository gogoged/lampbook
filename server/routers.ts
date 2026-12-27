import { COOKIE_NAME } from "@shared/const";
import {
  formatTimeRange,
  isCalendarDate,
  isDateOpen,
  isValidBookingDate,
  PERIODS,
  validateTimeRange,
  type Period,
} from "@shared/slots";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  createAdminToken,
  isValidAdminToken,
  verifyAdminPasscode,
} from "./admin-auth";
import * as db from "./db";
import {
  isValidEmail,
  notifyBooker,
  readNotifySettings,
  saveNotifySettings,
  saveSmtpSettings,
  sendTestNotification,
} from "./notify";
import { getBookingPeriod, saveBookingPeriod } from "./period";
import { buildPendingBookingPush, getPushPublicKey, sendAdminPush } from "./push";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";

const dateKeySchema = z.string().refine(isCalendarDate, {
  message: "請選擇有效的日期（YYYY-MM-DD）",
});

const timeSchema = z
  .string()
  .regex(/^\d{2}:\d{2}$/, "時間格式需為 HH:MM");

const bookingFieldsSchema = z.object({
  bookingDate: dateKeySchema,
  startTime: timeSchema,
  endTime: timeSchema,
  subject: z
    .string()
    .trim()
    .min(1, "請填寫會議主題")
    .max(200, "會議主題最多 200 字"),
  booker: z.string().trim().min(1, "請填寫預約人").max(60, "預約人最多 60 字"),
  bookerEmail: z
    .string()
    .trim()
    .min(1, "請填寫預約人 email")
    .max(320, "email 最多 320 字")
    .refine(isValidEmail, { message: "預約人 email 格式不正確" }),
  attendees: z
    .number()
    .int()
    .min(1, "與會人數至少 1 人")
    .max(999, "與會人數最多 999 人")
    .nullish(),
  notes: z.string().trim().max(2000, "備註最多 2000 字").nullish(),
});

const periodSchema = z.custom<Period>(
  value =>
    typeof value === "string" && (PERIODS as readonly string[]).includes(value),
  { message: `區段必須是 ${PERIODS.join(" / ")} 其中之一` }
);

function normalize<
  T extends { attendees?: number | null; notes?: string | null },
>(input: T) {
  return {
    ...input,
    attendees: input.attendees ?? null,
    notes: input.notes && input.notes.length > 0 ? input.notes : null,
  };
}

/** 時間規則（開放時間、午休、長度）不通過時回傳可理解的訊息。 */
function assertValidTime(startTime: string, endTime: string) {
  const issue = validateTimeRange(startTime, endTime);
  if (issue) {
    throw new TRPCError({ code: "BAD_REQUEST", message: issue.message });
  }
}

function conflictError(existing: {
  subject: string;
  booker: string;
  startTime: string;
  endTime: string;
}): TRPCError {
  const range = formatTimeRange(existing.startTime, existing.endTime);
  return new TRPCError({
    code: "CONFLICT",
    message: `這個時間已經有人了：${range} 由「${existing.subject}」（${existing.booker}）使用，請改選其他時間。`,
  });
}

/** 後台鎖定的日期不接受新預約。 */
async function assertDateOpen(date: string) {
  const period = await getBookingPeriod();
  if (!isDateOpen(date, period)) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `這天不在開放預約期間（${period.openFrom} ～ ${period.openTo}），請改選其他日期。`,
    });
  }
  const lock = await db.findDateLock(date);
  if (lock) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `這天不開放預約${lock.reason ? `（${lock.reason}）` : ""}，請改選其他日期。`,
    });
  }
}

function assertAdmin(token: string | undefined) {
  if (!isValidAdminToken(token)) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "後台驗證已失效，請重新輸入管理密碼",
    });
  }
}

const periodRouter = router({
  get: publicProcedure.query(async () => getBookingPeriod()),
});

const bookingsRouter = router({
  listRange: publicProcedure
    .input(z.object({ start: dateKeySchema, end: dateKeySchema }))
    .query(async ({ input }) => {
      if (input.start > input.end) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "起始日期不可晚於結束日期",
        });
      }
      return db.listBookingsBetween(input.start, input.end);
    }),

  byDay: publicProcedure
    .input(z.object({ date: dateKeySchema }))
    .query(async ({ input }) => {
      return db.listBookingsByDay(input.date);
    }),

  search: publicProcedure
    .input(
      z.object({
        keyword: z.string().trim().max(200).optional(),
        booker: z.string().trim().max(60).optional(),
        from: dateKeySchema.optional(),
        to: dateKeySchema.optional(),
        period: periodSchema.optional(),
      })
    )
    .query(async ({ input }) => {
      return db.searchBookings({
        keyword: input.keyword || undefined,
        booker: input.booker || undefined,
        from: input.from,
        to: input.to,
        period: input.period,
      });
    }),

  create: publicProcedure
    .input(bookingFieldsSchema)
    .mutation(async ({ input }) => {
      assertValidTime(input.startTime, input.endTime);
      await assertDateOpen(input.bookingDate);
      const overlapping = await db.findOverlappingBookings(
        input.bookingDate,
        input.startTime,
        input.endTime
      );
      if (overlapping[0]) throw conflictError(overlapping[0]);

      let created;
      try {
        created = await db.insertBooking({
          ...normalize(input),
          status: "pending",
        });
      } catch (error) {
        console.error("[bookings.create] failed:", error);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "預約儲存失敗，請稍後再試",
        });
      }

      // 同時送出的兩筆可能都通過前面的檢查；寫入後再確認一次，
      // 有重疊就撤回自己這一筆，讓先寫入的那筆保留。
      const rivals = await db.findOverlappingBookings(
        input.bookingDate,
        input.startTime,
        input.endTime,
        created.id
      );
      if (rivals[0]) {
        await db.deleteBooking(created.id);
        throw conflictError(rivals[0]);
      }
      void sendAdminPush(buildPendingBookingPush(created));
      return created;
    }),

  update: publicProcedure
    .input(bookingFieldsSchema.extend({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const { id, ...fields } = input;
      assertValidTime(fields.startTime, fields.endTime);
      const current = await db.getBookingById(id);
      if (!current) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "找不到這筆預約，可能已被取消",
        });
      }

      const moved =
        current.bookingDate !== fields.bookingDate ||
        current.startTime !== fields.startTime ||
        current.endTime !== fields.endTime;
      if (moved) {
        await assertDateOpen(fields.bookingDate);
        const overlapping = await db.findOverlappingBookings(
          fields.bookingDate,
          fields.startTime,
          fields.endTime,
          id
        );
        if (overlapping[0]) throw conflictError(overlapping[0]);
      }

      try {
        const updated = await db.updateBooking(id, {
          ...normalize(fields),
          // 改了時間或日期就要重新核准；只改內容則維持原本狀態。
          ...(moved ? { status: "pending" as const, approvedAt: null } : {}),
        });
        if (!updated) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "找不到這筆預約，可能已被取消",
          });
        }
        const rivals = await db.findOverlappingBookings(
          fields.bookingDate,
          fields.startTime,
          fields.endTime,
          id
        );
        if (rivals[0]) {
          // 改期失敗時回到原本的時間，避免留下重疊資料。
          await db.updateBooking(id, {
            bookingDate: current.bookingDate,
            startTime: current.startTime,
            endTime: current.endTime,
          });
          throw conflictError(rivals[0]);
        }
        if (moved) void sendAdminPush(buildPendingBookingPush(updated, true));
        return updated;
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        console.error("[bookings.update] failed:", error);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "預約更新失敗，請稍後再試",
        });
      }
    }),

  remove: publicProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const current = await db.getBookingById(input.id);
      const removed = await db.deleteBooking(input.id);
      if (!removed) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "找不到這筆預約，可能已被取消",
        });
      }
      if (current) {
        void notifyBooker("cancelled", current);
      }
      return { success: true } as const;
    }),
});

/** 前台月曆需要知道哪些日期不開放，因此清單是公開查詢。 */
const locksRouter = router({
  list: publicProcedure.query(async () => {
    return db.listDateLocks();
  }),
});

const adminRouter = router({
  unlock: publicProcedure
    .input(z.object({ passcode: z.string().min(1).max(200) }))
    .mutation(({ input }) => {
      if (!verifyAdminPasscode(input.passcode)) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "管理密碼不正確，請確認後再試",
        });
      }
      return { token: createAdminToken() };
    }),

  pushSettings: publicProcedure
    .input(z.object({ adminToken: z.string() }))
    .query(async ({ input }) => {
      assertAdmin(input.adminToken);
      return {
        publicKey: await getPushPublicKey(),
        subscriptionCount: await db.countPushSubscriptions(),
      };
    }),

  subscribePush: publicProcedure
    .input(
      z.object({
        adminToken: z.string(),
        subscription: z.object({
          endpoint: z.string().url().max(2048),
          keys: z.object({
            p256dh: z.string().min(16).max(255),
            auth: z.string().min(8).max(255),
          }),
        }),
        userAgent: z.string().max(512).optional(),
      })
    )
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      await db.upsertPushSubscription({
        endpoint: input.subscription.endpoint,
        p256dh: input.subscription.keys.p256dh,
        auth: input.subscription.keys.auth,
        userAgent: input.userAgent,
      });
      return { success: true } as const;
    }),

  unsubscribePush: publicProcedure
    .input(
      z.object({ adminToken: z.string(), endpoint: z.string().url().max(2048) })
    )
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      return { removed: await db.deletePushSubscription(input.endpoint) };
    }),

  sendTestPush: publicProcedure
    .input(z.object({ adminToken: z.string() }))
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      return sendAdminPush({
        title: "車燈廠 · 推播測試成功",
        body: "這台裝置已可收到新的會議室預約通知。",
        tag: "lampbook-push-test",
        url: "/admin",
      });
    }),

  lockDates: publicProcedure
    .input(
      z.object({
        adminToken: z.string(),
        dates: z.array(dateKeySchema).min(1).max(90),
        reason: z.string().trim().max(120).optional(),
      })
    )
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      const unique = Array.from(new Set(input.dates));
      const reason =
        input.reason && input.reason.length > 0 ? input.reason : null;
      const locks = await db.upsertDateLocks(unique, reason);
      return { locks, lockedCount: locks.length };
    }),

  removeLocks: publicProcedure
    .input(
      z.object({
        adminToken: z.string(),
        ids: z.array(z.number().int().positive()).min(1).max(90),
      })
    )
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      const removed = await db.deleteDateLocks(input.ids);
      return { removed };
    }),

  notifySettings: publicProcedure
    .input(z.object({ adminToken: z.string() }))
    .query(async ({ input }) => {
      assertAdmin(input.adminToken);
      return readNotifySettings();
    }),

  approveBooking: publicProcedure
    .input(z.object({ adminToken: z.string(), id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      const current = await db.getBookingById(input.id);
      if (!current) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "找不到這筆預約，可能已被取消",
        });
      }
      if (current.status === "approved") {
        return {
          booking: current,
          alreadyApproved: true,
          notified: false,
          notifyError: null,
        };
      }
      // 待審核的預約本來就佔住時段，這裡再確認一次避免例外情況留下重疊。
      const rivals = await db.findOverlappingBookings(
        current.bookingDate,
        current.startTime,
        current.endTime,
        current.id
      );
      if (rivals[0]) throw conflictError(rivals[0]);

      const updated = await db.updateBooking(input.id, {
        status: "approved",
        approvedAt: new Date(),
      });
      if (!updated) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "找不到這筆預約，可能已被取消",
        });
      }
      const sent = await notifyBooker("approved", updated);
      return {
        booking: updated,
        alreadyApproved: false,
        notified: Boolean(sent?.ok),
        notifyError: sent?.ok ? null : (sent?.error ?? null),
      };
    }),

  rejectBooking: publicProcedure
    .input(
      z.object({
        adminToken: z.string(),
        id: z.number().int().positive(),
        reason: z.string().trim().max(300).optional(),
      })
    )
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      const current = await db.getBookingById(input.id);
      if (!current) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "找不到這筆預約，可能已被取消",
        });
      }
      const removed = await db.deleteBooking(input.id);
      if (!removed) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "找不到這筆預約，可能已被取消",
        });
      }
      const sent = await notifyBooker("rejected", current, {
        reason: input.reason && input.reason.length > 0 ? input.reason : null,
      });
      return {
        success: true,
        notified: Boolean(sent?.ok),
        notifyError: sent?.ok ? null : (sent?.error ?? null),
      } as const;
    }),

  resendNotification: publicProcedure
    .input(z.object({ adminToken: z.string(), id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      const current = await db.getBookingById(input.id);
      if (!current) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "找不到這筆預約，可能已被取消",
        });
      }
      if (current.status === "pending") {
        const result = await sendAdminPush(buildPendingBookingPush(current));
        return {
          success: true,
          notified: result.sent > 0,
          notifyError:
            result.sent > 0 ? null : "尚未有已啟用推播的管理裝置",
        } as const;
      }

      const sent = await notifyBooker("approved", current);
      return {
        success: true,
        notified: Boolean(sent?.ok),
        notifyError: sent?.ok ? null : (sent?.error ?? "通知信沒有寄出"),
      } as const;
    }),

  saveNotifySettings: publicProcedure
    .input(
      z.object({
        adminToken: z.string(),
        emails: z.string().max(2000),
        enabled: z.boolean(),
      })
    )
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      return saveNotifySettings({
        emails: input.emails,
        enabled: input.enabled,
      });
    }),

  saveBookingPeriod: publicProcedure
    .input(
      z.object({
        adminToken: z.string(),
        year: z.number().int().min(2020).max(2100),
        openFrom: z.string(),
        openTo: z.string(),
      })
    )
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      if (!isCalendarDate(input.openFrom) || !isCalendarDate(input.openTo)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "起訖日期格式不正確，請用 YYYY-MM-DD",
        });
      }
      if (input.openFrom > input.openTo) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "開放起日不可晚於迄日",
        });
      }
      return saveBookingPeriod({
        year: input.year,
        openFrom: input.openFrom,
        openTo: input.openTo,
      });
    }),

  saveSmtpSettings: publicProcedure
    .input(
      z.object({
        adminToken: z.string(),
        host: z.string().trim().max(200),
        port: z.string().trim().max(10),
        user: z.string().trim().max(200),
        pass: z.string().max(200).optional(),
        from: z.string().trim().max(200).optional(),
      })
    )
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      return saveSmtpSettings({
        host: input.host,
        port: input.port,
        user: input.user,
        pass: input.pass,
        from: input.from,
      });
    }),

  sendTestNotification: publicProcedure
    .input(z.object({ adminToken: z.string() }))
    .mutation(async ({ input }) => {
      assertAdmin(input.adminToken);
      return sendTestNotification();
    }),
});

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),
  period: periodRouter,
  bookings: bookingsRouter,
  locks: locksRouter,
  admin: adminRouter,
});

export type AppRouter = typeof appRouter;
