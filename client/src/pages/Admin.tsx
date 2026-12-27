import { useState } from "react";
import {
  ArrowLeft,
  BarChart3,
  BellRing,
  CalendarCheck,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
} from "lucide-react";
import { Link } from "wouter";
import { useBookingPeriod } from "@/hooks/useBookingPeriod";
import { AdminBookings } from "@/components/admin/AdminBookings";
import { AdminLocks } from "@/components/admin/AdminLocks";
import { AdminNotify } from "@/components/admin/AdminNotify";
import { AdminOverview } from "@/components/admin/AdminOverview";
import { AdminPush } from "@/components/admin/AdminPush";
import { BrandMark } from "@/components/booking/BrandMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clearAdminToken, getAdminToken, setAdminToken } from "@/lib/admin";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

type Tab = "overview" | "bookings" | "locks" | "push" | "notify";

const TABS: Array<{ key: Tab; label: string; icon: typeof BarChart3 }> = [
  { key: "overview", label: "彙整報表", icon: BarChart3 },
  { key: "bookings", label: "預約管理", icon: CalendarCheck },
  { key: "locks", label: "日期鎖定", icon: Lock },
  { key: "push", label: "即時通知", icon: BellRing },
  { key: "notify", label: "通知設定", icon: BellRing },
];

function AdminUnlock({ onUnlocked }: { onUnlocked: (token: string) => void }) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const unlock = trpc.admin.unlock.useMutation({
    onSuccess: data => {
      setError(null);
      onUnlocked(data.token);
    },
    onError: err => setError(err.message),
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!passcode.trim()) {
      setError("請輸入管理密碼");
      return;
    }
    unlock.mutate({ passcode: passcode.trim() });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper grid-texture px-4">
      <div className="w-full max-w-sm">
        <div className="mb-5 flex items-center gap-3">
          <BrandMark />
          <div>
            <p className="text-[10px] font-medium tracking-[0.24em] text-ink-soft uppercase">
              Headlamp Factory
            </p>
            <p className="text-sm font-bold text-ink">
              車燈廠 · 會議室後台
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="instrument-panel overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <p className="eyebrow">管理入口</p>
            <h1 className="mt-1 text-lg font-bold text-ink">輸入管理密碼</h1>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
              後台可修改與刪除任何預約、檢視彙整報表，並鎖定特定日期不開放預約。
            </p>
          </div>

          <div className="space-y-3 px-5 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-passcode">管理密碼</Label>
              <Input
                id="admin-passcode"
                type="password"
                autoFocus
                autoComplete="current-password"
                placeholder="請輸入課內管理密碼"
                value={passcode}
                onChange={event => setPasscode(event.target.value)}
              />
            </div>
            {error && (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
                {error}
              </p>
            )}
            <Button
              type="submit"
              className="w-full gap-2"
              disabled={unlock.isPending}
            >
              {unlock.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              進入後台
            </Button>
            <Link
              href="/"
              className="block text-center text-[11px] text-ink-soft hover:text-ink"
            >
              回到預約月曆
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Admin() {
  const [token, setToken] = useState<string | null>(() => getAdminToken());
  const [tab, setTab] = useState<Tab>("overview");
  const period = useBookingPeriod();

  const handleUnlocked = (value: string) => {
    setAdminToken(value);
    setToken(value);
  };

  const handleLogout = () => {
    clearAdminToken();
    setToken(null);
  };

  if (!token) return <AdminUnlock onUnlocked={handleUnlocked} />;

  return (
    <div className="min-h-screen bg-paper grid-texture">
      <header className="sticky top-0 z-20 border-b border-line bg-panel/95 backdrop-blur">
        <div className="container flex flex-wrap items-center gap-3 py-3">
          <BrandMark />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium tracking-[0.24em] text-ink-soft uppercase">
              Admin Console · {period.year}
            </p>
            <h1 className="truncate text-base font-bold leading-tight text-ink sm:text-lg">
              車燈廠 會議室後台
            </h1>
          </div>

          <Link href="/">
            <Button variant="outline" size="sm" className="gap-1.5">
              <ArrowLeft className="h-3.5 w-3.5" />
              回到月曆
            </Button>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-ink-soft"
            onClick={handleLogout}
          >
            <LogOut className="h-3.5 w-3.5" />
            登出後台
          </Button>
        </div>

        <div className="border-t border-line bg-[#faf8f4]">
          <div className="container flex gap-1 overflow-x-auto py-1.5">
            {TABS.map(item => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded px-3 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-ink text-paper"
                      : "text-ink-soft hover:bg-paper hover:text-ink"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="container py-4 sm:py-6">
        {tab === "overview" && <AdminOverview />}
        {tab === "bookings" && (
          <AdminBookings token={token} onUnauthorized={handleLogout} />
        )}
        {tab === "locks" && (
          <AdminLocks token={token} onUnauthorized={handleLogout} />
        )}
        {tab === "push" && (
          <AdminPush token={token} onUnauthorized={handleLogout} />
        )}
        {tab === "notify" && (
          <AdminNotify token={token} onUnauthorized={handleLogout} />
        )}

        <footer className="mt-8 border-t border-line pt-4 text-[11px] leading-relaxed text-ink-soft">
          後台操作會直接寫入課內共用資料庫，所有同仁的月曆會同步更新。鎖定日期只阻止新的預約，當天既有的預約仍會保留。
        </footer>
      </main>
    </div>
  );
}
