import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const dist = fileURLToPath(new URL("../dist", import.meta.url));
const seo = require("../../server/serve-seo.cjs")({
  content: require("../../api/agent-content.json"),
  seoConfig: require("../../api/seo-config.json"),
  env: {},
  getIndexHtml: () => readFile(resolve(dist, "index.html"), "utf8"),
});
const types = { ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".txt": "text/plain" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/index.html" || path.startsWith("/sitemaps/") || path === "/sitemap.xml" || !extname(path)) {
    return seo(req, res);
  }
  const file = resolve(dist, "." + path);
  try {
    if (!file.startsWith(dist + sep)) throw new Error("Invalid asset path");
    const data = await readFile(file);
    res.setHeader("Content-Type", types[extname(path)] || "application/octet-stream");
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end();
  }
});

const external = process.env.SEO_BROWSER_BASE_URL;
if (!external) await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(Number(process.env.SEO_BROWSER_PORT || 0), "127.0.0.1", resolve);
});
const base = external || `http://127.0.0.1:${server.address().port}`;
if (process.argv.includes("--serve")) {
  console.log(base);
} else {
  const widths = [320, 375, 390, 430, 768, 1024, 1440];
  const results = [];
  const output = process.env.SEO_SCREENSHOT_DIR;
  let browser;
  try {
    browser = await chromium.launch({
      channel: process.env.PARITY_CHROME_PATH ? undefined : "chrome",
      executablePath: process.env.PARITY_CHROME_PATH,
    });
    if (output) await mkdir(output, { recursive: true });
    for (const width of widths) {
      const context = await browser.newContext({
        viewport: { width, height: 900 }, hasTouch: width <= 430, serviceWorkers: "block",
      });
      try {
        const page = await context.newPage();
        for (const path of ["/", "/turfs/", "/contact/"]) {
          const response = await page.goto(new URL(path, base).href);
          await page.locator("h1").first().waitFor({ timeout: 10_000 });
          const data = await page.evaluate(() => ({
            heading: document.querySelector("h1")?.textContent,
            width: document.documentElement.clientWidth,
            bodyWidth: document.documentElement.scrollWidth,
            canonical: document.querySelector('link[rel="canonical"]')?.href,
            brokenImages: [...document.images].filter(img => img.complete && !img.naturalWidth).length,
          }));
          results.push({ viewport: width, path, status: response.status(), ...data });
          if (response.status() !== 200 || data.bodyWidth > data.width || /failed to load|missing environment/i.test(data.heading)) {
            process.exitCode = 1;
          }
          if (output && (path === "/" || width === 390)) {
            await page.screenshot({ path: resolve(output, `local-${path.split("/")[1] || "home"}-${width}.png`) });
          }
        }
      } finally {
        await context.close();
      }
    }
    const raw = await browser.newContext({ javaScriptEnabled: false, userAgent: "Googlebot" });
    try {
      const page = await raw.newPage();
      await page.goto(new URL("/about/", base).href);
      if (!await page.locator("main h1").count()) throw new Error("About heading is missing with JavaScript disabled");
    } finally {
      await raw.close();
    }
  } finally {
    await browser?.close();
    if (!external) server.close();
    console.log(JSON.stringify(results, null, 2));
  }
}
