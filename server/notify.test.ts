import { describe, expect, it } from "vitest";
import { buildBody, buildSubject, isValidEmail, parseEmails } from "./notify";

const sample = {
  bookingDate: "2028-03-15",
  startTime: "09:00",
  endTime: "10:30",
  subject: "車燈配光 <A 樣> 檢討",
  booker: "王小明",
  bookerEmail: "wang@juoku.com.tw",
  attendees: 6,
  notes: "請帶樣品",
};

describe("parseEmails", () => {
  it("接受逗號、分號與空白分隔", () => {
    expect(parseEmails("a@x.com, b@x.com; c@x.com d@x.com")).toEqual([
      "a@x.com",
      "b@x.com",
      "c@x.com",
      "d@x.com",
    ]);
  });

  it("忽略空白、重複與格式錯誤的值", () => {
    expect(parseEmails("  a@x.com , A@X.com , not-an-email , , ")).toEqual([
      "a@x.com",
    ]);
  });

  it("空值回傳空陣列", () => {
    expect(parseEmails(null)).toEqual([]);
    expect(parseEmails("")).toEqual([]);
  });
});

describe("isValidEmail", () => {
  it("檢查基本格式", () => {
    expect(isValidEmail("eunice_su@juoku.com.tw")).toBe(true);
    expect(isValidEmail("gogoged960147@gmail.com")).toBe(true);
    expect(isValidEmail("no-at-sign")).toBe(false);
    expect(isValidEmail("a@b")).toBe(false);
  });
});

describe("buildSubject", () => {
  it("包含審核狀態、日期、時間與主題", () => {
    const subject = buildSubject("pending", sample);
    expect(subject).toContain("待審核");
    expect(subject).toContain("03-15");
    expect(subject).toContain("09:00–10:30");
    expect(subject).toContain("車燈配光");
  });

  it("各事件使用不同字樣", () => {
    expect(buildSubject("changed", sample)).toContain("異動待審核");
    expect(buildSubject("cancelled", sample)).toContain("取消");
    expect(buildSubject("approved", sample)).toContain("已核准");
    expect(buildSubject("rejected", sample)).toContain("未核准");
  });
});

describe("buildBody", () => {
  it("列出日期、時長、預約人與 email", () => {
    const { text } = buildBody("pending", sample);
    expect(text).toContain("2028-03-15");
    expect(text).toContain("週三");
    expect(text).toContain("1 小時 30 分");
    expect(text).toContain("王小明");
    expect(text).toContain("wang@juoku.com.tw");
    expect(text).toContain("6 人");
    expect(text).toContain("請帶樣品");
  });

  it("待審核信說明核准後才通知預約人", () => {
    const { text } = buildBody("pending", sample);
    expect(text).toContain("核准後才會通知預約人");
  });

  it("異動信附上原訂時間", () => {
    const { text } = buildBody("changed", sample, {
      previous: { ...sample, startTime: "13:00", endTime: "14:00" },
    });
    expect(text).toContain("原訂時間");
    expect(text).toContain("13:00–14:00");
  });

  it("退回信帶上原因", () => {
    const { text } = buildBody("rejected", sample, {
      reason: "該時段已有設備保養",
    });
    expect(text).toContain("未被核准");
    expect(text).toContain("該時段已有設備保養");
  });

  it("HTML 內容會跳脫特殊字元", () => {
    const { html } = buildBody("approved", sample);
    expect(html).toContain("&lt;A 樣&gt;");
    expect(html).not.toContain("<A 樣>");
  });

  it("測試信不需要預約資料", () => {
    const { text } = buildBody("test", null);
    expect(text).toContain("寄送正常");
  });
});
