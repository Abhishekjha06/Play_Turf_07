import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useSeo } from "@/hooks/use-seo";
import { MobileShell } from "@/layout/MobileShell";
import { getSupabase, getRecoveryAccessToken } from "@/lib/supabase";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { Label } from "@/ui/label";

export default function ResetPassword() {
  useSeo({ title: "Choose a new password", description: "Choose a new password after verifying a PlayTurf recovery link.", path: "/auth/reset-password", noindex: true });
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void getSupabase().then(async (supabase) => {
      if (!active) return;
      const { data } = supabase.auth.onAuthStateChange(event => {
        if (!active) return;
        if (event === "PASSWORD_RECOVERY") setReady(true);
        if (event === "SIGNED_OUT") setReady(false);
      });
      unsubscribe = () => data.subscription.unsubscribe();
      await supabase.auth.getSession();
      if (active && getRecoveryAccessToken()) setReady(true);
    }).catch(() => {}).finally(() => { if (active) setChecking(false); });
    return () => { active = false; unsubscribe?.(); };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || submitting.current) return;
    if (new TextEncoder().encode(password).length > 72) {
      setError("Choose a password of at most 72 bytes.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const supabase = await getSupabase();
      const { data } = await supabase.auth.getSession();
      if (!data.session || getRecoveryAccessToken() !== data.session.access_token) {
        setReady(false);
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError("Could not update the password. Choose a different password or request a new link.");
        return;
      }
      const { error: logoutError } = await supabase.auth.signOut({ scope: "global" });
      if (logoutError) {
        await supabase.auth.signOut({ scope: "local" });
        toast.warning("Password updated. Other sessions could not be revoked.");
      } else {
        toast.success("Password updated. Sign in with your new password.");
      }
      navigate("/login", { replace: true });
    } catch {
      setError("Could not connect. Try again.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return <MobileShell><main className="mx-auto w-full max-w-md p-5 pt-16">
    <section className="card-panel space-y-5 rounded-3xl p-6">
      <h1 className="text-2xl font-bold">Choose a new password</h1>
      {checking ? <p role="status">Checking your recovery link…</p> : ready ? (
        <form className="space-y-4" onSubmit={submit}>
          <Label htmlFor="recovery-password">New password</Label>
          <Input id="recovery-password" autoComplete="new-password" type="password" minLength={8} required
            value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="w-full" type="submit" disabled={busy}>{busy ? "Updating…" : "Update password"}</Button>
        </form>
      ) : <Link className="text-primary underline" to="/forgot-password">Request a fresh recovery link in this browser</Link>}
    </section>
  </main></MobileShell>;
}
