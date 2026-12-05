import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/use-auth";
import { useSeo } from "@/hooks/use-seo";
import { MobileShell } from "@/layout/MobileShell";
import { getSupabase } from "@/lib/supabase";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { Label } from "@/ui/label";

export default function EmailSettings() {
  const { user, loading } = useAuth();
  useSeo({ title: "Email address", description: "View or change the email address on your PlayTurf account.", path: "/account/email", noindex: true });
  const [account, setAccount] = useState<{ email: string; verified: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(false);

  useEffect(() => {
    let active = true;
    if (user) void getSupabase().then(supabase => supabase.auth.getUser()).then(({ data, error: authError }) => {
      if (!active) return;
      if (authError || data.user?.id !== user.user_id) {
        setError("Could not load your email address.");
        return;
      }
      setAccount({ email: data.user.email || "", verified: Boolean(data.user.email_confirmed_at) });
    }).catch(() => { if (active) setError("Could not load your email address."); });
    return () => { active = false; };
  }, [user]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (request.current || !account || !user) return;
    request.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const supabase = await getSupabase();
      const { data } = await supabase.auth.getUser();
      if (data.user?.id !== user.user_id) throw new Error();
      const next = email.trim().toLowerCase();
      if (next === account.email.toLowerCase()) {
        setError("Enter a different email address.");
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser(
        { email: next }, { emailRedirectTo: window.location.origin + "/auth/callback/" },
      );
      if (updateError && !["email_exists", "user_already_exists"].includes(updateError.code || "")) throw updateError;
      setMessage("If this address can be used, Supabase will email confirmation links. Check both your current and new inboxes.");
      setEmail("");
    } catch {
      setError("Could not request an email change. Try again shortly.");
    } finally {
      request.current = false;
      setBusy(false);
    }
  };

  if (!loading && !user) return <Navigate to="/login" replace state={{ from: "/account/email" }} />;
  return (
    <MobileShell>
      <main className="mx-auto w-full max-w-md p-5 pt-16">
        <section className="card-panel space-y-5 rounded-3xl p-6">
          <Link to="/more" className="text-sm text-primary underline">Back to account</Link>
          <h1 className="text-2xl font-bold">Email address</h1>
          {account ? <>
            <p className="break-all text-sm">{account.email || "No email address"} · {account.verified ? "Verified" : "Unverified"}</p>
            <form className="space-y-4" onSubmit={submit}>
              <Label htmlFor="change-email">New email address</Label>
              <Input id="change-email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={e => setEmail(e.target.value)} disabled={busy} />
              <Button className="w-full" type="submit" disabled={busy}>{busy ? "Sending…" : "Send confirmation"}</Button>
            </form>
          </> : !error && <p role="status">Loading email settings…</p>}
          {message && <p role="status" className="text-sm">{message}</p>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </section>
      </main>
    </MobileShell>
  );
}
