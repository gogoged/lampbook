import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { ENV } from "./_core/env";

/**
 * 後台以「課內管理密碼」保護。密碼由環境變數 ADMIN_PASSCODE 指定，
 * 未設定時使用預設值（於交付說明中告知，請上線後盡快更換）。
 * 驗證成功後發給簽章權杖，前端存在 sessionStorage，關閉瀏覽器即失效。
 */
const DEFAULT_PASSCODE = "lamp2028";
const TOKEN_LABEL = "lampbook-admin";

export function getAdminPasscode(): string {
  const configured = process.env.ADMIN_PASSCODE?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_PASSCODE;
}

function signingSecret(): string {
  return ENV.cookieSecret || "lampbook-admin-local-secret";
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function verifyAdminPasscode(input: string): boolean {
  const expected = digest(getAdminPasscode());
  const actual = digest(input ?? "");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function createAdminToken(): string {
  return createHmac("sha256", signingSecret())
    .update(`${TOKEN_LABEL}:${getAdminPasscode()}`)
    .digest("hex");
}

export function isValidAdminToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const expected = Buffer.from(createAdminToken(), "utf8");
  const actual = Buffer.from(token, "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
