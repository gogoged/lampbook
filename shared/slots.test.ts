import { describe, expect, it } from "vitest";
import {
  DAILY_CAPACITY_MINUTES,
  daysInMonth,
  durationMinutes,
  firstWeekday,
  formatDateLabel,
  formatDuration,
  formatPeriods,
  fromMinutes,
  isCalendarDate,
  isDateOpen,
  isOnStep,
  isValidBookingDate,
  normalizePeriod,
  monthRange,
  parseDateKey,
  periodsOf,
  rangesOverlap,
  toDateKey,
  toMinutes,
  validateTimeRange,
  weekdayOf,
} from "./slots";
import {
  computeMonthStats,
  countByMonth,
  findOverlap,
  freeGaps,
  groupByDate,
  rangeName,
} from "../client/src/lib/booking-utils";
import type { Booking } from "../drizzle/schema";

function makeBooking(
  partial: Partial<Booking> &
    Pick<Booking, "bookingDate" | "startTime" | "endTime">
): Booking {
  return {
    id: Math.floor(Math.random() * 1_000_000),
    subject: "測試會議",
    booker: "測試人員",
    attendees: null,
    notes: null,
    createdAt: new Date("2027-12-01T00:00:00Z"),
    updatedAt: new Date("2027-12-01T00:00:00Z"),
    ...partial,
  };
}

describe("日期規則", () => {
  it("接受 2028 年的閏日", () => {
    expect(parseDateKey("2028-02-29")).toEqual({
      year: 2028,
      month: 2,
      day: 29,
    });
    expect(isValidBookingDate("2028-02-29")).toBe(true);
  });

  it("拒絕不存在的日期與格式", () => {
    expect(parseDateKey("2028-02-30")).toBeNull();
    expect(parseDateKey("2028-13-01")).toBeNull();
    expect(parseDateKey("2028-1-1")).toBeNull();
    expect(parseDateKey("2028/01/01")).toBeNull();
    expect(isValidBookingDate("2028-02-30")).toBe(false);
  });

  it("只開放 2028 年", () => {
    expect(isValidBookingDate("2027-12-31")).toBe(false);
    expect(isValidBookingDate("2029-01-01")).toBe(false);
    expect(isValidBookingDate("2028-12-31")).toBe(true);
  });

  it("計算每月天數與起始星期", () => {
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2028, 12)).toBe(31);
    expect(firstWeekday(2028, 1)).toBe(6); // 2028-01-01 為週六
    expect(weekdayOf("2028-01-01")).toBe(6);
  });

  it("組合日期字串不受時區影響", () => {
    expect(toDateKey(2028, 3, 5)).toBe("2028-03-05");
    expect(formatDateLabel("2028-03-05")).toBe("3月5日（週日）");
    expect(monthRange(2028, 2)).toEqual({
      start: "2028-02-01",
      end: "2028-02-29",
    });
  });
});

describe("時間工具", () => {
  it("時間字串與分鐘互轉", () => {
    expect(toMinutes("08:30")).toBe(510);
    expect(toMinutes("8:30")).toBeNull();
    expect(toMinutes("24:00")).toBeNull();
    expect(fromMinutes(510)).toBe("08:30");
  });

  it("以 15 分鐘為單位", () => {
    expect(isOnStep("09:15")).toBe(true);
    expect(isOnStep("09:20")).toBe(false);
  });

  it("時長格式化", () => {
    expect(durationMinutes("08:00", "09:30")).toBe(90);
    expect(formatDuration(90)).toBe("1 小時 30 分");
    expect(formatDuration(120)).toBe("2 小時");
    expect(formatDuration(45)).toBe("45 分");
  });

  it("依時間判定區段", () => {
    expect(formatPeriods("08:00", "10:00")).toBe("上午");
    expect(formatPeriods("13:00", "15:00")).toBe("下午");
    expect(formatPeriods("17:00", "20:00")).toBe("晚間");
    expect(periodsOf("10:00", "12:00")).toEqual(["上午"]);
  });

  it("舊版固定時間仍顯示熟悉名稱", () => {
    expect(rangeName("08:00", "10:00")).toBe("上午一");
    expect(rangeName("18:00", "20:00")).toBe("晚間");
    expect(rangeName("09:00", "10:30")).toBe("上午");
  });
});

describe("自訂時間驗證", () => {
  it("接受開放時間內的任意時間", () => {
    expect(validateTimeRange("08:00", "09:30")).toBeNull();
    expect(validateTimeRange("11:30", "12:00")).toBeNull();
    expect(validateTimeRange("13:00", "14:15")).toBeNull();
    expect(validateTimeRange("17:00", "20:00")).toBeNull();
  });

  it("擋下跨越午休的時間", () => {
    expect(validateTimeRange("11:30", "13:30")?.code).toBe("break");
    expect(validateTimeRange("12:00", "13:00")?.code).toBe("break");
  });

  it("擋下開放時間外的時間", () => {
    expect(validateTimeRange("07:30", "09:00")?.code).toBe("day-window");
    expect(validateTimeRange("19:00", "20:30")?.code).toBe("day-window");
  });

  it("擋下順序錯誤、過短與非 15 分鐘單位", () => {
    expect(validateTimeRange("10:00", "10:00")?.code).toBe("order");
    expect(validateTimeRange("10:00", "09:00")?.code).toBe("order");
    expect(validateTimeRange("10:00", "10:10")?.code).toBe("step");
    expect(validateTimeRange("10:00", "10:20")?.code).toBe("step");
  });
});

describe("重疊判斷", () => {
  it("首尾相接不算重疊", () => {
    expect(rangesOverlap("08:00", "10:00", "10:00", "12:00")).toBe(false);
    expect(rangesOverlap("08:00", "10:00", "09:00", "11:00")).toBe(true);
    expect(rangesOverlap("08:00", "12:00", "09:00", "09:30")).toBe(true);
  });

  it("排除自己後才檢查", () => {
    const records = [
      makeBooking({
        id: 1,
        bookingDate: "2028-01-03",
        startTime: "09:00",
        endTime: "10:30",
      }),
    ];
    expect(
      findOverlap(records, { start: "10:00", end: "11:00" })?.id
    ).toBe(1);
    expect(
      findOverlap(records, { start: "10:00", end: "11:00" }, 1)
    ).toBeUndefined();
  });
});

describe("空檔計算", () => {
  it("整日空檔分成午休前後兩段", () => {
    expect(freeGaps([])).toEqual([
      { start: "08:00", end: "12:00" },
      { start: "13:00", end: "20:00" },
    ]);
  });

  it("扣掉既有預約後列出可預約時間", () => {
    const records = [
      makeBooking({
        bookingDate: "2028-01-03",
        startTime: "09:00",
        endTime: "10:30",
      }),
      makeBooking({
        bookingDate: "2028-01-03",
        startTime: "13:00",
        endTime: "15:00",
      }),
    ];
    expect(freeGaps(records)).toEqual([
      { start: "08:00", end: "09:00" },
      { start: "10:30", end: "12:00" },
      { start: "15:00", end: "20:00" },
    ]);
  });
});

describe("預約彙總", () => {
  const records = [
    makeBooking({
      bookingDate: "2028-01-03",
      startTime: "08:00",
      endTime: "10:00",
    }),
    makeBooking({
      bookingDate: "2028-01-03",
      startTime: "13:00",
      endTime: "14:30",
    }),
    makeBooking({
      bookingDate: "2028-01-10",
      startTime: "09:00",
      endTime: "10:00",
    }),
    makeBooking({
      bookingDate: "2028-02-07",
      startTime: "18:00",
      endTime: "20:00",
    }),
  ];

  it("依日期分組並按開始時間排序", () => {
    const map = groupByDate([
      records[1],
      records[0],
      records[2],
    ]);
    expect(map.get("2028-01-03")?.map(r => r.startTime)).toEqual([
      "08:00",
      "13:00",
    ]);
    expect(map.get("2028-01-04")).toBeUndefined();
  });

  it("以實際分鐘數計算月度使用率", () => {
    const stats = computeMonthStats(2028, 1, records.slice(0, 3));
    expect(stats.total).toBe(3);
    expect(stats.usedDays).toBe(2);
    expect(stats.usedMinutes).toBe(210);
    // 31 天 × 600 分鐘 = 18600 分鐘
    expect(stats.capacityMinutes).toBe(31 * DAILY_CAPACITY_MINUTES);
    expect(stats.usageRate).toBeCloseTo(210 / (31 * 600));
    expect(stats.averageMinutes).toBeCloseTo(70);
    expect(stats.busiest?.period).toBe("上午");
    expect(stats.busiest?.count).toBe(2);
    expect(stats.perPeriod.find(item => item.period === "晚間")?.count).toBe(0);
  });

  it("空月份的統計為零", () => {
    const stats = computeMonthStats(2028, 6, []);
    expect(stats.total).toBe(0);
    expect(stats.usedDays).toBe(0);
    expect(stats.usageRate).toBe(0);
    expect(stats.busiest).toBeNull();
  });

  it("統計各月筆數", () => {
    const counts = countByMonth(groupByDate(records), 2028);
    expect(counts[0]).toBe(3);
    expect(counts[1]).toBe(1);
    expect(counts.reduce((sum, value) => sum + value, 0)).toBe(4);
  });
});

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

  it("年度超出範圍時回到預設 2028", () => {
    expect(normalizePeriod({ year: 1999 }).year).toBe(2028);
    expect(normalizePeriod({ year: 2500 }).year).toBe(2028);
  });
});
