import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { buildSitemapFiles, SITEMAP_PATH } from "../../server/sitemap.cjs";

const readApiJson = name => JSON.parse(readFileSync(new URL(`../../api/${name}.json`, import.meta.url), "utf8"));
const content = readApiJson("agent-content");
const config = readApiJson("seo-config");
const publicDir = new URL("../public/", import.meta.url);
const children = new URL("sitemaps/", publicDir);
const files = buildSitemapFiles(config.origin, content.routes, config.sitemapMaxUrlsPerFile);

mkdirSync(children, { recursive: true });
for (const name of readdirSync(children)) {
  if (SITEMAP_PATH.test("/sitemaps/" + name) && !files.has("/sitemaps/" + name)) {
    unlinkSync(new URL(name, children));
  }
}
for (const [path, xml] of files) writeFileSync(new URL("." + path, publicDir), xml);
console.log(`Sitemap index generated with ${files.size - 1} child files`);
