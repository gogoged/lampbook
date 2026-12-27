import { normalizePeriod, type BookingPeriod } from "@shared/slots";
import { getSettings, setSettings } from "./db";

/**
 * 開放預約期間（後台可自行編輯）。
 *
 * 設定存在 settings 表：
 *   bookingYear — 月曆顯示的年度
 *   openFrom / openTo — 實際開放登記的起訖日期（含頭尾）
 *
 * 沒設定時退回整年開放（預設 2028 年），讓新環境開箱就能用。
 */

const SETTING_YEAR = "bookingYear";
const SETTING_FROM = "openFrom";
const SETTING_TO = "openTo";

export async function getBookingPeriod(): Promise<BookingPeriod> {
  const stored = await getSettings([SETTING_YEAR, SETTING_FROM, SETTING_TO]);
  return normalizePeriod({
    year: stored[SETTING_YEAR] ? Number(stored[SETTING_YEAR]) : undefined,
    openFrom: stored[SETTING_FROM],
    openTo: stored[SETTING_TO],
  });
}

export async function saveBookingPeriod(input: {
  year: number;
  openFrom: string;
  openTo: string;
}): Promise<BookingPeriod> {
  const period = normalizePeriod(input);
  await setSettings({
    [SETTING_YEAR]: String(period.year),
    [SETTING_FROM]: period.openFrom,
    [SETTING_TO]: period.openTo,
  });
  return period;
}
