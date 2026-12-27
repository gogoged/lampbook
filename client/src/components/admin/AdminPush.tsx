import { useCallback, useEffect, useState } from "react";
import {
  BellOff,
  BellRing,
  CheckCircle2,
  Loader2,
  Send,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";

type AdminPushProps = {
  token: string;
  onUnauthorized: () => void;
};

type BrowserPushState = {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  subscribed: boolean;
  iosNeedsInstall: boolean;
};

const initialState: BrowserPushState = {
  supported: false,
  permission: "unsupported",
  subscribed: false,
  iosNeedsInstall: false,
};

function isIosBrowser() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = `${value}${"=".repeat((4 - (value.length % 4)) % 4)}`;
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const result = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    result[index] = raw.charCodeAt(index);
  }
  return result;
}

function isSupported() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function AdminPush({ token, onUnauthorized }: AdminPushProps) {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.admin.pushSettings.useQuery({ adminToken: token });
  const [browserState, setBrowserState] =
    useState<BrowserPushState>(initialState);
  const [working, setWorking] = useState(false);

  const handleError = useCallback(
    (error: { message: string; data?: { code?: string } | null }) => {
      if (error.data?.code === "UNAUTHORIZED") {
        toast.error("管理驗證已失效，請重新登入後台");
        onUnauthorized();
        return;
      }
      toast.error(error.message);
    },
    [onUnauthorized]
  );

  const subscribeMutation = trpc.admin.subscribePush.useMutation({
    onError: handleError,
  });
  const unsubscribeMutation = trpc.admin.unsubscribePush.useMutation({
    onError: handleError,
  });
  const testMutation = trpc.admin.sendTestPush.useMutation({
    onError: handleError,
  });

  const refreshBrowserState = useCallback(async () => {
    if (!isSupported()) {
      setBrowserState({
        ...initialState,
        iosNeedsInstall: isIosBrowser() && !isStandalone(),
      });
      return;
    }
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    setBrowserState({
      supported: true,
      permission: Notification.permission,
      subscribed: Boolean(subscription),
      iosNeedsInstall: isIosBrowser() && !isStandalone(),
    });
  }, []);

  useEffect(() => {
    void refreshBrowserState();
  }, [refreshBrowserState]);

  const enablePush = async () => {
    if (!settingsQuery.data) return;
    if (!isSupported()) {
      toast.error("此瀏覽器不支援網站推播通知");
      return;
    }
    if (browserState.iosNeedsInstall) {
      toast.error("iPhone 請先把網站加入主畫面，再從主畫面圖示開啟後台");
      return;
    }

    setWorking(true);
    try {
      const registration = await navigator.serviceWorker.register("/push-sw.js", {
        scope: "/",
      });
      await navigator.serviceWorker.ready;
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("尚未允許通知，請在瀏覽器或系統設定中開啟通知權限");
        await refreshBrowserState();
        return;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToUint8Array(
            settingsQuery.data.publicKey
          ),
        });
      }
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
        throw new Error("瀏覽器沒有提供完整的推播訂閱資料");
      }
      await subscribeMutation.mutateAsync({
        adminToken: token,
        subscription: {
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        },
        userAgent: navigator.userAgent.slice(0, 512),
      });
      await utils.admin.pushSettings.invalidate();
      await refreshBrowserState();
      toast.success("此裝置已啟用即時預約通知");
    } catch (error) {
      const message = error instanceof Error ? error.message : "無法啟用推播通知";
      toast.error(message);
    } finally {
      setWorking(false);
    }
  };

  const disablePush = async () => {
    if (!isSupported()) return;
    setWorking(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await unsubscribeMutation.mutateAsync({
          adminToken: token,
          endpoint: subscription.endpoint,
        });
        await subscription.unsubscribe();
      }
      await utils.admin.pushSettings.invalidate();
      await refreshBrowserState();
      toast.success("此裝置已停止接收預約推播");
    } catch (error) {
      const message = error instanceof Error ? error.message : "無法停止推播通知";
      toast.error(message);
    } finally {
      setWorking(false);
    }
  };

  const sendTest = async () => {
    const result = await testMutation.mutateAsync({ adminToken: token });
    if (result.sent > 0) {
      toast.success(`測試通知已推送到 ${result.sent} 台裝置`);
    } else if (result.failed > 0) {
      toast.error("測試推播未送達，請先停用後重新啟用此裝置");
    } else {
      toast.error("尚未有任何已啟用推播的管理裝置");
    }
    await utils.admin.pushSettings.invalidate();
  };

  const permissionText =
    browserState.permission === "granted"
      ? "瀏覽器已允許通知"
      : browserState.permission === "denied"
        ? "瀏覽器已封鎖通知"
        : browserState.permission === "default"
          ? "尚未授權通知"
          : "此瀏覽器不支援推播";

  return (
    <section className="instrument-panel overflow-hidden">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">即時預約通知</p>
          <h2 className="mt-1 text-base font-bold text-ink">網站與手機推播</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
            新預約與改期重新待審核時，立即通知已啟用的管理員手機或電腦；點通知可直接進入後台。
          </p>
        </div>
        <Smartphone className="h-5 w-5 text-lamp" />
      </div>

      <div className="space-y-3 px-4 py-4">
        {browserState.iosNeedsInstall && (
          <div className="flex gap-2 rounded-md border border-lamp/50 bg-lamp/10 px-3 py-2.5 text-[12px] leading-relaxed text-ink">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-lamp" />
            <p>
              iPhone／iPad 請先在 Safari 點「分享」→「加入主畫面」，再從主畫面的「車燈廠會議室預約」圖示開啟後台並按啟用。iOS 的網頁推播只能在加入主畫面的網站 App 內授權。
            </p>
          </div>
        )}

        {browserState.permission === "denied" && (
          <div className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-[12px] leading-relaxed text-destructive">
            <BellOff className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              此瀏覽器已封鎖通知。請到瀏覽器網站設定或手機系統設定，允許本網站顯示通知後再重新載入。
            </p>
          </div>
        )}

        <div className="grid gap-2 rounded-md border border-line bg-paper/60 p-3 text-[12px] sm:grid-cols-2">
          <div>
            <p className="text-[10px] font-medium tracking-[0.14em] text-ink-soft uppercase">本裝置</p>
            <p className="mt-0.5 font-medium text-ink">
              {browserState.subscribed ? "已啟用推播" : permissionText}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-medium tracking-[0.14em] text-ink-soft uppercase">管理裝置</p>
            <p className="mt-0.5 font-medium text-ink">
              {settingsQuery.isLoading
                ? "讀取中"
                : `已啟用 ${settingsQuery.data?.subscriptionCount ?? 0} 台`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {browserState.subscribed ? (
            <Button
              variant="outline"
              className="gap-1.5"
              disabled={working}
              onClick={() => void disablePush()}
            >
              {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellOff className="h-4 w-4" />}
              停用此裝置
            </Button>
          ) : (
            <Button
              className="gap-1.5"
              disabled={working || !browserState.supported || browserState.iosNeedsInstall}
              onClick={() => void enablePush()}
            >
              {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
              啟用此裝置的推播
            </Button>
          )}
          <Button
            variant="ghost"
            className="gap-1.5"
            disabled={testMutation.isPending || !browserState.subscribed}
            onClick={() => void sendTest()}
          >
            {testMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            寄測試通知
          </Button>
          {browserState.subscribed && (
            <span className="inline-flex items-center gap-1 text-[11px] text-success">
              <CheckCircle2 className="h-3.5 w-3.5" /> 已綁定這台裝置
            </span>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-ink-soft">
          每一台想收到通知的手機或電腦，都要各自登入後台並按一次「啟用」。更換瀏覽器、清除網站資料或停用通知後，請重新啟用。
        </p>
      </div>
    </section>
  );
}
