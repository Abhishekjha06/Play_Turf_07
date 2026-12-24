import { describe, it, expect, afterEach } from "vitest";
import { resolve } from "node:path";
import { createRequire } from "node:module";

/**
 * Owner round-2 item 4 — the edge must never 500 when Supabase env is
 * missing: /sitemap.xml falls back to the prebuild static routes, /turf/*
 * falls back to the build artifact. Drives the REAL handler (CommonJS
 * require, env controlled per test via require-cache invalidation).
 */

const requireCjs = createRequire(import.meta.url);
const servePath = resolve(process.cwd(), "../api/serve.js");

const BOT_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) PlayTurfTest";

const ENV_KEYS = [
  "SUPABASE_URL", "VITE_SUPABASE_URL",
  "SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY",
  "SEO_ENGINE_ENABLED", "SEO_SITEMAP_ENABLED", "SEO_REDIRECTS_ENABLED",
  "VERCEL_ENV",
];

type ServeResult = { status: number; headers: Record<string, string>; body: string };

/** Run the real serve.js handler with a controlled environment. */
async function serve(
  path: string,
  ua: string,
  envOverrides: Record<string, string | undefined> = {},
  host = "play-turf.in",
): Promise<ServeResult> {
  // serve.js reads env at module load — clear the require cache so every
  // call re-evaluates with the env we set here.
  delete (requireCjs.cache as Record<string, unknown>)[servePath];
  const saved: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  Object.assign(process.env, envOverrides);
  try {
    const handler = requireCjs(servePath) as (
      req: { url: string; headers: Record<string, string> },
      res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body?: string) => void }
    ) => Promise<void>;

    const headers: Record<string, string> = {};
    let statusCode = 0;
    let body = "";
    const res = {
      get statusCode() { return statusCode; },
      set statusCode(v: number) { statusCode = v; },
      setHeader: (k: string, v: string) => { headers[k.toLowerCase()] = v; },
      end: (b?: string) => { body = b || ""; },
    };
    const req = { url: path, headers: { host, "user-agent": ua, accept: "text/html" } };
    await handler(req, res);
    return { status: statusCode, headers, body };
  } finally {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    delete (requireCjs.cache as Record<string, unknown>)[servePath];
  }
}

describe("edge fallback: no 500s when Supabase env is missing (owner round-2 item 4)", () => {
  const NO_ENV = {
    SUPABASE_URL: undefined,
    VITE_SUPABASE_URL: undefined,
    SUPABASE_ANON_KEY: undefined,
    VITE_SUPABASE_ANON_KEY: undefined,
  };

  afterEach(() => {
    delete (requireCjs.cache as Record<string, unknown>)[servePath];
  });

  it.each(["terms", "privacy-policy", "cancellation-policy", "refund-policy", "contact", "grievance-redressal", "owner-terms"])(
    "serves /%s to visitors and crawlers and lists it in the sitemap", async path => {
      const browser = await serve(`/${path}`, BROWSER_UA, NO_ENV);
      const bot = await serve(`/${path}`, BOT_UA, NO_ENV);
      const sitemap = await serve("/sitemaps/pages.xml", BOT_UA, NO_ENV);
      const canonical = `<link rel="canonical" href="https://play-turf.in/${path}/">`;
      for (const response of [browser, bot]) {
        expect(response.status).toBe(200);
        expect(response.body).toContain(canonical);
        expect(response.body).toContain("Last updated");
        expect(response.body).toContain("<h1>");
        expect(response.body).not.toContain("JavaScript Required");
        expect(response.headers["x-robots-tag"]).toMatch(/^index/);
      }
      expect(sitemap.body).toContain(`<loc>https://play-turf.in/${path}/</loc>`);
    },
  );

  it("redirects the old privacy page and keeps legal previews out of search results", async () => {
    const legacy = await serve("/privacy", BROWSER_UA, NO_ENV);
    expect(legacy.status).toBe(301);
    expect(legacy.headers.location).toBe("/privacy-policy/");

    const preview = await serve("/terms", BOT_UA, { ...NO_ENV, VERCEL_ENV: "preview" });
    expect(preview.headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(preview.body).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(preview.body).toContain('href="https://play-turf.in/terms/"');
  });

  it("/sitemap.xml → 200 application/xml with the prebuild static routes (no 500)", async () => {
    const r = await serve("/sitemap.xml", BROWSER_UA, NO_ENV);
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("application/xml");
    expect(r.body.startsWith("<?xml")).toBe(true);
    expect(r.body).toContain("<sitemapindex");
    expect(r.body).toContain("/sitemaps/pages.xml");
    expect(r.body).not.toContain("Internal Server Error");
  });

  it("/turf/:slug (bot UA) → 200 bot HTML from the build artifact, no 500", async () => {
    const r = await serve("/turf/greenfield-arena-turf-1", BOT_UA, NO_ENV);
    expect(r.status).toBe(200);
    expect(r.body).toContain("<title>");
    expect(r.body).toContain("<h1>");
  });

  it("/turf/:slug (browser UA) → 200 SPA shell, no 500", async () => {
    const r = await serve("/turf/greenfield-arena-turf-1", BROWSER_UA, NO_ENV);
    expect(r.status).toBe(200);
    expect(r.body).toContain("<!doctype html>");
  });

  it("unknown path still returns a real 404 (no soft 200, no 500)", async () => {
    const r = await serve("/definitely/not/here", BROWSER_UA, NO_ENV);
    expect(r.status).toBe(404);
    expect(r.headers["x-robots-tag"]).toContain("noindex");
  });

  it("private paths stay noindex even without env", async () => {
    const r = await serve("/bookings", BROWSER_UA, NO_ENV);
    expect(r.status).toBe(200);
    expect(r.headers["x-robots-tag"]).toContain("noindex");
  });

  it.each(["/admin", "/admin/login", "/admin/bookings", "/client", "/client/login", "/client/dashboard"])("retires %s for visitors and crawlers", async path => {
    for (const ua of [BROWSER_UA, BOT_UA]) {
      const result = await serve(path, ua, NO_ENV);
      expect(result.status).toBe(404);
      expect(result.headers["x-robots-tag"]).toContain("noindex");
    }
  });

  it("redirects public pages on the Vercel alias to the main domain", async () => {
    const r = await serve("/turfs/?city=Delhi", BROWSER_UA, NO_ENV, "play-turf-abhishekjha06s-projects.vercel.app");
    expect(r.status).toBe(308);
    expect(r.headers.location).toBe("https://play-turf.in/turfs/?city=Delhi");
  });

  it("keeps a home-page sign-in callback on the Vercel alias", async () => {
    const r = await serve("/?code=test&next=%2Fbookings", BROWSER_UA, NO_ENV, "play-turf-abhishekjha06s-projects.vercel.app");
    expect(r.status).toBe(307);
    expect(r.headers.location).toBe("/auth/callback/?code=test&next=%2Fbookings");
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  it.each(["/bookings/?tab=upcoming", "/login/", "/login/password/", "/signup/", "/forgot-password/", "/auth/email/register/"])("moves %s to the public site before sign-in", async path => {
    const r = await serve(path, BROWSER_UA, NO_ENV, "play-turf-abhishekjha06s-projects.vercel.app");
    expect(r.status).toBe(308);
    expect(r.headers.location).toBe(`https://play-turf.in${path}`);
  });

  it.each(["/auth/callback/?code=test", "/auth/reset-password/", "/auth/accept-terms/"])("serves in-flight auth page %s on the Vercel alias", async path => {
    const r = await serve(path, BROWSER_UA, NO_ENV, "play-turf-abhishekjha06s-projects.vercel.app");
    expect(r.status).toBe(200);
    expect(r.headers.location).toBeUndefined();
    expect(r.headers["x-robots-tag"]).toContain("noindex");
  });

  it("keeps sign-in on an independent preview host", async () => {
    const r = await serve("/login/", BROWSER_UA, { ...NO_ENV, VERCEL_ENV: "preview" }, "isolated-preview.vercel.app");
    expect(r.status).toBe(200);
    expect(r.headers.location).toBeUndefined();
    expect(r.headers["x-robots-tag"]).toContain("noindex");
  });
});
