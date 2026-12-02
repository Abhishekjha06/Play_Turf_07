/**
 * PlayTurf Dynamic SEO Engine — central configuration (single source of truth).
 *
 * Plain .mjs so BOTH the app (TypeScript re-export in ./seo-engine.ts) and the
 * Node build scripts (generate-sitemap.mjs, generate-agent-content.mjs,
 * backfill-seo-slugs.mjs, api/serve.js) import the exact same numbers.
 * No magic numbers anywhere else. (Master prompt §6.)
 *
 * Feature flags: env vars win, site_settings overrides are applied by the
 * build/worker at their boundary. With SEO_ENGINE_ENABLED off, every consumer
 * must behave exactly as it did before the engine existed (master prompt rule 5).
 */
export const SEO_ENGINE_CONFIG = {
  // ── Length limits ──────────────────────────────────────────────
  titleMaxChars: 60,
  metaDescriptionMinChars: 120,
  metaDescriptionMaxChars: 160,
  slugMaxChars: 80,

  // ── Landing page indexability thresholds ───────────────────────
  landingMinListings: 3,
  landingMinUniqueWords: 150,

  // ── Internal linking ───────────────────────────────────────────
  relatedTurfsMax: 6,
  relatedRadiusKm: 5,
  internalLinksMaxPerTurfPage: 15,

  // ── Sitemaps ───────────────────────────────────────────────────
  // Hard caps per sitemap protocol: 50,000 URLs / 50 MB uncompressed per file.
  sitemapMaxUrlsPerFile: 10000,
  sitemapHardMaxUrls: 50000,

  // ── Cannibalization ────────────────────────────────────────────
  cannibalizationOverlapThreshold: 0.8,

  // ── Workflow ───────────────────────────────────────────────────
  autoPublishTemplateSeo: true,
  autoApproveAiText: false,

  // ── Pre-migration fallback (owner review round 2, item 1) ─────
  // Strict (default): a `status`-filtered read that fails = loud failure.
  // Set SEO_ALLOW_UNFILTERED_TURFS=1 ONLY on environments whose database has
  // not had supabase_seo_001_foundation.sql applied yet — it permits the old
  // unfiltered read so dev/preview don't break pre-migration.
  allowUnfilteredTurfsFallback: false,

  // ── AI pipeline (Phase 5 — off until a provider is configured) ─
  aiMaxRetries: 3,
  aiRateLimitPerMin: 10,
  aiMonthlyCostCapUsd: 10,

  // ── Bulk jobs ──────────────────────────────────────────────────
  bulkBatchSize: 50,

  // ── Reviews ────────────────────────────────────────────────────
  // AggregateRating/Review JSON-LD only when genuine visible reviews exist.
  reviewsMinCountForSchema: 1,

  // ── Redirects ──────────────────────────────────────────────────
  redirectMaxChainDepth: 5,

  // ── Outbox / worker ────────────────────────────────────────────
  jobMaxAttempts: 3,
  jobRetryBackoffSeconds: 30,
};

/**
 * Known sport values seen in live data. Everything else (e.g. the junk
 * "seed data" row) is a validation issue, never silently mapped.
 * Aliases are admin-editable in seo_category_aliases — these are only the
 * seed defaults, and only mappings the master prompt itself sanctions.
 */
export const SEO_DEFAULT_SPORTS = ["Cricket", "Football", "Futsal", "Basketball"];

/** Sanctioned by the master prompt §8 example (Box Cricket under Cricket). */
export const SEO_DEFAULT_SPORT_ALIASES = [
  { alias: "Box Cricket", canonical: "Cricket" },
];

/** Fallback origin — mirrors the pre-engine hardcoded value everywhere. */
export const SEO_FALLBACK_ORIGIN = "https://play-turf-git-main-abhishekjha06s-projects.vercel.app";

/** env → flag resolution, shared by app, scripts and serve.js.
 *  The turfs fallback accepts BOTH names: VITE_-prefixed vars are the only
 *  ones Vite exposes to client code (import.meta.env), unprefixed ones work
 *  for Node scripts / Vercel functions. */
export function resolveSeoFlags(env = {}) {
  const bool = (v) => {
    const s = String(v).toLowerCase();
    return s === "1" || s === "true" || s === "on";
  };
  return {
    enabled: bool(env.VITE_SEO_ENGINE_ENABLED ?? env.SEO_ENGINE_ENABLED),
    aiEnabled: bool(env.VITE_SEO_AI_ENABLED ?? env.SEO_AI_ENABLED),
    landingPagesEnabled: bool(env.VITE_SEO_LANDING_PAGES_ENABLED ?? env.SEO_LANDING_PAGES_ENABLED),
    sitemapEnabled: bool(env.VITE_SEO_SITEMAP_ENABLED ?? env.SEO_SITEMAP_ENABLED),
    redirectsEnabled: bool(env.VITE_SEO_REDIRECTS_ENABLED ?? env.SEO_REDIRECTS_ENABLED),
    // item 1: opt-in soft fallback for pre-migration environments only.
    allowUnfilteredTurfsFallback:
      bool(env.SEO_ALLOW_UNFILTERED_TURFS) || bool(env.VITE_SEO_ALLOW_UNFILTERED_TURFS),
    // Round-3 item 3: rating/review markup OFF until reviews are verified
    // (booking-linked). Enabling is an explicit owner action.
    ratingMarkupEnabled:
      bool(env.SEO_RATING_MARKUP_ENABLED) || bool(env.VITE_SEO_RATING_MARKUP_ENABLED),
    // Phase 4c: Search Console integration is OPTIONAL and OFF by default.
    gscEnabled: bool(env.SEO_GSC_ENABLED) || bool(env.VITE_SEO_GSC_ENABLED),
  };
}
