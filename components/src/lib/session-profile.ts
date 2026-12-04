import type { SupabaseClient } from "@supabase/supabase-js";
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
