import { getBookingPeriod } from "./period";

/**
 * index.html 內的分享預覽預留字：
 *   {{YEAR}}   — 月曆年度（跟後台「開放預約期間」的年度一致）
 *   {{ORIGIN}} — 目前網址來源，LINE／FB 預覽圖需要絕對網址
 */

const CACHE_MS = 60_000;
let cachedYear: { value: number; at: number } = { value: new Date().getFullYear(), at: 0 };

export function renderMeta(
  html: string,
  values: { year: number; origin: string }
): string {
  return html
    .split("{{YEAR}}")
    .join(String(values.year))
    .split("{{ORIGIN}}")
    .join(values.origin);
}

export function requestOrigin(req: {
  protocol?: string;
  get(name: string): string | undefined;
}): string {
  const host = req.get("x-forwarded-host") ?? req.get("host") ?? "";
  const proto =
    req.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    req.protocol ||
    "https";
  return host ? `${proto}://${host}` : "";
}

export async function displayYear(now = Date.now()): Promise<number> {
  if (now - cachedYear.at < CACHE_MS) return cachedYear.value;
  try {
    const period = await getBookingPeriod();
    cachedYear = { value: period.year, at: now };
  } catch {
    // 資料庫暫時不可用時沿用上一個值，不影響頁面
    cachedYear.at = now;
  }
  return cachedYear.value;
}
