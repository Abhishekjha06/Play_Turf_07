const fs = require("node:fs");
const path = require("node:path");
const createSeoHandler = require("../server/serve-seo.cjs");
const content = require("./agent-content.json");
const seoConfig = require("./seo-config.json");

let spaIndex;
try {
  spaIndex = fs.readFileSync(path.join(__dirname, "spa-index.html"), "utf8");
} catch {
  // Some local setups serve the shell from the canonical origin.
}

const options = {
  content,
  seoConfig,
  env: process.env,
  async getIndexHtml() {
    if (spaIndex) return spaIndex;
    const target = new URL("/index.html", seoConfig.origin || content.origin);
    const response = await fetch(target, { headers: { "user-agent": "playturf-serve-fn" } });
    if (!response.ok) throw new Error(`index.html fetch failed: ${response.status}`);
    return response.text();
  },
};
const primary = createSeoHandler(options);
const preview = createSeoHandler({ ...options, preview: true });

module.exports = (req, res) => {
  const host = req.headers.host?.toLowerCase() || "";
  return (/\.(?:vercel\.app|workers\.dev|pages\.dev)$/.test(host) ? preview : primary)(req, res);
};
module.exports.__internals = primary.__internals;
