import { useState } from "react";
import { Loader2, RotateCcw, Search } from "lucide-react";
import {
  PERIODS,
  formatDateLabel,
  formatDuration,
  durationMinutes,
  isCalendarDate,
  type Period,
} from "@shared/slots";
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
import { useBookingPeriod } from "@/hooks/useBookingPeriod";
import { trpc } from "@/lib/trpc";
import { rangeLabel, rangeName, type BookingRecord } from "@/lib/booking-utils";

interface Filters {
  keyword: string;
  booker: string;
  from: string;
  to: string;
  period: string;
}

const EMPTY: Filters = {
  keyword: "",
  booker: "",
  from: "",
  to: "",
  period: "all",
};

export function SearchPanel({
  onEdit,
}: {
  onEdit: (booking: BookingRecord) => void;
}) {
  const period = useBookingPeriod();
  const rangeMin = `${period.year}-01-01`;
  const rangeMax = `${period.year}-12-31`;
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [error, setError] = useState<string | null>(null);

  const query = trpc.bookings.search.useQuery({
    keyword: applied.keyword || undefined,
    booker: applied.booker || undefined,
    from: isCalendarDate(applied.from) ? applied.from : undefined,
    to: isCalendarDate(applied.to) ? applied.to : undefined,
    period:
      applied.period === "all" ? undefined : (applied.period as Period),
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (draft.from && !isCalendarDate(draft.from)) {
      setError("起始日期需為 2028 年內的日期");
      return;
    }
    if (draft.to && !isCalendarDate(draft.to)) {
      setError("結束日期需為 2028 年內的日期");
      return;
    }
    if (draft.from && draft.to && draft.from > draft.to) {
      setError("起始日期不可晚於結束日期");
      return;
    }
    setError(null);
    setApplied({ ...draft });
  };

  const reset = () => {
    setDraft(EMPTY);
    setApplied(EMPTY);
    setError(null);
  };

  const results = query.data ?? [];

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="instrument-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">搜尋與篩選</p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              找出某場會議排在哪一天
            </h2>
          </div>
          <span className="text-[11px] text-ink-soft">最多顯示 300 筆</span>
        </div>

        <div className="grid gap-3 px-4 py-4 md:grid-cols-2 xl:grid-cols-5">
          <div className="space-y-1.5 xl:col-span-2">
            <Label htmlFor="search-keyword">會議主題關鍵字</Label>
            <Input
              id="search-keyword"
              placeholder="例如：品質檢討、試作、安全"
              value={draft.keyword}
              maxLength={200}
              onChange={event =>
                setDraft(prev => ({ ...prev, keyword: event.target.value }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="search-booker">預約人</Label>
            <Input
              id="search-booker"
              placeholder="例如：王建明"
              value={draft.booker}
              maxLength={60}
              onChange={event =>
                setDraft(prev => ({ ...prev, booker: event.target.value }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="search-from">起始日期</Label>
            <Input
              id="search-from"
              type="date"
              min={rangeMin}
              max={rangeMax}
              value={draft.from}
              onChange={event =>
                setDraft(prev => ({ ...prev, from: event.target.value }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="search-to">結束日期</Label>
            <Input
              id="search-to"
              type="date"
              min={rangeMin}
              max={rangeMax}
              value={draft.to}
              onChange={event =>
                setDraft(prev => ({ ...prev, to: event.target.value }))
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
                <SelectValue placeholder="全部區段" />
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
              onClick={reset}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              清除條件
            </Button>
            <Button type="submit" className="gap-1.5">
              <Search className="h-3.5 w-3.5" />
              搜尋
            </Button>
          </div>
        </div>
        {error && (
          <p className="border-t border-destructive/20 bg-destructive/5 px-4 py-2 text-[11px] text-destructive">
            {error}
          </p>
        )}
      </form>

      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <p className="text-sm font-semibold text-ink">搜尋結果</p>
          <p className="text-[11px] text-ink-soft">
            {query.isLoading ? "查詢中…" : `${results.length} 筆符合條件`}
          </p>
        </div>

        {query.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-ink-soft">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在查詢預約紀錄
          </div>
        ) : results.length === 0 ? (
          <div className="px-4 py-16 text-center">
            <p className="text-sm font-medium text-ink">沒有符合條件的預約</p>
            <p className="mt-1 text-[12px] text-ink-soft">
              試著放寬關鍵字或日期區間。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-[#faf8f4] text-[11px] text-ink-soft">
                  <th className="px-4 py-2 font-medium">日期</th>
                  <th className="px-3 py-2 font-medium">時間</th>
                  <th className="px-3 py-2 font-medium">區段</th>
                  <th className="px-3 py-2 font-medium">會議主題</th>
                  <th className="px-3 py-2 font-medium">預約人</th>
                  <th className="px-3 py-2 font-medium">人數</th>
                  <th className="px-3 py-2 font-medium">備註</th>
                  <th className="px-3 py-2 font-medium" />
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
                    <td className="px-3 py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onEdit(record)}
                      >
                        修改
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
