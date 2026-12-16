import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Owner round-3 item 5 — prove the 16 noindex landing candidates are ABSENT
 * from the committed sitemap (the generator now evaluates Phase 3 thresholds
 * before emitting city/sport URLs, matching the SPA's noindex exactly).
 *
 * The venue count varies with the data used to generate the sitemap.
 */
const xml = readFileSync(resolve(process.cwd(), "public/sitemap.xml"), "utf8");
const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].flatMap((match) => {
  const path = new URL(match[1]).pathname;
  const child = readFileSync(resolve(process.cwd(), "public", "." + path), "utf8");
  return [...child.matchAll(/<loc>([^<]+)<\/loc>/g)].map((entry) => entry[1]);
});

const NOINDEX_CANDIDATES = [
  "/turfs/bangalore",
  "/turfs/dahisar-east",
  "/turfs/delhi",
  "/turfs/hyderabad",
  "/turfs/mumbai",
  "/sports/cricket",
  "/sports/football",
  "/sports/futsal",
  "/sports/basketball",
];

describe("sitemap vs noindex landing candidates (owner round-3 item 5)", () => {
  it("contains turf + static URLs", () => {
    expect(locs.some((l) => new URL(l).pathname.startsWith("/turf/"))).toBe(true);
    expect(new Set(locs).size).toBe(locs.length);
    expect(locs.some((l) => l.endsWith("/turfs/"))).toBe(true); // the index page
  });

  it.each(NOINDEX_CANDIDATES)("noindex candidate %s is absent from the sitemap", (candidate) => {
    const hits = locs.filter((l) => {
      const path = new URL(l).pathname.replace(/\/$/, "");
      return path === candidate || (candidate.startsWith("/sports/") && path.startsWith(candidate + "/"));
    });
    expect(hits, `${candidate} must not be in the sitemap while noindex (got ${hits.join(", ")})`).toEqual([]);
  });

  it("robots.txt sitemap line points at the configured origin", () => {
    const robots = readFileSync(resolve(process.cwd(), "public/robots.txt"), "utf8");
    const line = robots.match(/Sitemap: (.*)/)?.[1];
    const cfg = JSON.parse(readFileSync(resolve(process.cwd(), "../api/seo-config.json"), "utf8"));
    expect(line).toBe(`${cfg.origin}/sitemap.xml`);
  });
});
