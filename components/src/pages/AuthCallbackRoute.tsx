import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { getRecoveryAccessToken, getSupabase, withTimeout } from "@/lib/supabase";
import { getUser, refreshUser } from "@/lib/auth";
import { takeOAuthReturn } from "@/lib/oauth-return";
import { prepareSignInProfile } from "@/lib/session-profile";
import { hasCurrentTerms, termsAcceptancePath } from "@/lib/terms-acceptance";
import { productionAliases, productionOrigin } from "@/config/site-aliases.json";

export default function AuthCallbackRoute() {
  const navigate = useNavigate();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const processAuth = async () => {
      const destination = takeOAuthReturn();
      let redirectUrl = "/login";
      let needsAcceptance = false;
      try {
        try {
          const current = new URL(window.location.href);
          const fragment = new URLSearchParams(current.hash.slice(1));
          if (current.searchParams.has("error") || current.searchParams.has("error_code") ||
              fragment.has("error") || fragment.has("error_code")) throw new Error("OAuth sign-in failed");
          const supabase = await getSupabase();
          const { error: initializationError } = await withTimeout(supabase.auth.initialize());
          if (initializationError) throw initializationError;
          // Supabase removes the code after exchanging it. If it remains (for
          // example, when the verifier is missing), getSession may return an older session.
          if (new URLSearchParams(window.location.search).has("code")) throw new Error("Callback code was not exchanged");
          const { data, error } = await withTimeout(supabase.auth.getSession());
          if (error || !data.session) throw new Error("No callback session");
          const recoveryToken = getRecoveryAccessToken();
          if (recoveryToken && recoveryToken === data.session.access_token) {
            navigate("/auth/reset-password", { replace: true });
            return;
          }
          if (data.session.user.email_confirmed_at) {
            const profile = await prepareSignInProfile(supabase, data.session.user).catch(() => ({ error: true }));
            if (profile.error) toast.error("Signed in, but your PlayTurf profile could not be prepared.");
          }
          needsAcceptance = !hasCurrentTerms(data.session.user);
        } finally {
          window.history.replaceState(window.history.state, "", window.location.pathname);
        }

        await refreshUser();

        const user = getUser();
        if (!user) throw new Error("No authenticated user");
        const returnTo = destination ?? "/";
        redirectUrl = needsAcceptance ? termsAcceptancePath(returnTo) : returnTo;
      } catch {
        if (productionAliases.includes(window.location.hostname)) {
          const login = new URL("/login/", productionOrigin);
          login.searchParams.set("auth", "retry");
          if (destination) login.searchParams.set("next", destination);
          window.location.replace(login.href);
          return;
        }
        toast.error("Could not finish signing in. Please start sign-in again.");
      }
      navigate(redirectUrl, { replace: true, state: redirectUrl === "/login" ? { from: destination } : undefined });
    };

    processAuth();
  }, [navigate]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background" role="status">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" aria-hidden="true" />
      <p className="text-sm text-soft">Finishing sign-in…</p>
    </div>
  );
}
