import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { buildSitemapFiles } = require("../../../server/sitemap.cjs");
const handler = require("../../../server/serve-seo.cjs");
const origin = "https://play-turf.in";
const home = { title: "Home", description: "Find places to play.", h1: "Home" };

afterEach(() => vi.restoreAllMocks());

async function request(serve: ReturnType<typeof handler>, url: string, ua = "browser", host = "play-turf.in") {
  const res = {
    statusCode: 0, body: "", headers: new Map<string, string>(),
    setHeader(key: string, value: string) { this.headers.set(key.toLowerCase(), value); },
    end(value = "") { this.body = value; },
  };
  await serve({ url, headers: { host, "user-agent": ua } }, res);
  return res;
}

describe("SEO serving and sitemap index", () => {
  it("splits pages and omits alternate canonicals, noindex pages and invented timestamps", () => {
    const files = buildSitemapFiles(origin, {
      "/": home,
      "/about": { ...home, lastmod: "2026-01-31", canonical: "https://preview.vercel.app/about/" },
      "/other": { ...home, canonical: origin + "/about/" },
      "/turfs/empty": { ...home, includeInSitemap: false },
      "/admin/dashboard": home,
      "/client": home,
      "/payments/receipt": home,
    }, 1);
    expect([...files.keys()]).toEqual(["/sitemaps/pages.xml", "/sitemaps/pages-2.xml", "/sitemap.xml"]);
    expect(files.get("/sitemaps/pages.xml")).not.toContain("lastmod");
    expect(files.get("/sitemaps/pages-2.xml")).toContain("<lastmod>2026-01-31</lastmod>");
    expect(files.get("/sitemaps/pages-2.xml")).toContain(`<loc>${origin}/about/</loc>`);
  });

  it("keeps core sitemap XML available during a cold Supabase outage", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const serve = handler({
      content: { routes: { "/": home, "/turf/old-venue": home, "/turfs/old-city": home } },
      seoConfig: { origin, flags: { enabled: true, sitemapEnabled: true } },
      env: { SUPABASE_URL: "https://fixture.example", SUPABASE_ANON_KEY: "sb_publishable_fixture" },
    });
    const index = await request(serve, "/sitemap.xml", "Googlebot");
    expect(index.statusCode).toBe(200);
    expect(index.headers.get("content-type")).toContain("application/xml");
    expect(index.headers.get("cache-control")).toContain("s-maxage=30");
    expect(index.body).toContain("/sitemaps/pages.xml");
    expect(index.body).not.toMatch(/(?:turfs|cities)\.xml/);
    expect((await request(serve, "/sitemaps/pages.xml")).statusCode).toBe(200);
    expect((await request(serve, "/sitemaps/turfs.xml")).headers.get("retry-after")).toBe("60");
    expect((await request(serve, "/sitemaps/unknown.xml")).statusCode).toBe(404);
  });

  it("serves identical content before JS, excludes filters and preserves a www redirect query", async () => {
    const serve = handler({
      content: { routes: { "/": home, "/about": { ...home, h1: "About" } } },
      seoConfig: { origin }, env: {},
      getIndexHtml: async () => '<html><head><title>Old</title></head><body><div id="root"></div></body></html>',
    });
    const page = await request(serve, "/about/");
    expect(page.body).toContain("<h1>About</h1>");
    expect(page.body).toContain(`href="${origin}/about/"`);
    expect((await request(serve, "/about/", "Googlebot")).body).toBe(page.body);
    expect((await request(serve, "/?q=sport")).headers.get("x-robots-tag")).toContain("noindex");
    expect((await request(serve, "/auth/nonexistent/")).statusCode).toBe(404);
    const redirected = await request(serve, "/booking/123/?ref=hello", "browser", "www.play-turf.in");
    expect(redirected.statusCode).toBe(308);
    expect(redirected.headers.get("location")).toBe(origin + "/booking/123/?ref=hello");
  });

  it("shares paginated live reads across children and replaces listings when the cache expires", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    let active = true;
    const turfs = Array.from({ length: 100 }, (_, id) => ({ id: id + 1, slug: "other-" + (id + 1) }));
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("seo_public_turfs")) {
        if (!url.searchParams.has("id")) return Response.json(turfs);
        if (url.searchParams.get("id") === "gt.101") return Response.json([]);
        expect(url.searchParams.get("id")).toBe("gt.100");
        return Response.json(active ? [{ id: 101, name: "New venue", slug: "new-venue", updated_at: "2026-12-12" }] : []);
      }
      return Response.json(url.searchParams.has("id") ? [] : [{
        id: 1, entity_id: 101, slug: "new-venue", seo_title: "New venue",
        meta_description: "A public sports venue",
      }]);
    });
    const serve = handler({
      content: { routes: { "/": home, "/turf/archived": home } },
      seoConfig: { origin, flags: { enabled: true, sitemapEnabled: true } },
      env: { SUPABASE_URL: "https://fixture.example", SUPABASE_ANON_KEY: "sb_publishable_fixture" },
    });
    const [index, child] = await Promise.all([request(serve, "/sitemap.xml"), request(serve, "/sitemaps/turfs.xml")]);
    expect(index.body).toContain("/sitemaps/turfs.xml");
    expect(child.body).toContain("/turf/new-venue/");
    expect(child.body).not.toContain("/turf/archived/");
    expect(spy).toHaveBeenCalledTimes(5);
    active = false;
    now += 300_001;
    expect((await request(serve, "/sitemaps/turfs.xml")).statusCode).toBe(404);
    expect((await request(serve, "/sitemap.xml")).body).not.toContain("/sitemaps/turfs.xml");
  });

  it("serves approved city and locality URLs from current public inventory", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
      const url = new URL(String(input));
      if (url.searchParams.has("id")) return Response.json([]);
      if (url.pathname.endsWith("/seo_public_turfs")) {
        return Response.json([
          { id: 1, name: "Venue One", slug: "venue-one", city: "Mumbai", address: "A, Andheri East" },
          { id: 2, name: "Venue Two", slug: "venue-two", city: "Mumbai", address: "B, Andheri East" },
        ]);
      }
      if (url.pathname.endsWith("/seo_public_landing_pages")) {
        return Response.json([
          { id: 1, route_path: "/turfs/mumbai/", is_indexable: true, status: "approved", listing_count: 2 },
          { id: 2, route_path: "/turfs/mumbai/andheri-east-block/", is_indexable: true, status: "approved", listing_count: 2 },
          { id: 3, route_path: "/turfs/mumbai/andheri/", is_indexable: true, status: "approved", listing_count: 2 },
        ]);
      }
      return Response.json([]);
    });
    const serve = handler({
      content: { routes: { "/": home } },
      seoConfig: { origin, flags: { enabled: true, sitemapEnabled: true, landingPagesEnabled: true } },
      env: { SUPABASE_URL: "https://fixture.example", SUPABASE_ANON_KEY: "sb_publishable_fixture" },
      getIndexHtml: async () => '<html><head></head><body><div id="root"></div></body></html>',
    });
    expect((await request(serve, "/sitemaps/cities.xml")).body).toContain("/turfs/mumbai/");
    const localities = await request(serve, "/sitemaps/localities.xml");
    expect(localities.body).toContain("/turfs/mumbai/andheri/");
    expect(localities.body).not.toContain("/turfs/mumbai/andheri-east-block/");
    const page = await request(serve, "/turfs/mumbai/andheri/");
    expect(page.statusCode).toBe(200);
    expect(page.headers.get("x-robots-tag")).not.toContain("noindex");
    expect(page.body).toContain("Venue One");
  });
});
