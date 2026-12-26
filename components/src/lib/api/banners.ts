import { type Banner } from "@/data/seed";
import { getPublicSupabase, withTimeout } from "../supabase";

export async function listBanners(): Promise<Banner[]> {
  const supabase = getPublicSupabase();
  const { data, error } = await withTimeout(
    supabase.from("banners").select("*").order("order", { ascending: true }).order("id", { ascending: true })
  );
  if (error) throw error;
  return (data || []) as Banner[];
}
