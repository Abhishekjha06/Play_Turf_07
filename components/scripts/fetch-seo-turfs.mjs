import { resolveSeoFlags } from "../src/config/seo-engine.config.mjs";

// Keep the legacy URL form on deployments with the SEO engine disabled.
export function venueSlug(venue, env, slugify) {
  const legacy = [venue.name, venue.id].map(slugify).filter(Boolean).join("-");
  return (resolveSeoFlags(env).enabled && venue.slug) || legacy;
}

export function assertPublicSupabaseKey(key) {
  if (!key || key.startsWith("sb_publishable_")) return;
  try {
    const [, payload] = key.split(".");
    if (JSON.parse(Buffer.from(payload, "base64url")).role === "anon") return;
  } catch {
    // Report an invalid public credential without printing it.
  }
  throw new Error("VITE_SUPABASE_ANON_KEY must be a Supabase publishable key or legacy anon JWT.");
}

export async function fetchSeoTurfs(env, label) {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key } = env;
  const requireVenues = env.SEO_REQUIRE_VENUES === "true";
  assertPublicSupabaseKey(key);

  function unavailable(reason) {
    if (requireVenues) throw new Error(`${label}: ${reason}`);
    console.warn(`${label}: ${reason} Generating static routes only.`);
    return [];
  }

  if (!url || !key) return unavailable("Supabase URL or public key is missing.");

  const fields = "id,name,slug,city,locality,address,image,sport_types,amenities,description,price_per_hour,timing,rating,lat,lng,is_popular,updated_at";
  const pageSize = 100;
  async function readAll(table, select, published) {
    const venues = [];
    for (let offset = 0; ; offset += pageSize) {
      const query = new URLSearchParams({ select, order: "id.asc", limit: String(pageSize), offset: String(offset) });
      if (published) query.set("status", "eq.published");
      const response = await fetch(new URL(`/rest/v1/${table}?${query}`, url), {
        headers: {
          apikey: key,
          ...(key.startsWith("sb_publishable_") ? {} : { Authorization: `Bearer ${key}` }),
        },
        signal: AbortSignal.timeout(10000),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) return { status: response.status, error: payload };
      if (!Array.isArray(payload)) throw new Error(`${label}: Supabase did not return a list of venues.`);
      venues.push(...payload);
      if (payload.length < pageSize) return { venues };
    }
  }

  let result;
  try {
    result = await readAll("seo_public_turfs", fields, true);
    if (["PGRST205", "42P01"].includes(result.error?.code)) {
      result = await readAll("turfs", "*", true);
      const missingStatus = ["42703", "PGRST204"].includes(result.error?.code) &&
        /\bstatus\b/i.test(result.error?.message || "");
      // Only use the historical public table fallback in opted-in local builds.
      if (missingStatus && !requireVenues && resolveSeoFlags(env).allowUnfilteredTurfsFallback) {
        console.warn(`${label}: reading venues from the opted-in pre-migration schema.`);
        result = await readAll("turfs", "*", false);
      }
    }
  } catch (error) {
    if (error instanceof TypeError || error.name === "TimeoutError") {
      return unavailable("Supabase could not be reached.");
    }
    throw error;
  }

  if (!result.venues) {
    throw new Error(`${label}: Supabase venue read failed with HTTP ${result.status}. Check the public read policy and the configured Supabase project.`);
  }
  if (requireVenues && !result.venues.length) return unavailable("Supabase returned zero published venues.");
  return result.venues;
}
