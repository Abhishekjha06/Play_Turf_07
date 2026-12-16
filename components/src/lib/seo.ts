/**
 * SEO core for PlayTurf.
 *
 * Everything a page needs to declare its search identity:
 *  - <title>, meta description, robots
 *  - canonical URL, Open Graph, Twitter card
 *  - JSON-LD structured data (page-scoped, cleaned up on navigation)
 *
 * Design rules:
 *  - Only REAL data goes into structured data (no invented ratings/reviews).
 *  - Private/user pages set noindex so they never enter the index.
 *  - Tags are upserted by key so repeated mounts never duplicate <meta> tags.
 */

import type { Turf, Review } from "@/data/seed";
import { business, hasVerifiedContactInfo } from "@/config/business";

// ---------------------------------------------------------------------------
// Site constants
// ---------------------------------------------------------------------------

export const SITE_NAME = "PlayTurf";
export const SITE_TAGLINE = "Book Sports Turfs & Tournaments Near You";

/** Canonical production origin — single source (SEO amendment 2); the same
 *  value feeds build scripts, api/serve.js and the synced static files. */
import { buildArticleJsonLd, buildTurfJsonLd } from "./seo-engine/jsonld.turf.shared.mjs";
import { siteOrigin as _siteOrigin, canonicalizeUrl as _canonicalizeUrl } from "./seo-engine/canonical.shared.mjs";
import { resolveSeoFlags } from "../config/seo-engine.config.mjs";
export const SITE_ORIGIN: string = _siteOrigin(import.meta.env as unknown as Record<string, string>);

export const DEFAULT_OG_IMAGE = "/og-image.jpg";

export function absoluteUrl(path: string): string {
  if (!path) return SITE_ORIGIN + "/";
  if (/^https?:\/\//i.test(path)) return path;
  // Amendment 7: canonical trailing-slash policy applied everywhere (SPA
  // canonicals, og:url and JSON-LD urls match the bot HTML exactly).
  return _canonicalizeUrl(SITE_ORIGIN + (path.startsWith("/") ? path : `/${path}`));
}

/** Full-bleed default robots directive. */
export const DEFAULT_ROBOTS =
  "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";

const initialPath = typeof window === "undefined" ? undefined : window.location.pathname.replace(/\/+$/, "");
const initialPolicy = typeof document === "undefined" ? undefined : document.getElementById("root")?.dataset.staticSeo;

// ---------------------------------------------------------------------------
// Slug helpers
// ---------------------------------------------------------------------------

export function slugify(text: string): string {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Stable public URL for a venue, e.g. /turf/greenfield-arena-turf-1 */
export function turfPath(turf: Pick<Turf, "id" | "name">): string {
  return `/turf/${buildTurfSlug(turf)}`;
}

export function buildTurfSlug(turf: Pick<Turf, "id" | "name">): string {
  const idPart = slugify(turf.id) || slugify(String(turf.id));
  const namePart = slugify(turf.name);
  return [namePart, idPart].filter(Boolean).join("-");
}

/** Resolve a /turf/:param — accept legacy ids (turf_1) and full slugs. */
export function matchTurfParam(
  param: string,
  turfs: Turf[]
): Turf | undefined {
  return (
    turfs.find((t) => t.id === param) ??
    turfs.find((t) => t.slug === param) ??
    turfs.find((t) => buildTurfSlug(t) === param)
  );
}

/** City/locality/sport route params are slugs; compare slug-to-slug. */
export function slugMatches(value: string | undefined, param: string): boolean {
  if (!value) return false;
  return slugify(value) === slugify(param);
}

// ---------------------------------------------------------------------------
// Head tag management
// ---------------------------------------------------------------------------

export type SeoInput = {
  /** Page <title> (full string, ~50-60 chars ideal). */
  title: string;
  description: string;
  /** Canonical path WITHOUT origin, e.g. "/turfs/bangalore". */
  path: string;
  ogType?: "website" | "article";
  ogTitle?: string;
  ogDescription?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  /** Absolute or root-relative social image. Defaults to /og-image.jpg. */
  image?: string;
  imageAlt?: string;
  robots?: string;
  /** Set true on private/thin pages to keep them out of the index. */
  noindex?: boolean;
  /** Page-scoped JSON-LD objects. Replaces the previous page's set. */
  jsonLd?: object[];
};

const PAGE_LD_ATTR = "data-seo-page";

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`
  );
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(
    `link[rel="${rel}"]`
  );
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

/** Apply (idempotently) a page's full head configuration.
 *  Owner round-3 item 2: SEO errors are NEVER page crashes — every failure is
 *  logged and swallowed; the page renders with whatever head it has. */
export function applySeo(input: SeoInput): void {
  try {
    applySeoInner(input);
  } catch (e) {
    console.error("[seo] applySeo failed (page continues without head update):", e);
  }
}

function applySeoInner(input: SeoInput): void {
  if (typeof document === "undefined") return;

  const serverExcluded = initialPolicy === "excluded" &&
    initialPath === window.location.pathname.replace(/\/+$/, "");
  const robots = initialPolicy === "preview" ? "noindex, nofollow"
    : input.noindex || serverExcluded ? "noindex, follow"
    : input.robots || DEFAULT_ROBOTS;
  const fallback = SITE_ORIGIN + window.location.pathname;
  let canonical = _canonicalizeUrl(fallback);
  try {
    const candidate = new URL(absoluteUrl(input.path), SITE_ORIGIN);
    if (candidate.origin === SITE_ORIGIN && !candidate.username && !candidate.password) {
      canonical = _canonicalizeUrl(candidate.href);
    }
  } catch {
    // Use the current page when an override contains an invalid URL.
  }
  let image = absoluteUrl(DEFAULT_OG_IMAGE);
  try {
    const candidate = new URL(absoluteUrl(input.image || DEFAULT_OG_IMAGE));
    if (candidate.protocol === "https:" && !candidate.username && !candidate.password &&
        !/\.(?:vercel\.app|workers\.dev|pages\.dev)$/.test(candidate.hostname)) image = candidate.href;
  } catch {
    // Keep the site sharing image when an override is invalid.
  }

  document.title = input.title;

  upsertMeta("name", "description", input.description);
  upsertMeta("name", "robots", robots);

  upsertLink("canonical", canonical);

  upsertMeta("property", "og:site_name", SITE_NAME);
  upsertMeta("property", "og:title", input.ogTitle?.trim() || input.title);
  upsertMeta("property", "og:description", input.ogDescription?.trim() || input.description);
  upsertMeta("property", "og:url", canonical);
  upsertMeta("property", "og:type", input.ogType || "website");
  upsertMeta("property", "og:image", image);
  upsertMeta("property", "og:image:alt", input.imageAlt || SITE_NAME);

  upsertMeta("name", "twitter:card", "summary_large_image");
  upsertMeta("name", "twitter:title", input.twitterTitle?.trim() || input.title);
  upsertMeta("name", "twitter:description", input.twitterDescription?.trim() || input.description);
  upsertMeta("name", "twitter:image", image);

  // Replace page-scoped JSON-LD (site-wide defaults in index.html stay).
  document.head
    .querySelectorAll(`script[${PAGE_LD_ATTR}]`)
    .forEach((n) => n.remove());
  (input.jsonLd || []).forEach((obj) => {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.setAttribute(PAGE_LD_ATTR, "");
    script.textContent = JSON.stringify(obj);
    document.head.appendChild(script);
  });
}

// ---------------------------------------------------------------------------
// JSON-LD builders — real data only
// ---------------------------------------------------------------------------

export function organizationJsonLd() {
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: business.businessName,
    url: business.websiteUrl + "/",
    logo: absoluteUrl(business.logoUrl),
    description: "PlayTurf lets players find and book sports turfs — football grounds, cricket pitches, futsal and box-cricket courts — with live slot availability.",
    knowsAbout: [
      "Online Turf Booking",
      "Sports Turf Booking",
      "Cricket Turf Booking",
      "Football Turf Booking",
      "Sports Facility Discovery",
    ],
    sameAs: [
      "https://twitter.com/playturfapp",
      "https://instagram.com/playturfapp",
    ],
  };
  // contactPoint/address are published ONLY when every required value has
  // been verified by the business owner (see src/config/business.ts).
  if (hasVerifiedContactInfo()) {
    data.email = business.supportEmail;
    data.telephone = business.supportPhone;
    data.address = {
      "@type": "PostalAddress",
      streetAddress: business.streetAddress,
      addressLocality: business.city,
      addressRegion: business.state,
      postalCode: business.postalCode,
      addressCountry: business.country,
    };
    data.contactPoint = {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: business.supportEmail,
      telephone: business.supportPhone,
    };
  }
  return data;
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_ORIGIN + "/",
    inLanguage: "en-IN",
    publisher: { "@type": "Organization", name: SITE_NAME },
  };
}

export type Crumb = { name: string; path: string };

/** BreadcrumbList — call with the ACTUAL visible trail of the page. */
export function breadcrumbJsonLd(crumbs: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: absoluteUrl(c.path),
    })),
  };
}

/**
 * Parse "06:00 AM – 11:00 PM" style timings into a Schema.org
 * OpeningHoursSpecification. Returns [] when timings can't be parsed —
 * never guess.
 */
export function openingHoursFromTiming(timing: string | undefined) {
  const match = String(timing || "").match(
    /(\d{1,2}):(\d{2})\s*(AM|PM)\s*[–\-to]+\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i
  );
  if (!match) return [];
  const to24 = (h: string, ap: string) => {
    const n = Number(h) % 12;
    return String(ap.toUpperCase() === "PM" ? n + 12 : n).padStart(2, "0");
  };
  const opens = `${to24(match[1], match[3])}:${match[2]}`;
  const closes = `${to24(match[4], match[6])}:${match[5]}`;
  return [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [
        "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
      ],
      opens,
      closes,
    },
  ];
}

/**
 * SportsActivityLocation for a venue — delegates to the shared engine builder
 * (lib/seo-engine/jsonld.turf.shared.mjs) so the SPA and the bot-HTML artifact
 * emit byte-identical markup from the same real data.
 *
 * Owner round-3 item 3: rating/review markup is emitted ONLY when
 * seo_rating_markup_enabled is ON (default OFF) — and then only from genuine
 * review rows (never the static rating column). See runbook §9a.
 */
export function turfJsonLd(
  turf: Turf,
  reviews: Review[] = []
): object {
  try {
    const flags = resolveSeoFlags(import.meta.env as unknown as Record<string, string>);
    return buildTurfJsonLd(
      { ...turf, slug: buildTurfSlug({ id: turf.id, name: turf.name }) } as Turf & { slug: string },
      flags.ratingMarkupEnabled ? reviews : [],
      { absoluteUrl: (p: string) => absoluteUrl(p) }
    );
  } catch (e) {
    console.error("[seo] turfJsonLd failed — page renders without venue schema:", e);
    return {};
  }
}

/** Article schema for blog guides. */
export function articleJsonLd(post: {
  slug: string;
  title: string;
  description: string;
  datePublished: string;
  dateModified?: string;
  image?: string;
}) {
  return buildArticleJsonLd(post, { absoluteUrl });
}
