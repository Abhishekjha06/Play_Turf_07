import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AuthTurnstile, turnstileConfigured } from "@/components/AuthTurnstile";
import { OtpInput } from "@/components/OtpInput";
import { TermsAcceptance } from "@/components/TermsAcceptance";
import { useSeo } from "@/hooks/use-seo";
import { MobileShell } from "@/layout/MobileShell";
import { refreshUser } from "@/lib/auth";
import { emailOtpEnabled, EmailOtpError, otpRequest, safeAuthReturn } from "@/lib/email-otp";
import { getAdminReturn, saveOAuthReturn } from "@/lib/admin-auth-return";
import { getSupabase } from "@/lib/supabase";
import { hasCurrentTerms, termsAcceptance, termsAcceptancePath } from "@/lib/terms-acceptance";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { Label } from "@/ui/label";

type Mode = "login" | "register";
const emptyCode = () => Array<string>(6).fill("");
const labels: Record<Mode, string> = {
  login: "Sign in with an email code",
  register: "Create your PlayTurf account",
};
const messages: Record<string, string> = {
  invalid: "Check your email address and try again.",
  expired: "This challenge has expired. Request a new code.",
  code: "That code is incorrect, expired, or already used.",
  limited: "Too many code requests. Wait before trying again.",
  locked: "Too many attempts. Verification is temporarily locked.",
  captcha: "Complete the security check again.",
  network: "Check your connection and try again.",
  unavailable: "Verification is temporarily unavailable. Try again shortly.",
};

export default function EmailOtp() {
  const location = useLocation();
  useSeo({ title: labels.register, description: "Verify your PlayTurf email address.", path: location.pathname, noindex: true });
  if (!emailOtpEnabled) return <Navigate to="/signup" state={location.state} replace />;

  return (
    <MobileShell>
      <div className="mx-auto flex min-h-[75dvh] w-full max-w-md items-center px-4 py-10">
        <section className="card-panel w-full rounded-3xl p-5 sm:p-8">
          <Link to="/" aria-label="PlayTurf home"><img width="58" height="58" src="/playturf-logo.webp" alt="PlayTurf" /></Link>
          <h1 className="mb-5 mt-4 text-2xl font-bold">{labels.register}</h1>
          <EmailOtpForm mode="register" />
          <Link to="/signup" state={location.state} className="mt-5 inline-block text-sm text-primary underline">Register with a password</Link>
        </section>
      </div>
    </MobileShell>
  );
}

export function EmailOtpForm({ mode }: { mode: Mode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const adminReturn = mode === "login" ? getAdminReturn(location.search) : undefined;
  const requestMode = mode === "login" && !adminReturn ? "continue" : mode;

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState(emptyCode);
  const [captcha, setCaptcha] = useState("");
  const [widgetVersion, setWidgetVersion] = useState(0);
  const [resendOpen, setResendOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [lockUntil, setLockUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const submitting = useRef(false);
  const captchaError = useCallback(() => setError(messages.captcha), []);

  useEffect(() => {
    if (now >= Math.max(cooldown, lockUntil)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timer);
  }, [now, cooldown, lockUntil]);

  const run = async (task: () => Promise<void>) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (failure) {
      const problem = failure instanceof EmailOtpError ? failure : new EmailOtpError("unavailable");
      setError(messages[problem.code] || messages.unavailable);
      if (problem.retryAfter > 0) {
        const time = Date.now();
        setNow(time);
        if (problem.code === "locked") setLockUntil(time + problem.retryAfter * 1000);
        else setCooldown(time + problem.retryAfter * 1000);
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const send = () => run(async () => {
    if (mode === "register" && !acceptedTerms) return;
    if (!captcha) throw new EmailOtpError("captcha");
    if (Date.now() < cooldown) return;
    try {
      const destination = email.trim().toLowerCase();
      const result = await otpRequest<{ challenge: string; retryAfter: number }>({
        action: "send", mode: requestMode, email: destination, captcha,
        ...(mode === "register" ? { name: name.trim() } : {}),
      });
      if (!result?.challenge || !Number.isFinite(result.retryAfter)) throw new EmailOtpError("unavailable");
      const time = Date.now();
      setNow(time);
      setCooldown(time + result.retryAfter * 1000);
      setChallenge(result.challenge);
      setEmail(destination);
      setCode(emptyCode());
      setResendOpen(false);
      setNotice("If this address can receive a code, it should arrive shortly. Check spam if needed.");
    } finally {
      setCaptcha("");
      setWidgetVersion(value => value + 1);
    }
  });

  const verify = () => run(async () => {
    if (!challenge || !/^\d{6}$/.test(code.join("")) || Date.now() < lockUntil) return;
    const result = await otpRequest<{ access_token?: string; refresh_token?: string }>({
      action: "verify", mode: requestMode, email, challenge, code: code.join(""),
    });
    setCode(emptyCode());
    if (!result.access_token || !result.refresh_token) throw new EmailOtpError("unavailable");
    const supabase = await getSupabase();
    const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
      access_token: result.access_token, refresh_token: result.refresh_token,
    });
    if (sessionError || !sessionData.session || !sessionData.user?.email_confirmed_at) throw new EmailOtpError("unavailable");
    saveOAuthReturn();
    const { data: created, error: profileError } = adminReturn
      ? { data: false, error: null } : await supabase.rpc("ensure_email_otp_profile");
    if (profileError) toast.error("Signed in, but your profile could not be prepared.");
    let needsAcceptance = !adminReturn && !hasCurrentTerms(sessionData.user);
    if (needsAcceptance && mode === "register" && acceptedTerms) {
      const saved = await supabase.auth.updateUser({ data: termsAcceptance() }).catch(() => null);
      needsAcceptance = !saved?.data.user || Boolean(saved.error);
    }
    await refreshUser();
    toast.success("Email verified");
    const from = safeAuthReturn(location.state?.from);
    const destination = adminReturn ?? (created && from === "/" ? "/avatar" : from);
    navigate(needsAcceptance ? termsAcceptancePath(destination) : destination, { replace: true });
  });

  const changeEmail = () => {
    setChallenge("");
    setCode(emptyCode());
    setResendOpen(false);
    setNotice("");
    setAcceptedTerms(false);
    setError("");
    setCaptcha("");
    setWidgetVersion(value => value + 1);
  };

  const remaining = Math.max(0, Math.ceil((cooldown - now) / 1000));
  const locked = Math.max(0, Math.ceil((lockUntil - now) / 1000));
  const requestStep = !challenge || resendOpen;
  const [local, domain] = email.split("@");
  const destination = domain ? local.slice(0, 1) + "•••@" + domain : "";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (requestStep) void send();
    else void verify();
  };

  return (
    <>
      {(challenge || mode === "login") && <h2 className="mb-3 text-lg font-semibold">
        {challenge ? "Verify your email" : labels.login}
      </h2>}
      {challenge && <p className="mb-4 text-sm text-muted-foreground">
        {resendOpen ? `Request a new code for ${destination}.` : `Enter the six-digit code from your email at ${destination}.`}
      </p>}
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="space-y-4">
          {requestStep ? (
            <>
              {!challenge && (
                <>
                  {mode === "register" && <div className="space-y-2">
                    <Label htmlFor="otp-name">Full name</Label>
                    <Input id="otp-name" autoComplete="name" required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} />
                  </div>}
                  <div className="space-y-2">
                    <Label htmlFor="otp-email">Email address</Label>
                    <Input id="otp-email" type="email" autoComplete="email" placeholder="you@gmail.com" required maxLength={254}
                      value={email} onChange={e => setEmail(e.target.value)} data-sentry-mask className="ph-no-capture" />
                  </div>
                </>
              )}
              <AuthTurnstile key={widgetVersion} onToken={setCaptcha} onError={captchaError} />
              {mode === "register" && !challenge && <TermsAcceptance checked={acceptedTerms} onChange={setAcceptedTerms} />}
              {!turnstileConfigured && <p role="alert" className="text-sm text-destructive">{messages.unavailable}</p>}
              </>
          ) : <OtpInput value={code} onChange={setCode} />}
        </fieldset>
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button className="w-full" type="submit" disabled={busy || (requestStep ? !captcha || remaining > 0 || (mode === "register" && !acceptedTerms) : code.some(digit => !digit) || locked > 0)}>
          {busy ? "Please wait…" : !requestStep ? "Verify and continue"
            : remaining ? `Send available in ${remaining}s` : challenge ? "Resend code" : "Send code"}
        </Button>
      </form>
      {challenge && <div className="mt-4 flex flex-wrap justify-between gap-3 text-sm">
        <Button variant="link" className="h-auto p-0" disabled={busy} onClick={changeEmail}>Change email</Button>
        <Button variant="link" className="h-auto p-0" disabled={busy || (!resendOpen && remaining > 0)}
          onClick={() => { setCaptcha(""); setResendOpen(value => !value); }}>
          {resendOpen ? "Back to verification" : remaining ? `Resend in ${remaining}s` : "Resend code"}
        </Button>
      </div>}
    </>
  );
}
