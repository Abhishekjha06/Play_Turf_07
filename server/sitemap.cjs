const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
const NS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
// Leave room under the 4.5 MB Vercel Functions response limit.
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 50_000;
const encoder = new TextEncoder();
const SITEMAP_PATH = /^\/sitemaps\/(?:pages|turfs|cities|localities|sports|open-games|tournaments|blog)(?:-[1-9]\d*)?\.xml$/;

function escapeXml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function pageUrl(origin, path) {
  return origin + (path === "/" ? "/" : path + "/");
}

function normalizeCanonical(origin, fallback, value) {
  if (!value) return fallback;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.username || url.password) return fallback;
    return pageUrl(origin, url.pathname.replace(/\/+$/, "") || "/");
  } catch {
    return fallback;
  }
}

function pageGroup(path) {
  if (path.startsWith("/turf/")) return "turfs";
  if (/^\/turfs\/[^/]+\//.test(path)) return "localities";
  if (path.startsWith("/turfs/")) return "cities";
  const section = path.split("/")[1];
  if (["sports", "open-games", "tournaments", "blog"].includes(section)) return section;
  return "pages";
}

function sitemapExclusion(origin, path, route) {
  if (/^\/(?:account|admin|api|auth|avatar|booking|bookings|checkout|client|forgot-password|login|luxury\/theme|more|owner|payments?|receipts?|signup|theme)(?:\/|$)/.test(path)) return "private route";
  if (route.robots === "noindex" || route.includeInSitemap === false) return "noindex";
  if (!/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/.test(path)) return "invalid path";
  if (!route.title?.trim() || !route.description?.trim()) return "missing metadata";
  const self = pageUrl(origin, path);
  if (self.length >= 2048) return "URL exceeds sitemap length limit";
  if (normalizeCanonical(origin, self, route.canonical) !== self) return "alternate canonical";
  return null;
}

function lastModified(value) {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value) &&
    Number.isFinite(Date.parse(value)) ? value : null;
}

function buildSitemapFiles(origin, routes, maxUrls = 10_000) {
  const limit = Number.isInteger(maxUrls) && maxUrls > 0 ? Math.min(maxUrls, MAX_ENTRIES) : MAX_ENTRIES;
  const groups = new Map();
  for (const [path, route] of Object.entries(routes).sort(([a], [b]) => a.localeCompare(b))) {
    if (sitemapExclusion(origin, path, route)) continue;
    const group = pageGroup(path);
    if (!groups.has(group)) groups.set(group, []);
    const modified = lastModified(route.lastmod);
    groups.get(group).push(`<url><loc>${escapeXml(pageUrl(origin, path))}</loc>${modified ? `<lastmod>${modified}</lastmod>` : ""}</url>\n`);
  }
  const files = new Map();
  const open = `${XML}<urlset ${NS}>\n`;
  const close = "</urlset>\n";
  const overhead = encoder.encode(open + close).length;
  for (const [group, entries] of groups) {
    let chunk = [];
    let bytes = overhead;
    let part = 0;
    function flush() {
      part += 1;
      files.set(`/sitemaps/${group}${part === 1 ? "" : `-${part}`}.xml`, open + chunk.join("") + close);
      chunk = [];
      bytes = overhead;
    }
    for (const entry of entries) {
      const size = encoder.encode(entry).length;
      if (overhead + size > MAX_BYTES) throw new Error("Sitemap entry exceeds the XML size limit");
      if (chunk.length >= limit || bytes + size > MAX_BYTES) flush();
      chunk.push(entry);
      bytes += size;
    }
    if (chunk.length) flush();
  }
  const index = `${XML}<sitemapindex ${NS}>\n${[...files.keys()].map(path =>
    `<sitemap><loc>${escapeXml(origin + path)}</loc></sitemap>\n`).join("")}</sitemapindex>\n`;
  if (files.size > MAX_ENTRIES || encoder.encode(index).length > MAX_BYTES) throw new Error("Sitemap index exceeds protocol limits");
  files.set("/sitemap.xml", index);
  return files;
}

module.exports = { buildSitemapFiles, normalizeCanonical, pageUrl, sitemapExclusion, SITEMAP_PATH };
