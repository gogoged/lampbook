import nodemailer, { type Transporter } from "nodemailer";
import {
  DEFAULT_YEAR,
  durationMinutes,
  formatDateLabel,
  formatDuration,
  formatTimeRange,
} from "@shared/slots";
import { getSettings, setSettings } from "./db";
import { getBookingPeriod } from "./period";

/**
 * 預約通知信（含審核流程）。
 *
 * 流程：
 *   1. 有人登記 → 推播通知管理員（server/push.ts），不走 Email
 *   2. 後台按核准 → 寄「已核准」給預約人（bookerEmail）
 *      後台按退回 → 刪除預約並寄「未核准」給預約人
 *   3. 改時間／日期 → 回到待審核並重新推播管理員
 *      取消預約 → 只通知預約人（Email）
 *
 * 寄信一律非同步、永不拋錯，失敗只記錄在 lastResult 供後台顯示。
 *
 * 寄件帳號走環境變數（憑證不進資料庫、不顯示在網頁）：
 *   SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS / NOTIFY_FROM
 *   SMTP_ALLOW_SELF_SIGNED
 * 未設定 SMTP_HOST 時，若 SMTP_USER 是 Gmail／Outlook 會自動帶入常見主機。
 */

const SETTING_EMAILS = "notifyEmails";
const SETTING_ENABLED = "notifyEnabled";
const SETTING_SMTP_HOST = "smtpHost";
const SETTING_SMTP_PORT = "smtpPort";
const SETTING_SMTP_SECURE = "smtpSecure";
const SETTING_SMTP_USER = "smtpUser";
const SETTING_SMTP_PASS = "smtpPass";
const SETTING_NOTIFY_FROM = "notifyFrom";

export type MailEvent =
  | "pending"
  | "changed"
  | "cancelled"
  | "approved"
  | "rejected"
  | "test";

export type NotifyBooking = {
  bookingDate: string;
  startTime: string;
  endTime: string;
  subject: string;
  booker: string;
  bookerEmail?: string | null;
  attendees?: number | null;
  notes?: string | null;
};

export type NotifyResult = {
  ok: boolean;
  at: string;
  event: MailEvent;
  recipients: string[];
  subject: string;
  error?: string;
};

let lastResult: NotifyResult | null = null;

/** 逗號、分號、空白或換行分隔的信箱清單，去重並過濾明顯錯誤的格式。 */
export function parseEmails(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const token of raw.split(/[,;\s]+/)) {
    const value = token.trim();
    if (!value) continue;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) continue;
    seen.add(value.toLowerCase());
  }
  return Array.from(seen);
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

const PROVIDER_HOSTS: Array<[RegExp, string]> = [
  [/@gmail\.com$/i, "smtp.gmail.com"],
  [/@(outlook|hotmail|live|msn)\.(com|tw)$/i, "smtp.office365.com"],
  [/@yahoo\.(com|com\.tw)$/i, "smtp.mail.yahoo.com"],
];

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  source: "settings" | "env" | "mixed";
};

/** 寄件設定優先讀資料庫（後台可自行修改），沒有才退回環境變數。 */
async function resolveSmtpConfig(): Promise<SmtpConfig | null> {
  const stored = await getSettings([
    SETTING_SMTP_HOST,
    SETTING_SMTP_PORT,
    SETTING_SMTP_SECURE,
    SETTING_SMTP_USER,
    SETTING_SMTP_PASS,
    SETTING_NOTIFY_FROM,
  ]);
  const pick = (key: string, envValue: string | undefined) =>
    stored[key]?.trim() || envValue?.trim() || "";

  const user = pick(SETTING_SMTP_USER, process.env.SMTP_USER) || undefined;
  const explicitHost = pick(SETTING_SMTP_HOST, process.env.SMTP_HOST) || undefined;
  const derivedHost =
    !explicitHost && user
      ? PROVIDER_HOSTS.find(([pattern]) => pattern.test(user))?.[1]
      : undefined;
  const host = explicitHost || derivedHost;
  if (!host) return null;

  const port = Number(pick(SETTING_SMTP_PORT, process.env.SMTP_PORT) || 587);
  const secureFlag = pick(SETTING_SMTP_SECURE, process.env.SMTP_SECURE).toLowerCase();
  const secure = secureFlag === "true" || port === 465;
  // Google 顯示的應用程式密碼常含空格（abcd efgh ijkl mnop），登入時需去掉。
  const pass =
    pick(SETTING_SMTP_PASS, process.env.SMTP_PASS).replace(/\s+/g, "") || undefined;
  const from = pick(SETTING_NOTIFY_FROM, process.env.NOTIFY_FROM) || user || "";

  const dbKeys = [
    SETTING_SMTP_HOST,
    SETTING_SMTP_PORT,
    SETTING_SMTP_USER,
    SETTING_SMTP_PASS,
  ].filter(key => stored[key]?.trim());
  const source: SmtpConfig["source"] =
    dbKeys.length === 0 ? "env" : dbKeys.length >= 3 ? "settings" : "mixed";

  return { host, port, secure, user, pass, from, source };
}

/**
 * 備援寄送：HTTPS 郵件 API（不需要 SMTP 連線，雲端主機最穩）。
 * 有 RESEND_API_KEY 用 Resend，有 BREVO_API_KEY 用 Brevo，兩者都設以 Resend 優先。
 */
type ApiProvider = "resend" | "brevo";

function apiProvider(): { provider: ApiProvider; key: string } | null {
  const resend = process.env.RESEND_API_KEY?.trim();
  if (resend) return { provider: "resend", key: resend };
  const brevo = process.env.BREVO_API_KEY?.trim();
  if (brevo) return { provider: "brevo", key: brevo };
  return null;
}

function apiSender(): string | null {
  const explicit = process.env.NOTIFY_FROM?.trim();
  if (explicit) return explicit;
  const provider = apiProvider();
  if (provider?.provider === "resend") return "onboarding@resend.dev";
  const email = process.env.NOTIFY_FROM_EMAIL?.trim();
  if (provider?.provider === "brevo") return email || null;
  return null;
}

async function sendViaApi(
  provider: ApiProvider,
  key: string,
  message: { from: string; to: string[]; subject: string; text: string; html: string }
): Promise<void> {
  const endpoint =
    provider === "resend" ? "https://api.resend.com/emails" : "https://api.brevo.com/v3/smtp/email";
  const headers: Record<string, string> =
    provider === "resend"
      ? { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }
      : { "api-key": key, "Content-Type": "application/json", accept: "application/json" };
  const payload =
    provider === "resend"
      ? {
          from: message.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
        }
      : {
          sender: { email: message.from },
          to: message.to.map((email) => ({ email })),
          subject: message.subject,
          textContent: message.text,
          htmlContent: message.html,
        };
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`${provider} API ${response.status}: ${detail.slice(0, 300)}`);
  }
}

let cachedTransport: { key: string; transporter: Transporter } | null = null;

function getTransport(config: SmtpConfig) {
  const key = `${config.host}:${config.port}:${config.user ?? ""}:${config.pass ? config.pass.slice(0, 4) : ""}`;
  if (cachedTransport?.key === key) return cachedTransport.transporter;
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth:
      config.user && config.pass
        ? { user: config.user, pass: config.pass }
        : undefined,
    tls:
      (process.env.SMTP_ALLOW_SELF_SIGNED?.trim() || "").toLowerCase() === "true"
        ? { rejectUnauthorized: false }
        : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  cachedTransport = { key, transporter };
  return transporter;
}

export type NotifySettings = {
  emails: string[];
  enabled: boolean;
  smtpConfigured: boolean;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUser: string | null;
  smtpSource: "settings" | "env" | "mixed" | "api";
  hasPassword: boolean;
  sender: string | null;
  lastResult: NotifyResult | null;
};

export async function readNotifySettings(): Promise<NotifySettings> {
  const stored = await getSettings([SETTING_EMAILS, SETTING_ENABLED]);
  const rawEmails = stored[SETTING_EMAILS] ?? process.env.NOTIFY_EMAILS ?? "";
  const emails = parseEmails(rawEmails);
  const enabledFlag = stored[SETTING_ENABLED];
  const enabled =
    enabledFlag === null || enabledFlag === undefined
      ? emails.length > 0
      : enabledFlag === "true";
  const config = await resolveSmtpConfig();
  const api = apiProvider();
  const sender = api ? apiSender() : config?.from ?? null;
  return {
    emails,
    enabled,
    smtpConfigured: Boolean(sender),
    smtpHost: api ? `api.${api.provider}.com` : config?.host ?? null,
    smtpPort: api ? 443 : config?.port ?? null,
    smtpUser: api ? "api key" : config?.user ?? null,
    smtpSource: api ? "api" : config?.source ?? "env",
    hasPassword: api ? true : Boolean(config?.pass),
    sender,
    lastResult,
  };
}

/** 後台「寄件帳號」儲存：密碼留空代表沿用目前的值。 */
export async function saveSmtpSettings(input: {
  host: string;
  port: string;
  user: string;
  pass?: string;
  from?: string;
}) {
  const host = input.host.trim();
  const updates: Record<string, string> = {
    [SETTING_SMTP_HOST]: host,
    [SETTING_SMTP_PORT]: input.port.trim(),
    [SETTING_SMTP_USER]: input.user.trim(),
    [SETTING_NOTIFY_FROM]: (input.from ?? "").trim(),
  };
  const pass = (input.pass ?? "").replace(/\s+/g, "");
  // 清空伺服器或帳號時，連同密碼一起清掉，避免殘留舊憑證。
  if (host.length === 0 || input.user.trim().length === 0) updates[SETTING_SMTP_PASS] = "";
  else if (pass.length > 0) updates[SETTING_SMTP_PASS] = pass;
  await setSettings(updates);
  cachedTransport = null;
  return readNotifySettings();
}

export async function saveNotifySettings(input: {
  emails: string;
  enabled: boolean;
}) {
  const emails = parseEmails(input.emails);
  await setSettings({
    [SETTING_EMAILS]: emails.join(", "),
    [SETTING_ENABLED]: input.enabled ? "true" : "false",
  });
  return readNotifySettings();
}

const EVENT_LABELS: Record<MailEvent, string> = {
  pending: "待審核預約",
  changed: "異動待審核",
  cancelled: "預約取消",
  approved: "預約已核准",
  rejected: "預約未核准",
  test: "寄送測試",
};

const EVENT_COLORS: Record<MailEvent, string> = {
  pending: "#b45309",
  changed: "#b45309",
  cancelled: "#b91c1c",
  approved: "#0f766e",
  rejected: "#b91c1c",
  test: "#475569",
};

/** 後台連結：有設定公開網址時附上，方便直接點進去核准。 */
function adminUrl(): string | null {
  const base =
    process.env.PUBLIC_BASE_URL?.trim() ||
    process.env.MANUS_PUBLIC_URL?.trim() ||
    "";
  if (!base) return null;
  return `${base.replace(/\/+$/, "")}/admin`;
}

export function buildSubject(
  event: MailEvent,
  booking: NotifyBooking | null
): string {
  const label = EVENT_LABELS[event];
  if (!booking) return `【會議室預約】${label}`;
  return `【會議室預約】${label}｜${booking.bookingDate.slice(5)} ${formatTimeRange(
    booking.startTime,
    booking.endTime
  )} ${booking.subject}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const EVENT_NOTES: Record<MailEvent, string> = {
  pending: "這筆預約還需要核准，核准後才會通知預約人。",
  changed: "預約的時間已變更，需要重新核准。",
  cancelled: "這筆預約已取消，時段重新開放。",
  approved: "預約已核准，請依時間使用會議室。",
  rejected: "這筆預約未被核准，時段已釋出，請另選時間重新登記。",
  test: "會議室預約系統通知測試，寄送正常。",
};

export function buildBody(
  event: MailEvent,
  booking: NotifyBooking | null,
  context?: { previous?: NotifyBooking | null; reason?: string | null },
  year: number = DEFAULT_YEAR
): { text: string; html: string } {
  const label = EVENT_LABELS[event];
  const note = EVENT_NOTES[event];

  if (!booking) {
    const text = `${note}\n\n（${year} 年度車燈廠會議室預約表）`;
    return {
      text,
      html: `<p>${escapeHtml(note)}</p><p style="color:#64748b">（${year} 年度車燈廠會議室預約表）</p>`,
    };
  }

  const minutes = durationMinutes(booking.startTime, booking.endTime);
  const rows: Array<[string, string]> = [
    ["日期", `${booking.bookingDate} ${formatDateLabel(booking.bookingDate)}`],
    ["時間", formatTimeRange(booking.startTime, booking.endTime)],
    ["時長", formatDuration(minutes)],
    ["會議主題", booking.subject],
    ["預約人", booking.booker],
  ];
  if (booking.bookerEmail) rows.push(["預約人信箱", booking.bookerEmail]);
  if (booking.attendees) rows.push(["與會人數", `${booking.attendees} 人`]);
  if (booking.notes) rows.push(["備註", booking.notes]);
  if (context?.previous) {
    const before = context.previous;
    rows.push([
      "原訂時間",
      `${before.bookingDate} ${formatTimeRange(before.startTime, before.endTime)}`,
    ]);
  }
  if (context?.reason) rows.push(["說明", context.reason]);

  const link = event === "pending" || event === "changed" ? adminUrl() : null;
  const linkLine = link ? `\n\n請到後台核准或退回：${link}` : "";

  const text = `【${label}】${note}\n\n${rows
    .map(([key, value]) => `${key}：${value}`)
    .join("\n")}${linkLine}\n\n— 車燈廠 會議室預約系統（${year} 年度）`;

  const htmlRows = rows
    .map(
      ([key, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${escapeHtml(
          key
        )}</td><td style="padding:6px 0;color:#0f172a">${escapeHtml(value)}</td></tr>`
    )
    .join("");

  const html = `<div style="font-family:-apple-system,'Segoe UI','Noto Sans TC',sans-serif;color:#0f172a;max-width:520px">
  <div style="display:inline-block;padding:2px 10px;border-radius:999px;background:${EVENT_COLORS[event]}14;color:${EVENT_COLORS[event]};font-size:12px;font-weight:600">${escapeHtml(label)}</div>
  <p style="margin:10px 0 4px;font-size:13px;color:#334155">${escapeHtml(note)}</p>
  <h2 style="margin:6px 0 8px;font-size:17px">${escapeHtml(booking.subject)}</h2>
  <table style="border-collapse:collapse;font-size:13px;line-height:1.6">${htmlRows}</table>
  ${
    link
      ? `<p style="margin:16px 0 0"><a href="${link}" style="display:inline-block;padding:8px 14px;border-radius:6px;background:#1f2937;color:#f8f5ef;text-decoration:none;font-size:13px">到後台核准／退回</a></p>`
      : ""
  }
  <p style="margin-top:18px;font-size:12px;color:#94a3b8">車燈廠 會議室預約系統 · ${year} 年度</p>
</div>`;

  return { text, html };
}

async function deliver(
  event: MailEvent,
  booking: NotifyBooking | null,
  to: string[],
  context?: { previous?: NotifyBooking | null; reason?: string | null }
): Promise<NotifyResult> {
  const subject = buildSubject(event, booking);

  if (to.length === 0) {
    return {
      ok: false,
      at: new Date().toISOString(),
      event,
      recipients: [],
      subject,
      error:
        event === "approved" || event === "rejected"
          ? "這筆預約沒有填 email，無法通知預約人"
          : "尚未設定收件信箱",
    };
  }

  const api = apiProvider();
  const config = api ? null : await resolveSmtpConfig();
  const transport = config ? getTransport(config) : null;
  const sender = api ? apiSender() : config?.from;
  if (!sender || (!api && !transport)) {
    return {
      ok: false,
      at: new Date().toISOString(),
      event,
      recipients: to,
      subject,
      error: "尚未設定寄件 SMTP 帳號",
    };
  }

  const year = booking
    ? Number(booking.bookingDate.slice(0, 4)) || DEFAULT_YEAR
    : (await getBookingPeriod()).year;
  const body = buildBody(event, booking, context, year);
  try {
    if (api) {
      await sendViaApi(api.provider, api.key, {
        from: sender,
        to,
        subject,
        text: body.text,
        html: body.html,
      });
    } else {
      await transport!.sendMail({
        from: sender,
        to: to.join(", "),
        subject,
        text: body.text,
        html: body.html,
      });
    }
    return { ok: true, at: new Date().toISOString(), event, recipients: to, subject };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[notify] send failed:", message);
    return {
      ok: false,
      at: new Date().toISOString(),
      event,
      recipients: to,
      subject,
      error: message,
    };
  }
}

async function safeDeliver(
  event: MailEvent,
  booking: NotifyBooking | null,
  to: string[],
  context?: { previous?: NotifyBooking | null; reason?: string | null }
): Promise<NotifyResult> {
  try {
    lastResult = await deliver(event, booking, to, context);
    if (!lastResult.ok) {
      console.warn(`[notify] ${event} 未寄出：${lastResult.error}`);
    }
    return lastResult;
  } catch (error) {
    console.error("[notify] unexpected failure:", error);
    lastResult = {
      ok: false,
      at: new Date().toISOString(),
      event,
      recipients: to,
      subject: buildSubject(event, booking),
      error: error instanceof Error ? error.message : String(error),
    };
    return lastResult;
  }
}

/** 通知審核人（後台通知設定的收件信箱）；通知關閉時直接跳過。 */
export async function notifyReviewers(
  event: Extract<MailEvent, "pending" | "changed" | "cancelled">,
  booking: NotifyBooking,
  context?: { previous?: NotifyBooking | null }
): Promise<NotifyResult | null> {
  const settings = await readNotifySettings();
  if (!settings.enabled) return null;
  return safeDeliver(event, booking, settings.emails, context);
}

/** 通知預約人（核准、退回、取消）。 */
export async function notifyBooker(
  event: Extract<MailEvent, "approved" | "rejected" | "cancelled">,
  booking: NotifyBooking,
  context?: { previous?: NotifyBooking | null; reason?: string | null }
): Promise<NotifyResult | null> {
  const email = booking.bookerEmail?.trim();
  if (!email || !isValidEmail(email)) return null;
  return safeDeliver(event, booking, [email], context);
}

export async function sendTestNotification(): Promise<NotifyResult> {
  const settings = await readNotifySettings();
  lastResult = await deliver("test", null, settings.emails);
  return lastResult;
}
