import { describe, expect, it } from "vitest";
import { isCalendarDate, isDateOpen, normalizePeriod } from "@shared/slots";

describe("開放預約期間", () => {
  it("未設定時整年開放 2028", () => {
    const period = normalizePeriod({});
    expect(period.year).toBe(2028);
    expect(period.openFrom).toBe("2028-01-01");
    expect(period.openTo).toBe("2028-12-31");
    expect(isDateOpen("2028-06-15", period)).toBe(true);
  });

  it("可改成其他年度並限制起訖日", () => {
    const period = normalizePeriod({
      year: 2029,
      openFrom: "2029-03-01",
      openTo: "2029-09-30",
    });
    expect(period.year).toBe(2029);
    expect(isDateOpen("2029-02-28", period)).toBe(false);
    expect(isDateOpen("2029-03-01", period)).toBe(true);
    expect(isDateOpen("2029-09-30", period)).toBe(true);
    expect(isDateOpen("2029-10-01", period)).toBe(false);
    expect(isCalendarDate("2029-03-01")).toBe(true);
  });

  it("起訖日超出年度會被夾回該年度", () => {
    const period = normalizePeriod({
      year: 2030,
      openFrom: "2029-12-01",
      openTo: "2031-02-01",
    });
    expect(period.openFrom).toBe("2030-01-01");
    expect(period.openTo).toBe("2030-12-31");
  });

  it("起日晚於迄日時退回整年開放", () => {
    const period = normalizePeriod({
      year: 2028,
      openFrom: "2028-08-01",
      openTo: "2028-03-01",
    });
    expect(period.openFrom).toBe("2028-01-01");
    expect(period.openTo).toBe("2028-12-31");
  });

  it("年度超出範圍或格式錯誤時回到預設 2028", () => {
    expect(normalizePeriod({ year: 1999 }).year).toBe(2028);
    expect(normalizePeriod({ year: 2500 }).year).toBe(2028);
    expect(normalizePeriod({ year: Number.NaN }).year).toBe(2028);
  });

  it("非真實日期不算開放", () => {
    const period = normalizePeriod({ year: 2028 });
    expect(isDateOpen("2028-02-30", period)).toBe(false);
    expect(isDateOpen("2028-13-01", period)).toBe(false);
    expect(isDateOpen("", period)).toBe(false);
  });
});
