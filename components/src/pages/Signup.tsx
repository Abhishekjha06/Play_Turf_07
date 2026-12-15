import { AuthTurnstile, useAuthCaptcha } from "@/components/AuthTurnstile";
import { useSeo } from "@/hooks/use-seo";
import { useState, useEffect, useRef } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { MobileShell } from "@/layout/MobileShell";
import { BackButton } from "@/layout/BackButton";
import { emailOtpEnabled } from "@/lib/email-otp";
import { getSupabase } from "@/lib/supabase";
import { refreshUser } from "@/lib/auth";
import { toast } from "sonner";
import { motion } from "framer-motion";
import heroNight from "@/assets/hero-night-turf.webp";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signupSchema, type SignupFormValues } from "@/lib/validations";
import { checkRateLimit, recordRateLimitAttempt } from "@/lib/rate-limit";
import { trackEvent, identifyUser } from "@/lib/analytics";
import { TermsAcceptance } from "@/components/TermsAcceptance";
import { termsAcceptance } from "@/lib/terms-acceptance";

const Signup = () => {
  useSeo({ title: "Create Account", description: "Create a PlayTurf account.", path: "/signup", noindex: true });

  const navigate = useNavigate();
  const captcha = useAuthCaptcha();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    trackEvent("Signup Started");
  }, []);

  const { register, handleSubmit, formState: { errors } } = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { fullName: "", email: "", phone: "", password: "", confirmPassword: "" }
  });

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const onSubmit = async (data: SignupFormValues) => {
    if (!acceptedTerms || submittingRef.current || (captcha.required && !captcha.token)) return;
    submittingRef.current = true;
    setLoading(true);
    try {
      const isAllowed = await checkRateLimit(data.email, 'signup', 5, 60);
      if (!isAllowed) {
        toast.error("Too many signup attempts. Please try again later.");
        return;
      }
      // Each signup attempt is a write action — record it exactly once.
      await recordRateLimitAttempt(data.email, 'signup');

      const supabase = await getSupabase();

      const { data: authData, error } = await supabase.auth.signUp({
        email: data.email,
        password: data.password,
        options: {
          captchaToken: captcha.token || undefined,
          data: {
            full_name: data.fullName,
            phone: data.phone,
            ...termsAcceptance(),
          },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) {
        throw error;
      }

      if (authData.session) {
        // Email confirmation is disabled in the Supabase project — the user is
        // already signed in, so take them straight into the app.
        if (authData.user) {
          identifyUser(authData.user.id, { email: data.email, full_name: data.fullName });
        }
        trackEvent("Signup Completed", { method: "email" });
        await refreshUser();
        toast.success("Account created — welcome to PlayTurf!");
        navigate("/");
        return;
      }

      // No session: either email confirmation is required, or this email
      // already has an account. Supabase reports duplicates as a user with an
      // EMPTY identities array and NO error — and identities can be missing
      // entirely on some responses, so "no error" alone never proves that a
      // new account was created.
      const identities = authData.user?.identities;
      const isDuplicate = Array.isArray(identities) && identities.length === 0;

      if (isDuplicate) {
        toast.info("An account with this email already exists — please sign in instead.");
        navigate("/login");
        return;
      }

      trackEvent("Signup Completed", { method: "email" });

      if (authData.user) {
        // Genuine new account, waiting for email confirmation.
        identifyUser(authData.user.id, { email: data.email, full_name: data.fullName });
        toast.success(`We sent a confirmation link to ${data.email}. Click it, then sign in.`);
      } else {
        // Ambiguous response (no user, no session, no error) — most likely a
        // duplicate. Stay honest instead of claiming success.
        toast.info(`If an account already exists for ${data.email}, please sign in. Otherwise check your inbox for the confirmation link.`);
      }
      navigate("/login");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      submittingRef.current = false;
      captcha.reset();
      setLoading(false);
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

      <div className="relative z-10 px-5 pt-10 flex flex-col items-center text-center">
        <motion.div initial={prefersReducedMotion ? {} : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="font-display font-extrabold text-3xl">
            Create Account
          </h1>
          <p className="mt-2 text-soft text-sm">Join PlayTurf today</p>
        </motion.div>

        <motion.div
          initial={prefersReducedMotion ? {} : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="mt-8 w-full max-w-sm"
        >
          <div className="space-y-4">
            <AuthTurnstile key={captcha.version} onToken={captcha.setToken} />
            <form onSubmit={handleSubmit(onSubmit)} className="rounded-3xl border border-white/10 bg-panel-2/80 p-5 text-left space-y-4">
              <div>
                <label htmlFor="signup-fullName" className="block text-xs font-medium text-soft mb-1">Full Name</label>
                <input
                  id="signup-fullName"
                  {...register("fullName")}
                  aria-invalid={errors.fullName ? "true" : "false"}
                  aria-describedby={errors.fullName ? "signup-fullName-error" : undefined}
                  className="h-12 w-full rounded-2xl border border-white/10 bg-background px-4 text-sm outline-none focus:border-primary"
                  placeholder="John Doe"
                  type="text"
                />
                {errors.fullName && <p id="signup-fullName-error" className="text-destructive text-xs mt-1 ml-1">{errors.fullName.message}</p>}
              </div>

              <div>
                <label htmlFor="signup-email" className="block text-xs font-medium text-soft mb-1">Email Address</label>
                <input
                  id="signup-email"
                  {...register("email")}
                  aria-invalid={errors.email ? "true" : "false"}
                  aria-describedby={errors.email ? "signup-email-error" : undefined}
                  className="h-12 w-full rounded-2xl border border-white/10 bg-background px-4 text-sm outline-none focus:border-primary"
                  placeholder="you@example.com"
                  type="email"
                />
                {errors.email && <p id="signup-email-error" className="text-destructive text-xs mt-1 ml-1">{errors.email.message}</p>}
              </div>

              <div>
                <label htmlFor="signup-phone" className="block text-xs font-medium text-soft mb-1">Phone Number</label>
                <input
                  id="signup-phone"
                  {...register("phone")}
                  aria-invalid={errors.phone ? "true" : "false"}
                  aria-describedby={errors.phone ? "signup-phone-error" : undefined}
                  className="h-12 w-full rounded-2xl border border-white/10 bg-background px-4 text-sm outline-none focus:border-primary"
                  placeholder="10-digit mobile number"
                  type="tel"
                />
                {errors.phone && <p id="signup-phone-error" className="text-destructive text-xs mt-1 ml-1">{errors.phone.message}</p>}
              </div>

              <div>
                <label htmlFor="signup-password" className="block text-xs font-medium text-soft mb-1">Password</label>
                <div className="relative">
                  <input
                    id="signup-password"
                    type={showPassword ? "text" : "password"}
                    {...register("password")}
                    aria-invalid={errors.password ? "true" : "false"}
                    aria-describedby={errors.password ? "signup-password-error" : undefined}
                    className="h-12 w-full rounded-2xl border border-white/10 bg-background px-4 pr-10 text-sm outline-none focus:border-primary"
                    placeholder="Create a password"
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
                {errors.password && <p id="signup-password-error" className="text-destructive text-xs mt-1 ml-1">{errors.password.message}</p>}
              </div>

              <div>
                <label htmlFor="signup-confirmPassword" className="block text-xs font-medium text-soft mb-1">Confirm Password</label>
                <div className="relative">
                  <input
                    id="signup-confirmPassword"
                    type={showConfirmPassword ? "text" : "password"}
                    {...register("confirmPassword")}
                    aria-invalid={errors.confirmPassword ? "true" : "false"}
                    aria-describedby={errors.confirmPassword ? "signup-confirmPassword-error" : undefined}
                    className="h-12 w-full rounded-2xl border border-white/10 bg-background px-4 pr-10 text-sm outline-none focus:border-primary"
                    placeholder="Repeat your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-soft hover:text-foreground"
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.confirmPassword && <p id="signup-confirmPassword-error" className="text-destructive text-xs mt-1 ml-1">{errors.confirmPassword.message}</p>}
              </div>
              
              <TermsAcceptance checked={acceptedTerms} onChange={setAcceptedTerms} />
              <button
                type="submit"
                disabled={!acceptedTerms || loading || (captcha.required && !captcha.token)}
                className="mt-4 w-full bg-primary text-primary-foreground font-semibold rounded-full py-3 text-sm pressable disabled:opacity-50"
              >
                {loading ? "Signing up..." : "Sign Up"}
              </button>
            </form>
            {emailOtpEnabled && <Link to="/auth/email/register" className="mt-4 block text-center text-sm text-primary underline">Register with an email code</Link>}

            <p className="text-sm text-soft mt-6">
              Already have an account?{" "}
              <Link to="/login" className="text-primary hover:underline">
                Log In
              </Link>
            </p>
          </div>
        </motion.div>
      </div>
    </MobileShell>
  );
};

export default Signup;
