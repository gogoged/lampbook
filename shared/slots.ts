/**
 * 車燈廠會議室 — 共用的時間與日期規則。
 * 前端月曆、後端驗證與資料庫寫入都以此檔為準，避免規則分叉。
 *
 * 預約改為「自行設定開始與結束時間」：會議室每日 08:00–20:00 開放，
 * 12:00–13:00 為午休不排會；同一會議室同一天只要時間有重疊就不可登記。
 */

/** 預設年度；後台可改成其他年度，實際以資料庫設定為準。 */
export const BOOKING_YEARS = [2028] as const;
export const DEFAULT_YEAR = 2028;

/** 未在後台設定時，預設整年開放預約。 */
export const DEFAULT_OPEN_FROM = `${DEFAULT_YEAR}-01-01`;
export const DEFAULT_OPEN_TO = `${DEFAULT_YEAR}-12-31`;

/** 預約期間：月曆顯示的年度，以及實際開放登記的起訖日期。 */
export interface BookingPeriod {
  year: number;
  openFrom: string;
  openTo: string;
}

export const DEFAULT_PERIOD: BookingPeriod = {
  year: DEFAULT_YEAR,
  openFrom: DEFAULT_OPEN_FROM,
  openTo: DEFAULT_OPEN_TO,
};

/** 後台可設定的年度範圍。 */
export const MIN_BOOKING_YEAR = 2020;
export const MAX_BOOKING_YEAR = 2100;

/** 只檢查格式與是否為真實日期（不限年度），供後台自訂年度時使用。 */
export function isCalendarDate(key: string): boolean {
  const parsed = parseDateKey(key);
  return (
    parsed !== null &&
    parsed.year >= MIN_BOOKING_YEAR &&
    parsed.year <= MAX_BOOKING_YEAR
  );
}

/** 這一天是否落在開放預約期間內。 */
export function isDateOpen(
  key: string,
  period: BookingPeriod = DEFAULT_PERIOD
): boolean {
  return isCalendarDate(key) && key >= period.openFrom && key <= period.openTo;
}

/** 把後台輸入整理成合法期間：年度對齊、起訖日夾在該年度內。 */
export function normalizePeriod(input: {
  year?: number | null;
  openFrom?: string | null;
  openTo?: string | null;
}): BookingPeriod {
  const rawYear = Number(input.year);
  const year =
    Number.isFinite(rawYear) &&
    rawYear >= MIN_BOOKING_YEAR &&
    rawYear <= MAX_BOOKING_YEAR
      ? Math.trunc(rawYear)
      : DEFAULT_YEAR;
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const clamp = (value: string | null | undefined, fallback: string) => {
    if (!value || !isCalendarDate(value)) return fallback;
    return value < yearStart ? yearStart : value > yearEnd ? yearEnd : value;
  };
  const openFrom = clamp(input.openFrom, yearStart);
  const openTo = clamp(input.openTo, yearEnd);
  if (openFrom > openTo) return { year, openFrom: yearStart, openTo: yearEnd };
  return { year, openFrom, openTo };
}

/** 會議室開放時段。 */
export const DAY_START = "08:00";
export const DAY_END = "20:00";

/** 午休時間：這段時間不開放排會。 */
export const BREAK_START = "12:00";
export const BREAK_END = "13:00";

/** 時間選擇的最小單位與最短預約長度。 */
export const TIME_STEP_MINUTES = 15;
export const MIN_DURATION_MINUTES = 15;

export type Period = "上午" | "下午" | "晚間";

export const PERIODS: readonly Period[] = ["上午", "下午", "晚間"] as const;

/** 各區段的時間範圍（含開始、不含結束）。 */
export const PERIOD_WINDOWS: ReadonlyArray<{
  period: Period;
  start: string;
  end: string;
}> = [
  { period: "上午", start: DAY_START, end: BREAK_START },
  { period: "下午", start: BREAK_END, end: "17:00" },
  { period: "晚間", start: "17:00", end: DAY_END },
] as const;

export interface TimeRange {
  start: string;
  end: string;
}

export interface QuickRange extends TimeRange {
  name: string;
}

/**
 * 舊版固定 5 個時段，只保留給既有資料對照與快速帶入使用。
 * 新的預約一律以 startTime／endTime 儲存。
 */
export const LEGACY_SLOTS: readonly QuickRange[] = [
  { name: "上午一", start: "08:00", end: "10:00" },
  { name: "上午二", start: "10:00", end: "12:00" },
  { name: "下午一", start: "13:00", end: "15:00" },
  { name: "下午二", start: "15:00", end: "17:00" },
  { name: "晚間", start: "18:00", end: "20:00" },
] as const;

/** 常用時段快選：點一下就能帶入開始與結束時間，仍可再微調。 */
export const QUICK_RANGES: readonly QuickRange[] = [
  { name: "上午一", start: "08:00", end: "10:00" },
  { name: "上午二", start: "10:00", end: "12:00" },
  { name: "下午一", start: "13:00", end: "15:00" },
  { name: "下午二", start: "15:00", end: "17:00" },
  { name: "晚間", start: "18:00", end: "20:00" },
  { name: "上班時間", start: "08:00", end: "17:00" },
] as const;

/** 會議室每天可排會的總分鐘數（扣掉午休）。 */
export const DAILY_CAPACITY_MINUTES = 600;

export const WEEKDAY_LABELS = [
  "日",
  "一",
  "二",
  "三",
  "四",
  "五",
  "六",
] as const;

export const MONTH_LABELS = [
  "一月",
  "二月",
  "三月",
  "四月",
  "五月",
  "六月",
  "七月",
  "八月",
  "九月",
  "十月",
  "十一月",
  "十二月",
] as const;

// ---------------------------------------------------------------------------
// 日期工具
// ---------------------------------------------------------------------------

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** 組出 YYYY-MM-DD（不經 Date 物件，避免時區位移）。 */
export function toDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseDateKey(
  key: string
): { year: number; month: number; day: number } | null {
  const match = DATE_KEY_PATTERN.exec(key);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  )
    return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/** 是否為本系統可預約的日期（格式正確且在開放年度內）。 */
export function isValidBookingDate(key: string): boolean {
  const parsed = parseDateKey(key);
  return (
    parsed !== null &&
    (BOOKING_YEARS as readonly number[]).includes(parsed.year)
  );
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 當月 1 號是星期幾（0=週日）。 */
export function firstWeekday(year: number, month: number): number {
  return new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
}

export function weekdayOf(dateKey: string): number {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return 0;
  return new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day)
  ).getUTCDay();
}

export function isWeekend(dateKey: string): boolean {
  const weekday = weekdayOf(dateKey);
  return weekday === 0 || weekday === 6;
}

/** 2028-03-05 → 3月5日（週三） */
export function formatDateLabel(dateKey: string): string {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return dateKey;
  return `${parsed.month}月${parsed.day}日（週${WEEKDAY_LABELS[weekdayOf(dateKey)]}）`;
}

export function formatShortDate(dateKey: string): string {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return dateKey;
  return `${pad2(parsed.month)}/${pad2(parsed.day)}`;
}

export function monthRange(
  year: number,
  month: number
): { start: string; end: string } {
  return {
    start: toDateKey(year, month, 1),
    end: toDateKey(year, month, daysInMonth(year, month)),
  };
}

/** 後端用：確保日期落在開放年度內，否則拋錯。 */
export function assertBookingDate(key: string): void {
  if (!isValidBookingDate(key)) {
    throw new Error(
      `日期必須是 ${BOOKING_YEARS.join("、")} 年內的實際日期（收到 ${key}）`
    );
  }
}

// ---------------------------------------------------------------------------
// 時間工具
// ---------------------------------------------------------------------------

const TIME_PATTERN = /^(\d{2}):(\d{2})$/;

/** 08:30 → 510；格式錯誤回傳 null。 */
export function toMinutes(value: string): number | null {
  const match = TIME_PATTERN.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function minutesOf(value: string): number {
  return toMinutes(value) ?? 0;
}

/** 510 → 08:30 */
export function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

export function isTimeString(value: string): boolean {
  return toMinutes(value) !== null;
}

/** 是否落在 15 分鐘的格線上（方便選時間與閱讀）。 */
export function isOnStep(value: string): boolean {
  const minutes = toMinutes(value);
  return minutes !== null && minutes % TIME_STEP_MINUTES === 0;
}

/** 08:00–09:30 */
export function formatTimeRange(start: string, end: string): string {
  return `${start}–${end}`;
}

export function durationMinutes(start: string, end: string): number {
  const from = toMinutes(start);
  const to = toMinutes(end);
  if (from === null || to === null) return 0;
  return Math.max(0, to - from);
}

/** 90 → 「1 小時 30 分」 */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return rest === 0 ? "0 小時" : `${rest} 分`;
  if (rest === 0) return `${hours} 小時`;
  return `${hours} 小時 ${rest} 分`;
}

/** 兩個時間區間是否重疊（首尾相接不算重疊）。 */
export function rangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  const aFrom = toMinutes(aStart);
  const aTo = toMinutes(aEnd);
  const bFrom = toMinutes(bStart);
  const bTo = toMinutes(bEnd);
  if (aFrom === null || aTo === null || bFrom === null || bTo === null)
    return false;
  return aFrom < bTo && bFrom < aTo;
}

/** 在清單中找出與指定區間重疊的項目（可排除自己）。 */
export function findOverlap<T extends TimeRange & { id?: number }>(
  range: TimeRange,
  items: readonly T[] | undefined,
  excludeId?: number
): T | undefined {
  return items?.find(
    item =>
      item.id !== excludeId &&
      rangesOverlap(range.start, range.end, item.start, item.end)
  );
}

export interface TimeIssue {
  code:
    | "format"
    | "step"
    | "order"
    | "duration"
    | "day-window"
    | "break"
    | "missing";
  message: string;
}

/**
 * 驗證單筆預約的開始／結束時間。
 * 規則：15 分鐘為單位、結束晚於開始、至少 15 分鐘、
 * 落在 08:00–20:00 開放時間內，且不可跨越 12:00–13:00 午休。
 */
export function validateTimeRange(
  start: string,
  end: string
): TimeIssue | null {
  if (!start || !end) {
    return { code: "missing", message: "請設定開始與結束時間。" };
  }
  const from = toMinutes(start);
  const to = toMinutes(end);
  if (from === null || to === null) {
    return { code: "format", message: "時間格式需為 HH:MM。" };
  }
  if (!isOnStep(start) || !isOnStep(end)) {
    return {
      code: "step",
      message: `請以 ${TIME_STEP_MINUTES} 分鐘為單位設定時間。`,
    };
  }
  if (to <= from) {
    return { code: "order", message: "結束時間需晚於開始時間。" };
  }
  if (to - from < MIN_DURATION_MINUTES) {
    return {
      code: "duration",
      message: `每筆預約至少 ${MIN_DURATION_MINUTES} 分鐘。`,
    };
  }
  if (from < minutesOf(DAY_START) || to > minutesOf(DAY_END)) {
    return {
      code: "day-window",
      message: `會議室開放時間為 ${DAY_START}–${DAY_END}。`,
    };
  }
  if (from < minutesOf(BREAK_END) && minutesOf(BREAK_START) < to) {
    return {
      code: "break",
      message: `${BREAK_START}–${BREAK_END} 為午休，不可安排會議。`,
    };
  }
  return null;
}

/** 依開始時間判定區段（08:00–12:00 上午、13:00–17:00 下午、17:00 後晚間）。 */
export function periodOfStart(start: string): Period {
  const from = minutesOf(start);
  if (from < minutesOf(BREAK_START)) return "上午";
  if (from < minutesOf("17:00")) return "下午";
  return "晚間";
}

/** 預約涵蓋的區段（可能同時屬於兩個區段）。 */
export function periodsOf(start: string, end: string): Period[] {
  return PERIOD_WINDOWS.filter(window =>
    rangesOverlap(start, end, window.start, window.end)
  ).map(window => window.period);
}

/** 「上午」或「上午／下午」 */
export function formatPeriods(start: string, end: string): string {
  const periods = periodsOf(start, end);
  return periods.length > 0 ? periods.join("／") : periodOfStart(start);
}
