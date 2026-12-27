import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "wouter";
import {
  BREAK_END,
  BREAK_START,
  DAY_END,
  DAY_START,
  MONTH_LABELS,
  fromMinutes,
  pad2,
  toDateKey,
  toMinutes,
} from "@shared/slots";
import { BookingCalendar } from "@/components/booking/BookingCalendar";
import { BookingDialog } from "@/components/booking/BookingDialog";
import { BrandMark } from "@/components/booking/BrandMark";
import { DayPanel } from "@/components/booking/DayPanel";
import { MonthStats } from "@/components/booking/MonthStats";
import { SearchPanel } from "@/components/booking/SearchPanel";
import { StatusLegend } from "@/components/booking/slot-ui";
import { YearRail } from "@/components/booking/YearRail";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bookingsOfDay,
  countByMonth,
  freeGaps,
  groupByDate,
  lockMap,
  monthRecords,
  type BookingRecord,
} from "@/lib/booking-utils";
import { useBookingPeriod } from "@/hooks/useBookingPeriod";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

interface DialogState {
  mode: "create" | "edit";
  date: string;
  start: string;
  end: string;
  booking?: BookingRecord;
}

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export default function Home() {
  const today = useMemo(todayKey, []);
  const period = useBookingPeriod();
  const YEAR = period.year;
  const todayYear = Number(today.slice(0, 4));
  const initialMonth =
    todayYear === YEAR
      ? Number(today.slice(5, 7))
      : Number(period.openFrom.slice(5, 7)) || 1;

  const [month, setMonth] = useState(initialMonth);
  const [selectedDate, setSelectedDate] = useState(() =>
    toDateKey(YEAR, initialMonth, 1)
  );
  const [view, setView] = useState<"calendar" | "search">("calendar");
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const dayPanelRef = useRef<HTMLDivElement | null>(null);
  const userPickedDate = useRef(false);

  const yearQuery = trpc.bookings.listRange.useQuery({
    start: `${YEAR}-01-01`,
    end: `${YEAR}-12-31`,
  });
  const locksQuery = trpc.locks.list.useQuery();

  const byDate = useMemo(
    () => groupByDate(yearQuery.data ?? []),
    [yearQuery.data]
  );
  const locks = useMemo(() => lockMap(locksQuery.data), [locksQuery.data]);
  const counts = useMemo(() => countByMonth(byDate, YEAR), [byDate]);
  const monthBookings = useMemo(
    () => monthRecords(byDate, YEAR, month),
    [byDate, month]
  );
  const selectedBookings = bookingsOfDay(byDate, selectedDate);
  const selectedLock = locks.get(selectedDate);

  // 手機／平板：選取日期後把當日明細捲進畫面，省去手動滑動。
  useEffect(() => {
    if (!userPickedDate.current) return;
    if (typeof window === "undefined") return;
    if (!window.matchMedia("(max-width: 1279px)").matches) return;
    dayPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selectedDate]);

  const goToMonth = (next: number) => {
    const clamped = Math.min(12, Math.max(1, next));
    setMonth(clamped);
    setSelectedDate(toDateKey(YEAR, clamped, 1));
  };

  /** 新增預約：帶入指定時間；沒有指定時帶入當天第一段空檔。 */
  const openCreate = (date: string, start?: string, end?: string) => {
    const gap = freeGaps(bookingsOfDay(byDate, date))[0];
    // 空檔很長時（例如整個下午），只先帶入兩小時，避免誤訂整個時段。
    const suggestedStart = start ?? gap?.start ?? DAY_START;
    const from = toMinutes(suggestedStart) ?? 8 * 60;
    const suggestedEnd =
      end ??
      (gap && toMinutes(gap.end) !== null
        ? fromMinutes(Math.min(toMinutes(gap.end) as number, from + 120))
        : "10:00");
    setDialog({
      mode: "create",
      date,
      start: suggestedStart,
      end: suggestedEnd,
    });
  };

  const openEdit = (booking: BookingRecord) => {
    setDialog({
      mode: "edit",
      date: booking.bookingDate,
      start: booking.startTime,
      end: booking.endTime,
      booking,
    });
  };

  return (
    <div className="min-h-screen bg-paper grid-texture">
      <header className="sticky top-0 z-20 border-b border-line bg-panel/95 backdrop-blur">
        <div className="container flex flex-wrap items-center gap-3 py-3">
          <BrandMark />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium tracking-[0.24em] text-ink-soft uppercase">
              Headlamp Factory · Meeting Room
            </p>
            <h1 className="truncate text-base font-bold leading-tight text-ink sm:text-lg">
              車燈廠 會議室預約
            </h1>
          </div>

          <div className="flex rounded-md border border-line bg-paper p-0.5">
            <button
              type="button"
              onClick={() => setView("calendar")}
              className={cn(
                "rounded px-3 py-1.5 text-xs font-medium transition-colors",
                view === "calendar"
                  ? "bg-ink text-paper"
                  : "text-ink-soft hover:text-ink"
              )}
            >
              月曆
            </button>
            <button
              type="button"
              onClick={() => setView("search")}
              className={cn(
                "flex items-center gap-1 rounded px-3 py-1.5 text-xs font-medium transition-colors",
                view === "search"
                  ? "bg-ink text-paper"
                  : "text-ink-soft hover:text-ink"
              )}
            >
              <Search className="h-3 w-3" />
              搜尋
            </button>
          </div>

          <Link href="/admin">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Settings2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">後台</span>
            </Button>
          </Link>

          <Button
            className="gap-1.5"
            onClick={() => openCreate(selectedDate)}
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">新增預約</span>
            <span className="sm:hidden">預約</span>
          </Button>
        </div>

        <div className="border-t border-line bg-[#faf8f4]">
          <div className="container flex items-center gap-4 overflow-x-auto py-1.5 text-[11px] text-ink-soft">
            <span className="whitespace-nowrap">
              會議室｜課內會議室（單一間）
            </span>
            <span className="h-3 w-px shrink-0 bg-line" />
            <span className="whitespace-nowrap">
              開放 {DAY_START}–{DAY_END}，午休 {BREAK_START}–{BREAK_END}
            </span>
            <span className="h-3 w-px shrink-0 bg-line" />
            <span className="whitespace-nowrap">預約時間可自行設定</span>
            <span className="h-3 w-px shrink-0 bg-line" />
            <span className="whitespace-nowrap">
              {YEAR} 年度共 {yearQuery.data?.length ?? 0} 筆預約
            </span>
            <span className="h-3 w-px shrink-0 bg-line" />
            <span className="whitespace-nowrap">
              開放預約 {period.openFrom.slice(5)} ～ {period.openTo.slice(5)}
            </span>
            <span className="h-3 w-px shrink-0 bg-line" />
            <span className="whitespace-nowrap">不開放 {locks.size} 天</span>
          </div>
        </div>
      </header>

      <main className="container py-4 sm:py-6">
        {view === "search" ? (
          <SearchPanel onEdit={openEdit} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-[188px_minmax(0,1fr)] xl:grid-cols-[188px_minmax(0,1fr)_340px]">
            <div className="hidden lg:block">
              <YearRail
                year={YEAR}
                month={month}
                counts={counts}
                onSelectMonth={goToMonth}
              />
            </div>

            <div className="min-w-0 space-y-4">
              <section className="instrument-panel overflow-hidden">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-8 w-8"
                      aria-label="上一個月"
                      onClick={() => goToMonth(month - 1)}
                      disabled={month === 1}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <div className="min-w-[150px]">
                      <p className="eyebrow">月曆</p>
                      <h2 className="reading text-xl font-semibold text-ink">
                        {YEAR}
                        <span className="mx-1 text-ink-soft">/</span>
                        {pad2(month)}
                        <span className="ml-2 font-sans text-sm font-medium text-ink-soft">
                          {MONTH_LABELS[month - 1]}
                        </span>
                      </h2>
                    </div>
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-8 w-8"
                      aria-label="下一個月"
                      onClick={() => goToMonth(month + 1)}
                      disabled={month === 12}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>

                    <div className="ml-1 lg:hidden">
                      <Select
                        value={String(month)}
                        onValueChange={value => goToMonth(Number(value))}
                      >
                        <SelectTrigger className="h-8 w-[104px] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MONTH_LABELS.map((label, index) => (
                            <SelectItem key={label} value={String(index + 1)}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <span className="text-[11px] text-ink-soft">
                      本月 {monthBookings.length} 筆
                    </span>
                    <StatusLegend />
                  </div>
                </div>

                <div className="p-3">
                  {yearQuery.isLoading ? (
                    <div className="flex h-[420px] items-center justify-center gap-2 text-sm text-ink-soft">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      正在載入 {YEAR} 年度預約
                    </div>
                  ) : yearQuery.isError ? (
                    <div className="flex h-[420px] flex-col items-center justify-center gap-3 text-center">
                      <p className="text-sm font-medium text-ink">
                        預約資料讀取失敗
                      </p>
                      <p className="max-w-sm text-[12px] text-ink-soft">
                        {yearQuery.error.message}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => yearQuery.refetch()}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        重新載入
                      </Button>
                    </div>
                  ) : (
                    <BookingCalendar
                      year={YEAR}
                      month={month}
                      openFrom={period.openFrom}
                      openTo={period.openTo}
                      bookings={byDate}
                      locks={locks}
                      selectedDate={selectedDate}
                      todayKey={today}
                      onSelectDate={date => {
                        userPickedDate.current = true;
                        setSelectedDate(date);
                      }}
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-[#faf8f4] px-4 py-2 text-[11px] text-ink-soft">
                  <span>
                    點選日期 → 右側看當天時間軸；點空檔會帶入時間，可再自行調整。
                  </span>
                  <span className="reading">15 分鐘為單位 · 最短 15 分鐘</span>
                </div>
              </section>

              <MonthStats year={YEAR} month={month} records={monthBookings} />
            </div>

            <div
              className="scroll-mt-28 lg:col-span-2 xl:col-span-1"
              ref={dayPanelRef}
            >
              <DayPanel
                date={selectedDate}
                bookings={selectedBookings}
                lock={selectedLock ?? null}
                closedByPeriod={
                  selectedDate < period.openFrom || selectedDate > period.openTo
                }
                loading={yearQuery.isFetching}
                onEdit={openEdit}
                onCreate={openCreate}
                onCreateGeneral={() => openCreate(selectedDate)}
              />
            </div>
          </div>
        )}

        <footer className="mt-8 border-t border-line pt-4 text-[11px] leading-relaxed text-ink-soft">
          車燈廠｜會議室預約表（{YEAR} 年度）·
          資料存於課內共用資料庫，重新整理後仍保留最新登記。
          <br />
          排會前請先確認時段；臨時取消請回來更新，讓下一位同仁能使用。
        </footer>
      </main>

      <BookingDialog
        open={dialog !== null}
        onOpenChange={open => {
          if (!open) setDialog(null);
        }}
        mode={dialog?.mode ?? "create"}
        initialDate={dialog?.date ?? selectedDate}
        initialStart={dialog?.start ?? DAY_START}
        initialEnd={dialog?.end ?? "10:00"}
        booking={dialog?.booking ?? null}
        openFrom={period.openFrom}
        openTo={period.openTo}
        onSaved={message => toast.success(message)}
      />
    </div>
  );
}
