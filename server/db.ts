import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNull,
  like,
  lt,
  lte,
  ne,
  or,
} from "drizzle-orm";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import {
  Booking,
  DateLock,
  InsertBooking,
  InsertUser,
  bookings,
  dateLocks,
  pushSubscriptions,
  settings,
  users,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { PERIOD_WINDOWS, type Period } from "@shared/slots";

// The managed database closes a connection after about 340 seconds without
// traffic, and TCP keep-alive does not prevent it. Keep this pool when changing
// the file: it closes idle connections first, so a request after a quiet period
// does not pick up a connection the server already dropped.
const IDLE_TIMEOUT_MS = 240_000;
const CONNECTION_LOST_CODES = new Set([
  "PROTOCOL_CONNECTION_LOST",
  "ECONNRESET",
  "EPIPE",
]);

function isConnectionLost(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_LOST_CODES.has(code);
}

function isReadStatement(query: unknown): boolean {
  const sql =
    typeof query === "string"
      ? query
      : (query as { sql?: unknown } | null)?.sql;
  return typeof sql === "string" && /^\s*(select|show)\b/i.test(sql);
}

function createDb(uri: string) {
  const pool = mysql.createPool({
    uri,
    connectionLimit: 10,
    // mysql2 closes idle connections only when maxIdle is below connectionLimit.
    maxIdle: 5,
    idleTimeout: IDLE_TIMEOUT_MS,
  });

  // Retry a read once on another connection when its connection was lost.
  // Writes are not retried: a lost connection cannot tell whether they applied.
  for (const method of ["query", "execute"] as const) {
    const run = pool[method].bind(pool) as (
      ...args: unknown[]
    ) => Promise<unknown>;
    const runWithRetry = async (...args: unknown[]) => {
      try {
        return await run(...args);
      } catch (error) {
        if (!isReadStatement(args[0]) || !isConnectionLost(error)) throw error;
        return run(...args);
      }
    };
    Object.assign(pool, { [method]: runWithRetry });
  }

  return drizzle(pool);
}

let _db: ReturnType<typeof createDb> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = createDb(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

function getAffectedRows(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  const affectedRows = (header as { affectedRows?: unknown } | null)
    ?.affectedRows;
  return typeof affectedRows === "number" ? affectedRows : 0;
}

function isDuplicateEntryError(error: unknown): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === "object";
    depth++
  ) {
    const candidate = current as {
      code?: unknown;
      errno?: unknown;
      cause?: unknown;
    };
    if (candidate.code === "ER_DUP_ENTRY" || candidate.errno === 1062)
      return true;
    current = candidate.cause;
  }
  return false;
}

function safeDbErrorCode(error: unknown): string {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === "object";
    depth++
  ) {
    const candidate = current as {
      code?: unknown;
      errno?: unknown;
      cause?: unknown;
    };
    if (
      typeof candidate.code === "string" &&
      /^[A-Z0-9_]{1,40}$/.test(candidate.code)
    ) {
      return candidate.code;
    }
    if (
      typeof candidate.errno === "number" &&
      Number.isInteger(candidate.errno)
    ) {
      return `ERRNO_${candidate.errno}`;
    }
    current = candidate.cause;
  }
  return "UNKNOWN";
}

function buildUserWrite(user: InsertUser): {
  values: InsertUser;
  updateSet: Record<string, unknown>;
} {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const values: InsertUser = {
    openId: user.openId,
  };
  const updateSet: Record<string, unknown> = {};

  const textFields = ["name", "email", "loginMethod", "teamRole"] as const;
  type TextField = (typeof textFields)[number];

  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };

  textFields.forEach(assignNullable);

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }

  if (!values.lastSignedIn) {
    values.lastSignedIn = new Date();
  }

  if (Object.keys(updateSet).length === 0) {
    updateSet.lastSignedIn = new Date();
  }

  return { values, updateSet };
}

export async function upsertUser(user: InsertUser): Promise<void> {
  const { values, updateSet } = buildUserWrite(user);
  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  try {
    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error(
      `[Database] Failed to upsert user (${safeDbErrorCode(error)})`
    );
    throw error;
  }
}

// First-time JWT/Preview sync: insert only when absent so a concurrent OAuth or
// first sync on another instance is never overwritten.
export async function createUserIfAbsent(
  user: InsertUser
): Promise<{ inserted: boolean }> {
  const { values } = buildUserWrite(user);
  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }
  try {
    await db.insert(users).values(values);
    return { inserted: true };
  } catch (error) {
    if (isDuplicateEntryError(error)) {
      return { inserted: false };
    }
    console.error(
      `[Database] Failed to create user (${safeDbErrorCode(error)})`
    );
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// Conditional role update: called only when teamRole changes or 401 clears it,
// so unchanged refreshes never write DB or invalidate other instances' TTL.
// The existing unique openId bounds this update to at most one row.
export async function updateUserTeamRole(
  openId: string,
  expectedRole: string | null,
  teamRole: string | null,
  lastSignedIn: Date
): Promise<{ updated: boolean }> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db
    .update(users)
    .set({ teamRole, lastSignedIn })
    .where(
      and(
        eq(users.openId, openId),
        expectedRole === null
          ? isNull(users.teamRole)
          : eq(users.teamRole, expectedRole)
      )
    );
  return { updated: getAffectedRows(result) === 1 };
}

// ---------------------------------------------------------------------------
// 會議室預約查詢
// ---------------------------------------------------------------------------

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("資料庫目前無法連線，請稍後再試");
  return db;
}

export async function listBookingsBetween(
  startDate: string,
  endDate: string
): Promise<Booking[]> {
  const db = await requireDb();
  return db
    .select()
    .from(bookings)
    .where(
      and(
        gte(bookings.bookingDate, startDate),
        lte(bookings.bookingDate, endDate)
      )
    )
    .orderBy(asc(bookings.bookingDate), asc(bookings.startTime));
}

export async function listBookingsByDay(date: string): Promise<Booking[]> {
  const db = await requireDb();
  return db
    .select()
    .from(bookings)
    .where(eq(bookings.bookingDate, date))
    .orderBy(asc(bookings.startTime));
}

export async function getBookingById(id: number): Promise<Booking | undefined> {
  const db = await requireDb();
  const rows = await db
    .select()
    .from(bookings)
    .where(eq(bookings.id, id))
    .limit(1);
  return rows[0];
}

/**
 * 找出同一天與指定時間重疊的預約（首尾相接不算重疊）。
 * HH:MM 字串零補位後可直接比較大小。
 */
export async function findOverlappingBookings(
  date: string,
  startTime: string,
  endTime: string,
  excludeId?: number
): Promise<Booking[]> {
  const db = await requireDb();
  const rows = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.bookingDate, date),
        lt(bookings.startTime, endTime),
        gte(bookings.endTime, startTime),
        excludeId === undefined ? undefined : ne(bookings.id, excludeId)
      )
    )
    .orderBy(asc(bookings.startTime));
  // 查詢條件已能擋下重疊，這裡再以字串比較確認一次。
  return rows.filter(
    row =>
      row.startTime < endTime && startTime < row.endTime && row.id !== excludeId
  );
}

export async function insertBooking(values: InsertBooking): Promise<Booking> {
  const db = await requireDb();
  const result = await db.insert(bookings).values(values);
  const id = getInsertedId(result);
  if (id === null) throw new Error("新增預約後無法取得編號");
  const created = await getBookingById(id);
  if (!created) throw new Error("新增預約後無法讀取資料");
  return created;
}

export async function updateBooking(
  id: number,
  values: Partial<InsertBooking>
): Promise<Booking | undefined> {
  const db = await requireDb();
  await db.update(bookings).set(values).where(eq(bookings.id, id));
  return getBookingById(id);
}

export async function deleteBooking(id: number): Promise<boolean> {
  const db = await requireDb();
  const result = await db.delete(bookings).where(eq(bookings.id, id));
  return getAffectedRows(result) > 0;
}

export async function searchBookings(filters: {
  keyword?: string;
  booker?: string;
  from?: string;
  to?: string;
  period?: Period;
}): Promise<Booking[]> {
  const db = await requireDb();
  const conditions = [];
  if (filters.keyword) {
    const pattern = `%${filters.keyword}%`;
    conditions.push(
      or(like(bookings.subject, pattern), like(bookings.notes, pattern))
    );
  }
  if (filters.booker)
    conditions.push(like(bookings.booker, `%${filters.booker}%`));
  if (filters.from) conditions.push(gte(bookings.bookingDate, filters.from));
  if (filters.to) conditions.push(lte(bookings.bookingDate, filters.to));
  if (filters.period) {
    const window = PERIOD_WINDOWS.find(item => item.period === filters.period);
    if (window) {
      conditions.push(gte(bookings.startTime, window.start));
      conditions.push(lt(bookings.startTime, window.end));
    }
  }

  const query = db.select().from(bookings);
  const filtered =
    conditions.length > 0 ? query.where(and(...conditions)) : query;
  return filtered
    .orderBy(asc(bookings.bookingDate), asc(bookings.startTime))
    .limit(300);
}

function getInsertedId(result: unknown): number | null {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = (header as { insertId?: unknown } | null)?.insertId;
  return typeof insertId === "number" && insertId > 0 ? insertId : null;
}

// ---------------------------------------------------------------------------
// 不開放預約的日期（後台鎖定）
// ---------------------------------------------------------------------------

export async function listDateLocks(): Promise<DateLock[]> {
  const db = await requireDb();
  return db.select().from(dateLocks).orderBy(asc(dateLocks.lockDate));
}

export async function findDateLock(
  date: string
): Promise<DateLock | undefined> {
  const db = await requireDb();
  const rows = await db
    .select()
    .from(dateLocks)
    .where(eq(dateLocks.lockDate, date))
    .limit(1);
  return rows[0];
}

/** 批次鎖定日期；已鎖定的日期改為更新原因。 */
export async function upsertDateLocks(
  dates: string[],
  reason: string | null
): Promise<DateLock[]> {
  const db = await requireDb();
  if (dates.length === 0) return listDateLocks();
  await db
    .insert(dateLocks)
    .values(dates.map(date => ({ lockDate: date, reason })))
    .onDuplicateKeyUpdate({ set: { reason } });
  return db
    .select()
    .from(dateLocks)
    .where(inArray(dateLocks.lockDate, dates))
    .orderBy(asc(dateLocks.lockDate));
}

export async function deleteDateLocks(ids: number[]): Promise<number> {
  const db = await requireDb();
  if (ids.length === 0) return 0;
  const result = await db.delete(dateLocks).where(inArray(dateLocks.id, ids));
  return getAffectedRows(result);
}

// ---------------------------------------------------------------------------
// 管理員瀏覽器推播訂閱
// ---------------------------------------------------------------------------

export type PushSubscriptionInput = {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
};

function endpointHash(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

export async function upsertPushSubscription(
  subscription: PushSubscriptionInput
): Promise<void> {
  const db = await requireDb();
  await db
    .insert(pushSubscriptions)
    .values({
      endpointHash: endpointHash(subscription.endpoint),
      endpoint: subscription.endpoint,
      p256dh: subscription.p256dh,
      auth: subscription.auth,
      userAgent: subscription.userAgent?.slice(0, 512) ?? null,
    })
    .onDuplicateKeyUpdate({
      set: {
        endpoint: subscription.endpoint,
        p256dh: subscription.p256dh,
        auth: subscription.auth,
        userAgent: subscription.userAgent?.slice(0, 512) ?? null,
      },
    });
}

export async function listPushSubscriptions() {
  const db = await requireDb();
  return db.select().from(pushSubscriptions);
}

export async function countPushSubscriptions(): Promise<number> {
  return (await listPushSubscriptions()).length;
}

export async function deletePushSubscription(endpointOrHash: string): Promise<boolean> {
  const db = await requireDb();
  const hash = /^[a-f0-9]{64}$/i.test(endpointOrHash)
    ? endpointOrHash
    : endpointHash(endpointOrHash);
  const result = await db
    .delete(pushSubscriptions)
    .where(eq(pushSubscriptions.endpointHash, hash));
  return getAffectedRows(result) > 0;
}

/** 讀取多筆站台設定，缺少的 key 以 null 回傳。 */
export async function getSettings(
  keys: string[]
): Promise<Record<string, string | null>> {
  const result: Record<string, string | null> = {};
  for (const key of keys) result[key] = null;
  if (keys.length === 0) return result;
  const db = await requireDb();
  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.settingKey, keys));
  for (const row of rows) result[row.settingKey] = row.settingValue;
  return result;
}

/** 批次寫入站台設定；已存在的 key 直接覆寫。 */
export async function setSettings(
  values: Record<string, string>
): Promise<void> {
  const entries = Object.entries(values);
  if (entries.length === 0) return;
  const db = await requireDb();
  await db
    .insert(settings)
    .values(entries.map(([settingKey, settingValue]) => ({ settingKey, settingValue })))
    .onDuplicateKeyUpdate({
      set: { settingValue: sql`VALUES(settingValue)` },
    });
}
