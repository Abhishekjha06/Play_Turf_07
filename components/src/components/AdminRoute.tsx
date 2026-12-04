import { ReactNode, useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/use-auth";
import { getSupabase, withTimeout } from "@/lib/supabase";
import { getAalStatus, listFactors } from "@/admin/admin-mfa";
import { getAccountRole, isAdminRole } from "@/admin/admin-rbac";

interface AdminRouteProps {
    children: ReactNode;
}

/**
 * Admin access guard.
 *
 * Layers (in order):
 *  1. Authenticated session (Supabase getUser — validated JWT via useAuth).
 *  2. Server-derived role from profiles (useAuth.me reads the DB role; the
 *     login path additionally signs non-admins out server-side).
 *  3. Suspended administrator check (profiles.is_suspended — migration).
 *  4. MFA step-up: when TOTP factors are enrolled, the session must be AAL2.
 *
 * The RLS policies in supabase_admin_rbac.sql remain the real boundary.
 */
export function AdminRoute({ children }: AdminRouteProps) {
    const { user, loading } = useAuth();
    const location = useLocation();
    const loginUrl = `/admin/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    const [attempt, setAttempt] = useState(0);
    const [check, setCheck] = useState<{
        account: typeof user;
        attempt: number;
        status: "allowed" | "denied" | "suspended" | "mfa" | "unavailable" | "migration";
    } | null>(null);

    useEffect(() => {
        let cancelled = false;
        if (!user || !isAdminRole(user.role)) return;
        const finish = (status: NonNullable<typeof check>["status"]) => {
            if (!cancelled) setCheck({ account: user, attempt, status });
        };
        void (async () => {
            try {
                const supabase = await getSupabase();
                const { data: { user: account }, error: authError } = await withTimeout(supabase.auth.getUser());
                if (authError) throw authError;
                if (!account || account.id !== user.user_id) return finish("denied");
                const { data: profile, error } = await withTimeout(supabase
                    .from("profiles")
                    .select("role, is_suspended")
                    .eq("id", user.user_id)
                    .maybeSingle());
                if (error?.code === "42703" || error?.code === "PGRST204") return finish("migration");
                if (error || !profile) throw error || new Error("Admin profile unavailable");
                if (!isAdminRole(getAccountRole(account, profile.role))) return finish("denied");
                if (profile.is_suspended) return finish("suspended");
                const factors = await withTimeout(listFactors());
                if (factors.some((f) => f.status === "verified")) {
                    const aal = await withTimeout(getAalStatus());
                    if (aal.current !== "aal2") return finish("mfa");
                }
                finish("allowed");
            } catch {
                finish("unavailable");
            }
        })();
        return () => { cancelled = true; };
    }, [user, attempt]);

    const status = check?.account === user && check.attempt === attempt ? check.status : null;
    if (loading || (user && isAdminRole(user.role) && !status)) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-background">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            </div>
        );
    }

    if (!user) {
        return (
            <Navigate
                to={loginUrl}
                replace
            />
        );
    }

    if (!isAdminRole(user.role) || status === "denied") {
        return (
            <div className="admin-root grid min-h-dvh place-items-center bg-[#050606] p-5">
                <div className="max-w-sm text-center">
                    <h1 className="text-xl font-bold text-white">Administrator account required</h1>
                    <p className="mt-2 text-sm text-zinc-400">
                        Sign in with the verified email assigned an administrator role in PlayTurf.
                    </p>
                    <Link to={loginUrl} className="mt-6 inline-block rounded-xl bg-teal-500 px-5 py-2.5 text-sm font-semibold text-[#04110e]">
                        Sign in with an admin account
                    </Link>
                    <Link to="/" className="mt-4 block text-sm text-zinc-300 underline">
                        Back to bookings
                    </Link>
                </div>
            </div>
        );
    }

    if (status === "unavailable" || status === "migration") {
        return (
            <div className="admin-root min-h-screen grid place-items-center bg-[#070808] p-6">
                <div className="max-w-sm text-center">
                    <h1 className="text-xl font-black text-white">Could not verify admin access</h1>
                    <p className="mt-2 text-sm text-zinc-400">
                        {status === "migration"
                            ? "Apply supabase_admin_rbac.sql to the Supabase project for this app, then try again."
                            : "Check your connection and try again."}
                    </p>
                    <button type="button" onClick={() => setAttempt((value) => value + 1)} className="mt-6 rounded-xl bg-teal-500 px-5 py-2.5 font-semibold text-[#04110e]">
                        Try again
                    </button>
                </div>
            </div>
        );
    }

    if (status === "suspended") {
        return (
            <div className="admin-root min-h-screen grid place-items-center bg-[#070808] p-6">
                <div className="text-center">
                    <h1 className="text-xl font-black text-white">Administrator account suspended</h1>
                    <p className="mt-2 max-w-sm text-sm text-zinc-400">
                        This administrator account has been suspended. Contact a Super Admin.
                    </p>
                </div>
            </div>
        );
    }

    if (status === "mfa") {
        return (
            <div className="admin-root min-h-screen grid place-items-center bg-[#070808] p-6">
                <div className="max-w-sm text-center">
                    <h1 className="text-xl font-black text-white">Two-factor verification required</h1>
                    <p className="mt-2 text-sm text-zinc-400">
                        Your account has an authenticator enrolled, but this session is not MFA-verified.
                        Sign in again through <b className="text-teal-300">/admin/login</b> and complete the code challenge.
                    </p>
                    <a href={loginUrl} className="mt-6 inline-block rounded-xl bg-teal-500 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-[#04110e]">
                        Go to secure sign-in
                    </a>
                </div>
            </div>
        );
    }

    return <>{children}</>;
}
