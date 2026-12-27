import { DAY_END, DAY_START, toMinutes } from "@shared/slots";
import { cn } from "@/lib/utils";
import { rangeLabel, type BookingRecord } from "@/lib/booking-utils";

/** 單顆指示燈：琥珀＝空檔，墨藍＝已預約。 */
export function LampDot({
  on,
  className,
}: {
  on: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "block h-1.5 flex-1 rounded-full transition-colors duration-200",
        on ? "bg-ink" : "bg-line",
        className
      )}
    />
  );
}

const DAY_FROM = toMinutes(DAY_START) ?? 8 * 60;
const DAY_TO = toMinutes(DAY_END) ?? 20 * 60;
const DAY_SPAN = DAY_TO - DAY_FROM;

/**
 * 日期格內的當日時間條：08:00–20:00 依實際開始／結束時間畫出已預約區塊，
 * 一眼就能看出空檔落在哪一段。
 */
export function DayBars({ bookings }: { bookings?: BookingRecord[] }) {
  return (
    <div
      className="relative h-1.5 w-full overflow-hidden rounded-full bg-lamp/30"
      aria-hidden
    >
      {bookings?.map(record => {
        const from = toMinutes(record.startTime) ?? DAY_FROM;
        const to = toMinutes(record.endTime) ?? from;
        const left = ((from - DAY_FROM) / DAY_SPAN) * 100;
        const width = Math.max(3, ((to - from) / DAY_SPAN) * 100);
        return (
          <span
            key={record.id}
            title={`${rangeLabel(record.startTime, record.endTime)}｜${record.subject}${record.status === "pending" ? "（待審核）" : ""}`}
            className={
              record.status === "pending"
                ? "absolute inset-y-0 border border-dashed border-ink bg-lamp"
                : "absolute inset-y-0 bg-ink"
            }
            style={{ left: `${left}%`, width: `${width}%` }}
          />
        );
      })}
    </div>
  );
}

export function StatusLegend() {
  return (
    <div className="flex items-center gap-4 text-[11px] text-ink-soft">
      <span className="flex items-center gap-1.5">
        <span className="h-1.5 w-4 rounded-full bg-ink" />
        已預約
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-1.5 w-4 rounded-full border border-dashed border-ink bg-lamp" />
        待審核
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-1.5 w-4 rounded-full bg-lamp/35" />
        可預約
      </span>
    </div>
  );
}
