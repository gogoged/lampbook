import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Loader2, Lock, Trash2 } from "lucide-react";
import {
  BOOKING_YEARS,
  BREAK_END,
  BREAK_START,
  DAY_END,
  DAY_START,
  MIN_DURATION_MINUTES,
  QUICK_RANGES,
  TIME_STEP_MINUTES,
  durationMinutes,
  formatDateLabel,
  formatDuration,
  isCalendarDate,
  isValidBookingDate,
  validateTimeRange,
} from "@shared/slots";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  findOverlap,
  rangeLabel,
  rangeName,
  type BookingRecord,
} from "@/lib/booking-utils";
import { cn } from "@/lib/utils";

const STEP_SECONDS = TIME_STEP_MINUTES * 60;

interface BookingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  initialDate: string;
  initialStart: string;
  initialEnd: string;
  booking?: BookingRecord | null;
  /** 開放預約期間（含頭尾）。 */
  openFrom?: string;
  openTo?: string;
  onSaved?: (message: string) => void;
}

interface FormState {
  bookingDate: string;
  startTime: string;
  endTime: string;
  subject: string;
  booker: string;
  bookerEmail: string;
  attendees: string;
  notes: string;
}

function buildState(
  date: string,
  start: string,
  end: string,
  booking?: BookingRecord | null
): FormState {
  return {
    bookingDate: booking?.bookingDate ?? date,
    startTime: booking?.startTime ?? start,
    endTime: booking?.endTime ?? end,
    subject: booking?.subject ?? "",
    booker: booking?.booker ?? "",
    bookerEmail: booking?.bookerEmail ?? "",
    attendees: booking?.attendees ? String(booking.attendees) : "",
    notes: booking?.notes ?? "",
  };
}

export function BookingDialog({
  open,
  onOpenChange,
  mode,
  initialDate,
  initialStart,
  initialEnd,
  booking,
  openFrom,
  openTo,
  onSaved,
}: BookingDialogProps) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState<FormState>(() =>
    buildState(initialDate, initialStart, initialEnd, booking)
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(buildState(initialDate, initialStart, initialEnd, booking));
    setError(null);
    setConfirmDelete(false);
  }, [open, initialDate, initialStart, initialEnd, booking]);

  const rangeFrom = openFrom ?? `${BOOKING_YEARS[0]}-01-01`;
  const rangeTo = openTo ?? `${BOOKING_YEARS[BOOKING_YEARS.length - 1]}-12-31`;
  const dateInRange =
    form.bookingDate >= rangeFrom && form.bookingDate <= rangeTo;
  const dateValid = isCalendarDate(form.bookingDate) && dateInRange;
  const locksQuery = trpc.locks.list.useQuery(undefined, { enabled: open });
  const dayQuery = trpc.bookings.byDay.useQuery(
    { date: form.bookingDate },
    { enabled: open && dateValid, staleTime: 5_000 }
  );

  const lock = locksQuery.data?.find(
    item => item.lockDate === form.bookingDate
  );
  // 已鎖定的日期不能再新增；但鎖定前就存在的預約，仍可修改內容。
  const lockedBlocks =
    Boolean(lock) &&
    !(mode === "edit" && booking && booking.bookingDate === form.bookingDate);

  const timeIssue = validateTimeRange(form.startTime, form.endTime);
  const duration = durationMinutes(form.startTime, form.endTime);
  const clash = useMemo(
    () =>
      timeIssue
        ? undefined
        : findOverlap(
            dayQuery.data,
            { start: form.startTime, end: form.endTime },
            booking?.id
          ),
    [dayQuery.data, form.startTime, form.endTime, timeIssue, booking?.id]
  );

  const dayList = (dayQuery.data ?? []).filter(
    record => record.id !== booking?.id
  );

  const canSubmit =
    dateValid &&
    !lockedBlocks &&
    !dayQuery.isLoading &&
    !timeIssue &&
    !clash &&
    form.subject.trim().length > 0 &&
    form.booker.trim().length > 0 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.bookerEmail.trim());

  const invalidateAll = async () => {
    await Promise.all([
      utils.bookings.listRange.invalidate(),
      utils.bookings.byDay.invalidate(),
      utils.bookings.search.invalidate(),
    ]);
  };

  const createMutation = trpc.bookings.create.useMutation({
    onSuccess: async () => {
      await invalidateAll();
      onSaved?.("已送出，等待管理員審核");
      onOpenChange(false);
    },
    onError: err => setError(err.message),
  });

  const updateMutation = trpc.bookings.update.useMutation({
    onSuccess: async () => {
      await invalidateAll();
      onSaved?.("已更新，改時間需重新審核");
      onOpenChange(false);
    },
    onError: err => setError(err.message),
  });

  const removeMutation = trpc.bookings.remove.useMutation({
    onSuccess: async () => {
      await invalidateAll();
      onSaved?.("預約已取消");
      onOpenChange(false);
    },
    onError: err => setError(err.message),
  });

  const pending = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setError(null);
    const payload = {
      bookingDate: form.bookingDate,
      startTime: form.startTime,
      endTime: form.endTime,
      subject: form.subject.trim(),
      booker: form.booker.trim(),
      bookerEmail: form.bookerEmail.trim(),
      attendees: form.attendees ? Number(form.attendees) : null,
      notes: form.notes.trim() ? form.notes.trim() : null,
    };

    if (mode === "edit" && booking) {
      updateMutation.mutate({ id: booking.id, ...payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <p className="eyebrow">{mode === "edit" ? "修改預約" : "新增預約"}</p>
          <DialogTitle className="text-xl">
            {dateValid ? formatDateLabel(form.bookingDate) : "選擇會議日期"}
          </DialogTitle>
          <DialogDescription>
            一台會議室，同一時間只能有一場會議。開始與結束時間可自行設定，
            系統會即時檢查是否與既有預約重疊；送出後需經後台核准。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="booking-date">日期</Label>
              <Input
                id="booking-date"
                type="date"
                min={rangeFrom}
                max={rangeTo}
                value={form.bookingDate}
                onChange={event =>
                  setForm(prev => ({
                    ...prev,
                    bookingDate: event.target.value,
                  }))
                }
                required
              />
              {!dateValid && (
                <p className="text-[11px] text-destructive">
                  {form.bookingDate && !dateInRange
                    ? `這天不在開放預約期間（${rangeFrom} ～ ${rangeTo}）。`
                    : "請選擇有效的日期。"}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="booking-attendees">與會人數（選填）</Label>
              <Input
                id="booking-attendees"
                type="number"
                min={1}
                max={999}
                inputMode="numeric"
                placeholder="例如 8"
                value={form.attendees}
                onChange={event =>
                  setForm(prev => ({ ...prev, attendees: event.target.value }))
                }
              />
            </div>
          </div>

          {lock && (
            <p
              className={cn(
                "flex items-start gap-1.5 rounded-md border px-3 py-2 text-[11px] leading-relaxed",
                lockedBlocks
                  ? "border-destructive/30 bg-destructive/5 text-destructive"
                  : "border-line bg-paper text-ink-soft"
              )}
            >
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {lockedBlocks
                ? `後台已鎖定這一天，不提供新的預約${lock.reason ? `（${lock.reason}）` : ""}。請改選其他日期。`
                : `這天已由後台鎖定${lock.reason ? `（${lock.reason}）` : ""}，僅能修改既有預約內容。`}
            </p>
          )}

          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="booking-start">時間</Label>
              <span className="reading text-[11px] text-ink-soft">
                {timeIssue
                  ? "—"
                  : `${formatDuration(duration)}（${duration} 分鐘）`}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_RANGES.map(range => {
                const active =
                  form.startTime === range.start && form.endTime === range.end;
                const taken = Boolean(
                  findOverlap(
                    dayQuery.data,
                    { start: range.start, end: range.end },
                    booking?.id
                  )
                );
                return (
                  <button
                    key={range.name}
                    type="button"
                    onClick={() =>
                      setForm(prev => ({
                        ...prev,
                        startTime: range.start,
                        endTime: range.end,
                      }))
                    }
                    title={`${range.start}–${range.end}${taken ? "（已有預約）" : ""}`}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                      active
                        ? "border-lamp bg-lamp-soft text-ink"
                        : "border-line bg-panel text-ink-soft hover:border-lamp hover:text-ink",
                      taken && !active && "text-ink-soft/50 line-through"
                    )}
                  >
                    {range.name}
                    <span className="reading ml-1 text-[10px] opacity-70">
                      {range.start}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label
                  htmlFor="booking-start"
                  className="text-[11px] font-normal text-ink-soft"
                >
                  開始
                </Label>
                <Input
                  id="booking-start"
                  type="time"
                  step={STEP_SECONDS}
                  min={DAY_START}
                  max={DAY_END}
                  value={form.startTime}
                  onChange={event =>
                    setForm(prev => ({
                      ...prev,
                      startTime: event.target.value,
                    }))
                  }
                  className="reading text-base"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label
                  htmlFor="booking-end"
                  className="text-[11px] font-normal text-ink-soft"
                >
                  結束
                </Label>
                <Input
                  id="booking-end"
                  type="time"
                  step={STEP_SECONDS}
                  min={DAY_START}
                  max={DAY_END}
                  value={form.endTime}
                  onChange={event =>
                    setForm(prev => ({ ...prev, endTime: event.target.value }))
                  }
                  className="reading text-base"
                  required
                />
              </div>
            </div>

            <p className="text-[10px] leading-relaxed text-ink-soft">
              開放 08:00–20:00，{BREAK_START}–{BREAK_END}{" "}
              午休不排會；以 {TIME_STEP_MINUTES} 分鐘為單位，最短{" "}
              {MIN_DURATION_MINUTES} 分鐘。
            </p>

            {timeIssue && (
              <p className="flex items-start gap-1.5 rounded-md bg-destructive/5 px-2.5 py-2 text-[11px] leading-relaxed text-destructive">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {timeIssue.message}
              </p>
            )}
            {clash && !timeIssue && (
              <p className="flex items-start gap-1.5 rounded-md bg-destructive/5 px-2.5 py-2 text-[11px] leading-relaxed text-destructive">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                這個時間已經有人了：
                {rangeLabel(clash.startTime, clash.endTime)}「{clash.subject}」（
                {clash.booker}）。請調整開始或結束時間。
              </p>
            )}
          </div>

          <div className="rounded-md border border-line bg-paper/60 px-3 py-2">
            <p className="text-[10px] font-medium tracking-[0.14em] text-ink-soft">
              當天已排（{dayList.length}）
            </p>
            {dayQuery.isLoading ? (
              <p className="mt-1 text-[11px] text-ink-soft">讀取中…</p>
            ) : dayList.length === 0 ? (
              <p className="mt-1 text-[11px] text-ink-soft">
                這天還沒有其他預約，整日都空著。
              </p>
            ) : (
              <ul className="mt-1 space-y-0.5">
                {dayList.map(record => (
                  <li
                    key={record.id}
                    className="flex items-baseline justify-between gap-2 text-[11px] text-ink-soft"
                  >
                    <span className="reading shrink-0 text-ink">
                      {rangeLabel(record.startTime, record.endTime)}
                    </span>
                    <span className="truncate">
                      {rangeName(record.startTime, record.endTime)}｜
                      {record.subject}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="booking-subject">會議主題</Label>
            <Input
              id="booking-subject"
              placeholder="例如：車燈組裝線月度品質檢討"
              maxLength={200}
              value={form.subject}
              onChange={event =>
                setForm(prev => ({ ...prev, subject: event.target.value }))
              }
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="booking-booker">預約人</Label>
              <Input
                id="booking-booker"
                placeholder="例如：王建明／生產二組"
                maxLength={60}
                value={form.booker}
                onChange={event =>
                  setForm(prev => ({ ...prev, booker: event.target.value }))
                }
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="booking-booker-email">預約人 email</Label>
              <Input
                id="booking-booker-email"
                type="email"
                placeholder="例如：wang@juoku.com.tw"
                maxLength={320}
                value={form.bookerEmail}
                onChange={event =>
                  setForm(prev => ({ ...prev, bookerEmail: event.target.value }))
                }
                required
              />
              <p className="text-[10px] leading-relaxed text-ink-soft">
                核准結果會寄到這個信箱。
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="booking-notes">備註（選填）</Label>
            <Textarea
              id="booking-notes"
              rows={3}
              placeholder="需要投影機、白板、外部訪客換證…"
              maxLength={2000}
              value={form.notes}
              onChange={event =>
                setForm(prev => ({ ...prev, notes: event.target.value }))
              }
            />
          </div>

          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[12px] leading-relaxed text-destructive">
              {error}
            </p>
          )}

          <DialogFooter className="gap-2 border-t border-line pt-4 sm:justify-between">
            {mode === "edit" && booking ? (
              <Button
                type="button"
                variant="ghost"
                className="gap-1.5 text-destructive hover:bg-destructive/5 hover:text-destructive"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                取消預約
              </Button>
            ) : (
              <span className="hidden max-w-[16rem] text-[11px] leading-relaxed text-ink-soft sm:block">
                送出後先標記「待審核」並推播通知管理員，核准後才寄信給預約人。
              </span>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                關閉
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit || pending}
                className="gap-2"
              >
                {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {mode === "edit" ? "儲存變更" : "確認預約"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>確定取消這筆預約？</AlertDialogTitle>
            <AlertDialogDescription>
              {booking
                ? `「${booking.subject}」／${booking.booker}（${rangeLabel(
                    booking.startTime,
                    booking.endTime
                  )}），取消後這段時間會重新開放給全課登記。`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>保留</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() =>
                booking && removeMutation.mutate({ id: booking.id })
              }
            >
              確定取消
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
