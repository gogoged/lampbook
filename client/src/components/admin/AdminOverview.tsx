import { useMemo } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import {
  DAILY_CAPACITY_MINUTES,
  MONTH_LABELS,
  PERIOD_WINDOWS,
  daysInMonth,
  durationMinutes,
  formatDateLabel,
  formatDuration,
} from "@shared/slots";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/admin";
import {
  computeMonthStats,
  formatPercent,
  groupByDate,
  monthRecords,
  rangeName,
} from "@/lib/booking-utils";
import { useBookingPeriod } from "@/hooks/useBookingPeriod";
import { trpc } from "@/lib/trpc";

export function AdminOverview() {
  const YEAR = useBookingPeriod().year;
  const bookingsQuery = trpc.bookings.listRange.useQuery({
    start: `${YEAR}-01-01`,
    end: `${YEAR}-12-31`,
  });
  const locksQuery = trpc.locks.list.useQuery();

  const bookings = bookingsQuery.data ?? [];
  const locks = locksQuery.data ?? [];

  const summary = useMemo(() => {
    const byDate = groupByDate(bookings);
    const usedDays = new Set(bookings.map(record => record.bookingDate)).size;
    const capacityMinutes =
      Array.from({ length: 12 }, (_, index) => daysInMonth(YEAR, index + 1)).reduce(
        (sum, days) => sum + days * DAILY_CAPACITY_MINUTES,
        0
      );
    const usedMinutes = bookings.reduce(
      (sum, record) => sum + durationMinutes(record.startTime, record.endTime),
      0
    );

    const months = MONTH_LABELS.map((label, index) => {
      const records = monthRecords(byDate, YEAR, index + 1);
      const stats = computeMonthStats(YEAR, index + 1, records);
      return { label, month: index + 1, stats };
    });

    const periodCounts = PERIOD_WINDOWS.map(window => {
      const bucket = bookings.filter(
        record =>
          record.startTime < window.end && window.start < record.endTime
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
      };
    });

    const bookerMap = new Map<string, number>();
    for (const record of bookings) {
      bookerMap.set(record.booker, (bookerMap.get(record.booker) ?? 0) + 1);
    }
    const topBookers = Array.from(bookerMap.entries())
      .map(([booker, count]) => ({ booker, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    return {
      total: bookings.length,
      pending: bookings.filter(record => record.status === "pending").length,
      usedDays,
      usedMinutes,
      capacityMinutes,
      months,
      periodCounts,
      topBookers,
      usageRate: capacityMinutes > 0 ? usedMinutes / capacityMinutes : 0,
      busiestMonth: months.reduce(
        (best, item) => (item.stats.total > best.stats.total ? item : best),
        months[0]
      ),
    };
  }, [bookings]);

  const exportCsv = () => {
    const rows: Array<Array<string | number | null>> = [
      [
        "日期",
        "星期",
        "開始",
        "結束",
        "時段",
        "時長（分鐘）",
        "會議主題",
        "預約人",
        "人數",
        "備註",
      ],
    ];
    for (const record of bookings) {
      rows.push([
        record.bookingDate,
        formatDateLabel(record.bookingDate).slice(-3).replace(/[（）]/g, ""),
        record.startTime,
        record.endTime,
        rangeName(record.startTime, record.endTime),
        durationMinutes(record.startTime, record.endTime),
        record.subject,
        record.booker,
        record.attendees ?? "",
        record.notes ?? "",
      ]);
    }
    downloadCsv(`車燈廠_會議室預約_${YEAR}.csv`, rows);
  };

  if (bookingsQuery.isLoading) {
    return (
      <div className="instrument-panel flex items-center justify-center gap-2 py-20 text-sm text-ink-soft">
        <Loader2 className="h-4 w-4 animate-spin" />
        正在彙整 {YEAR} 年度資料
      </div>
    );
  }

  if (bookingsQuery.isError) {
    return (
      <div className="instrument-panel flex flex-col items-center justify-center gap-3 py-20 text-center">
        <p className="text-sm font-medium text-ink">資料讀取失敗</p>
        <p className="max-w-sm text-[12px] text-ink-soft">
          {bookingsQuery.error.message}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => bookingsQuery.refetch()}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          重新載入
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">年度彙整</p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              {YEAR} 年會議室使用總覽
            </h2>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={exportCsv}
          >
            <Download className="h-3.5 w-3.5" />
            匯出全年 CSV
          </Button>
        </div>

        <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
          <div className="px-4 py-4">
            <p className="text-[11px] text-ink-soft">
              全年預約筆數
              {summary.pending > 0 && (
                <span className="ml-1.5 rounded-sm border border-dashed border-ink/40 bg-lamp/40 px-1 text-[9px] text-ink">
                  {summary.pending} 筆待審核
                </span>
              )}
            </p>
            <p className="reading mt-1 text-3xl font-semibold text-ink">
              {summary.total}
              <span className="ml-1 text-sm font-normal text-ink-soft">筆</span>
            </p>
            <p className="mt-1 text-[11px] text-ink-soft">
              平均每月 {Math.round(summary.total / 12)} 筆
            </p>
          </div>
          <div className="px-4 py-4">
            <p className="text-[11px] text-ink-soft">已使用天數</p>
            <p className="reading mt-1 text-3xl font-semibold text-ink">
              {summary.usedDays}
              <span className="ml-1 text-sm font-normal text-ink-soft">天</span>
            </p>
            <p className="mt-1 text-[11px] text-ink-soft">
              累計 {formatDuration(summary.usedMinutes)} 會議
            </p>
          </div>
          <div className="px-4 py-4">
            <p className="text-[11px] text-ink-soft">全年時間使用率</p>
            <p className="reading mt-1 text-3xl font-semibold text-ink">
              {formatPercent(summary.usageRate)}
            </p>
            <p className="mt-1 text-[11px] text-ink-soft">
              最忙：{summary.busiestMonth.label}（
              {summary.busiestMonth.stats.total} 筆）
            </p>
          </div>
          <div className="px-4 py-4">
            <p className="text-[11px] text-ink-soft">不開放預約</p>
            <p className="reading mt-1 text-3xl font-semibold text-ink">
              {locks.length}
              <span className="ml-1 text-sm font-normal text-ink-soft">天</span>
            </p>
            <p className="mt-1 text-[11px] text-ink-soft">
              由後台鎖定，前台不可登記
            </p>
          </div>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <section className="instrument-panel overflow-hidden">
          <div className="panel-heading">
            <p className="text-sm font-semibold text-ink">逐月彙整</p>
            <p className="text-[11px] text-ink-soft">
              每月筆數、使用天數、會議時數與使用率
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-[#faf8f4] text-[11px] text-ink-soft">
                  <th className="px-4 py-2 font-medium">月份</th>
                  <th className="px-3 py-2 font-medium">預約筆數</th>
                  <th className="px-3 py-2 font-medium">已用天數</th>
                  <th className="px-3 py-2 font-medium">會議時數</th>
                  <th className="px-3 py-2 font-medium">使用率</th>
                  <th className="px-4 py-2 font-medium">最忙區段</th>
                </tr>
              </thead>
              <tbody>
                {summary.months.map(item => (
                  <tr
                    key={item.label}
                    className="border-b border-line/70 last:border-0 hover:bg-lamp-soft/30"
                  >
                    <td className="whitespace-nowrap px-4 py-2 text-[12px] font-medium text-ink">
                      {item.month} 月
                    </td>
                    <td className="reading px-3 py-2 text-[12px] text-ink">
                      {item.stats.total}
                    </td>
                    <td className="reading px-3 py-2 text-[12px] text-ink-soft">
                      {item.stats.usedDays}
                    </td>
                    <td className="reading px-3 py-2 text-[11px] text-ink-soft">
                      {formatDuration(item.stats.usedMinutes)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="h-1 w-16 rounded-full bg-line">
                          <div
                            className="h-full rounded-full bg-lamp"
                            style={{
                              width: `${Math.min(100, Math.round(item.stats.usageRate * 100))}%`,
                            }}
                          />
                        </div>
                        <span className="reading text-[11px] text-ink-soft">
                          {formatPercent(item.stats.usageRate)}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-[11px] text-ink-soft">
                      {item.stats.busiest
                        ? `${item.stats.busiest.period}（${item.stats.busiest.count}）`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="space-y-4">
          <section className="instrument-panel overflow-hidden">
            <div className="panel-heading">
              <p className="text-sm font-semibold text-ink">區段使用分布</p>
              <p className="text-[11px] text-ink-soft">全年</p>
            </div>
            <div className="space-y-3 px-4 py-4">
              {summary.periodCounts.map(item => {
                const max = Math.max(
                  1,
                  ...summary.periodCounts.map(entry => entry.count)
                );
                return (
                  <div key={item.period}>
                    <div className="flex items-baseline justify-between text-[12px]">
                      <span className="text-ink">
                        {item.period}
                        <span className="reading ml-2 text-[10px] text-ink-soft">
                          {item.start}–{item.end}
                        </span>
                      </span>
                      <span className="reading text-[11px] text-ink-soft">
                        {item.count} 筆 · {formatDuration(item.minutes)}
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full rounded-full bg-line">
                      <div
                        className="h-full rounded-full bg-ink"
                        style={{
                          width: `${Math.round((item.count / max) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="instrument-panel overflow-hidden">
            <div className="panel-heading">
              <p className="text-sm font-semibold text-ink">預約人排行</p>
              <p className="text-[11px] text-ink-soft">前 8 名</p>
            </div>
            {summary.topBookers.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12px] text-ink-soft">
                今年尚無預約紀錄
              </p>
            ) : (
              <ol className="divide-y divide-line/70">
                {summary.topBookers.map((item, index) => (
                  <li
                    key={item.booker}
                    className="flex items-center gap-3 px-4 py-2.5"
                  >
                    <span className="reading w-5 text-[11px] text-ink-soft">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="flex-1 truncate text-[12px] text-ink">
                      {item.booker}
                    </span>
                    <span className="reading text-[12px] text-ink-soft">
                      {item.count} 筆
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
