import { useEffect, useMemo, useState } from "react";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Save,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import {
  MAX_BOOKING_YEAR,
  MIN_BOOKING_YEAR,
  MONTH_LABELS,
  WEEKDAY_LABELS,
  daysInMonth,
  firstWeekday,
  formatDateLabel,
  isWeekend,
  monthRange,
  pad2,
  toDateKey,
} from "@shared/slots";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useBookingPeriod } from "@/hooks/useBookingPeriod";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

interface AdminLocksProps {
  token: string;
  onUnauthorized: () => void;
}

export function AdminLocks({ token, onUnauthorized }: AdminLocksProps) {
  const period = useBookingPeriod();
  const YEAR = period.year;

  const [month, setMonth] = useState(() =>
    Number(period.openFrom.slice(5, 7)) || 1
  );
  const [yearInput, setYearInput] = useState(String(period.year));
  const [fromInput, setFromInput] = useState(period.openFrom);
  const [toInput, setToInput] = useState(period.openTo);
  const [reason, setReason] = useState("");

  useEffect(() => {
    setYearInput(String(period.year));
    setFromInput(period.openFrom);
    setToInput(period.openTo);
  }, [period.year, period.openFrom, period.openTo]);

  const utils = trpc.useUtils();
  const locksQuery = trpc.locks.list.useQuery();
  const bookingsQuery = trpc.bookings.listRange.useQuery({
    start: `${YEAR}-01-01`,
    end: `${YEAR}-12-31`,
  });

  const locks = locksQuery.data ?? [];
  const lockDates = useMemo(
    () => new Map(locks.map(lock => [lock.lockDate, lock])),
    [locks]
  );
  const bookingsPerDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const record of bookingsQuery.data ?? []) {
      map.set(record.bookingDate, (map.get(record.bookingDate) ?? 0) + 1);
    }
    return map;
  }, [bookingsQuery.data]);

  const cells = useMemo(() => {
    const lead = firstWeekday(YEAR, month);
    const total = daysInMonth(YEAR, month);
    const list: Array<string | null> = Array.from({ length: lead }, () => null);
    for (let day = 1; day <= total; day++)
      list.push(toDateKey(YEAR, month, day));
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [YEAR, month]);

  const handleError = (error: {
    message: string;
    data?: { code?: string } | null;
  }) => {
    if (error.data?.code === "UNAUTHORIZED") {
      toast.error("管理驗證已失效，請重新登入後台");
      onUnauthorized();
      return;
    }
    toast.error(error.message);
  };

  const savePeriodMutation = trpc.admin.saveBookingPeriod.useMutation({
    onSuccess: async result => {
      await Promise.all([
        utils.period.get.invalidate(),
        utils.bookings.listRange.invalidate(),
      ]);
      toast.success(
        `已更新：${result.year} 年開放 ${result.openFrom} ～ ${result.openTo}，前台立即生效`
      );
      setMonth(Number(result.openFrom.slice(5, 7)) || 1);
    },
    onError: handleError,
  });

  const lockMutation = trpc.admin.lockDates.useMutation({
    onSuccess: async result => {
      await Promise.all([
        utils.locks.list.invalidate(),
        utils.bookings.listRange.invalidate(),
      ]);
      toast.success(
        `已鎖定 ${result.lockedCount} 天，前台將不再接受這些日期的預約`
      );
    },
    onError: handleError,
  });

  const removeMutation = trpc.admin.removeLocks.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.locks.list.invalidate(),
        utils.bookings.listRange.invalidate(),
      ]);
      toast.success("已解除鎖定，這天重新開放預約");
    },
    onError: handleError,
  });

  /** 點日期＝立刻切換開放／不開放，不需要再按儲存。 */
  const toggleDate = (date: string) => {
    const lock = lockDates.get(date);
    if (lock) {
      removeMutation.mutate({ adminToken: token, ids: [lock.id] });
      return;
    }
    lockMutation.mutate({
      adminToken: token,
      dates: [date],
      reason: reason.trim() || undefined,
    });
  };

  const applyPreset = (preset: "full" | "h1" | "h2" | "rest") => {
    const year = Number(yearInput) || YEAR;
    if (preset === "full") {
      setFromInput(`${year}-01-01`);
      setToInput(`${year}-12-31`);
    } else if (preset === "h1") {
      setFromInput(`${year}-01-01`);
      setToInput(`${year}-06-30`);
    } else if (preset === "h2") {
      setFromInput(`${year}-07-01`);
      setToInput(`${year}-12-31`);
    } else {
      const today = new Date();
      const key = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
      const start = key > `${year}-01-01` && key < `${year}-12-31` ? key : `${year}-01-01`;
      setFromInput(start);
      setToInput(`${year}-12-31`);
    }
  };

  const periodDirty =
    yearInput !== String(period.year) ||
    fromInput !== period.openFrom ||
    toInput !== period.openTo;
  const yearValue = Number(yearInput);
  const yearInvalid =
    !Number.isInteger(yearValue) ||
    yearValue < MIN_BOOKING_YEAR ||
    yearValue > MAX_BOOKING_YEAR;
  const rangeInvalid = !yearInvalid && fromInput > toInput;

  const monthLockList = locks.filter(lock =>
    lock.lockDate.startsWith(`${YEAR}-${pad2(month)}-`)
  );
  const range = monthRange(YEAR, month);
  const monthBookingCount = (bookingsQuery.data ?? []).filter(
    record =>
      record.bookingDate >= range.start && record.bookingDate <= range.end
  ).length;

  return (
    <div className="space-y-4">
      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">開放預約期間</p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              設定前台月曆的年度與可登記的起訖日期，儲存後立即生效
            </h2>
          </div>
          <span className="rounded-full bg-lamp-soft px-2 py-0.5 text-[11px] font-medium text-ink">
            目前 {period.year} 年｜{period.openFrom.slice(5)} ～{" "}
            {period.openTo.slice(5)}
          </span>
        </div>

        <div className="grid gap-3 px-4 py-4 sm:grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-1.5">
            <Label htmlFor="period-year">預約年度</Label>
            <Input
              id="period-year"
              inputMode="numeric"
              value={yearInput}
              onChange={event => setYearInput(event.target.value.trim())}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="period-from">開放起日</Label>
            <Input
              id="period-from"
              type="date"
              value={fromInput}
              onChange={event => setFromInput(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="period-to">開放迄日</Label>
            <Input
              id="period-to"
              type="date"
              value={toInput}
              onChange={event => setToInput(event.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-[#faf8f4] px-4 py-3">
          <span className="text-[11px] text-ink-soft">快速設定</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => applyPreset("full")}
          >
            整年
          </Button>
          <Button size="sm" variant="outline" onClick={() => applyPreset("h1")}>
            上半年
          </Button>
          <Button size="sm" variant="outline" onClick={() => applyPreset("h2")}>
            下半年
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => applyPreset("rest")}
          >
            今天起到年底
          </Button>
          <Button
            className="ml-auto gap-1.5"
            disabled={
              !periodDirty || yearInvalid || rangeInvalid || savePeriodMutation.isPending
            }
            onClick={() =>
              savePeriodMutation.mutate({
                adminToken: token,
                year: yearValue,
                openFrom: fromInput,
                openTo: toInput,
              })
            }
          >
            {savePeriodMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            儲存開放期間
          </Button>
        </div>
        {(yearInvalid || rangeInvalid) && (
          <p className="border-t border-line px-4 py-2 text-[11px] text-destructive">
            {yearInvalid
              ? `年度需介於 ${MIN_BOOKING_YEAR}～${MAX_BOOKING_YEAR}`
              : "開放起日不可晚於迄日"}
          </p>
        )}
        <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-ink-soft">
          期間外的日期，前台會顯示「未開放」且不能登記；期間內若還要排除特定日子（盤點、保養、連假），
          在下面月曆點一下該日期即可立刻鎖定，再點一下即恢復開放。
        </p>
      </section>

      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">單日開關</p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              點日期即時切換開放／不開放（盤點、保養、教育訓練、連假）
            </h2>
          </div>
          <p className="flex items-center gap-1 text-[11px] text-ink-soft">
            <CalendarRange className="h-3.5 w-3.5" />
            目前共鎖定 {locks.length} 天
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-[#faf8f4] px-4 py-2">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label="上一個月"
              disabled={month === 1}
              onClick={() => setMonth(month - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="reading text-sm font-semibold text-ink">
              {YEAR} / {pad2(month)}
              <span className="ml-2 font-sans text-xs font-normal text-ink-soft">
                {MONTH_LABELS[month - 1]}
              </span>
            </span>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              aria-label="下一個月"
              disabled={month === 12}
              onClick={() => setMonth(month + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-[11px] text-ink-soft">
            本月預約 {monthBookingCount} 筆｜已鎖定 {monthLockList.length} 天
          </p>
        </div>

        <div className="p-3">
          <div className="overflow-hidden rounded-lg border border-line bg-line">
            <div className="grid grid-cols-7 gap-px">
              {WEEKDAY_LABELS.map((label, index) => (
                <div
                  key={label}
                  className={cn(
                    "bg-paper px-1 py-1.5 text-center text-[10px] font-medium text-ink-soft",
                    index === 0 && "text-destructive/70"
                  )}
                >
                  {label}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-px">
              {cells.map((date, index) => {
                if (!date) {
                  return (
                    <div key={`empty-${index}`} className="h-14 bg-[#f7f5f0]" />
                  );
                }
                const lock = lockDates.get(date);
                const count = bookingsPerDate.get(date) ?? 0;
                const day = Number(date.slice(8, 10));
                const outside =
                  date < period.openFrom || date > period.openTo;
                const busy =
                  lockMutation.isPending || removeMutation.isPending;

                return (
                  <button
                    key={date}
                    type="button"
                    disabled={busy}
                    onClick={() => toggleDate(date)}
                    title={
                      lock
                        ? `已鎖定：${lock.reason ?? "未填原因"}（點一下解除）`
                        : outside
                          ? `${date}：不在開放預約期間`
                          : `${date}，點一下鎖定`
                    }
                    className={cn(
                      "relative flex h-14 flex-col items-center justify-center gap-0.5 bg-panel text-center transition-colors",
                      isWeekend(date) && "bg-[#faf8f4]",
                      lock && "bg-ink text-paper",
                      !lock && outside && "opacity-45",
                      !lock && "hover:bg-lamp-soft/60"
                    )}
                  >
                    <span className="reading text-sm font-medium">{day}</span>
                    {lock ? (
                      <Lock className="h-3 w-3" />
                    ) : count > 0 ? (
                      <span className="reading text-[9px] text-ink-soft">
                        {count} 筆
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="border-t border-line bg-[#faf8f4] px-4 py-3">
          <div className="space-y-1.5">
            <Label htmlFor="lock-reason">鎖定原因（選填，之後鎖定會帶入）</Label>
            <Input
              id="lock-reason"
              placeholder="例如：月底盤點、設備保養、公司教育訓練"
              maxLength={120}
              value={reason}
              onChange={event => setReason(event.target.value)}
            />
          </div>
        </div>
      </section>

      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <p className="text-sm font-semibold text-ink">
            {MONTH_LABELS[month - 1]}的鎖定清單
          </p>
          <p className="text-[11px] text-ink-soft">
            鎖定後當天既有的預約仍會保留
          </p>
        </div>

        {locksQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-ink-soft">
            <Loader2 className="h-4 w-4 animate-spin" />
            載入中
          </div>
        ) : monthLockList.length === 0 ? (
          <p className="px-4 py-12 text-center text-[12px] text-ink-soft">
            本月沒有鎖定的日期。點選上方月曆中的日期即可立即鎖定。
          </p>
        ) : (
          <ul className="divide-y divide-line/70">
            {monthLockList.map(lock => {
              const count = bookingsPerDate.get(lock.lockDate) ?? 0;
              return (
                <li
                  key={lock.id}
                  className="flex flex-wrap items-center gap-3 px-4 py-2.5"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded bg-ink">
                    <Lock className="h-3 w-3 text-paper" />
                  </span>
                  <span className="text-[13px] font-medium text-ink">
                    {formatDateLabel(lock.lockDate)}
                  </span>
                  <span className="flex-1 truncate text-[12px] text-ink-soft">
                    {lock.reason ?? "未填原因"}
                  </span>
                  {count > 0 && (
                    <span className="rounded-sm bg-lamp-soft px-1.5 py-0.5 text-[10px] text-ink">
                      當日有 {count} 筆預約（保留）
                    </span>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1 text-ink-soft"
                    disabled={removeMutation.isPending}
                    onClick={() =>
                      removeMutation.mutate({
                        adminToken: token,
                        ids: [lock.id],
                      })
                    }
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    解除
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
