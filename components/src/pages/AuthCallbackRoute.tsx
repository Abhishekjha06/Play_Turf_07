import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { isAdminRole } from "@/admin/admin-rbac";
import { safeAuthReturn } from "@/lib/email-otp";
import { getSupabase } from "@/lib/supabase";
import { getUser, refreshUser } from "@/lib/auth";

export default function AuthCallbackRoute() {
  const navigate = useNavigate();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const processAuth = async () => {
      let redirectUrl = "/login";
      try {
        try {
          const supabase = await getSupabase();
          // getSession waits for the client's built-in PKCE exchange to finish.
          const { data, error } = await supabase.auth.getSession();
          if (error || !data.session) throw new Error("No callback session");
        } finally {
          window.history.replaceState(window.history.state, "", window.location.pathname);
        }

        await refreshUser();

        const user = getUser();
        if (!user) throw new Error("No authenticated user");
        const savedRedirect = localStorage.getItem("play_turf_post_login_redirect");
        localStorage.removeItem("play_turf_post_login_redirect");
        redirectUrl = isAdminRole(user.role) ? "/admin" : safeAuthReturn(savedRedirect);
      } catch {
        toast.error("Could not finish signing in. Please start sign-in again.");
      }
      navigate(redirectUrl, { replace: true });
    };

    processAuth();
  }, [navigate]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}
