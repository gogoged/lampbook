import { useEffect, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  Loader2,
  Mail,
  Save,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

interface AdminNotifyProps {
  token: string;
  onUnauthorized: () => void;
}

function parseEmails(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,;\s]+/)
        .map(item => item.trim())
        .filter(item => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item))
    )
  );
}

export function AdminNotify({ token, onUnauthorized }: AdminNotifyProps) {
  const utils = trpc.useUtils();
  const settingsQuery = trpc.admin.notifySettings.useQuery({ adminToken: token });

  const [emails, setEmails] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [smtpFrom, setSmtpFrom] = useState("");

  useEffect(() => {
    if (!settingsQuery.data) return;
    setEmails(settingsQuery.data.emails.join(", "));
    setEnabled(settingsQuery.data.enabled);
    setSmtpHost(settingsQuery.data.smtpHost ?? "");
    setSmtpPort(String(settingsQuery.data.smtpPort ?? 587));
    setSmtpUser(settingsQuery.data.smtpUser ?? "");
    setSmtpFrom(
      settingsQuery.data.sender &&
        settingsQuery.data.sender !== settingsQuery.data.smtpUser
        ? settingsQuery.data.sender
        : ""
    );
  }, [settingsQuery.data]);

  const handleError = (error: {
    message: string;
    data?: { code?: string } | null;
  }) => {
    if (error.data?.code === "UNAUTHORIZED") {
      toast.error("管理驗證已失效，請重新登入後台");
      onUnauthorized();
      return;
    }
    toast.error(error.message);
  };

  const saveMutation = trpc.admin.saveNotifySettings.useMutation({
    onSuccess: async result => {
      await utils.admin.notifySettings.invalidate();
      toast.success(
        result.emails.length > 0
          ? `已儲存；測試信會寄至 ${result.emails.length} 個信箱`
          : "已儲存，但目前沒有測試信收件信箱"
      );
    },
    onError: handleError,
  });

  const saveSmtpMutation = trpc.admin.saveSmtpSettings.useMutation({
    onSuccess: async result => {
      await utils.admin.notifySettings.invalidate();
      setSmtpPass("");
      toast.success(
        result.smtpConfigured
          ? `寄件帳號已儲存（${result.smtpHost}:${result.smtpPort}）`
          : "已儲存，但還缺少寄件帳號"
      );
    },
    onError: handleError,
  });

  const testMutation = trpc.admin.sendTestNotification.useMutation({
    onSuccess: async result => {
      await utils.admin.notifySettings.invalidate();
      if (result.ok) {
        toast.success(`測試信已寄出：${result.recipients.join(", ")}`);
      } else {
        toast.error(result.error ?? "測試信寄送失敗");
      }
    },
    onError: handleError,
  });

  const settings = settingsQuery.data;
  const emailList = parseEmails(emails);
  const invalidTokens = emails
    .split(/[,;\s]+/)
    .map(item => item.trim())
    .filter(item => item && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item));
  const dirty =
    settings !== undefined &&
    (emails !== settings.emails.join(", ") || enabled !== settings.enabled);

  const smtpDirty =
    settings !== undefined &&
    (smtpHost !== (settings.smtpHost ?? "") ||
      smtpPort !== String(settings.smtpPort ?? 587) ||
      smtpUser !== (settings.smtpUser ?? "") ||
      smtpPass.trim().length > 0 ||
      smtpFrom !==
        (settings.sender && settings.sender !== settings.smtpUser
          ? settings.sender
          : ""));
  const passLength = smtpPass.replace(/\s+/g, "").length;
  const passLooksValid = passLength === 0 || passLength === 16;
  const gmailPassWrong =
    smtpHost.includes("gmail") && passLength > 0 && passLength !== 16;

  if (settingsQuery.isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-ink-soft">
        <Loader2 className="h-4 w-4 animate-spin" />
        載入通知設定
      </div>
    );
  }

  const last = settings?.lastResult;

  const sendFailed = Boolean(last && !last.ok);
  const needsAttention = !settings?.smtpConfigured || sendFailed;

  return (
    <div className="space-y-4">
      {needsAttention && (
        <div className="flex flex-wrap items-start gap-3 rounded-lg border border-destructive/40 bg-[#fdf2f2] px-4 py-3">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[13px] font-semibold text-destructive">
              {settings?.smtpConfigured
                ? "寄信失敗，審核結果目前寄不出去"
                : "尚未設定寄件帳號，審核結果目前寄不出去"}
            </p>
            <p className="text-[11px] leading-relaxed text-ink">
              {sendFailed
                ? `最近一次失敗原因：${last?.error?.split("\n")[0]}`
                : "請在下方填入寄件伺服器、帳號與應用程式密碼。"}
              {settings?.smtpHost?.includes("gmail") && (
                <span className="block">
                  Gmail 的「應用程式密碼」是 16 個英文字母；若出現 534
                  Application-specific password required，代表填到了帳號的一般登入密碼。
                </span>
              )}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={testMutation.isPending || emailList.length === 0}
            onClick={() => testMutation.mutate({ adminToken: token })}
          >
            {testMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Mail className="h-3.5 w-3.5" />
            )}
            再測一次
          </Button>
        </div>
      )}

      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">預約人 Email</p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              核准、退回或取消預約時，寄信通知預約人
            </h2>
          </div>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-medium",
              enabled
                ? "bg-lamp-soft text-ink"
                : "bg-[#f3f1ec] text-ink-soft"
            )}
          >
            {enabled ? "已啟用" : "未啟用"}
          </span>
        </div>

        <div className="space-y-4 px-4 py-4">
          <div className="space-y-1.5">
            <Label htmlFor="notify-emails">測試信收件信箱</Label>
            <Input
              id="notify-emails"
              placeholder="例：meeting@company.com, eunice@company.com"
              value={emails}
              maxLength={2000}
              onChange={event => setEmails(event.target.value)}
            />
            <p className="text-[11px] leading-relaxed text-ink-soft">
              可用逗號、分號或空白分隔多個信箱；目前辨識到{" "}
              <span className="font-medium text-ink">{emailList.length}</span>{" "}
              個。
              {invalidTokens.length > 0 && (
                <span className="text-destructive">
                  {" "}
                  格式可能有誤：{invalidTokens.join("、")}
                </span>
              )}
            </p>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-[#faf8f4] px-3 py-2.5">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-[#1f2937]"
              checked={enabled}
              onChange={event => setEnabled(event.target.checked)}
            />
            <span className="text-[12px] leading-relaxed text-ink">
              啟用預約人 Email 通知
              <span className="mt-0.5 block text-[11px] text-ink-soft">
                關閉後仍會正常接受預約，但核准、退回或取消時不會寄 Email 給預約人。管理員的新預約通知請改用「即時通知」頁。
              </span>
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="gap-1.5"
              disabled={!dirty || saveMutation.isPending}
              onClick={() =>
                saveMutation.mutate({
                  adminToken: token,
                  emails,
                  enabled,
                })
              }
            >
              {saveMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              儲存設定
            </Button>
            <Button
              variant="outline"
              className="gap-1.5"
              disabled={testMutation.isPending || emailList.length === 0}
              onClick={() => testMutation.mutate({ adminToken: token })}
            >
              {testMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              寄一封測試信
            </Button>
            {dirty && (
              <span className="text-[11px] text-ink-soft">有未儲存的變更</span>
            )}
          </div>
        </div>
      </section>

      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">寄件管道</p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              寄件帳號（SMTP）— 可在這裡直接修改與測試
            </h2>
          </div>
          {settings?.smtpConfigured ? (
            <span className="flex items-center gap-1 text-[11px] text-ink">
              <CheckCircle2 className="h-3.5 w-3.5" />
              已設定
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[11px] text-destructive">
              <TriangleAlert className="h-3.5 w-3.5" />
              尚未設定
            </span>
          )}
        </div>

        <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="smtp-host">寄件伺服器</Label>
            <Input
              id="smtp-host"
              placeholder="smtp.gmail.com"
              value={smtpHost}
              onChange={event => setSmtpHost(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="smtp-port">連接埠</Label>
            <Input
              id="smtp-port"
              inputMode="numeric"
              placeholder="587"
              value={smtpPort}
              onChange={event => setSmtpPort(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="smtp-user">寄件帳號（完整信箱）</Label>
            <Input
              id="smtp-user"
              autoComplete="off"
              placeholder="lampbook@gmail.com"
              value={smtpUser}
              onChange={event => setSmtpUser(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="smtp-pass">應用程式密碼</Label>
            <Input
              id="smtp-pass"
              type="password"
              autoComplete="new-password"
              placeholder={settings?.hasPassword ? "已設定，留空表示不變更" : "16 碼應用程式密碼"}
              value={smtpPass}
              onChange={event => setSmtpPass(event.target.value)}
            />
            <p
              className={cn(
                "text-[11px] leading-relaxed",
                passLooksValid ? "text-ink-soft" : "text-destructive"
              )}
            >
              {passLength === 0
                ? settings?.hasPassword
                  ? "目前已有密碼，要換再填。"
                  : "Gmail 需先開啟兩步驟驗證，再建立「應用程式密碼」（16 個英文字母）。"
                : `目前輸入 ${passLength} 個字元${passLength === 16 ? "，格式正確" : "，應用程式密碼應為 16 個字母"}`}
            </p>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="smtp-from">寄件人名稱（選填）</Label>
            <Input
              id="smtp-from"
              placeholder="例如 車燈廠會議室 <meeting@company.com>"
              value={smtpFrom}
              onChange={event => setSmtpFrom(event.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          <Button
            className="gap-1.5"
            disabled={!smtpDirty || saveSmtpMutation.isPending || gmailPassWrong}
            onClick={() =>
              saveSmtpMutation.mutate({
                adminToken: token,
                host: smtpHost,
                port: smtpPort,
                user: smtpUser,
                pass: smtpPass.trim().length > 0 ? smtpPass : undefined,
                from: smtpFrom,
              })
            }
          >
            {saveSmtpMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            儲存寄件帳號
          </Button>
          {gmailPassWrong && (
            <span className="text-[11px] leading-snug text-destructive">
              Gmail 應用程式密碼是 16 個字母，你輸入了 {passLength} 個，請重新產生後整段貼上
            </span>
          )}
          <Button
            variant="outline"
            className="gap-1.5"
            disabled={testMutation.isPending || emailList.length === 0}
            onClick={() => testMutation.mutate({ adminToken: token })}
          >
            {testMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Mail className="h-4 w-4" />
            )}
            用目前設定寄測試信
          </Button>
          {smtpDirty && (
            <span className="text-[11px] text-ink-soft">有未儲存的變更</span>
          )}
        </div>

        <dl className="divide-y divide-line/70 border-t border-line text-[12px]">
          <div className="flex flex-wrap gap-2 px-4 py-2.5">
            <dt className="w-24 shrink-0 text-ink-soft">目前寄件人</dt>
            <dd className="min-w-0 flex-1 break-all text-ink">
              {settings?.sender ?? "未設定"}
              {settings?.smtpSource === "env" && (
                <span className="ml-1 text-ink-soft">（來自環境變數）</span>
              )}
            </dd>
          </div>
          <div className="flex flex-wrap gap-2 px-4 py-2.5">
            <dt className="w-24 shrink-0 text-ink-soft">最近一次寄送</dt>
            <dd className="min-w-0 flex-1 text-ink">
              {last ? (
                <span className="flex flex-wrap items-center gap-2">
                  {last.ok ? (
                    <span className="flex items-center gap-1 text-[#0f766e]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      成功
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-destructive">
                      <TriangleAlert className="h-3.5 w-3.5" />
                      {last.error ?? "失敗"}
                    </span>
                  )}
                  <span className="text-ink-soft">
                    {new Date(last.at).toLocaleString("zh-TW", {
                      hour12: false,
                    })}
                    ｜{last.subject}
                  </span>
                </span>
              ) : (
                "本次啟動後尚未寄送"
              )}
            </dd>
          </div>
        </dl>

        <p className="border-t border-line bg-[#faf8f4] px-4 py-2.5 text-[11px] leading-relaxed text-ink-soft">
          應用程式密碼存在資料庫的設定表，只有後台才寫得進去，頁面不會顯示明文。
          寄信失敗不會影響預約本身，失敗原因會顯示在「最近一次寄送」。
          若之後改用 Brevo／Resend 等寄信服務，系統會自動改走 HTTPS API，不需要 SMTP。
        </p>
      </section>

      <section className="instrument-panel overflow-hidden">
        <div className="panel-heading">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <BellRing className="h-4 w-4" />
            通知信內容
          </p>
          <p className="text-[11px] text-ink-soft">每封信都包含以下欄位</p>
        </div>
        <ul className="grid gap-1.5 px-4 py-3 text-[12px] leading-relaxed text-ink-soft sm:grid-cols-2">
          <li>日期與星期（例如 2028-03-15 3月15日（週三））</li>
          <li>開始～結束時間與時長</li>
          <li>會議主題、預約人、與會人數、備註</li>
          <li>修改時附上原本的時間，取消時標示為「預約取消」</li>
        </ul>
      </section>
    </div>
  );
}
