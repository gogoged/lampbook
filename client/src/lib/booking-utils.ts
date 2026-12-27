import {
  DAILY_CAPACITY_MINUTES,
  LEGACY_SLOTS,
  PERIOD_WINDOWS,
  daysInMonth,
  durationMinutes,
  formatPeriods,
  formatTimeRange,
  monthRange,
  periodsOf,
  rangesOverlap,
  type Period,
} from "@shared/slots";
import type { Booking, DateLock } from "../../../drizzle/schema";

/** 後端回傳的預約紀錄（createdAt/updatedAt 經 superjson 還原為 Date）。 */
export type BookingRecord = Booking;
export type LockRecord = DateLock;

export type LocksByDate = Map<string, LockRecord>;

export function lockMap(locks: LockRecord[] | undefined): LocksByDate {
  return new Map((locks ?? []).map(lock => [lock.lockDate, lock]));
}

export function isDateLocked(map: LocksByDate, date: string): boolean {
  return map.has(date);
}

export type BookingsByDate = Map<string, BookingRecord[]>;

/** 依日期分組，同一天內依開始時間排序。 */
export function groupByDate(records: BookingRecord[]): BookingsByDate {
  const map: BookingsByDate = new Map();
  for (const record of records) {
    const list = map.get(record.bookingDate);
    if (list) list.push(record);
    else map.set(record.bookingDate, [record]);
  }
  map.forEach(list =>
    list.sort((a, b) => a.startTime.localeCompare(b.startTime))
  );
  return map;
}

export function bookingsOfDay(
  map: BookingsByDate,
  date: string
): BookingRecord[] {
  return map.get(date) ?? [];
}

/** 找出與指定時間重疊的預約（可排除正在修改的那一筆）。 */
export function findOverlap(
  records: readonly BookingRecord[] | undefined,
  range: { start: string; end: string },
  excludeId?: number
): BookingRecord | undefined {
  return records?.find(
    record =>
      record.id !== excludeId &&
      rangesOverlap(range.start, range.end, record.startTime, record.endTime)
  );
}

/**
 * 時段顯示名稱：若時間剛好對應舊版五個固定時段（如 08:00–10:00），
 * 就沿用「上午一」這種熟悉稱呼；自訂時間則以「上午」「上午／下午」表示。
 */
export function rangeName(start: string, end: string): string {
  const legacy = LEGACY_SLOTS.find(
    slot => slot.start === start && slot.end === end
  );
  return legacy ? legacy.name : formatPeriods(start, end);
}

export function rangeLabel(start: string, end: string): string {
  return formatTimeRange(start, end);
}

/** 可排會的連續區塊（午休前、午休後到晚間）。 */
const OPEN_SEGMENTS: ReadonlyArray<{ start: string; end: string }> = [
  { start: "08:00", end: "12:00" },
  { start: "13:00", end: "20:00" },
];

/** 當天還沒被佔用的時間區塊，至少要有 minMinutes 才列出來。 */
export function freeGaps(
  records: BookingRecord[] | undefined,
  minMinutes = 30
): Array<{ start: string; end: string }> {
  const list = [...(records ?? [])].sort((a, b) =>
    a.startTime.localeCompare(b.startTime)
  );
  const gaps: Array<{ start: string; end: string }> = [];
  for (const segment of OPEN_SEGMENTS) {
    let cursor = segment.start;
    for (const record of list) {
      if (record.endTime <= segment.start || record.startTime >= segment.end)
        continue;
      const start = record.startTime > segment.start ? record.startTime : segment.start;
      const end = record.endTime < segment.end ? record.endTime : segment.end;
      if (start > cursor) gaps.push({ start: cursor, end: start });
      if (end > cursor) cursor = end;
    }
    if (cursor < segment.end) gaps.push({ start: cursor, end: segment.end });
  }
  return gaps.filter(gap => durationMinutes(gap.start, gap.end) >= minMinutes);
}

/** 某天的時間使用概況，供當日面板與月曆顯示。 */
export function dayUsage(records: BookingRecord[] | undefined): {
  count: number;
  minutes: number;
  rate: number;
} {
  const minutes = (records ?? []).reduce(
    (sum, record) => sum + durationMinutes(record.startTime, record.endTime),
    0
  );
  return {
    count: records?.length ?? 0,
    minutes,
    rate: DAILY_CAPACITY_MINUTES > 0 ? minutes / DAILY_CAPACITY_MINUTES : 0,
  };
}

export interface PeriodStat {
  period: Period;
  start: string;
  end: string;
  count: number;
  minutes: number;
  rate: number;
}

export interface MonthStats {
  total: number;
  usedDays: number;
  usedMinutes: number;
  capacityMinutes: number;
  usageRate: number;
  busiest: PeriodStat | null;
  perPeriod: PeriodStat[];
  averageMinutes: number;
}

export function computeMonthStats(
  year: number,
  month: number,
  records: BookingRecord[]
): MonthStats {
  const days = daysInMonth(year, month);
  const capacityMinutes = days * DAILY_CAPACITY_MINUTES;
  const usedMinutes = records.reduce(
    (sum, record) => sum + durationMinutes(record.startTime, record.endTime),
    0
  );
  const usedDaySet = new Set(records.map(record => record.bookingDate));

  const perPeriod: PeriodStat[] = PERIOD_WINDOWS.map(window => {
    const bucket = records.filter(record =>
      periodsOf(record.startTime, record.endTime).includes(window.period)
    );
    return {
      period: window.period,
      start: window.start,
      end: window.end,
      count: bucket.length,
      minutes: bucket.reduce(
        (sum, record) =>
          sum + durationMinutes(record.startTime, record.endTime),
        0
      ),
      rate: days > 0 ? bucket.length / days : 0,
    };
  });

  const busiest = perPeriod.reduce<PeriodStat | null>((best, item) => {
    if (item.count === 0) return best;
    if (!best || item.count > best.count) return item;
    return best;
  }, null);

  return {
    total: records.length,
    usedDays: usedDaySet.size,
    usedMinutes,
    capacityMinutes,
    usageRate: capacityMinutes > 0 ? usedMinutes / capacityMinutes : 0,
    busiest,
    perPeriod,
    averageMinutes: records.length > 0 ? usedMinutes / records.length : 0,
  };
}

export function monthRecords(
  map: BookingsByDate,
  year: number,
  month: number
): BookingRecord[] {
  const { start, end } = monthRange(year, month);
  const result: BookingRecord[] = [];
  map.forEach((list, date) => {
    if (date >= start && date <= end) result.push(...list);
  });
  return result;
}

export function countByMonth(map: BookingsByDate, year: number): number[] {
  const counts = new Array(12).fill(0) as number[];
  map.forEach((list, date) => {
    if (!date.startsWith(`${year}-`)) return;
    const month = Number(date.slice(5, 7));
    if (month >= 1 && month <= 12) counts[month - 1] += list.length;
  });
  return counts;
}

export function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}
