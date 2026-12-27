import { describe, expect, it } from "vitest";
import { buildPendingBookingPush } from "./push";

const booking = {
  id: 42,
  bookingDate: "2027-01-12",
  startTime: "09:00",
  endTime: "10:30",
  subject: "提案改善",
  booker: "王小明",
};

describe("buildPendingBookingPush", () => {
  it("新預約推播包含日期、時間、主題與預約人，並導向後台", () => {
    const payload = buildPendingBookingPush(booking);
    expect(payload.title).toContain("有新預約待審核");
    expect(payload.body).toContain("2027-01-12 09:00–10:30");
    expect(payload.body).toContain("提案改善");
    expect(payload.body).toContain("王小明");
    expect(payload.url).toBe("/admin");
    expect(payload.tag).toBe("booking-pending-42");
  });

  it("改期重新待審核時，標題標示為異動", () => {
    const payload = buildPendingBookingPush(booking, true);
    expect(payload.title).toContain("異動待審核");
    expect(payload.body).toContain("2027-01-12 09:00–10:30");
  });
});
