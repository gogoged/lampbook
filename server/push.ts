import * as webpush from "web-push";
import { type Booking } from "../drizzle/schema";
import * as db from "./db";

const SETTING_VAPID_PUBLIC = "pushVapidPublic";
const SETTING_VAPID_PRIVATE = "pushVapidPrivate";
const VAPID_SUBJECT = "mailto:eunice_su@juoku.com.tw";

export type AdminPushPayload = {
  title: string;
  body: string;
  tag: string;
  url: string;
};

export type PushSendResult = {
  sent: number;
  staleRemoved: number;
  failed: number;
};

/**
 * VAPID 金鑰只在伺服器端保存。公開金鑰會交給瀏覽器建立訂閱；私密金鑰
 * 永遠不會回傳到前端。第一次管理員開啟推播設定時才產生，之後沿用同一組。
 */
async function getVapidKeys() {
  const stored = await db.getSettings([
    SETTING_VAPID_PUBLIC,
    SETTING_VAPID_PRIVATE,
  ]);
  const publicKey = stored[SETTING_VAPID_PUBLIC]?.trim();
  const privateKey = stored[SETTING_VAPID_PRIVATE]?.trim();
  if (publicKey && privateKey) return { publicKey, privateKey };

  const generated = webpush.generateVAPIDKeys();
  await db.setSettings({
    [SETTING_VAPID_PUBLIC]: generated.publicKey,
    [SETTING_VAPID_PRIVATE]: generated.privateKey,
  });
  return generated;
}

/** 管理後台取得瀏覽器訂閱所需的公開 VAPID 金鑰。 */
export async function getPushPublicKey(): Promise<string> {
  return (await getVapidKeys()).publicKey;
}

export function buildPendingBookingPush(
  booking: Pick<
    Booking,
    "id" | "bookingDate" | "startTime" | "endTime" | "subject" | "booker"
  >,
  changed = false
): AdminPushPayload {
  return {
    title: changed
      ? "車燈廠 · 預約異動待審核"
      : "車燈廠 · 有新預約待審核",
    body: `${booking.bookingDate} ${booking.startTime}–${booking.endTime}\n${booking.subject}｜${booking.booker}`,
    tag: `booking-pending-${booking.id}`,
    url: "/admin",
  };
}

/**
 * 發送給每一台已由管理員主動啟用的瀏覽器／手機。失效端點（404/410）
 * 會自動移除，單一裝置失敗不會影響預約本身或其他裝置。
 */
export async function sendAdminPush(
  payload: AdminPushPayload
): Promise<PushSendResult> {
  const subscriptions = await db.listPushSubscriptions();
  if (subscriptions.length === 0) {
    return { sent: 0, staleRemoved: 0, failed: 0 };
  }

  const vapid = await getVapidKeys();
  let sent = 0;
  let staleRemoved = 0;
  let failed = 0;

  await Promise.all(
    subscriptions.map(async subscription => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
          {
            TTL: 300,
            urgency: "high",
            vapidDetails: { subject: VAPID_SUBJECT, ...vapid },
          }
        );
        sent += 1;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await db.deletePushSubscription(subscription.endpointHash);
          staleRemoved += 1;
          return;
        }
        failed += 1;
        console.warn("[push] notification send failed", {
          status: status ?? null,
          endpointHash: subscription.endpointHash,
        });
      }
    })
  );

  return { sent, staleRemoved, failed };
}
