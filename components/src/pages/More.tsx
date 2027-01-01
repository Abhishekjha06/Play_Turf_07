import { useSeo } from "@/hooks/use-seo";
import { Link } from "react-router-dom";
import { MobileShell } from "@/layout/MobileShell";
import { AppHeader } from "@/layout/AppHeader";
import { BottomNav } from "@/layout/BottomNav";
import { useAuth } from "@/hooks/use-auth";
import { signOut } from "@/lib/auth";
import { useSyncExternalStore } from "react";
import { analyticsAllowed, analyticsConfigured, browserAllowsAnalytics, setAnalyticsConsent, subscribeAnalyticsConsent } from "@/lib/analytics-consent";

import {
  LogOut,
  Bell,
  FileText,
  ChevronRight,
  UserCircle2,
  Palette,
  Trophy,
  Smile,
  MapPin,
  Activity,
  BookOpen,
  Radio,
} from "lucide-react";
import { toast } from "sonner";

const More = () => {
  useSeo({ title: "Account & Settings", description: "Manage your PlayTurf account.", path: "/more", noindex: true });

  const { user } = useAuth();
  const shareAnalytics = useSyncExternalStore(subscribeAnalyticsConsent, analyticsAllowed);

  const menuItems = [
    ...(user ? [{ label: "Email address", icon: UserCircle2, to: "/account/email" }] : []),
    ...(user ? [{ label: "Verify phone number", icon: UserCircle2, to: "/account/phone" }] : []),
    { label: "Choose Avatar", icon: Smile, to: "/avatar" },
    { label: "App Appearance", icon: Palette, to: "/theme" },
    { label: "Tournaments", icon: Trophy, to: "/tournaments" },
    { label: "ScoreRoom", icon: Radio, to: "/score-room" },
    { label: "Browse Turfs", icon: MapPin, to: "/turfs" },
    { label: "Sports Directory", icon: Activity, to: "/sports" },
    { label: "Playing Guides", icon: BookOpen, to: "/blog" },
  ];

  const handleSignOut = async () => {
    try {
      await signOut();
      toast.success("Signed out");
    } catch {
      toast.error("Couldn’t sign out. Please try again.");
    }
  };

  return (
    <MobileShell>
      <AppHeader />

      {/* ── Profile card ─────────────────────────────────────────── */}
      <section className="px-4 mt-4">
        <div className="card-panel rounded-3xl p-4 flex items-center gap-3">
          <div className="h-14 w-14 rounded-full bg-gradient-neon text-primary-foreground grid place-items-center font-bold text-xl">
            {user ? (
              (user.name[0] ?? "U").toUpperCase()
            ) : (
              <UserCircle2 className="h-6 w-6" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-sm">{user?.name ?? "Guest"}</p>
            <p className="text-xs text-muted2 truncate">
              {user?.email ?? "Sign in to start booking"}
            </p>
          </div>
          {!user && (
            <Link
              to="/login"
              className="bg-primary text-primary-foreground rounded-full px-4 py-2 text-xs font-semibold shadow-neon"
            >
              Sign in
            </Link>
          )}
        </div>
      </section>

      {/* ── Menu links ───────────────────────────────────────────── */}
      <section className="px-4 mt-5 flex flex-col gap-2">
        {menuItems.map((it) => (
          <Link key={it.label} to={it.to}
            className="card-panel rounded-2xl px-4 py-3 flex items-center gap-3 pressable text-left w-full"
          >
            <div className="h-9 w-9 rounded-full bg-panel-3 grid place-items-center">
              <it.icon className="h-4 w-4 text-primary" />
            </div>
            <span className="flex-1 text-sm">{it.label}</span>
            <ChevronRight className="h-4 w-4 text-muted2" />
          </Link>
        ))}

        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("open_notifications"))}
          className="card-panel rounded-2xl px-4 py-3 flex items-center gap-3 pressable text-left w-full"
        >
          <div className="h-9 w-9 rounded-full bg-panel-3 grid place-items-center">
            <Bell className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <span className="flex-1 text-sm">Notifications</span>
          <ChevronRight className="h-4 w-4 text-muted2" aria-hidden="true" />
        </button>

        <Link to="/terms" className="card-panel rounded-2xl px-4 py-3 flex items-center gap-3 pressable">
          <div className="h-9 w-9 rounded-full bg-panel-3 grid place-items-center">
            <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <span className="flex-1 text-sm">Terms of Service</span>
          <ChevronRight className="h-4 w-4 text-muted2" aria-hidden="true" />
        </Link>

        {analyticsConfigured && (
          <label className="card-panel rounded-2xl px-4 py-3 flex min-h-11 items-center gap-3 text-sm">
            <span className="flex-1">Share optional usage analytics</span>
            <input type="checkbox" className="h-5 w-5 accent-primary" checked={shareAnalytics}
              disabled={!browserAllowsAnalytics()} onChange={event => setAnalyticsConsent(event.target.checked)} />
          </label>
        )}

        {/* Sign out (for logged-in users) */}
        {user && (
          <button
            onClick={handleSignOut}
            className="card-panel rounded-2xl px-4 py-3 flex items-center gap-3 pressable text-left"
            data-testid="logout-btn"
          >
            <div className="h-9 w-9 rounded-full bg-destructive/15 grid place-items-center">
              <LogOut className="h-4 w-4 text-destructive" />
            </div>
            <span className="flex-1 text-sm">Log out</span>
          </button>
        )}
      </section>

      <div className="h-6" />
      <BottomNav />
    </MobileShell>
  );
};

export default More;
