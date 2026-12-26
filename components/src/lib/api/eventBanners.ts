import { getPublicSupabase, withTimeout } from "../supabase";

export type EventBannerStatus = "active" | "inactive";

export interface EventBanner {
  id: string;
  title: string | null;
  image_url: string;
  status: EventBannerStatus;
  display_order: number;
  created_at: string;
}

const TABLE = "event_banners";

/**
 * Active event banners for the home Events Banner area, in display order.
 * Error-tolerant on purpose: while supabase_event_banners.sql has not been
 * run in the dashboard, the header degrades to its themed gradient instead
 * of breaking the Home page.
 */
export async function listActiveEventBanners(): Promise<EventBanner[]> {
  try {
    const supabase = getPublicSupabase();
    const { data, error } = await withTimeout(
      supabase
        .from(TABLE)
        .select("*")
        .eq("status", "active")
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
    );
    if (error) throw error;
    return (data || []) as EventBanner[];
  } catch (e) {
    console.warn("event_banners unavailable:", e);
    return [];
  }
}
