import { useState } from "react";
import {
  Check,
  Download,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  MONTH_LABELS,
  PERIODS,
  durationMinutes,
  formatDateLabel,
  formatDuration,
  monthRange,
  toDateKey,
  type Period,
} from "@shared/slots";
import { BookingDialog } from "@/components/booking/BookingDialog";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { downloadCsv } from "@/lib/admin";
import {
  rangeLabel,
  rangeName,
  type BookingRecord,
} from "@/lib/booking-utils";
import { useBookingPeriod } from "@/hooks/useBookingPeriod";
import { trpc } from "@/lib/trpc";

interface Filters {
  month: string;
  keyword: string;
  period: string;
}

const EMPTY: Filters = { month: "all", keyword: "", period: "all" };

interface DialogState {
  mode: "create" | "edit";
  date: string;
  start: string;
  end: string;
  booking?: BookingRecord;
}

interface AdminBookingsProps {
  token: string;
  onUnauthorized: () => void;
}

export function AdminBookings({ token, onUnauthorized }: AdminBookingsProps) {
  const YEAR = useBookingPeriod().year;
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [rejecting, setRejecting] = useState<BookingRecord | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const utils = trpc.useUtils();

  const pendingQuery = trpc.bookings.listRange.useQuery({
    start: `${YEAR}-01-01`,
    end: `${YEAR}-12-31`,
  });
  const pendingList = (pendingQuery.data ?? [])
    .filter(record => record.status === "pending")
    .sort((a, b) =>
      a.bookingDate === b.bookingDate
        ? a.startTime.localeCompare(b.startTime)
        : a.bookingDate.localeCompare(b.bookingDate)
    );

  const refreshAll = async () => {
    await Promise.all([
      utils.bookings.listRange.invalidate(),
      utils.bookings.search.invalidate(),
      utils.bookings.byDay.invalidate(),
    ]);
  };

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

  const resendMutation = trpc.admin.resendNotification.useMutation({
    onSuccess: res => {
      if (res.notified) {
        toast.success("通知已重新發送");
      } else {
        toast.error(
          `通知沒有發出：${res.notifyError ?? "請檢查後台的通知設定"}`
        );
      }
    },
    onError: error => {
      toast.error(`無法重新發送通知：${error.message}`);
    },
  });

  const approveMutation = trpc.admin.approveBooking.useMutation({
    onSuccess: async result => {
      await refreshAll();
      if (result.notified) {
        toast.success("已核准，通知信已寄給預約人");
      } else {
        toast.warning(
          `已核准，但通知信沒有寄出：${result.notifyError ?? "未設定寄件帳號"}`
        );
      }
    },
    onError: handleError,
  });

  const rejectMutation = trpc.admin.rejectBooking.useMutation({
    onSuccess: async result => {
      await refreshAll();
      if (result.notified) {
        toast.success("已退回，時段重新開放並通知預約人");
      } else {
        toast.warning(
          `已退回，但通知信沒有寄出：${result.notifyError ?? "未設定寄件帳號"}`
        );
      }
      setRejecting(null);
      setRejectReason("");
    },
    onError: handleError,
  });

  const range =
    applied.month === "all"
      ? { from: `${YEAR}-01-01`, to: `${YEAR}-12-31` }
      : (() => {
          const { start, end } = monthRange(YEAR, Number(applied.month));
          return { from: start, to: end };
        })();

  const query = trpc.bookings.search.useQuery({
    keyword: applied.keyword || undefined,
    period:
      applied.period === "all" ? undefined : (applied.period as Period),
    from: range.from,
    to: range.to,
  });

  const results = query.data ?? [];
  const defaultDate =
    applied.month === "all"
      ? toDateKey(YEAR, 1, 1)
      : monthRange(YEAR, Number(applied.month)).start;

  const exportCsv = () => {
    const rows: Array<Array<string | number | null>> = [
      [
        "日期",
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
    for (const record of results) {
      rows.push([
        record.bookingDate,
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
    const label = applied.month === "all" ? "全年" : `${applied.month}月`;
    downloadCsv(`車燈廠_會議室預約_${YEAR}_${label}.csv`, rows);
  };

  return (
    <div className="space-y-4">
      <form
        className="instrument-panel"
        onSubmit={event => {
          event.preventDefault();
          setApplied({ ...draft });
        }}
      >
        <div className="panel-heading">
          <div>
            <p className="eyebrow">預約管理</p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              查詢、修改或取消任何一筆預約
            </h2>
          </div>
          <Button
            type="button"
            className="gap-1.5"
            onClick={() =>
              setDialog({
                mode: "create",
                date: defaultDate,
                start: "08:00",
                end: "10:00",
              })
            }
          >
            <Plus className="h-4 w-4" />
            代客新增預約
          </Button>
        </div>

        <div className="grid gap-3 px-4 py-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5">
            <Label>月份</Label>
            <Select
              value={draft.month}
              onValueChange={value =>
                setDraft(prev => ({ ...prev, month: value }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全年</SelectItem>
                {MONTH_LABELS.map((label, index) => (
                  <SelectItem key={label} value={String(index + 1)}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 xl:col-span-2">
            <Label htmlFor="admin-keyword">會議主題或備註關鍵字</Label>
            <Input
              id="admin-keyword"
              placeholder="例如：品質檢討、試作"
              value={draft.keyword}
              maxLength={200}
              onChange={event =>
                setDraft(prev => ({ ...prev, keyword: event.target.value }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label>區段</Label>
            <Select
              value={draft.period}
              onValueChange={value =>
                setDraft(prev => ({ ...prev, period: value }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部區段</SelectItem>
                {PERIODS.map(period => (
                  <SelectItem key={period} value={period}>
                    {period}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end gap-2 xl:col-span-4 xl:justify-end">
            <Button
              type="button"
              variant="outline"
              className="gap-1.5"
              onClick={() => {
                setDraft(EMPTY);
                setApplied(EMPTY);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              清除條件
            </Button>
            <Button type="submit" className="gap-1.5">
              <Search className="h-3.5 w-3.5" />
              套用篩選
            </Button>
          </div>
        </div>
      </form>

      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">待審核</p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              核准後才會寄通知信給預約人
            </h2>
          </div>
          <span className="reading rounded-full bg-lamp-soft px-2 py-0.5 text-[11px] text-ink">
            {pendingList.length} 筆待處理
          </span>
        </div>

        {pendingList.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12px] text-ink-soft">
            目前沒有待審核的預約。
          </p>
        ) : (
          <ul className="divide-y divide-line/70">
            {pendingList.map(record => (
              <li
                key={record.id}
                className="flex flex-wrap items-start gap-3 px-4 py-3"
              >
                <div className="w-[150px] shrink-0">
                  <p className="text-[12px] font-medium text-ink">
                    {formatDateLabel(record.bookingDate)}
                  </p>
                  <p className="reading text-[11px] text-ink-soft">
                    {rangeLabel(record.startTime, record.endTime)}
                  </p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-ink">
                    {record.subject}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-soft">
                    {record.booker}
                    {record.bookerEmail ? `（${record.bookerEmail}）` : "（未填 email）"}
                    {record.attendees ? ` · ${record.attendees} 人` : ""}
                  </p>
                  {record.notes ? (
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-soft/90">
                      {record.notes}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    className="gap-1"
                    disabled={approveMutation.isPending}
                    onClick={() =>
                      approveMutation.mutate({ adminToken: token, id: record.id })
                    }
                  >
                    <Check className="h-3.5 w-3.5" />
                    核准
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1 text-destructive hover:bg-destructive/5 hover:text-destructive"
                    onClick={() => {
                      setRejecting(record);
                      setRejectReason("");
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                    退回
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <p className="text-sm font-semibold text-ink">預約清單</p>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-ink-soft">
              {query.isLoading ? "查詢中…" : `${results.length} 筆`}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={exportCsv}
              disabled={results.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              匯出 CSV
            </Button>
          </div>
        </div>

        {query.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-ink-soft">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在查詢
          </div>
        ) : results.length === 0 ? (
          <div className="px-4 py-16 text-center">
            <p className="text-sm font-medium text-ink">沒有符合條件的預約</p>
            <p className="mt-1 text-[12px] text-ink-soft">
              換個月份或關鍵字試試。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-[#faf8f4] text-[11px] text-ink-soft">
                  <th className="px-4 py-2 font-medium">日期</th>
                  <th className="px-3 py-2 font-medium">時間</th>
                  <th className="px-3 py-2 font-medium">區段</th>
                  <th className="px-3 py-2 font-medium">會議主題</th>
                  <th className="px-3 py-2 font-medium">預約人</th>
                  <th className="px-3 py-2 font-medium">人數</th>
                  <th className="px-3 py-2 font-medium">備註</th>
                  <th className="px-4 py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {results.map(record => (
                  <tr
                    key={record.id}
                    className="border-b border-line/70 last:border-0 hover:bg-lamp-soft/40"
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 text-[12px] text-ink">
                      {formatDateLabel(record.bookingDate)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-ink">
                      <span className="reading">
                        {rangeLabel(record.startTime, record.endTime)}
                      </span>
                      <span className="ml-1 text-[10px] text-ink-soft">
                        {formatDuration(
                          durationMinutes(record.startTime, record.endTime)
                        )}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-ink-soft">
                      {rangeName(record.startTime, record.endTime)}
                    </td>
                    <td className="px-3 py-2.5 text-[13px] font-medium text-ink">
                      {record.status === "pending" && (
                        <span className="mr-1.5 inline-flex rounded-sm border border-dashed border-ink/40 bg-lamp/40 px-1 py-px align-middle text-[9px] text-ink">
                          待審核
                        </span>
                      )}
                      {record.subject}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-ink-soft">
                      {record.booker}
                    </td>
                    <td className="reading px-3 py-2.5 text-[12px] text-ink-soft">
                      {record.attendees ?? "—"}
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-2.5 text-[12px] text-ink-soft">
                      {record.notes ?? "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setDialog({
                            mode: "edit",
                            date: record.bookingDate,
                            start: record.startTime,
                            end: record.endTime,
                            booking: record,
                          })
                        }
                      >
                        修改
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-ink-soft"
                        disabled={resendMutation.isPending}
                        onClick={() =>
                          resendMutation.mutate({ adminToken: token, id: record.id })
                        }
                      >
                        重寄通知
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AlertDialog
        open={rejecting !== null}
        onOpenChange={open => {
          if (!open) setRejecting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>退回這筆預約？</AlertDialogTitle>
            <AlertDialogDescription>
              {rejecting
                ? `「${rejecting.subject}」／${rejecting.booker}（${rangeLabel(
                    rejecting.startTime,
                    rejecting.endTime
                  )}）會被刪除，時段重新開放，並寄信告知預約人未核准。`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="reject-reason">退回原因（選填，會寫在通知信裡）</Label>
            <Input
              id="reject-reason"
              placeholder="例如：該時段已有設備保養"
              maxLength={300}
              value={rejectReason}
              onChange={event => setRejectReason(event.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>先不退回</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={rejectMutation.isPending}
              onClick={() =>
                rejecting &&
                rejectMutation.mutate({
                  adminToken: token,
                  id: rejecting.id,
                  reason: rejectReason.trim() || undefined,
                })
              }
            >
              確定退回
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BookingDialog
        open={dialog !== null}
        onOpenChange={open => {
          if (!open) setDialog(null);
        }}
        mode={dialog?.mode ?? "create"}
        initialDate={dialog?.date ?? defaultDate}
        initialStart={dialog?.start ?? "08:00"}
        initialEnd={dialog?.end ?? "10:00"}
        booking={dialog?.booking ?? null}
        onSaved={message => toast.success(message)}
      />
    </div>
  );
}
