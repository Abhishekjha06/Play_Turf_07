import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { TermsAcceptance } from "@/components/TermsAcceptance";
import { useSeo } from "@/hooks/use-seo";
import { MobileShell } from "@/layout/MobileShell";
import { refreshUser, signOut } from "@/lib/auth";
import { safeAuthReturn } from "@/lib/email-otp";
import { getSupabase, withTimeout } from "@/lib/supabase";
import { hasCurrentTerms, termsAcceptance } from "@/lib/terms-acceptance";
import { Button } from "@/ui/button";

export default function AcceptTerms() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const destination = safeAuthReturn(params.get("next"));
  const [userId, setUserId] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const submitting = useRef(false);

  useSeo({ title: "Accept Terms of Service | PlayTurf", description: "Review the current PlayTurf Terms of Service.", path: "/auth/accept-terms", noindex: true });

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const supabase = await getSupabase();
        const { data, error } = await withTimeout(supabase.auth.getSession());
        if (!active) return;
        if (error) throw error;
        if (!data.session) navigate("/login", { replace: true, state: { from: destination } });
        else if (hasCurrentTerms(data.session.user)) navigate(destination, { replace: true });
        else setUserId(data.session.user.id);
      } catch {
        if (active) setError("We could not load your account. Check your connection and try again.");
      }
    }
    void load();
    return () => { active = false; };
  }, [destination, loadAttempt, navigate]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!accepted || !userId || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const supabase = await getSupabase();
      const { data, error } = await withTimeout(supabase.auth.getSession());
      if (error || data.session?.user.id !== userId) throw new Error("Account session changed");
      const result = await withTimeout(supabase.auth.updateUser({ data: termsAcceptance() }));
      if (result.error || result.data.user?.id !== userId) throw new Error("Acceptance could not be saved");
      await refreshUser();
      navigate(destination, { replace: true });
    } catch {
      setError("We could not save your acceptance. Check your connection and try again.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <MobileShell>
      <div className="mx-auto max-w-lg px-5 py-12">
        <Link to="/" className="text-sm text-primary underline">PlayTurf home</Link>
        <h1 className="mt-5 font-display text-3xl font-bold">Review the Terms of Service</h1>
        <p className="mt-3 text-muted-foreground">Accept the current Terms of Service to continue with your account.</p>
        <form onSubmit={submit} className="mt-6 space-y-4 rounded-xl border border-border bg-panel p-5">
          <TermsAcceptance checked={accepted} onChange={setAccepted} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {error && !userId && <Button type="button" variant="outline" onClick={() => { setError(""); setLoadAttempt(value => value + 1); }}>Retry</Button>}
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={!accepted || !userId || busy}>{busy ? "Saving…" : "Accept and continue"}</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={async () => {
              await signOut();
              navigate("/login", { replace: true });
            }}>Sign out</Button>
          </div>
        </form>
      </div>
    </MobileShell>
  );
}
