import { DEFAULT_PERIOD, type BookingPeriod } from "@shared/slots";
import { trpc } from "@/lib/trpc";

/**
 * 讀取後台設定的開放預約期間（年度＋起訖日）。
 * 載入中或讀取失敗時先用預設整年，畫面不會空白。
 */
export function useBookingPeriod(): BookingPeriod & { isLoading: boolean } {
  const query = trpc.period.get.useQuery(undefined, {
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
  return {
    ...(query.data ?? DEFAULT_PERIOD),
    isLoading: query.isLoading,
  };
}
