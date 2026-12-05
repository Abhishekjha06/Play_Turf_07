import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { verifyTotp, listFactors } from "@/admin/admin-mfa";
import { isAdminRole } from "@/admin/admin-rbac";
import { AdminSessionContext, type AdminSession } from "@/admin/admin-session";
import { GlobalErrorBoundary } from "@/components/GlobalErrorBoundary";
import { useAuth } from "@/hooks/use-auth";
import { getSupabase, withTimeout } from "@/lib/supabase";

type Result =
  | { status: "allowed"; session: AdminSession }
  | { status: "signed-out" | "denied" | "mfa" | "unavailable" | "not-configured" };

export function AdminLoading({ label = "Loading Admin Panel…" }: { label?: string }) {
  return <div role="status" className="grid min-h-48 place-items-center p-6 text-sm text-zinc-400">{label}</div>;
}

export function AdminRoute({ children }: { children: (checking: boolean) => ReactNode }) {
  const { user, loading } = useAuth();
  const accountId = user?.user_id;
  const { pathname, search, hash } = useLocation();
  const routePath = pathname.toLowerCase().replace(/\/+$/, "");
  const [attempt, setAttempt] = useState(0);
  const [check, setCheck] = useState<{ accountId: string; routePath: string; attempt: number; result: Result }>();

  useEffect(() => {
    const controller = new AbortController();
    if (!accountId) {
      setCheck(undefined);
      return;
    }
    function finish(result: Result) {
      if (!controller.signal.aborted && accountId) setCheck({ accountId, routePath, attempt, result });
    }
    void (async () => {
      try {
        const supabase = await getSupabase();
        const { data, error, status } = await withTimeout(supabase.rpc("authorize_admin_route", {
          route_path: routePath,
        }).abortSignal(controller.signal));
        if (status === 401) return finish({ status: "signed-out" });
        if (status === 403) return finish({ status: error?.message === "Authenticator verification required" ? "mfa" : "denied" });
        if (error?.code === "PGRST202") return finish({ status: "not-configured" });
        if (error || !data || data.user_id !== accountId || !isAdminRole(data.role) || typeof data.name !== "string") {
          return finish({ status: "unavailable" });
        }
        finish({ status: "allowed", session: data });
      } catch {
        finish({ status: "unavailable" });
      }
    })();
    return () => controller.abort();
  }, [accountId, routePath, attempt]);

  const previous = check?.accountId === accountId ? check?.result : undefined;
  const result = check?.routePath === routePath && check.attempt === attempt ? previous : undefined;
  if ((!loading && !accountId) || result?.status === "signed-out") {
    const returnTo = new URLSearchParams({ next: pathname + search + hash });
    return <Navigate to={`/login?${returnTo}`} replace />;
  }
  const session = result?.status === "allowed" ? result.session
    : !result && previous?.status === "allowed" ? previous.session : undefined;
  if (session) {
    return (
      <AdminSessionContext.Provider value={session}>
        <GlobalErrorBoundary>{children(!result)}</GlobalErrorBoundary>
      </AdminSessionContext.Provider>
    );
  }
  if (!result) {
    return <div className="admin-root grid min-h-dvh place-items-center bg-[#070808]"><AdminLoading label="Verifying admin access…" /></div>;
  }

  const retry = () => setAttempt(value => value + 1);
  return (
    <main className="admin-root grid min-h-dvh place-items-center bg-[#070808] p-6">
      <div className="w-full max-w-sm text-center text-zinc-300">
        {result.status === "mfa" ? <AdminMfaChallenge onVerified={retry} /> : result.status === "denied" ? (
          <>
            <h1 className="text-xl font-bold text-white">Access Denied</h1>
            <p className="mt-2 text-sm">Your account does not have permission to open this admin page.</p>
            {pathname !== "/admin" && <Link to="/admin" className="mt-4 block text-sm underline">Admin overview</Link>}
          </>
        ) : (
          <>
            <h1 className="text-xl font-bold text-white">Could not verify admin access</h1>
            <p className="mt-2 text-sm">
              {result.status === "not-configured" ? "Admin access is awaiting a database update." : "Try again in a moment."}
            </p>
            <button type="button" className="mt-4 rounded-xl bg-teal-500 px-4 py-2 font-semibold text-black" onClick={retry}>Try again</button>
          </>
        )}
        <Link to="/" className="mt-5 block text-sm underline">Back to homepage</Link>
      </div>
    </main>
  );
}

function AdminMfaChallenge({ onVerified }: { onVerified: () => void }) {
  const [factors, setFactors] = useState<Awaited<ReturnType<typeof listFactors>>>();
  const [factorId, setFactorId] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const enrolled = await withTimeout(listFactors());
        if (!active) return;
        const verified = enrolled.filter(item => item.factor_type === "totp" && item.status === "verified");
        setFactors(verified);
        if (verified.length === 0) setError("No verified authenticator is available. Contact a Super Admin.");
      } catch {
        if (!active) return;
        setFactors([]);
        setError("Could not load authenticators. Reopen Admin Panel to try again.");
      }
    })();
    return () => { active = false; };
  }, []);

  const selectedFactor = factorId || factors?.[0]?.id;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (verifying || !selectedFactor) return;
    setVerifying(true);
    setError("");
    try {
      if (await withTimeout(verifyTotp(selectedFactor, code))) {
        setCode("");
        onVerified();
      } else {
        setError("That code was rejected. Try a new code.");
      }
    } catch {
      setError("Could not verify your code. Try again.");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h1 className="text-xl font-bold text-white">Verify your authenticator</h1>
      {!factors && <p role="status" className="mt-3 text-sm">Loading authenticators…</p>}
      {selectedFactor && (
        <>
          {factors && factors.length > 1 && (
            <label className="mt-3 block text-sm">
              Authenticator
              <select value={selectedFactor} disabled={verifying} onChange={event => {
                setFactorId(event.target.value);
                setCode("");
                setError("");
              }} className="mt-2 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-white">
                {factors.map(factor => <option key={factor.id} value={factor.id}>{factor.friendly_name || "Authenticator"}</option>)}
              </select>
            </label>
          )}
          <label htmlFor="admin-code" className="mt-3 block text-sm">Enter the six-digit code from your authenticator app.</label>
          <input id="admin-code" value={code} onChange={event => setCode(event.target.value)}
            inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required
            className="mt-4 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-center text-white" />
          <button disabled={verifying} className="mt-4 rounded-xl bg-teal-500 px-4 py-2 font-semibold text-black">
            {verifying ? "Verifying…" : "Verify code"}
          </button>
        </>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p>}
    </form>
  );
}
