import { getPublicSupabase, withTimeout } from "@/lib/supabase";
import { type Offer } from "@/data/seed";

export async function getOffers(limit = 10): Promise<Offer[]> {
    const supabase = getPublicSupabase();
    const { data, error } = await withTimeout(
        supabase
          .from("offers")
          .select("id,title,subtitle,badge,image,discount")
          .eq("is_active", true)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .limit(limit)
    );
    if (error) throw error;
    return (data || []) as Offer[];
}

export async function getOfferById(id: string): Promise<Offer | null> {
    const supabase = getPublicSupabase();
    const { data, error } = await withTimeout(
        supabase
          .from("offers")
          .select("id,title,subtitle,badge,image,discount")
          .eq("id", id)
          .single()
    );
    if (error) throw error;
    return data as Offer | null;
}
