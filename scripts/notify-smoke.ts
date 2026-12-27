// 開發用：對本機 smtp-sink 實際寄一封通知信，確認整條流程可用。
import { notifyBooking, sendTestNotification } from "../server/notify";

const booking = {
  bookingDate: "2028-03-15",
  startTime: "09:00",
  endTime: "10:30",
  subject: "車燈配光 A 樣檢討",
  booker: "王小明",
  attendees: 6,
  notes: "請帶樣品",
};

await notifyBooking("create", booking);
await notifyBooking("update", booking, {
  previous: { ...booking, startTime: "13:00", endTime: "14:00" },
});
await notifyBooking("remove", booking);
const test = await sendTestNotification();
console.log("test result:", JSON.stringify(test));
process.exit(0);
