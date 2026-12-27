import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createAdminToken,
  getAdminPasscode,
  isValidAdminToken,
  verifyAdminPasscode,
} from "./admin-auth";

describe("後台管理密碼", () => {
  let original: string | undefined;

  beforeEach(() => {
    original = process.env.ADMIN_PASSCODE;
    delete process.env.ADMIN_PASSCODE;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.ADMIN_PASSCODE;
    else process.env.ADMIN_PASSCODE = original;
  });

  it("未設定環境變數時使用預設密碼", () => {
    expect(getAdminPasscode()).toBe("lamp2028");
    expect(verifyAdminPasscode("lamp2028")).toBe(true);
  });

  it("錯誤密碼與空字串一律不通過", () => {
    expect(verifyAdminPasscode("wrong")).toBe(false);
    expect(verifyAdminPasscode("")).toBe(false);
    expect(verifyAdminPasscode("LAMP2028")).toBe(false);
  });

  it("環境變數可覆寫密碼，舊密碼即失效", () => {
    process.env.ADMIN_PASSCODE = "  new-secret  ";
    expect(getAdminPasscode()).toBe("new-secret");
    expect(verifyAdminPasscode("new-secret")).toBe(true);
    expect(verifyAdminPasscode("lamp2028")).toBe(false);
  });

  it("權杖可驗證，且密碼變更後舊權杖失效", () => {
    const token = createAdminToken();
    expect(isValidAdminToken(token)).toBe(true);
    expect(isValidAdminToken("deadbeef")).toBe(false);
    expect(isValidAdminToken("")).toBe(false);
    expect(isValidAdminToken(undefined)).toBe(false);

    process.env.ADMIN_PASSCODE = "rotated";
    expect(isValidAdminToken(token)).toBe(false);
    expect(isValidAdminToken(createAdminToken())).toBe(true);
  });
});
