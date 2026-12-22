import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { JSDOM } from "jsdom";
import { SITEMAP_PATH, sitemapExclusion } from "../../server/sitemap.cjs";

const require = createRequire(import.meta.url);
const content = require("../../api/agent-content.json");
const config = require("../../api/seo-config.json");
const handler = require("../../server/serve-seo.cjs")({
  content, seoConfig: config, env: {},
  getIndexHtml: async () => readFileSync(new URL("../../api/spa-index.html", import.meta.url), "utf8"),
});
const origin = config.origin;
const base = process.env.SEO_AUDIT_BASE_URL;
const publicDir = new URL("../public/", import.meta.url);
const failures = [];
const warnings = [];
const titles = new Map();
const descriptions = new Map();
const xmlNamespace = "http://www.sitemaps.org/schemas/sitemap/0.9";
const links = new Set();
const publicUrls = new Set();
const childUrls = new Set();
const required = ["/", "/about/", "/contact/", "/terms/", "/privacy-policy/", "/cancellation-policy/", "/refund-policy/", "/grievance-redressal/"];

async function get(path, bot = false) {
  const headers = { host: new URL(origin).host, "user-agent": bot ? "Googlebot" : "PlayTurf SEO audit" };
  if (base) {
    delete headers.host;
    const response = await fetch(new URL(path, base), { headers, redirect: "manual", signal: AbortSignal.timeout(10_000) });
    return { statusCode: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
  }
  if (path === "/robots.txt" || path === "/llms.txt") {
    return { statusCode: 200, headers: {}, body: readFileSync(new URL("." + path, publicDir), "utf8") };
  }
  const response = {
    statusCode: 200, headers: {}, body: "",
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    end(body) { this.body = body || ""; },
  };
  await handler({ url: path, headers }, response);
  return response;
}

async function readSitemap(path, root, item) {
  const [response, crawler] = await Promise.all([get(path), get(path, true)]);
  if (response.statusCode !== 200 || !/^application\/xml\b/i.test(response.headers["content-type"] || "")) {
    failures.push(`${path}: expected 200 application/xml, got ${response.statusCode}`);
    return [];
  }
  if (crawler.statusCode !== 200 || !/^application\/xml\b/i.test(crawler.headers["content-type"] || "") ||
      crawler.body !== response.body) {
    failures.push(`${path}: Googlebot did not receive the same 200 XML response`);
  }
  if (!base && readFileSync(new URL("." + path, publicDir), "utf8") !== response.body) {
    failures.push(`${path}: build output differs from the serving handler`);
  }
  try {
    const dom = new JSDOM(response.body, { contentType: "application/xml" });
    const document = dom.window.document;
    try {
      const node = document.documentElement;
      if (node.localName !== root || node.namespaceURI !== xmlNamespace) throw new Error(`expected <${root}>`);
      const entries = [...node.children];
      if (!entries.length || entries.length > 50_000 || Buffer.byteLength(response.body) > 50 * 1024 * 1024) {
        throw new Error("empty or exceeds sitemap protocol limits");
      }
      return entries.map(entry => {
        const locations = [...entry.children].filter(child => child.localName === "loc" && child.namespaceURI === xmlNamespace);
        if (entry.localName !== item || entry.namespaceURI !== xmlNamespace || locations.length !== 1) throw new Error("invalid entry");
        const url = new URL(locations[0].textContent);
        if (url.origin !== origin || url.search || url.hash || url.username || url.password) throw new Error(`noncanonical URL ${url.href}`);
        return url.pathname;
      });
    } finally {
      dom.window.close();
    }
  } catch (error) {
    failures.push(`${path}: ${error.message}`);
    return [];
  }
}

function recordMetadata(map, value, path) {
  const key = value.trim().toLowerCase();
  if (map.has(key)) failures.push(`${path}: duplicate metadata with ${map.get(key)}`);
  map.set(key, path);
}

for (const path of await readSitemap("/sitemap.xml", "sitemapindex", "sitemap")) {
  if (!SITEMAP_PATH.test(path) || childUrls.has(path)) {
    failures.push(`${path}: invalid or duplicate child sitemap`);
    continue;
  }
  childUrls.add(path);
  for (const url of await readSitemap(path, "urlset", "url")) {
    if (publicUrls.has(url)) failures.push(`${url}: duplicate sitemap URL`);
    publicUrls.add(url);
  }
}
for (const path of required) if (!publicUrls.has(path)) failures.push(`${path}: missing required public URL`);
const robotsResponses = await Promise.all([get("/robots.txt"), get("/robots.txt", true)]);
for (const robots of robotsResponses) {
  if (robots.statusCode !== 200 || !robots.body.split(/\r?\n/).includes(`Sitemap: ${origin}/sitemap.xml`) ||
      /^Disallow:[ \t]*\/[ \t]*$/im.test(robots.body)) {
    failures.push("/robots.txt: invalid sitemap declaration or site-wide crawl block");
  }
}

if (!process.argv.includes("--sitemap-only")) {
  for (const path of publicUrls) {
    const [response, crawler] = await Promise.all([get(path), get(path, true)]);
    if (response.statusCode !== 200 || crawler.statusCode !== 200 ||
        [response, crawler].some(result => /noindex/i.test(result.headers["x-robots-tag"]))) {
      failures.push(`${path}: sitemap URL returns a redirect, error or noindex`);
      continue;
    }
    if (response.body !== crawler.body) warnings.push(`${path}: crawler and browser HTML differ`);
    const dom = new JSDOM(response.body, { url: origin + path });
    const document = dom.window.document;
    const description = document.querySelector('meta[name="description"]')?.content;
    const headings = [...document.querySelectorAll("main h1")];
    if (!document.title.trim() || !description?.trim() || headings.length !== 1 || !headings[0].textContent.trim()) {
      failures.push(`${path}: missing title, description or visible main heading`);
    } else {
      recordMetadata(titles, document.title, path);
      recordMetadata(descriptions, description, path);
    }
    if (document.querySelector('link[rel="canonical"]')?.href !== origin + path ||
        /noindex/i.test(document.querySelector('meta[name="robots"]')?.content || "")) {
      failures.push(`${path}: canonical mismatch or HTML noindex`);
    }
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent);
        if (!data["@context"] || !data["@type"] || /https?:\/\/[^/"\s]+\.(?:vercel\.app|workers\.dev|pages\.dev)\b/i.test(script.textContent)) {
          throw new Error("missing schema type/context or contains a preview URL");
        }
      } catch (error) {
        failures.push(`${path}: invalid JSON-LD (${error.message})`);
      }
    }
    for (const anchor of document.querySelectorAll("main a[href]")) {
      const url = new URL(anchor.href);
      if (url.origin === origin) links.add(url.pathname);
    }
    dom.window.close();
  }
  for (const path of links) {
    if (publicUrls.has(path)) continue;
    const response = await get(path);
    if (response.statusCode >= 400) failures.push(`${path}: broken internal link (${response.statusCode})`);
  }
  for (const path of ["/login/", "/signup/", "/bookings/", "/account/email/", "/?q=cricket", "/admin/", "/seo-audit-missing/"]) {
    const response = await get(path);
    const missing = path === "/admin/" || path === "/seo-audit-missing/";
    if (response.statusCode !== (missing ? 404 : 200) || !/noindex/i.test(response.headers["x-robots-tag"])) {
      failures.push(`${path}: unexpected status or indexing directive`);
    }
  }
  const privacy = await get("/privacy/?seo_audit=1");
  if (privacy.statusCode !== 301 || privacy.headers.location !== "/privacy-policy/?seo_audit=1") {
    failures.push("/privacy/: expected a permanent redirect with the query preserved");
  }
}

const excludedRoutes = Object.entries(content.routes).flatMap(([path, route]) => {
  const reason = sitemapExclusion(origin, path, route);
  return reason ? [{ path, reason }] : [];
});
console.log(JSON.stringify({
  target: base || "local serving handler",
  auditedAt: new Date().toISOString(),
  sitemapStatus: failures.length ? "failed" : "passed",
  childSitemaps: childUrls.size,
  sitemapUrls: publicUrls.size,
  staticPublicRoutes: Object.keys(content.routes).length,
  excludedRoutes,
  duplicateMetadata: failures.filter(issue => issue.includes("duplicate metadata")).length,
  brokenInternalLinks: failures.filter(issue => issue.includes("broken internal link")).length,
  warnings, failures,
}, null, 2));
if (failures.length) process.exitCode = 1;
