import type { SupabaseClient, User } from "@supabase/supabase-js";
import { withTimeout } from "@/lib/supabase";

export async function loadSessionProfile(supabase: SupabaseClient, userId: string) {
  const result = await withTimeout(
    supabase.from("profiles").select("role, full_name, avatar_id").eq("id", userId).maybeSingle(),
    8000,
  );
  if (result.error?.code !== "42703" && result.error?.code !== "PGRST204") return result;

  const fallback = await withTimeout(
    supabase.from("profiles").select("role, full_name").eq("id", userId).maybeSingle(),
    8000,
  );
  return { ...fallback, data: fallback.data && { ...fallback.data, avatar_id: null } };
}

export function prepareSignInProfile(supabase: SupabaseClient, user: User) {
  const verifiedPhone = user.phone_confirmed_at ? user.phone?.replace(/^\+?91(?=\d{10}$)/, "") : undefined;
  const contactPhone = verifiedPhone ?? user.user_metadata?.phone;
  const fullName = user.user_metadata?.full_name || user.user_metadata?.name;
  return withTimeout(supabase.from("profiles").upsert({
    id: user.id,
    full_name: typeof fullName === "string" && fullName.trim() ? fullName.trim().slice(0, 80) : "Player",
    phone: typeof contactPhone === "string" && /^\d{10}$/.test(contactPhone) ? contactPhone : "0000000000",
  }, { onConflict: "id", ignoreDuplicates: true }));
}
