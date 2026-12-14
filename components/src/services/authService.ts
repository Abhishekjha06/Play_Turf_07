import { getSupabase } from "@/lib/supabase";
import { saveOAuthReturn } from "@/lib/admin-auth-return";
import { trackEvent } from "@/lib/analytics";

export async function signInWithGoogle(returnTo?: string): Promise<void> {
  saveOAuthReturn(returnTo);
  try {
    const supabase = await getSupabase();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback/`,
        queryParams: { prompt: "select_account" },
        skipBrowserRedirect: true,
      },
    });
    if (error || !data?.url) throw error ?? new Error("Google sign-in is currently unavailable.");
    trackEvent("Login", { method: "google" });
    window.location.assign(data.url);
  } catch (error) {
    saveOAuthReturn();
    throw error;
  }
}
