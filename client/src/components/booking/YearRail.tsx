import { MONTH_LABELS, TIME_STEP_MINUTES, daysInMonth } from "@shared/slots";
import { cn } from "@/lib/utils";

/** 每天可排的 15 分鐘格數（08:00–20:00 扣掉午休 = 600 分鐘）。 */
const DAILY_SLOTS = 600 / TIME_STEP_MINUTES;

interface YearRailProps {
  year: number;
  month: number;
  counts: number[];
  onSelectMonth: (month: number) => void;
}

export function YearRail({
  year,
  month,
  counts,
  onSelectMonth,
}: YearRailProps) {
  const yearTotal = counts.reduce((sum, value) => sum + value, 0);
  const busiestIndex = counts.reduce(
    (best, value, index) => (value > counts[best] ? index : best),
    0
  );

  return (
    <aside className="instrument-panel overflow-hidden">
      <div className="border-b border-line bg-ink px-4 py-4 text-paper">
        <p className="text-[10px] tracking-[0.22em] text-paper/60 uppercase">
          預約年度
        </p>
        <p className="reading mt-1 text-4xl font-semibold leading-none">
          {year}
        </p>
        <p className="mt-2 text-[11px] text-paper/70">
          全年 {yearTotal} 筆預約
          {yearTotal > 0
            ? `｜最忙 ${MONTH_LABELS[busiestIndex]}`
            : "｜尚未登記"}
        </p>
      </div>

      <nav aria-label="月份選擇" className="divide-y divide-line/70">
        {MONTH_LABELS.map((label, index) => {
          const monthNumber = index + 1;
          const count = counts[index];
          const capacity = daysInMonth(year, monthNumber) * DAILY_SLOTS;
          const ratio = capacity > 0 ? count / capacity : 0;
          const active = monthNumber === month;

          return (
            <button
              key={label}
              type="button"
              onClick={() => onSelectMonth(monthNumber)}
              aria-current={active ? "true" : undefined}
              className={cn(
                "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors",
                active ? "bg-lamp-soft" : "hover:bg-paper"
              )}
            >
              <span
                className={cn(
                  "reading w-6 text-sm",
                  active ? "font-semibold text-ink" : "text-ink-soft"
                )}
              >
                {String(monthNumber).padStart(2, "0")}
              </span>
              <span className="flex-1">
                <span
                  className={cn(
                    "block text-xs",
                    active ? "font-semibold text-ink" : "text-ink-soft"
                  )}
                >
                  {label}
                </span>
                <span className="mt-1 block h-0.5 w-full rounded-full bg-line">
                  <span
                    className={cn(
                      "block h-full rounded-full",
                      active ? "bg-lamp" : "bg-ink/40"
                    )}
                    style={{
                      width: `${Math.min(100, Math.round(ratio * 100))}%`,
                    }}
                  />
                </span>
              </span>
              <span className="reading text-[11px] text-ink-soft">{count}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
