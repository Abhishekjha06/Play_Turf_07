import { resolveSeoFlags } from "../src/config/seo-engine.config.mjs";

export async function fetchSeoTurfs(env, label) {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key } = env;
  if (!url || !key) {
    console.warn(`${label}: Supabase URL or anon key is missing. Generating static routes only.`);
    return [];
  }

  async function request(publishedOnly) {
    const query = publishedOnly ? "select=*&status=eq.published" : "select=*";
    try {
      return await fetch(`${url.replace(/\/+$/, "")}/rest/v1/turfs?${query}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      console.warn(`${label}: Supabase could not be reached. Generating static routes only.`);
      return null;
    }
  }

  let response = await request(true);
  if (response && !response.ok) {
    const error = await response.json().catch(() => null);
    const missingStatus = ["42703", "PGRST204"].includes(error?.code) &&
      /\bstatus\b/i.test(error?.message || "");
    if (missingStatus) {
      if (!resolveSeoFlags(env).allowUnfilteredTurfsFallback) {
        throw new Error(`${label}: public.turfs.status is missing. Apply supabase_seo_001_foundation.sql to the project configured in Vercel.`);
      }
      console.warn(`${label}: SEO_ALLOW_UNFILTERED_TURFS is enabled. Reading venues from the pre-migration schema.`);
      response = await request(false);
    } else {
      throw responseError(label, response.status, error?.code);
    }
  }

  if (!response) return [];
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw responseError(label, response.status, error?.code);
  }
  const turfs = await response.json().catch(() => null);
  if (!Array.isArray(turfs)) throw new Error(`${label}: Supabase did not return a list of venues.`);
  return turfs;
}

function responseError(label, status, code) {
  const errorCode = typeof code === "string" && /^(?:[A-Z0-9]{5}|PGRST\d{3})$/.test(code) ? ` (${code})` : "";
  const hint = status === 401 || status === 403
    ? " Verify that VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY belong to the same project and that its public venue read policy is enabled."
    : " Check the Supabase API logs for the failed venue read.";
  return new Error(`${label}: Supabase venue read failed with HTTP ${status}${errorCode}.${hint}`);
}
