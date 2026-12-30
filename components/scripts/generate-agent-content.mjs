import { readBuildEnv } from "./read-build-env.mjs";
/**
 * Generates api/agent-content.json — the route → content map consumed by the
 * /api/serve serverless function (real 404s, markdown negotiation, crawler
 * HTML). Only routes backed by REAL data or REAL app pages are emitted, so
 * the function can answer 404 (correct HTTP status) for everything else.
 *
 * Wired as part of the prebuild, before the sitemap.
 */
import fs from "node:fs";
import { fetchSeoTurfs, venueSlug } from "./fetch-seo-turfs.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { siteOrigin, assertProductionOrigin, buildRuntimeSeoConfig, canonicalizeUrl } from "../src/lib/seo-engine/canonical.shared.mjs";
import { resolveSeoFlags, SEO_DEFAULT_SPORTS, SEO_ENGINE_CONFIG } from "../src/config/seo-engine.config.mjs";
import { buildArticleJsonLd, buildTurfJsonLd, buildBreadcrumbJsonLd } from "../src/lib/seo-engine/jsonld.turf.shared.mjs";
import { buildInternalLinks } from "../src/lib/seo-engine/internal-links.shared.mjs";
import { turfMetadata } from "../src/lib/seo-engine/turf-metadata.shared.mjs";
import { evaluateLandingPage } from "../src/lib/seo-engine/associations.shared.mjs";
import { ANDHERI_CRICKET_PATH, andheriCricketLanding } from "../src/lib/seo-engine/locality.shared.mjs";
import { legalDate, legalEffectiveDate, legalLastUpdated, legalPageLinks, legalPages } from "../src/lib/legal-content.shared.mjs";
import { bookingPolicy } from "../src/lib/booking-policy.shared.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const apiDir = path.resolve(root, "..", "api");
const trust = JSON.parse(fs.readFileSync(path.resolve(root, "src", "data", "trust-content.json"), "utf8"));
const blogPosts = JSON.parse(fs.readFileSync(path.resolve(root, "src", "data", "blogPosts.json"), "utf8"));
const demoTurfs = JSON.parse(fs.readFileSync(path.resolve(root, "src", "config", "seo-demo-turfs.json"), "utf8"));

const env = readBuildEnv();
// Amendment 2: ONE origin source + production build guard (*.vercel.app fails).
const ORIGIN = siteOrigin(env);
assertProductionOrigin(env);
const FLAGS = resolveSeoFlags(env);
const schemaOptions = { absoluteUrl: url => canonicalizeUrl(new URL(url, ORIGIN).href, env) };

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const sportOk = (s) => /^[a-z][a-z0-9 &-]{1,30}$/i.test(s) && !/test|demo|sample|debug/i.test(s);

const routes = {};

function addRoute(path_, data) {
  routes[path_] = data;
}

// ── Homepage ───────────────────────────────────────────────────────────────
addRoute("/", {
  robots: "index",
  title: "PlayTurf – Online Cricket & Sports Turf Booking Platform",
  description:
    "PlayTurf is an online sports turf booking platform: discover cricket, football, futsal and box-cricket turfs, check slot availability, reserve courts and join Open Games.",
  h1: "PlayTurf – Discover and Book Sports Turfs Online",
  sections: [
    { h2: "Find Sports Turfs Near You", body: "PlayTurf lists sports venues with their location, facilities, operating hours and hourly rates. Browse turfs by city, filter by sport, and open a venue page for photos, amenities and genuine player reviews. Discovery pages are built from the platform's live venue database — cities and sports appear only when venues actually exist." },
    { h2: "Book Cricket and Football Turfs", body: "Venues on PlayTurf commonly offer football, cricket, futsal and box-cricket courts. Pick your sport, compare venues and hourly prices, and reserve a specific court for a specific hour. Multi-hour bookings reserve consecutive slots in one go, so nobody can take the hour in between." },
    { h2: "Simple Online Turf Booking", body: "Choose a date, pick a free start slot, select a court, set your duration (1 to 12 hours) and confirm. You receive a booking ID and a downloadable ticket to show at the venue. Bookings can be cancelled within a short window right after confirmation." },
    { h2: "Check Turf Availability and Time Slots", body: "Every venue shows real-time slot availability for the selected date. Booked slots are marked unavailable, venues with several courts show availability per court, and reservations pending payment expire automatically so stale holds never block a free slot." },
    { h2: "Manage Your Sports Bookings", body: "Player accounts show upcoming and past reservations and downloadable tickets. You can also join games organised by other players." },
    { h2: "Facilities and payments", body: `PlayTurf provides booking tools for independent venues and operates facilities directly. ${bookingPolicy.paymentNotice}` },
    {
      h2: "Frequently Asked Questions",
      body: [
        "What is PlayTurf? An online sports turf discovery and booking platform for five-a-side football, cricket, futsal and more.",
        "How can I book a cricket turf? Open a cricket venue, pick a date and a free slot, choose the court and confirm — you get an instant booking ID.",
        "Can I book multiple hours? Yes — up to 12 consecutive hours in a single booking.",
        "How do I check turf availability? Each venue page shows live slot availability for the date you pick.",
        "How can I manage my booking? Open it from My Bookings to view, download the ticket or cancel within the allowed window.",
        "How can I contact PlayTurf? Use the in-app feedback channel — see /contact for details.",
      ],
    },
  ],
  links: [
    ["Turfs by city", "/turfs"], ["Sports directory", "/sports"], ["Open Games", "/open-games"],
    ["Playing guides", "/blog"], ["About", "/about"], ["Contact", "/contact"], ["Privacy Policy", "/privacy-policy"],
    ["Terms of Service", "/terms"], ["Grievance Redressal", "/grievance-redressal"],
    ["Sitemap", "/sitemap.xml"], ["Agent documentation", "/llms.txt"],
  ],
});

// ── Trust pages ────────────────────────────────────────────────────────────
addRoute("/about", {
    robots: "index",
    title: `${trust.about.title} | PlayTurf`,
    description: trust.about.description,
    h1: trust.about.title,
    jsonld: [{ "@context": "https://schema.org", "@type": "AboutPage", name: trust.about.title, url: schemaOptions.absoluteUrl("/about") }],
    sections: trust.about.sections,
    links: [["Homepage", "/"], ["Sitemap", "/sitemap.xml"], ["Agent documentation", "/llms.txt"]],
});
for (const [path, page] of Object.entries(legalPages)) {
  addRoute(path, {
    legal: true,
    robots: "index",
    title: `${page.title} | PlayTurf`,
    description: page.description,
    h1: page.title,
    effectiveDate: legalEffectiveDate ? legalDate(legalEffectiveDate) : "On publication of this version",
    lastUpdated: legalDate(legalLastUpdated),
    lastmod: legalLastUpdated,
    ...(path === "/contact" && {
      jsonld: [{ "@context": "https://schema.org", "@type": "ContactPage", name: page.title, url: schemaOptions.absoluteUrl(path) }],
    }),
    sections: page.sections,
    ...(page.headerLinks ? { headerLinks: page.headerLinks } : {}),
    links: legalPageLinks(path).filter(([, href]) => href.startsWith("/")),
    ...(page.externalLinks ? { externalLinks: page.externalLinks } : {}),
  });
}

// ── Blog ───────────────────────────────────────────────────────────────────
addRoute("/blog", {
  robots: "index",
  title: "Playing Guides — Turf Booking Tips | PlayTurf",
  description: "Practical guides for booking and playing on sports turfs: how to book, what to bring, and when slots are cheapest.",
  h1: "Playing Guides",
  sections: blogPosts.map((p) => ({ h2: p.title, body: p.answer })),
  links: [["Homepage", "/"], ...blogPosts.map((p) => [p.title, `/blog/${p.slug}`])],
});
for (const p of blogPosts) {
  addRoute(`/blog/${p.slug}`, {
    robots: "index",
    title: `${p.title} | PlayTurf`,
    description: p.description,
    h1: p.title,
    lastmod: p.dateModified || p.datePublished,
    jsonld: [
      buildArticleJsonLd(p, schemaOptions),
      buildBreadcrumbJsonLd([["Home", "/"], ["Guides", "/blog"], [p.title, `/blog/${p.slug}`]], schemaOptions),
    ],
    sections: [{ h2: "Quick answer", body: p.answer }, ...p.sections],
    links: [["All guides", "/blog"], ["Homepage", "/"]],
  });
}

// ── Discovery pages ────────────────────────────────────────────────────────
addRoute("/turfs", {
  robots: "index",
  title: "Browse Sports Turfs by City — PlayTurf",
  description: "Every sports turf listed on PlayTurf, grouped by city: football grounds, cricket pitches, futsal and box-cricket courts with hourly rates and live slot availability.",
  h1: "Browse Sports Turfs",
  sections: [{ h2: "How discovery works", body: "Venues are grouped by real cities from the live database. Each venue page lists photos, sports, facilities, hourly rates and reviews. Pages appear for cities and sports only when real venues exist." }],
  links: [["Open Games", "/open-games"], ["Sports directory", "/sports"], ["Homepage", "/"]],
});
addRoute("/sports", {
  robots: "index",
  title: "Book Sports by Type — Football, Cricket, Futsal & More | PlayTurf",
  description: "Find turfs bookable by the hour for each sport. Pick a sport to see venues, city coverage and hourly rates.",
  h1: "Book by Sport",
  sections: [{ h2: "Sports on PlayTurf", body: "Sports pages are derived from the sports each listed venue actually offers — commonly football, cricket, futsal and basketball. Each sport links to city-specific pages with real venues." }],
  links: [["Turfs by city", "/turfs"], ["Homepage", "/"]],
});
addRoute("/open-games", {
  robots: "index",
  title: "Open Games — Find and Join Local Games | PlayTurf",
  description: "Find Open Games hosted by other players on PlayTurf, including football, cricket and more.",
  h1: "Open Games",
  sections: [{ h2: "How Open Games work", body: `A host opens a slot at a venue. Players can join public games or request access to private games. ${bookingPolicy.openGamePaymentNotice}` }],
  links: [["Turfs", "/turfs"], ["Homepage", "/"]],
});

// ── Venue/city/sport pages from live data ─────────────────────────────────
const turfs = await fetchSeoTurfs(env, "agent-content");

// Phase 2 (item 7): per-turf JSON-LD built by the SHARED builder — the same
// function the SPA uses — so bot HTML and SPA emit identical markup. Reviews
// are fetched for the real aggregate; empty reviews → NO rating markup at all.
let reviewsByTurf = new Map();
if (FLAGS.ratingMarkupEnabled && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) try {
  const revEnv = env;
  const res = await fetch(`${revEnv.VITE_SUPABASE_URL}/rest/v1/reviews?select=turf_id,rating,comment,user_name,created_at`, {
    headers: { apikey: revEnv.VITE_SUPABASE_ANON_KEY, ...(revEnv.VITE_SUPABASE_ANON_KEY.startsWith("sb_publishable_") ? {} : { Authorization: `Bearer ${revEnv.VITE_SUPABASE_ANON_KEY}` }) },
    signal: AbortSignal.timeout(10000),
  });
  if (res.ok && FLAGS.ratingMarkupEnabled) {
    for (const r of await res.json()) {
      if (!reviewsByTurf.has(r.turf_id)) reviewsByTurf.set(r.turf_id, []);
      reviewsByTurf.get(r.turf_id).push(r);
    }
  }
} catch {
  // reviews unavailable → routes simply carry no rating markup (never fabricate)
}

// Phase 4b context for the internal-linking engine (item 6: Explore links
// are name/locality-based — NEVER raw coordinates).
const categoriesCtx = SEO_DEFAULT_SPORTS.map((name, i) => ({ id: i + 1, name, slug: slugify(name) }));
const locationsCtx = [];
const locIndex = new Map();
let nextLocId = 10;
for (const t of turfs) {
  const city = (t.city || "").trim();
  if (!city) continue;
  const cSlug = slugify(city);
  if (!locIndex.has(cSlug)) {
    locIndex.set(cSlug, { id: nextLocId++, type: "city", name: city, slug: cSlug, parent_id: null });
    locationsCtx.push(locIndex.get(cSlug));
  }
  const locality = String(t.locality || (t.address || "").split(",")[0] || "").trim();
  if (locality.length >= 3) {
    const lSlug = slugify(locality);
    const key = cSlug + "/" + lSlug;
    if (!locIndex.has(key)) {
      locIndex.set(key, { id: nextLocId++, type: "locality", name: locality, slug: lSlug, parent_id: locIndex.get(cSlug).id });
      locationsCtx.push(locIndex.get(key));
    }
  }
}
const slugForRow = (row) => venueSlug(row, env, slugify);
const turfsWithSlugs = turfs.map((t) => ({ ...t, slug: slugForRow(t) }));
const linksCtx = {
  categories: categoriesCtx,
  locations: locationsCtx,
  categoryById: new Map(categoriesCtx.map((c) => [c.id, c])),
  locationById: new Map(locationsCtx.map((l) => [l.id, l])),
  landings: [],
  turfs: turfsWithSlugs,
  knownRoutes: ["/", "/turfs", "/sports"],
};

const venueAliases = Object.create(null);
for (const t of turfs) {
  const city = (t.city || "").trim();
  const citySlug = slugify(city);
  const slug = slugForRow(t);
  for (const alias of [String(t.id), venueSlug(t, {}, slugify)]) {
    if (alias !== slug) venueAliases[`/turf/${alias}`] = `/turf/${slug}`;
  }
  const abs = (p) => canonicalizeUrl(ORIGIN + p);
  const cityLinks = city ? [[city, `/turfs/${citySlug}`]] : [];
  const venueLinks = buildInternalLinks({ ...t, slug }, { ...linksCtx, maxLinks: SEO_ENGINE_CONFIG.internalLinksMaxPerTurfPage })
    .map((link) => [link.label, link.path]);
  const local = city ? " in " + city : "";
  const demo = demoTurfs[t.id] === t.name;
  addRoute(`/turf/${slug}`, {
    ...turfMetadata(t),
    robots: demo ? "noindex" : "index",
    image: t.image,
    lastmod: t.updated_at?.slice(0, 10),
    sections: [
      { h2: "Venue details", body: `${t.name} is a sports turf${local}. Address: ${t.address || city || "\u2014"}. Operating hours: ${t.timing || "\u2014"}.` },
      { h2: "Sports and facilities", body: `Sports offered: ${(t.sport_types || []).join(", ") || "\u2014"}. Facilities: ${(t.amenities || []).join(", ") || "\u2014"}.` },
      { h2: "Booking", body: "Choose a date and check available slots and current rates on the venue page." },
    ],
    links: [...venueLinks, ...[...cityLinks, ["All turfs", "/turfs"], ["Homepage", "/"]]
      .filter(([, path]) => !venueLinks.some(([, linked]) => linked.replace(/\/+$/, "") === path.replace(/\/+$/, "")))],
    jsonld: demo ? [] : [
      buildTurfJsonLd({ ...t, slug }, reviewsByTurf.get(t.id) || [], { absoluteUrl: abs }),
      buildBreadcrumbJsonLd([["Home", "/"], ["Turfs", "/turfs"], ...cityLinks, [t.name, `/turf/${slug}`]], { absoluteUrl: abs }),
    ],
  });
}

const byCity = new Map();
for (const t of turfs) {
  if (demoTurfs[t.id] === t.name) continue;
  const city = (t.city || "").trim();
  if (!city) continue;
  if (!byCity.has(city)) byCity.set(city, []);
  byCity.get(city).push(t);
}

for (const [city, list] of byCity) {
  const citySlug = slugify(city);
  const priceMin = Math.min(...list.map((t) => t.price_per_hour).filter(Boolean));
  addRoute(`/turfs/${citySlug}`, {
    robots: "index",
    includeInSitemap: evaluateLandingPage("location", { listings: list }).indexable,
    title: `Sports Turfs in ${city} — Book by the Hour | PlayTurf`,
    description: `${list.length} sports ${list.length === 1 ? "turf" : "turfs"} in ${city}. See hourly rates from ₹${priceMin}, check live slot availability and book instantly.`,
    h1: `Sports Turfs in ${city}`,
    sections: [{ h2: "Venues in " + city, body: list.map((t) => `${t.name} — ${(t.sport_types || []).join(", ")} — ₹${t.price_per_hour}/hour — ${t.address || city}`).join("\n\n") }],
    links: [["All turfs", "/turfs"], ["Open games", "/open-games"], ["Homepage", "/"]],
  });

  const sports = new Set(list.flatMap((t) => t.sport_types || []).filter(sportOk));
  for (const s of sports) {
    const sportVenues = list.filter((t) => (t.sport_types || []).includes(s));
    addRoute(`/sports/${slugify(s)}/${citySlug}`, {
      robots: "index",
      includeInSitemap: evaluateLandingPage("category_location", { listings: sportVenues, parentListings: list }).indexable,
      title: `${s} Turfs in ${city} — Book by the Hour | PlayTurf`,
      description: `${sportVenues.length} ${s.toLowerCase()} ${sportVenues.length === 1 ? "turf" : "turfs"} in ${city} with hourly rates from ₹${Math.min(...sportVenues.map((t) => t.price_per_hour).filter(Boolean))}. Live availability and instant booking.`,
      h1: `${s} Turfs in ${city}`,
      sections: [{ h2: `${s} venues`, body: sportVenues.map((t) => `${t.name} — ₹${t.price_per_hour}/hour — ${t.address || city}`).join("\n\n") }],
      links: [["All sports", "/sports"], ["Turfs in " + city, `/turfs/${citySlug}`], ["Homepage", "/"]],
    });
  }
}

// ── Valid browser-only routes (never 404, never indexed) ──────────────────
const cricketLanding = andheriCricketLanding(turfs.filter(turf => demoTurfs[turf.id] !== turf.name));
if (cricketLanding.venues.length) {
  addRoute(ANDHERI_CRICKET_PATH, {
    title: cricketLanding.title,
    h1: cricketLanding.h1,
    description: cricketLanding.description,
    robots: cricketLanding.venues.length > 1 ? "index" : "noindex",
    sections: [{
      h2: "Compare cricket venues",
      body: cricketLanding.venues.map((t) =>
        [t.name, t.address, t.price_per_hour > 0 ? `₹${t.price_per_hour}/hour` : "", t.timing, (t.amenities || []).join(", ")].filter(Boolean).join(" · ")
      ),
    }],
    links: [["All Mumbai turfs", "/turfs/mumbai"], ...cricketLanding.venues.map((t) => [t.name, `/turf/${slugForRow(t)}`])],
  });
  routes["/turfs/mumbai"]?.links.push(["Cricket turfs in Andheri East", ANDHERI_CRICKET_PATH]);
}

for (const [routePath, route] of Object.entries(routes)) {
  if (routePath.startsWith("/turfs/") && route.robots !== "noindex" && route.includeInSitemap !== false) {
    routes["/turfs"].links.push([route.h1, routePath]);
  }
  if (!routePath.startsWith("/turf/")) continue;
  routes["/turfs"].links.push([route.h1, routePath]);
  route.links = route.links.filter(([, target]) => Object.hasOwn(routes, target.replace(/\/+$/, "") || "/"));
}

const knownSpaPaths = [
  "/login", "/signup", "/forgot-password", "/bookings", "/more", "/score-room", "/avatar", "/theme",
  "/tournaments", "/offers", "/auth/callback", "/auth/accept-terms", 
];
const privatePrefixes = [
  "/booking/", "/bookings", "/login", "/signup",
  "/forgot-password", "/avatar", "/theme", "/luxury/theme", "/more", "/score-room", "/auth", "/account/email", "/account/phone", "/api/",
];

// ── Write ──────────────────────────────────────────────────────────────────
// Verified Organization identity (mirrors src/config/business.ts)
const organization = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'PlayTurf',
  url: ORIGIN + '/',
  logo: ORIGIN + '/playturf-logo.webp',
  description: 'PlayTurf lets players find and book sports turfs — football grounds, cricket pitches, futsal and box-cricket courts — with live slot availability.',
  knowsAbout: ['Online Turf Booking', 'Sports Turf Booking', 'Cricket Turf Booking', 'Football Turf Booking', 'Sports Facility Discovery'],
  sameAs: ['https://twitter.com/playturfapp', 'https://instagram.com/playturfapp'],
};

const out = {
  generatedAt: new Date().toISOString(),
  origin: ORIGIN,
  organization,
  routes,
  venueAliases,
  knownSpaPaths,
  privatePrefixes,
};
if (!fs.existsSync(apiDir)) fs.mkdirSync(apiDir, { recursive: true });
fs.writeFileSync(path.join(apiDir, "agent-content.json"), JSON.stringify(out, null, 1));

// Amendment 2/4/5: runtime config snapshot for api/serve.js (CommonJS cannot
// import the ESM shared modules) — origin, flags and limits, same source.
fs.writeFileSync(path.join(apiDir, "seo-config.json"), JSON.stringify(buildRuntimeSeoConfig(env), null, 1));

// Sanity: the function requires this map to be parseable
JSON.parse(fs.readFileSync(path.join(apiDir, "agent-content.json"), "utf8"));
console.log(`✓ agent-content.json — ${Object.keys(routes).length} content routes (${turfs.length} venues), ${knownSpaPaths.length} SPA paths`);
