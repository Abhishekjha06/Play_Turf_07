import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AuthTurnstile, useAuthCaptcha } from "@/components/AuthTurnstile";
import { OtpInput } from "@/components/OtpInput";
import { useAuth } from "@/hooks/use-auth";
import { useSeo } from "@/hooks/use-seo";
import { MobileShell } from "@/layout/MobileShell";
import { getAdminReturn, saveOAuthReturn } from "@/lib/admin-auth-return";
import { getUser, refreshUser } from "@/lib/auth";
import { safeAuthReturn } from "@/lib/email-otp";
import { normalizeLoginPhone, phoneCodeError, sendPhoneCode, verifyPhoneCode } from "@/lib/phone-otp";
import { prepareSignInProfile } from "@/lib/session-profile";
import { getSupabase, withTimeout } from "@/lib/supabase";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { Label } from "@/ui/label";

const emptyCode = () => Array<string>(6).fill("");

export default function PhoneOtp({ mode }: { mode: "login" | "account" }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  const accountId = mode === "account" ? user?.user_id : undefined;
  useSeo({
    title: mode === "account" ? "Verify phone number" : "Sign in with SMS",
    description: "Verify a mobile number on your PlayTurf account with an SMS code.",
    path: location.pathname,
    noindex: true,
  });
  if (mode === "account" && !accountId) {
    if (loading) return <MobileShell><p role="status" className="p-6">Loading account…</p></MobileShell>;
    return <Navigate to="/login" replace state={{ from: "/account/phone" }} />;
  }
  return <PhoneForm key={accountId ?? "login"} accountId={accountId} />;
}

function PhoneForm({ accountId }: { accountId?: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const next = getAdminReturn(location.search);
  const backToLogin = next ? `/login?${new URLSearchParams({ next })}` : "/login";
  const captcha = useAuthCaptcha();
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [verifiedPhone, setVerifiedPhone] = useState("");
  const [code, setCode] = useState(emptyCode);
  const [now, setNow] = useState(Date.now);
  const [resendAt, setResendAt] = useState(0);
  const [verifyAt, setVerifyAt] = useState(0);
  const [resending, setResending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(false);
  const sending = !sentTo || resending;
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const verifyingLocked = now < verifyAt;
  const captchaNeeded = !accountId && captcha.required;

  useEffect(() => {
    if (now >= Math.max(resendAt, verifyAt)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [resendAt, verifyAt, now]);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    void getSupabase().then(client => withTimeout(client.auth.getUser())).then(({ data, error: authError }) => {
      if (!active) return;
      if (authError || data.user?.id !== accountId) throw authError || new Error();
      if (data.user.phone_confirmed_at && data.user.phone) {
        setVerifiedPhone("+" + data.user.phone.replace(/^\+/, ""));
      }
    }).catch(() => {
      if (active) setError("Could not load your verified phone number.");
    });
    return () => { active = false; };
  }, [accountId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const destination = sentTo || normalizeLoginPhone(phone);
    const time = Date.now();
    if (!destination) {
      setError("Enter a valid mobile number, including the country code for numbers outside India.");
      return;
    }
    if (sending ? time < resendAt || (captchaNeeded && !captcha.token) : time < verifyAt || code.some(digit => !digit)) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (sending) {
        await sendPhoneCode(destination, captcha.token || undefined, accountId);
        const sentAt = Date.now();
        setNow(sentAt);
        setResendAt(sentAt + 60_000);
        setSentTo(destination);
        setResending(false);
        setCode(emptyCode());
        setMessage(accountId ? "Enter the SMS code to finish verifying your number."
          : "If this number is linked to your PlayTurf account, an SMS code will arrive shortly.");
      } else {
        const verified = await verifyPhoneCode(destination, code.join(""), accountId);
        setCode(emptyCode());
        if (accountId) {
          setVerifiedPhone(destination);
          setSentTo("");
          setPhone("");
          setMessage("Phone number verified. You can now use it to sign in.");
        } else {
          saveOAuthReturn();
          if (!next) {
            const profile = await getSupabase().then(supabase => prepareSignInProfile(supabase, verified)).catch(() => ({ error: true }));
            if (profile.error) toast.error("Signed in, but your PlayTurf profile could not be prepared.");
          }
          await refreshUser();
          if (getUser()?.user_id !== verified.id) throw new Error("Could not finish signing in. Please try again.");
          toast.success("Signed in successfully");
          navigate(next ?? safeAuthReturn(location.state?.from), { replace: true });
        }
      }
    } catch (failure) {
      const problem = phoneCodeError(failure, !sending);
      setError(problem.message);
      if (problem.rateLimited) {
        const blockedAt = Date.now();
        setNow(blockedAt);
        if (sending) setResendAt(blockedAt + 60_000);
        else setVerifyAt(blockedAt + 60_000);
      }
    } finally {
      if (sending) captcha.reset();
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <MobileShell>
      <main className="mx-auto flex min-h-[75dvh] w-full max-w-md items-center px-4 py-10">
        <section className="card-panel w-full space-y-4 rounded-3xl p-5 sm:p-8">
          <Link className="text-sm text-primary underline" to={accountId ? "/more" : backToLogin} state={location.state}>
            {accountId ? "Back to account" : "Other sign-in options"}
          </Link>
          <h1 className="text-2xl font-bold">{accountId ? "Verify phone number" : "Sign in with SMS"}</h1>
          {verifiedPhone && <p className="text-sm">Verified number {verifiedPhone}</p>}
          {sentTo ? <p className="text-sm text-muted-foreground">SMS code for {sentTo.slice(0, 3)} •••• {sentTo.slice(-4)}</p>
            : !accountId && <p className="text-sm text-muted-foreground">Use the number you verified in your PlayTurf account.</p>}
          <form className="space-y-4" onSubmit={submit}>
            <fieldset className="space-y-2" disabled={busy}>
              {!sentTo && <>
                <Label htmlFor="otp-phone">Mobile number</Label>
                <Input id="otp-phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" maxLength={30}
                  value={phone} onChange={event => setPhone(event.target.value)} data-sentry-mask className="ph-no-capture" required />
              </>}
              {sending ? !accountId && <AuthTurnstile key={captcha.version} onToken={captcha.setToken} />
                : <OtpInput value={code} onChange={setCode} />}
            </fieldset>
            {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy || (sending ? wait > 0 || (captchaNeeded && !captcha.token) : verifyingLocked || code.some(digit => !digit))}>
              {busy ? "Please wait…" : sending ? wait > 0 ? `Send available in ${wait}s` : sentTo ? "Resend code" : "Send SMS code" : "Verify SMS code"}
            </Button>
          </form>
          {sentTo && <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="link" className="h-auto p-0" disabled={busy} onClick={() => {
              setSentTo(""); setCode(emptyCode()); setMessage(""); setError(""); setResending(false); captcha.reset();
            }}>Change number</Button>
            <Button type="button" variant="link" className="h-auto p-0" disabled={busy || (!resending && wait > 0)} onClick={() => {
              setResending(value => !value); setError(""); captcha.reset();
            }}>{resending ? "Back to verification" : wait > 0 ? `Resend in ${wait}s` : "Resend code"}</Button>
          </div>}
        </section>
      </main>
    </MobileShell>
  );
}
