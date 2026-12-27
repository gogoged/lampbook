import { CalendarPlus, Lock, Pencil, Plus } from "lucide-react";
import {
  BREAK_END,
  BREAK_START,
  DAY_END,
  DAY_START,
  formatDateLabel,
  formatDuration,
  isWeekend,
  toMinutes,
} from "@shared/slots";
import { Button } from "@/components/ui/button";
import { LampDot } from "@/components/booking/slot-ui";
import {
  dayUsage,
  formatPercent,
  freeGaps,
  rangeLabel,
  rangeName,
  type BookingRecord,
  type LockRecord,
} from "@/lib/booking-utils";
import { cn } from "@/lib/utils";

interface DayPanelProps {
  date: string;
  bookings: BookingRecord[];
  lock?: LockRecord | null;
  /** 這天不在開放預約期間（後台設定），不能新增預約。 */
  closedByPeriod?: boolean;
  loading?: boolean;
  onEdit: (booking: BookingRecord) => void;
  onCreate: (date: string, startTime: string, endTime: string) => void;
  onCreateGeneral: () => void;
}

const DAY_FROM = toMinutes(DAY_START) ?? 8 * 60;
const DAY_TO = toMinutes(DAY_END) ?? 20 * 60;
const DAY_SPAN = DAY_TO - DAY_FROM;

function percentOf(minutes: number): number {
  return ((minutes - DAY_FROM) / DAY_SPAN) * 100;
}

/** 08:00–20:00 的橫向時間軸，午休以斜線標示，已預約時段為墨藍實心。 */
function DayTimeline({ bookings }: { bookings: BookingRecord[] }) {
  const breakFrom = percentOf(toMinutes(BREAK_START) ?? 12 * 60);
  const breakWidth =
    percentOf(toMinutes(BREAK_END) ?? 13 * 60) - breakFrom;

  return (
    <div className="mt-3">
      <div className="relative h-3 overflow-hidden rounded-sm border border-line bg-paper">
        <div
          className="absolute inset-y-0 bg-[repeating-linear-gradient(135deg,#efe9dd,#efe9dd_4px,#ded6c6_4px,#ded6c6_5px)]"
          style={{ left: `${breakFrom}%`, width: `${breakWidth}%` }}
          title="12:00–13:00 午休"
        />
        {bookings.map(record => {
          const from = toMinutes(record.startTime) ?? DAY_FROM;
          const to = toMinutes(record.endTime) ?? from;
          const left = percentOf(from);
          const width = Math.max(0.8, percentOf(to) - left);
          return (
            <div
              key={record.id}
              className={
                record.status === "pending"
                  ? "absolute inset-y-0 border-x border-dashed border-ink bg-lamp"
                  : "absolute inset-y-0 border-x border-panel/60 bg-ink"
              }
              style={{ left: `${left}%`, width: `${width}%` }}
              title={`${rangeLabel(record.startTime, record.endTime)}｜${record.subject}${record.status === "pending" ? "（待審核）" : ""}`}
            />
          );
        })}
      </div>
      <div className="reading mt-1 flex justify-between text-[9px] text-ink-soft/80">
        {["08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00"].map(
          tick => (
            <span key={tick}>{tick}</span>
          )
        )}
      </div>
    </div>
  );
}

export function DayPanel({
  date,
  bookings,
  lock,
  closedByPeriod = false,
  loading,
  onEdit,
  onCreate,
  onCreateGeneral,
}: DayPanelProps) {
  const usage = dayUsage(bookings);
  const gaps = freeGaps(bookings);
  const closed = Boolean(lock) || closedByPeriod;

  type Row =
    | { kind: "booking"; booking: BookingRecord }
    | { kind: "gap"; start: string; end: string };

  const rows: Row[] = [
    ...bookings.map(booking => ({ kind: "booking" as const, booking })),
    ...gaps.map(gap => ({
      kind: "gap" as const,
      start: gap.start,
      end: gap.end,
    })),
  ].sort((a, b) => {
    const aStart = a.kind === "booking" ? a.booking.startTime : a.start;
    const bStart = b.kind === "booking" ? b.booking.startTime : b.start;
    return aStart.localeCompare(bStart);
  });

  return (
    <section className="instrument-panel flex h-full flex-col overflow-hidden">
      <header className="border-b border-line bg-panel px-4 pb-3 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="eyebrow">當日明細</p>
            <h2 className="mt-1 text-lg font-bold text-ink">
              {formatDateLabel(date)}
            </h2>
          </div>
          <div className="text-right">
            <p className="reading text-2xl font-semibold text-ink">
              {usage.count}
              <span className="text-sm text-ink-soft"> 筆</span>
            </p>
            <p className="text-[10px] tracking-[0.14em] text-ink-soft">
              {lock
                ? "不開放預約"
                : usage.count === 0
                  ? "整日空檔"
                  : `已排 ${formatDuration(usage.minutes)}`}
            </p>
          </div>
        </div>

        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-line">
          <div
            className="h-full rounded-full bg-ink transition-[width] duration-500"
            style={{ width: `${Math.min(100, Math.round(usage.rate * 100))}%` }}
          />
        </div>
        <p className="reading mt-1 text-[10px] text-ink-soft">
          使用 {formatPercent(usage.rate)}｜08:00–20:00（午休 12:00–13:00）
        </p>

        <DayTimeline bookings={bookings} />

        {closed ? (
          <div className="mt-2 flex items-start gap-2 rounded-md border border-ink/15 bg-[#f4f1eb] px-2.5 py-2">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink" />
            <p className="text-[11px] leading-relaxed text-ink">
              {closedByPeriod
                ? "這天不在後台設定的開放預約期間，不提供新的預約。"
                : "後台已鎖定這一天，不提供新的預約。"}
              {lock?.reason ? (
                <span className="text-ink-soft">　原因：{lock.reason}</span>
              ) : null}
            </p>
          </div>
        ) : isWeekend(date) ? (
          <p className="mt-2 inline-flex rounded-sm bg-paper px-2 py-0.5 text-[10px] text-ink-soft">
            週末時段，如有加班會議仍可預約
          </p>
        ) : null}
      </header>

      <div
        className={cn(
          "flex-1 divide-y divide-line/80 overflow-y-auto",
          loading && "opacity-60"
        )}
      >
        {rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12px] text-ink-soft">
            這天還沒有預約。
          </p>
        ) : null}

        {rows.map(row => {
          if (row.kind === "booking") {
            const { booking } = row;
            return (
              <div key={`booking-${booking.id}`} className="flex items-start gap-3 px-4 py-3">
                <div className="w-[72px] shrink-0 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <LampDot on className="w-1.5 flex-none" />
                    <span className="text-xs font-medium text-ink">
                      {rangeName(booking.startTime, booking.endTime)}
                    </span>
                  </div>
                  <p className="reading mt-0.5 text-[10px] text-ink-soft">
                    {rangeLabel(booking.startTime, booking.endTime)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onEdit(booking)}
                  className="group min-w-0 flex-1 rounded-md border border-line bg-[#f8f6f2] px-2.5 py-1.5 text-left transition-colors hover:border-lamp hover:bg-lamp-soft/60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 text-sm font-medium leading-snug text-ink">
                      {booking.status === "pending" && (
                        <span className="mr-1.5 inline-flex translate-y-[-1px] items-center rounded-sm border border-dashed border-ink/40 bg-lamp/40 px-1 py-px align-middle text-[9px] font-medium tracking-wide text-ink">
                          待審核
                        </span>
                      )}
                      {booking.subject}
                    </span>
                    <Pencil className="mt-0.5 h-3 w-3 shrink-0 text-ink-soft opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-soft">
                    <span>{booking.booker}</span>
                    {booking.attendees ? (
                      <span>· {booking.attendees} 人</span>
                    ) : null}
                  </div>
                  {booking.notes ? (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-ink-soft/90">
                      {booking.notes}
                    </p>
                  ) : null}
                </button>
              </div>
            );
          }

          return (
            <div
              key={`gap-${row.start}-${row.end}`}
              className="flex items-start gap-3 px-4 py-2.5"
            >
              <div className="w-[72px] shrink-0 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <LampDot on={false} className="w-1.5 flex-none" />
                  <span className="text-xs text-ink-soft">空檔</span>
                </div>
                <p className="reading mt-0.5 text-[10px] text-ink-soft/80">
                  {rangeLabel(row.start, row.end)}
                </p>
              </div>
              {closed ? (
                <div className="flex min-w-0 flex-1 items-center justify-between rounded-md border border-dashed border-line/70 bg-paper/50 px-2.5 py-2">
                  <span className="text-xs text-ink-soft/70">
                    {closedByPeriod ? "未開放" : "不開放"}
                  </span>
                  <Lock className="h-3 w-3 text-ink-soft/50" />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onCreate(date, row.start, row.end)}
                  className="group flex min-w-0 flex-1 items-center justify-between rounded-md border border-dashed border-line px-2.5 py-2 text-left transition-colors hover:border-lamp hover:bg-lamp-soft/60"
                >
                  <span className="text-xs text-ink-soft">
                    可預約
                    <span className="ml-1 text-[10px] text-ink-soft/70">
                      （帶入 {row.start}–{row.end}，可再調整）
                    </span>
                  </span>
                  <Plus className="h-3.5 w-3.5 text-lamp opacity-40 transition-opacity group-hover:opacity-100" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <footer className="border-t border-line bg-[#faf8f4] px-4 py-3">
        <Button
          className="w-full gap-2"
          variant="default"
          onClick={onCreateGeneral}
          type="button"
          disabled={closed}
        >
          {closed ? (
            <>
              <Lock className="h-4 w-4" />
              {closedByPeriod ? "此日未開放預約" : "此日不開放預約"}
            </>
          ) : (
            <>
              <CalendarPlus className="h-4 w-4" />
              自訂時間新增預約
            </>
          )}
        </Button>
      </footer>
    </section>
  );
}
