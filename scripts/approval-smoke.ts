// 開發用：走一遍「送出 → 待審核 → 核准／退回 → 通知」的完整流程。
// 需要環境變數 SMTP_HOST 指向本機 smtp-sink，才會實際產生信件。
import { appRouter } from "../server/routers";
import { createAdminToken } from "../server/admin-auth";
import { saveNotifySettings } from "../server/notify";
import * as db from "../server/db";

const caller = appRouter.createCaller({
  req: { headers: {}, protocol: "http", get: () => undefined },
  res: {},
  user: null,
} as never);

const adminToken = createAdminToken();

const base = {
  subject: "審核流程測試會議",
  booker: "測試人員",
  bookerEmail: "booker@juoku.com.tw",
  attendees: 4,
  notes: "腳本自動建立，結束後刪除",
};

async function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  await saveNotifySettings({
    emails: "gogoged960147@gmail.com, eunice_su@juoku.com.tw",
    enabled: true,
  });

  const created = await caller.bookings.create({
    ...base,
    bookingDate: "2028-04-10",
    startTime: "09:00",
    endTime: "10:30",
  });
  console.log("1. 新增後狀態:", created.status);
  await wait(800);

  const approved = await caller.admin.approveBooking({ adminToken, id: created.id });
  console.log("2. 核准後狀態:", approved.booking.status, "approvedAt:", Boolean(approved.booking.approvedAt));
  await wait(800);

  const second = await caller.bookings.create({
    ...base,
    subject: "待退回的測試會議",
    bookingDate: "2028-04-11",
    startTime: "13:00",
    endTime: "14:00",
  });
  console.log("3. 第二筆狀態:", second.status);
  await caller.admin.rejectBooking({
    adminToken,
    id: second.id,
    reason: "該時段已有設備保養",
  });
  const afterReject = await db.getBookingById(second.id);
  console.log("4. 退回後是否仍存在:", Boolean(afterReject));
  await wait(800);

  const third = await caller.bookings.create({
    ...base,
    subject: "待取消的測試會議",
    bookingDate: "2028-04-12",
    startTime: "15:00",
    endTime: "16:00",
  });
  await caller.bookings.remove({ id: third.id });
  console.log("5. 取消後是否仍存在:", Boolean(await db.getBookingById(third.id)));
  await wait(800);

  // 改時間要回到待審核
  const fourth = await caller.bookings.create({
    ...base,
    subject: "改期測試會議",
    bookingDate: "2028-04-13",
    startTime: "09:00",
    endTime: "10:00",
  });
  await caller.admin.approveBooking({ adminToken, id: fourth.id });
  const moved = await caller.bookings.update({
    id: fourth.id,
    bookingDate: "2028-04-13",
    startTime: "10:00",
    endTime: "11:00",
    subject: fourth.subject,
    booker: fourth.booker,
    bookerEmail: fourth.bookerEmail ?? base.bookerEmail,
    attendees: fourth.attendees,
    notes: fourth.notes,
  });
  console.log("6. 改時間後狀態:", moved.status);
  await wait(800);

  for (const id of [created.id, fourth.id]) await db.deleteBooking(id);
  console.log("清理完成");
  process.exit(0);
}

main().catch(error => {
  console.error("FAILED:", error);
  process.exit(1);
});
