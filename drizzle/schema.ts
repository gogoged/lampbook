import {
  char,
  int,
  index,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  /** Current Manus team role, separate from this site's role. */
  teamRole: varchar("teamRole", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * 會議室預約。單一會議室，每筆預約自行設定開始與結束時間（HH:MM）。
 * bookingDate 存 YYYY-MM-DD 字串；時間重疊檢查在 server/routers.ts 與
 * 預約對話框內即時執行（同一時間只能有一場會議）。
 */
export const bookings = mysqlTable(
  "bookings",
  {
    id: int("id").autoincrement().primaryKey(),
    bookingDate: varchar("bookingDate", { length: 10 }).notNull(),
    startTime: varchar("startTime", { length: 5 }).notNull(),
    endTime: varchar("endTime", { length: 5 }).notNull(),
    subject: varchar("subject", { length: 200 }).notNull(),
    booker: varchar("booker", { length: 60 }).notNull(),
    /** 預約人信箱：審核結果與取消通知會寄到這裡。 */
    bookerEmail: varchar("bookerEmail", { length: 320 }),
    /** pending 待審核、approved 已核准（pending 一樣會佔住時段，避免重複登記）。 */
    status: mysqlEnum("status", ["pending", "approved", "rejected"])
      .default("approved")
      .notNull(),
    approvedAt: timestamp("approvedAt"),
    attendees: int("attendees"),
    notes: text("notes"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index("idx_bookings_date_start").on(table.bookingDate, table.startTime),
  ]
);

export type Booking = typeof bookings.$inferSelect;
export type InsertBooking = typeof bookings.$inferInsert;

/**
 * 不開放預約的日期（盤點、保養、教育訓練、連假…）。
 * 鎖定只阻止新的登記；當天既有的預約仍保留並可修改內容。
 */
export const dateLocks = mysqlTable("dateLocks", {
  id: int("id").autoincrement().primaryKey(),
  lockDate: varchar("lockDate", { length: 10 }).notNull().unique(),
  reason: varchar("reason", { length: 120 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type DateLock = typeof dateLocks.$inferSelect;
export type InsertDateLock = typeof dateLocks.$inferInsert;

/**
 * 已由管理員主動啟用的瀏覽器推播訂閱。endpoint 是能力網址，
 * 因此只保存於伺服器資料庫，不會回傳到前端或公開 API。
 */
export const pushSubscriptions = mysqlTable("pushSubscriptions", {
  endpointHash: char("endpointHash", { length: 64 }).primaryKey(),
  endpoint: text("endpoint").notNull(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  auth: varchar("auth", { length: 255 }).notNull(),
  userAgent: varchar("userAgent", { length: 512 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PushSubscription = typeof pushSubscriptions.$inferSelect;

/**
 * 站台設定（key/value）。目前存放預約通知信的信箱名單與開關，
 * 由後台「通知設定」頁面維護，儲存後立即生效，不需重新部署。
 */
export const settings = mysqlTable("settings", {
  settingKey: varchar("settingKey", { length: 64 }).primaryKey(),
  settingValue: text("settingValue"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Setting = typeof settings.$inferSelect;
