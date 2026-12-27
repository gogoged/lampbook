import { useMemo } from "react";
import { Lock } from "lucide-react";
import {
  WEEKDAY_LABELS,
  daysInMonth,
  firstWeekday,
  isWeekend,
  toDateKey,
} from "@shared/slots";
import { DayBars } from "@/components/booking/slot-ui";
import {
  dayUsage,
  freeGaps,
  type BookingsByDate,
  type LocksByDate,
} from "@/lib/booking-utils";
import { cn } from "@/lib/utils";

interface BookingCalendarProps {
  year: number;
  month: number;
  /** 開放預約期間（含頭尾）；範圍外的日期不可登記。 */
  openFrom: string;
  openTo: string;
  bookings: BookingsByDate;
  locks: LocksByDate;
  selectedDate: string | null;
  todayKey: string;
  onSelectDate: (date: string) => void;
}

interface Cell {
  day: number;
  date: string;
}

export function BookingCalendar({
  year,
  month,
  openFrom,
  openTo,
  bookings,
  locks,
  selectedDate,
  todayKey,
  onSelectDate,
}: BookingCalendarProps) {
  const cells = useMemo(() => {
    const total = daysInMonth(year, month);
    const lead = firstWeekday(year, month);
    const list: Array<Cell | null> = Array.from({ length: lead }, () => null);
    for (let day = 1; day <= total; day++) {
      list.push({ day, date: toDateKey(year, month, day) });
    }
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [year, month]);

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-line">
      <div className="grid grid-cols-7 gap-px">
        {WEEKDAY_LABELS.map((label, index) => (
          <div
            key={label}
            className={cn(
              "bg-paper px-2 py-2 text-center text-[11px] font-medium tracking-[0.14em] text-ink-soft",
              index === 0 && "text-destructive/70"
            )}
          >
            週{label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-px">
        {cells.map((cell, index) => {
          if (!cell) {
            return (
              <div
                key={`empty-${index}`}
                className="min-h-[72px] bg-[#f7f5f0] sm:min-h-[96px]"
              />
            );
          }

          const dayBookings = bookings.get(cell.date) ?? [];
          const count = dayBookings.length;
          const usage = dayUsage(dayBookings);
          const lock = locks.get(cell.date);
          const weekend = isWeekend(cell.date);
          const isSelected = selectedDate === cell.date;
          const isToday = todayKey === cell.date;
          const leadSubject = dayBookings[0]?.subject;
          const closedByPeriod = cell.date < openFrom || cell.date > openTo;
          const closed = Boolean(lock) || closedByPeriod;
          const gapCount = closed ? 0 : freeGaps(dayBookings).length;

          return (
            <button
              key={cell.date}
              type="button"
              onClick={() => onSelectDate(cell.date)}
              aria-pressed={isSelected}
              aria-label={`${cell.date}，${
                closedByPeriod
                  ? "不在開放預約期間"
                  : lock
                    ? "不開放預約"
                  : count === 0
                    ? "整日空檔"
                    : `已預約 ${count} 筆，還有 ${gapCount} 段空檔`
              }`}
              className={cn(
                "group relative flex min-h-[72px] flex-col gap-1.5 p-1.5 text-left transition-colors duration-150 sm:min-h-[96px] sm:p-2",
                closed
                  ? "bg-[repeating-linear-gradient(135deg,#f4f1eb,#f4f1eb_6px,#e9e4d9_6px,#e9e4d9_7px)]"
                  : weekend
                    ? "bg-[#faf8f4]"
                    : "bg-panel",
                "hover:bg-lamp-soft/70",
                isSelected && "bg-lamp-soft ring-2 ring-lamp ring-inset"
              )}
            >
              <div className="flex items-baseline justify-between">
                <span
                  className={cn(
                    "reading text-base font-semibold sm:text-lg",
                    closed ? "text-ink-soft/70" : "text-ink",
                    weekend && !closed && !isSelected && "text-ink-soft",
                    isToday && "text-lamp"
                  )}
                >
                  {cell.day}
                </span>
                {closed ? (
                  <Lock className="h-3 w-3 text-ink-soft" />
                ) : count > 0 ? (
                  <span className="reading text-[10px] text-ink-soft">
                    {count} 筆 · {Math.round(usage.rate * 100)}%
                  </span>
                ) : (
                  <span className="text-[10px] text-ink-soft/50">空</span>
                )}
              </div>

              {closed ? (
                <span className="inline-flex w-fit items-center gap-1 rounded-sm bg-ink px-1.5 py-0.5 text-[9px] font-medium tracking-wider text-paper sm:text-[10px]">
                  {closedByPeriod ? "未開放" : "不開放"}
                </span>
              ) : (
                <div className="space-y-1">
                  <DayBars bookings={dayBookings} />
                  <p className="hidden text-[9px] leading-none text-ink-soft/70 sm:block">
                    {count === 0
                      ? "08:00–20:00 全空"
                      : gapCount > 0
                        ? `${gapCount} 段空檔`
                        : "已排滿"}
                  </p>
                </div>
              )}

              <span className="hidden truncate text-[11px] leading-tight text-ink-soft sm:block">
                {(closedByPeriod
                  ? "不在開放預約期間"
                  : lock
                    ? lock.reason
                    : leadSubject) ?? "\u00a0"}
              </span>

              {isToday && (
                <span className="absolute inset-x-1.5 bottom-0.5 hidden text-[9px] tracking-[0.18em] text-lamp sm:block">
                  TODAY
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
