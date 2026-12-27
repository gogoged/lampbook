import { DAILY_CAPACITY_MINUTES, daysInMonth, formatDuration } from "@shared/slots";
import {
  computeMonthStats,
  formatPercent,
  type BookingRecord,
} from "@/lib/booking-utils";
import { cn } from "@/lib/utils";

export function MonthStats({
  year,
  month,
  records,
}: {
  year: number;
  month: number;
  records: BookingRecord[];
}) {
  const stats = computeMonthStats(year, month, records);
  const days = daysInMonth(year, month);

  return (
    <section className="instrument-panel overflow-hidden">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">月度使用</p>
          <h3 className="mt-0.5 text-sm font-semibold text-ink">
            {year} 年 {month} 月會議室使用概況
          </h3>
        </div>
        <p className="text-[11px] text-ink-soft">
          每天可排 {formatDuration(DAILY_CAPACITY_MINUTES)}（08:00–20:00
          扣午休），{days} 天共 {Math.round(stats.capacityMinutes / 60)} 小時
        </p>
      </div>

      <div className="grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-4">
          <p className="text-[11px] text-ink-soft">預約筆數</p>
          <p className="reading mt-1 text-3xl font-semibold text-ink">
            {stats.total}
            <span className="ml-1 text-sm font-normal text-ink-soft">筆</span>
          </p>
          <p className="mt-1 text-[11px] text-ink-soft">
            {stats.total === 0
              ? "本月尚無預約"
              : `平均每筆 ${formatDuration(Math.round(stats.averageMinutes))}`}
          </p>
        </div>

        <div className="px-4 py-4">
          <p className="text-[11px] text-ink-soft">已使用天數</p>
          <p className="reading mt-1 text-3xl font-semibold text-ink">
            {stats.usedDays}
            <span className="ml-1 text-sm font-normal text-ink-soft">
              / {days} 天
            </span>
          </p>
          <p className="mt-1 text-[11px] text-ink-soft">
            全月 {days - stats.usedDays} 天完全空檔
          </p>
        </div>

        <div className="px-4 py-4">
          <p className="text-[11px] text-ink-soft">時間使用率</p>
          <p className="reading mt-1 text-3xl font-semibold text-ink">
            {formatPercent(stats.usageRate)}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line">
            <div
              className="h-full rounded-full bg-lamp transition-[width] duration-500"
              style={{
                width: `${Math.min(100, Math.round(stats.usageRate * 100))}%`,
              }}
            />
          </div>
          <p className="mt-1 text-[11px] text-ink-soft">
            已排 {formatDuration(stats.usedMinutes)}／
            {formatDuration(stats.capacityMinutes)}
          </p>
        </div>
      </div>

      <div className="grid gap-3 border-t border-line bg-[#faf8f4] px-4 py-3 sm:grid-cols-3">
        {stats.perPeriod.map(item => (
          <div key={item.period}>
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] text-ink">
                {item.period}
                <span className="reading ml-1 text-[10px] text-ink-soft">
                  {item.start}–{item.end}
                </span>
              </span>
              <span className="reading text-[10px] text-ink-soft">
                {item.count} 筆
              </span>
            </div>
            <div className="mt-1 h-1 w-full rounded-full bg-line">
              <div
                className={cn(
                  "h-full rounded-full",
                  item.count > 0 ? "bg-ink" : "bg-transparent"
                )}
                style={{
                  width: `${Math.min(100, Math.round(item.rate * 100))}%`,
                }}
              />
            </div>
            <p className="reading mt-1 text-[10px] text-ink-soft/80">
              {formatDuration(item.minutes)} ·{" "}
              {item.count > 0
                ? `最忙區段${stats.busiest?.period === item.period ? "（本月最高）" : ""}`
                : "尚無使用"}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
