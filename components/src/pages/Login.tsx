import { AuthTurnstile, useAuthCaptcha } from "@/components/AuthTurnstile";
import { useSeo } from "@/hooks/use-seo";
import { useState, useEffect, useRef } from "react";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { MobileShell } from "@/layout/MobileShell";
import { BackButton } from "@/layout/BackButton";
import { emailOtpEnabled, safeAuthReturn } from "@/lib/email-otp";
import { getSupabase } from "@/lib/supabase";
import { isAdminRole } from "@/admin/admin-rbac";
import { getUser, refreshUser } from "@/lib/auth";
import { toast } from "sonner";
import { motion } from "framer-motion";
import heroNight from "@/assets/hero-night-turf.webp";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginFormValues } from "@/lib/validations";
import { checkRateLimit, recordRateLimitAttempt } from "@/lib/rate-limit";
import { trackEvent, identifyUser } from "@/lib/analytics";



const Login = () => {
  useSeo({ title: "Sign In", description: "Sign in to book turfs and join games.", path: "/login", noindex: true });

  const navigate = useNavigate();
  const captcha = useAuthCaptcha();
  const location = useLocation();
  const redirectUrl = safeAuthReturn(location.state?.from);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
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
    await handleSupabaseLogin(data);
    captcha.reset();
    submittingRef.current = false;
    setLoading(false);
  };

  const handleSupabaseLogin = async (formData: LoginFormValues) => {
    try {
      const isAllowed = await checkRateLimit(formData.email, 'login', 5, 15);
      if (!isAllowed) {
        toast.error("Too many login attempts. Please try again later.");
        return;
      }

      const supabase = await getSupabase();

      const { data, error } = await supabase.auth.signInWithPassword({
        email: formData.email,
        password: formData.password,
        options: { captchaToken: captcha.token || undefined },
      });

      if (error) throw error;

      // Check if email is verified
      if (data.user && !data.user.email_confirmed_at) {
        toast.error("Please verify your email first.");
        await supabase.auth.signOut();
        return;
      }

      // Check / Create profile if missing
      if (data.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("id")
          .eq("id", data.user.id)
          .single();

        if (!profile) {
          const fullName = data.user.user_metadata?.full_name || "User";
          const phone = data.user.user_metadata?.phone || "0000000000";

          const { error: profileError } = await supabase
            .from("profiles")
            .insert({
              id: data.user.id,
              full_name: fullName,
              phone: phone,
            });

          if (profileError) {
            console.error("Failed to create profile:", profileError);
            toast.error("Error creating user profile");
          }
        }
      }

      // Synchronise the auth store BEFORE navigating so that
      // ProtectedRoute / AdminRoute / ClientRoute see a valid user
      // immediately (no race with the async onAuthStateChange listener).
      await refreshUser();

      toast.success("Signed in successfully");
      identifyUser(data.user.id, { email: formData.email });
      trackEvent("Login", { method: "supabase" });
      
      const account = getUser();
      if (account?.user_id === data.user.id && isAdminRole(account.role)) {
        navigate("/admin");
      } else {
        navigate(redirectUrl);
      }
    } catch (err: any) {
      // Rate-limit accuracy: record ONLY genuine rejections from the Supabase
      // auth API (they carry an HTTP status). Network failures/timeouts carry
      // no status or status 0, and successful logins never reach the catch —
      // so none of those can lock the user out. Single call site = no
      // duplicate writes.
      if (typeof err?.status === "number" && err.status >= 400) {
        await recordRateLimitAttempt(formData.email, 'login');
      }
      const msg = String(err?.message || "");
      if (msg === "Invalid login credentials") {
        toast.error("Invalid email or password. If you just signed up, please confirm your email first.");
      } else if (/email not confirmed/i.test(msg)) {
        // Fresh signup with "Confirm email" enabled — offer a resend instead of a dead end.
        setUnconfirmedEmail(formData.email);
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
        options: { emailRedirectTo: `${window.location.origin}/auth/callback`, captchaToken: captcha.token || undefined },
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
    try {
      const supabase = await getSupabase();

      if (location.state?.from) {
        localStorage.setItem("play_turf_post_login_redirect", location.state.from);
      } else {
        localStorage.removeItem("play_turf_post_login_redirect");
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        }
      });
      if (error) throw error;
      trackEvent("Login", { method: "google" });
    } catch (e: any) {
      toast.error(e.message);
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

      <div className="relative z-10 px-5 pt-16 flex flex-col items-center text-center">
        <motion.div initial={prefersReducedMotion ? {} : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="font-display font-extrabold text-4xl">
            <span className="text-foreground">Play</span><span className="neon-text">Turf</span>
          </h1>
          <p className="mt-2 text-soft text-sm tracking-[0.3em] uppercase">BookMySports</p>
        </motion.div>

        <motion.div
          initial={prefersReducedMotion ? {} : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="mt-10 w-full max-w-sm"
        >
          <div className="space-y-4">
            <button
              onClick={handleGoogleLogin}
              className="w-full flex items-center justify-center gap-3 bg-white text-black font-semibold rounded-full py-3 text-sm pressable hover:bg-gray-100 transition-colors"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" xmlns="http://www.w3.org/2000/svg">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
              </svg>
              Continue with Google
            </button>

            <div className="flex items-center gap-4 py-2">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-xs text-soft">OR</span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            <AuthTurnstile key={captcha.version} onToken={captcha.setToken} />
            <form onSubmit={handleSubmit(onSubmit)} className="rounded-3xl border border-white/10 bg-panel-2/80 p-5 text-left space-y-3">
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

              <button
                type="submit"
                disabled={loading || (captcha.required && !captcha.token)}
                className="mt-4 w-full bg-foreground text-background font-semibold rounded-full py-3 text-sm pressable disabled:opacity-50"
              >
                {loading ? "Signing in..." : "Sign In"}
              </button>
            </form>
            {emailOtpEnabled && <Link to="/auth/email/login" state={{ from: redirectUrl }} className="mt-4 block text-center text-sm text-primary underline">Sign in with an email code</Link>}
            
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
