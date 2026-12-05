import { AuthTurnstile, useAuthCaptcha } from "@/components/AuthTurnstile";
import { useSeo } from "@/hooks/use-seo";
import { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { Eye, EyeOff, Mail, Smartphone } from "lucide-react";
import { MobileShell } from "@/layout/MobileShell";
import { BackButton } from "@/layout/BackButton";
import { EmailOtpForm } from "@/pages/EmailOtp";
import { PhoneForm } from "@/pages/PhoneOtp";
import { emailOtpEnabled, safeAuthReturn } from "@/lib/email-otp";
import { getAdminReturn, saveOAuthReturn } from "@/lib/admin-auth-return";
import { getSupabase } from "@/lib/supabase";
import { refreshUser } from "@/lib/auth";
import { prepareSignInProfile } from "@/lib/session-profile";
import { toast } from "sonner";
import { motion } from "framer-motion";
import heroNight from "@/assets/hero-night-turf.webp";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginFormValues } from "@/lib/validations";
import { checkRateLimit, recordRateLimitAttempt } from "@/lib/rate-limit";
import { trackEvent, identifyUser } from "@/lib/analytics";



const Login = ({ method = "email" }: { method?: "email" | "phone" | "email-code" }) => {
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  const adminReturn = getAdminReturn(search);
  const returnTo = adminReturn ?? safeAuthReturn(state?.from);
  const adminQuery = adminReturn ? `?${new URLSearchParams({ next: adminReturn })}` : "";
  const usingPhone = method === "phone";
  const usingEmailCode = method === "email-code" && emailOtpEnabled;
  const methodLink = "flex min-h-11 items-center justify-center gap-2 rounded-xl px-2 py-2 text-sm font-semibold text-soft hover:bg-white/5 aria-[current=true]:bg-primary/15 aria-[current=true]:text-foreground";
  useSeo({
    title: adminReturn ? "Admin Sign In" : "Sign In",
    description: adminReturn ? "Sign in to the PlayTurf admin panel." : "Sign in to book turfs and join games.",
    path: pathname,
    noindex: true,
  });
  const captcha = useAuthCaptcha();
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const submittingRef = useRef(false);
  // Email-confirmation notice + resend state (loading, cooldown countdown)
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    trackEvent("Login Started");
  }, []);

  // Resend-confirmation cooldown countdown; interval cleans itself up when it hits 0.
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(() => {
      setResendCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  const { register, handleSubmit, formState: { errors } } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" }
  });

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const onSubmit = async (data: LoginFormValues) => {
    if (submittingRef.current || (captcha.required && !captcha.token)) return; // synchronous guard — a same-tick double-click must not fire two sign-ins
    submittingRef.current = true;
    setLoading(true);
    saveOAuthReturn();
    try {
      await handleSupabaseLogin(data);
    } finally {
      captcha.reset();
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleSupabaseLogin = async (formData: LoginFormValues) => {
    const email = formData.email.trim().toLowerCase();
    try {
      const isAllowed = await checkRateLimit(email, 'login', 5, 15);
      if (!isAllowed) {
        toast.error("Too many login attempts. Please try again later.");
        return;
      }

      const supabase = await getSupabase();

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: formData.password,
        options: { captchaToken: captcha.token || undefined },
      });

      if (error) throw error;

      // Check if email is verified
      if (!data.user || !data.session) throw new Error("Could not finish signing in. Try again.");
      if (!data.user.email_confirmed_at) {
        setUnconfirmedEmail(email);
        toast.error("Please verify your email first.");
        await supabase.auth.signOut({ scope: "local" });
        return;
      }

      if (!adminReturn) {
        const profile = await prepareSignInProfile(supabase, data.user).catch(() => ({ error: true }));
        if (profile.error) toast.error("Signed in, but your PlayTurf profile could not be prepared.");
      }

      // Synchronise the auth store BEFORE navigating so that
      // ProtectedRoute / AdminRoute / ClientRoute see a valid user
      // immediately (no race with the async onAuthStateChange listener).
      await refreshUser();

      toast.success("Signed in successfully");
      identifyUser(data.user.id, { email });
      trackEvent("Login", { method: "supabase" });
      
      navigate(returnTo, { replace: true });
    } catch (err: any) {
      // Rate-limit accuracy: record ONLY genuine rejections from the Supabase
      // auth API (they carry an HTTP status). Network failures/timeouts carry
      // no status or status 0, and successful logins never reach the catch —
      // so none of those can lock the user out. Single call site = no
      // duplicate writes.
      if (typeof err?.status === "number" && err.status >= 400) {
        await recordRateLimitAttempt(email, 'login').catch(() => {});
      }
      const msg = String(err?.message || "");
      if (msg === "Invalid login credentials") {
        toast.error("Invalid email or password. If you just signed up, please confirm your email first.");
      } else if (/email not confirmed/i.test(msg)) {
        // Fresh signup with "Confirm email" enabled — offer a resend instead of a dead end.
        setUnconfirmedEmail(email);
        toast.error("Please confirm your email first — use the resend link below.");
      } else {
        toast.error(msg || "Something went wrong. Please try again.");
      }
    }
  };

  const handleResendConfirmation = async () => {
    if (!unconfirmedEmail || resending || resendCooldown > 0 || (captcha.required && !captcha.token)) return;
    setResending(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: unconfirmedEmail,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback/`, captchaToken: captcha.token || undefined },
      });
      if (error) throw error;
      setResendCooldown(60); // cooldown before the next resend
      toast.success("Confirmation email sent — check your inbox (and spam folder).");
    } catch (e: any) {
      toast.error(e?.message || "Could not resend the email. Please try again in a minute.");
    } finally {
      captcha.reset();
      setResending(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setGooglePending(true);
    try {
      const supabase = await getSupabase();
      saveOAuthReturn(returnTo);

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback/`, skipBrowserRedirect: true },
      });
      if (error || !data?.url) throw error || new Error("Google sign-in is currently unavailable.");
      trackEvent("Login", { method: "google" });
      window.location.assign(data.url);
    } catch (e: any) {
      saveOAuthReturn();
      setGooglePending(false);
      submittingRef.current = false;
      toast.error(e.message || "Could not start Google sign-in.");
    }
  };



  return (
    <MobileShell>
      <div className="absolute inset-0">
        <img src={heroNight} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover opacity-40" />
        <div className="absolute inset-0 bg-gradient-to-b from-background/60 via-background/85 to-background" />
      </div>

      <div className="relative z-10 px-5 pt-6">
        <BackButton />
      </div>

      <div className="relative z-10 flex flex-col items-center px-5 pb-16 pt-6 text-center sm:pt-10">
        <motion.div initial={prefersReducedMotion ? {} : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <div className="font-display text-4xl font-extrabold">
            <span className="text-foreground">Play</span><span className="neon-text">Turf</span>
          </div>
          <h1 className="mt-3 text-lg font-semibold">{adminReturn ? "Admin sign in" : "Sign in"}</h1>
        </motion.div>

        <motion.div
          initial={prefersReducedMotion ? {} : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="mt-6 w-full max-w-sm"
        >
          <div className="space-y-4">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading || googlePending}
              className="w-full flex items-center justify-center gap-3 bg-white text-black font-semibold rounded-full py-3 text-sm pressable hover:bg-gray-100 transition-colors disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" xmlns="http://www.w3.org/2000/svg">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
              </svg>
              {googlePending ? "Opening Google…" : "Continue with Google"}
            </button>

            <nav aria-label="Sign-in method" className="grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-panel-2/80 p-1">
              <Link to={`/login${adminQuery}`} state={state} aria-current={!usingPhone} className={methodLink}>
                <Mail className="h-4 w-4 shrink-0" aria-hidden="true" /> Email address
              </Link>
              <Link to={`/auth/phone/login${adminQuery}`} state={state} aria-current={usingPhone} className={methodLink}>
                <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" /> Phone number
              </Link>
            </nav>

            {usingPhone ? (
              <section className="space-y-4 rounded-3xl border border-white/10 bg-panel-2/80 p-5 text-left">
                <h2 className="text-lg font-semibold">Sign in with SMS</h2>
                <PhoneForm />
              </section>
            ) : usingEmailCode ? (
              <section className="rounded-3xl border border-white/10 bg-panel-2/80 p-5 text-left">
                <EmailOtpForm mode="login" />
                <Link to={`/login${adminQuery}`} state={state} className="mt-4 inline-block text-sm text-primary underline">
                  Use email and password
                </Link>
              </section>
            ) : (
              <>
                <form onSubmit={handleSubmit(onSubmit)} className="rounded-3xl border border-white/10 bg-panel-2/80 p-5 text-left space-y-3">
                  {method === "email-code" && <p role="status" className="text-sm text-soft">Email codes are currently unavailable. You can sign in with your password.</p>}
                  <div>
                    <label htmlFor="login-email" className="block text-xs font-medium text-soft mb-1">Email Address</label>
                    <input
                      id="login-email"
                      {...register("email")}
                      aria-invalid={errors.email ? "true" : "false"}
                      aria-describedby={errors.email ? "login-email-error" : undefined}
                      className="h-12 w-full rounded-2xl border border-white/10 bg-background px-4 text-sm outline-none focus:border-primary"
                      placeholder="you@example.com"
                      type="email"
                      autoComplete="username"
                    />
                    {errors.email && <p id="login-email-error" className="text-destructive text-xs mt-1 ml-1">{errors.email.message}</p>}
                  </div>

                  <div>
                    <label htmlFor="login-password" className="block text-xs font-medium text-soft mb-1">Password</label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        {...register("password")}
                        aria-invalid={errors.password ? "true" : "false"}
                        aria-describedby={errors.password ? "login-password-error" : undefined}
                        className="h-12 w-full rounded-2xl border border-white/10 bg-background px-4 pr-10 text-sm outline-none focus:border-primary"
                        placeholder="Enter your password"
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-soft hover:text-foreground"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {errors.password && <p id="login-password-error" className="text-destructive text-xs mt-1 ml-1">{errors.password.message}</p>}
                  </div>

                  <div className="flex justify-end mt-2">
                    <Link to="/forgot-password" className="text-xs text-soft hover:text-primary">
                      Forgot Password?
                    </Link>
                  </div>

                  <AuthTurnstile key={captcha.version} onToken={captcha.setToken} />
                  <button
                    type="submit"
                    disabled={loading || googlePending || (captcha.required && !captcha.token)}
                    className="mt-4 w-full bg-foreground text-background font-semibold rounded-full py-3 text-sm pressable disabled:opacity-50"
                  >
                    {loading ? "Signing in..." : "Sign In"}
                  </button>
                  {emailOtpEnabled && <Link to={`/auth/email/login${adminQuery}`} state={state} className="block text-center text-sm text-primary underline">Email me a code</Link>}
                </form>

                {unconfirmedEmail && (
                  <div className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-left">
                    <p className="text-xs leading-relaxed text-amber-200">
                      <span className="font-semibold">{unconfirmedEmail}</span> isn&apos;t confirmed yet.
                      Click the link we emailed you, then sign in.
                    </p>
                    <button
                      type="button"
                      onClick={handleResendConfirmation}
                      disabled={resending || resendCooldown > 0 || (captcha.required && !captcha.token)}
                      className="mt-2 w-full rounded-full border border-amber-400/40 bg-amber-400/15 py-2.5 text-xs font-semibold text-amber-100 pressable disabled:opacity-50"
                    >
                      {resending
                        ? "Resending…"
                        : resendCooldown > 0
                          ? `Resend available in ${resendCooldown}s`
                          : "Resend confirmation email"}
                    </button>
                  </div>
                )}
              </>
            )}

            <p className="text-sm text-soft mt-4">
              Don't have an account?{" "}
              <Link to="/signup" className="text-primary hover:underline">
                Sign Up
              </Link>
            </p>

          </div>
        </motion.div>
      </div>
    </MobileShell>
  );
};

export default Login;
