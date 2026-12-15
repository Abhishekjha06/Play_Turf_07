/** Shared SEO and SPA routing for the Vercel function and Cloudflare Worker. */
module.exports = function createSeoHandler({
  content, seoConfig: SEO_CFG, env, getIndexHtml, preview = false, isPrivateSpaRoute,
}) {
  const ROUTES = content.routes || {};
  const SPA_PATHS = new Set(content.knownSpaPaths || []);
  const PRIVATE_PREFIXES = content.privatePrefixes || [];
  // Amendment 2: origin + flags come from the build-time seo-config.json
  // (generated from the single config source); agent-content.origin is the
  // pre-engine fallback.
  const ORIGIN = (SEO_CFG && SEO_CFG.origin) || content.origin || "https://play-turf.in";
  const PUBLIC_SITE_ALIASES = new Set([
    "play-turf-abhishekjha06s-projects.vercel.app",
    "play-turf-git-main-abhishekjha06s-projects.vercel.app",
  ]);
  const SEO_FLAGS = (SEO_CFG && SEO_CFG.flags) || { enabled: false, sitemapEnabled: false, redirectsEnabled: false };

  // Amendment 2: preview deployments are noindexed at the edge. Preview = a
  // Vercel environment that is explicitly set and not production (locally unset
  // VERCEL_ENV must NOT trigger noindex — the pre-migration fallback origin is
  // itself a vercel URL). Production builds fail earlier at prebuild if the
  // origin is a *.vercel.app URL; here we only log loudly.
  const ORIGIN_IS_VERCEL = /(^|\.)vercel\.app$/.test(new URL(ORIGIN).hostname);
  const VERCEL_ENV_SET = Boolean(env.VERCEL_ENV);
  const IS_PREVIEW = preview || Boolean(
    (SEO_CFG && SEO_CFG.isPreview) ||
      (VERCEL_ENV_SET && env.VERCEL_ENV !== "production")
  );
  if (!IS_PREVIEW && ORIGIN_IS_VERCEL) {
    console.error("[serve] WARNING: production origin is a vercel.app URL — set VITE_SITE_ORIGIN to the real domain.");
  }

  // Amendment 4: anon-key reads against the published-only views, 2s timeout,
  // never service-role. Any failure returns null → caller falls back to the
  // build-time data.
  const SB_URL = (env.SUPABASE_URL || env.VITE_SUPABASE_URL)?.replace(/\/+$/, "");
  const SB_ANON = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  async function fetchSeoPublic(view, qs) {
    if (!SB_URL || !SB_ANON) return null;
    try {
      const res = await fetch(`${SB_URL}/rest/v1/${view}?${qs}`, {
        headers: {
          apikey: SB_ANON,
          ...(SB_ANON.startsWith("sb_publishable_") ? {} : { Authorization: `Bearer ${SB_ANON}` }),
        },
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  // Amendment 5: /sitemap.xml served from a cached route reading the DB
  // (published turfs only, real updated_at lastmod), static pages still from
  // the prebuild artifact. Falls back to agent-content routes when the DB is
  // unreachable, the engine is off, or the flag disables it.
  function esc(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function slugifyServe(text) {
    return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  const STATIC_SITEMAP_ROUTES = Object.keys(ROUTES).filter((p) => !/\.[a-z0-9]{2,5}$/i.test(p));
  // Item 5: seo_landing_pages.is_indexable (worker-written) is the SINGLE source
  // for landing URLs in the sitemap. Empty set when unavailable → prebuild
  // snapshot fallback (never a 500).
  async function fetchNoindexLandingPaths() {
    const rows = await fetchSeoPublic("seo_public_landing_pages", new URLSearchParams({ select: "route_path,is_indexable" }));
    if (!rows || !rows.length) return new Set();
    return new Set(rows.filter((r) => !r.is_indexable && r.route_path).map((r) => String(r.route_path).replace(/\/+$/, "")));
  }
  async function buildSitemapXml() {
    const noindexLandings = await fetchNoindexLandingPaths();
    const [liveTurfs, liveMetadata] = SEO_FLAGS.enabled && SEO_FLAGS.sitemapEnabled
      ? await Promise.all([
          fetchSeoPublic("seo_public_turfs", new URLSearchParams({
            select: "id,name,slug,city,image,updated_at",
            order: "updated_at.desc",
          })),
          fetchSeoPublic("seo_public_metadata", new URLSearchParams({
            select: "slug",
            entity_type: "eq.turf",
            robots_index: "eq.true",
          })),
        ])
      : [null, null];
    const useLiveTurfs = Array.isArray(liveTurfs) && Array.isArray(liveMetadata);
    const staticRoutes = STATIC_SITEMAP_ROUTES.filter((p) =>
      ROUTES[p].robots !== "noindex" &&
      ROUTES[p].includeInSitemap !== false &&
      !noindexLandings.has(p) &&
      (!useLiveTurfs || !p.startsWith("/turf/"))
    );
    const staticPart = staticRoutes.map(
      (p) => `<url><loc>${esc(ORIGIN)}${esc(p === "/" ? "/" : p + "/")}</loc><lastmod>${esc((ROUTES[p] && ROUTES[p].lastmod) || String(content.generatedAt).slice(0, 10))}</lastmod></url>`
    ).join("");
    let turfPart = "";
    if (useLiveTurfs) {
      const indexableSlugs = new Set(liveMetadata.map((row) => row.slug));
      turfPart = liveTurfs
        .map((t) => {
          const legacySlug = [t.name, t.id].filter(Boolean).map(slugifyServe).filter(Boolean).join("-");
          const slug = t.slug || legacySlug;
          if (t.slug ? !indexableSlugs.has(slug) : !Object.hasOwn(ROUTES, `/turf/${slug}`)) return "";
          const lastmod = String(t.updated_at || "").slice(0, 10);
          const img = t.image ? `<image:image><image:loc>${esc(/^https?:/i.test(t.image) ? t.image : ORIGIN + t.image)}</image:loc></image:image>` : "";
          return `<url><loc>${esc(ORIGIN)}/turf/${esc(slug)}/</loc>${lastmod ? `<lastmod>${esc(lastmod)}</lastmod>` : ""}${img}</url>`;
        })
        .join("");
    }
    return `<?xml version="1.0" encoding="UTF-8"?>
  <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${staticPart}${turfPart}
  </urlset>`;
  }

  const BOT_UA =
    /(bot|crawler|spider|slurp|googlebot|bingbot|yandex|baiduspider|duckduckbot|facebookexternalhit|linkedinbot|twitterbot|whatsapp|telegrambot|gptbot|claudebot|anthropic-ai|perplexity|oai-httpclient|chatgpt|openai|applebot|semrush|ahrefs|mj12bot|petalbot|bytespider|amazonbot|diffbot|smartproxy|serp)/i;

  /** Parse an Accept header into a q-weighted map. */
  function parseAccept(header) {
    const weights = {};
    String(header || "")
      .split(",")
      .forEach((part) => {
        const [type, ...params] = part.trim().split(";");
        let q = 1;
        for (const p of params) {
          const m = p.trim().match(/^q=([\d.]+)$/);
          if (m) q = parseFloat(m[1]);
        }
        weights[type.trim().toLowerCase()] = Math.max(weights[type.trim().toLowerCase()] || 0, q);
      });
    return weights;
  }

  function prefersMarkdown(header) {
    const w = parseAccept(header);
    const md = w["text/markdown"] ?? w["text/x-markdown"] ?? 0;
    const html = w["text/html"] ?? (header && /text\/\*/.test(header) && !/text\/markdown/.test(header) ? 1 : 0);
    const any = w["*/*"] ?? 0;
    if (md === 0) return false;
    return md > html || (md > 0 && html === 0 && md >= any);
  }

  function normalizePath(pathname) {
    try {
      return decodeURIComponent(pathname || "/");
    } catch {
      return pathname || "/";
    }
    // note: trailing slashes are canonicalized by Vercel (trailingSlash: true)
  }

  function isPrivate(path_) {
    return PRIVATE_PREFIXES.some((p) => path_ === p || (p.endsWith("/") ? path_.startsWith(p) : path_.startsWith(p + "/") || path_ === p));
  }

  function toMarkdown(route, path_) {
    const lines = [];
    lines.push(`# ${route.h1 || route.title}`);
    lines.push("");
    if (route.description) lines.push(route.description, "");
    if (route.legal) lines.push(`Effective date: ${route.effectiveDate}`, `Last updated: ${route.lastUpdated}`, "");
    if (route.headerLinks?.length) {
      for (const [label, href] of route.headerLinks) lines.push(`- [${label}](${new URL(href, ORIGIN).href})`);
      lines.push("");
    }
    for (const s of route.sections || []) {
      lines.push(`## ${s.h2}`, "");
      if (Array.isArray(s.body)) {
        s.body.forEach((b) => lines.push(`- ${b}`));
        lines.push("");
      } else {
        lines.push(s.body, "");
      }
    }
    const links = [...(route.links || []), ...(route.externalLinks || [])];
    if (links.length) {
      lines.push("## Related pages", "");
      for (const [label, href] of links) {
        lines.push(`- [${label}](${new URL(href, ORIGIN).href})`);
      }
      lines.push("");
    }
    lines.push("---", "");
    lines.push(`Sitemap: ${ORIGIN}/sitemap.xml`, `Agent documentation: ${ORIGIN}/llms.txt`);
    return lines.join("\n");
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function routeBody(route) {
    const sections = (route.sections || [])
      .map((s) => {
        const body = Array.isArray(s.body)
          ? route.legal
            ? s.body.map((b) => `<p>${escapeHtml(b)}</p>`).join("")
            : `<ul>${s.body.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`
          : `<p>${escapeHtml(s.body)}</p>`;
        const heading = s.h2 || s.heading;
        const id = s.id ? ` id="${escapeHtml(s.id)}"` : "";
        return `<section${id}>${heading ? `<h2>${escapeHtml(heading)}</h2>` : ""}${body}</section>`;
      })
      .join("\n");
    const renderLink = ([label, href]) => `<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`;
    const headerLinks = (route.headerLinks || []).map(renderLink).join("");
    const links = [...(route.links || []), ...(route.externalLinks || [])]
      .map(renderLink)
      .join("");
    return `<main>
  <a class="brand" href="/"><span>PlayTurf</span></a>
  <h1>${escapeHtml(route.h1 || route.title)}</h1>
  ${route.legal ? `<p>${escapeHtml(route.description)}</p><p>Effective date: ${escapeHtml(route.effectiveDate)}. Last updated: ${escapeHtml(route.lastUpdated)}.</p>` : ""}
  ${headerLinks ? `<nav aria-label="PlayTurf policies and support"><ul>${headerLinks}</ul></nav>` : ""}
  ${sections}
  <nav aria-label="Related pages"><ul>${links}</ul></nav>
  </main>`;
  }

  function legalSpaHtml(html, route, path_, robots) {
    const canonical = `${ORIGIN}${path_}/`;
    const head = [
      `<title>${escapeHtml(route.title)}</title>`,
      `<meta name="description" content="${escapeHtml(route.description)}">`,
      `<meta name="robots" content="${escapeHtml(robots)}">`,
      `<link rel="canonical" href="${escapeHtml(canonical)}">`,
      ...Object.entries({ "og:title": route.title, "og:description": route.description, "og:url": canonical })
        .map(([property, value]) => `<meta property="${property}" content="${escapeHtml(value)}">`),
      `<meta name="twitter:title" content="${escapeHtml(route.title)}">`,
      `<meta name="twitter:description" content="${escapeHtml(route.description)}">`,
    ].join("\n  ");
    return html.replace(/<title>[\s\S]*?<\/title>/i, "")
      .replace(/<(?:meta|link)\b[^>]*(?:name|property|rel)="(?:description|robots|canonical|og:title|og:description|og:url|twitter:title|twitter:description)"[^>]*>/gi, "")
      .replace(/<noscript>(?:(?!<\/noscript>)[\s\S])*?JavaScript Required[\s\S]*?<\/noscript>/i, "")
      .replace("</head>", () => `${head}\n</head>`)
      .replace('<div id="root"></div>', () => `<div id="root" data-static-legal><div class="mx-auto max-w-3xl space-y-4 p-6">${routeBody(route)}</div></div>`);
  }

  function toHtml(route, path_, { status = 200 } = {}) {
    const robots = IS_PREVIEW ? "noindex, nofollow" : route.robots === "noindex" || isPrivate(path_) ? "noindex, follow" : "index, follow, max-image-preview:large";
    // Phase 2: per-route canonical (from seo_metadata) overrides ORIGIN+path;
    // per-route JSON-LD (built at build time from the shared builder) joins the
    // Organization block. `</` is escaped so JSON can never close the script tag.
    // Canonical trailing-slash policy (amendment 7): page paths end with "/",
    // file paths don't — same rules as canonicalizeUrl in the shared builder.
    const isFile = /\.[a-z0-9]{2,5}$/i.test(path_);
    const canonicalHref = route.canonical || `${ORIGIN}${escapeHtml(path_)}${!isFile && !path_.endsWith("/") && path_ !== "/" ? "/" : ""}`;
    const routeJsonLd = (route.jsonld || [])
      .map((obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/<\//g, "<\\/")}</script>`)
      .join("\n");
    return `<!doctype html>
  <html lang="en">
  <head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(route.title)}</title>
  <meta name="description" content="${escapeHtml(route.description)}">
  <meta name="robots" content="${robots}">
  <link rel="canonical" href="${escapeHtml(canonicalHref)}">
  <meta property="og:title" content="${escapeHtml(route.title)}">
  <meta property="og:description" content="${escapeHtml(route.description)}">
  <meta property="og:url" content="${escapeHtml(canonicalHref)}">
  <meta property="og:site_name" content="PlayTurf">
  <script type="application/ld+json">${JSON.stringify(content.organization || {})}</script>
  ${routeJsonLd}
  <style>
    body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;background:#070808;color:#e7eceb;line-height:1.6}
    main{max-width:760px;margin:0 auto;padding:2.5rem 1.25rem 4rem}
    a{color:#2dd4bf}
    h1{font-size:1.6rem;letter-spacing:-0.02em}
    h2{font-size:1.05rem;margin-top:2rem;color:#99f6e4}
    .brand{display:inline-flex;gap:.5rem;align-items:center;font-weight:800;text-decoration:none;margin-bottom:1.5rem}
    .brand span{background:rgba(20,184,166,.15);color:#2dd4bf;border:1px solid rgba(20,184,166,.3);border-radius:.6rem;padding:.3rem .55rem;font-size:.8rem}
    footer{border-top:1px solid rgba(255,255,255,.08);margin-top:3rem;padding-top:1rem;font-size:.8rem;color:#71717a}
    ul{padding-left:1.2rem}
  </style>
  </head>
  <body>
  ${routeBody(route)}
  </body>
  </html>`;
  }

  function notFoundHtml(path_) {
    return `<!doctype html>
  <html lang="en">
  <head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>404 – Page Not Found | PlayTurf</title>
  <meta name="robots" content="noindex">
  <link rel="canonical" href="${ORIGIN}/404">
  <style>
    body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070808;color:#e7eceb;line-height:1.6}
    .card{max-width:520px;padding:2.5rem;text-align:center}
    a{color:#2dd4bf}
    code{background:rgba(255,255,255,.07);border-radius:.4rem;padding:.15rem .4rem;font-size:.85em}
    ul{text-align:left;display:inline-block}
  </style>
  </head>
  <body>
  <div class="card">
  <h1>404 – Page Not Found</h1>
  <p>The requested PlayTurf page could not be found.</p>
  <p>The resource may have been moved, removed or may never have existed.</p>
  <p>You can explore PlayTurf using the <a href="/">homepage</a>, the pages below, the <a href="/sitemap.xml">sitemap</a> and the <a href="/llms.txt">agent documentation</a>.</p>
  <ul>
  <li><a href="/">Homepage</a></li>
  <li><a href="/turfs">Turfs</a></li>
  <li><a href="/open-games">Open Games</a></li>
  <li><a href="/blog">Guides</a></li>
  <li><a href="/about">About</a></li>
  <li><a href="/contact">Contact</a></li>
  <li><a href="/privacy">Privacy</a></li>
  </ul>
  <p><code>${escapeHtml(path_)}</code></p>
  </div>
  </body>
  </html>`;
  }

  function notFoundMarkdown(path_) {
    return [
      "# 404 – Page Not Found",
      "",
      "The requested PlayTurf page could not be found.",
      "",
      "The resource may have been moved, removed or may never have existed.",
      "",
      `Requested URL: ${ORIGIN}${path_}`,
      "",
      "You can explore PlayTurf using the homepage, the public pages, the sitemap and the agent documentation.",
      "",
      `- Homepage: ${ORIGIN}/`,
      "- About: /about",
      "- Contact: /contact",
      "- Privacy: /privacy",
      `- Sitemap: ${ORIGIN}/sitemap.xml`,
      `- Agent documentation: ${ORIGIN}/llms.txt`,
      "",
    ].join("\n");
  }

  function privateMarkdown(path_) {
    return [
      "# PlayTurf — Private page",
      "",
      `The URL ${ORIGIN}${path_} is part of the PlayTurf application but is not public content.`,
      "",
      "It requires an authenticated account and is excluded from search indexing by design.",
      "",
      "Public content is available from the homepage and the sitemap.",
      "",
      `- Homepage: ${ORIGIN}/`,
      `- Sitemap: ${ORIGIN}/sitemap.xml`,
      `- Agent documentation: ${ORIGIN}/llms.txt`,
      "",
    ].join("\n");
  }


  const serve = async (req, res) => {
    const requestUrl = new URL(req.url || "/", ORIGIN);
    const path_ = normalizePath(requestUrl.pathname.replace(/\/+$/, "") || "/");

    // Finish sign-in on the origin that holds the PKCE verifier.
    if (path_ === "/" && requestUrl.searchParams.get("code")) {
      res.statusCode = 307;
      res.setHeader("Location", `/auth/callback/${requestUrl.search}`);
      res.setHeader("Cache-Control", "no-store");
      res.end();
      return;
    }

    // Only page requests reach this handler. Static assets and auth APIs stay
    // on the same host as the admin and login pages that load them.
    const host = req.headers.host?.toLowerCase();
    if (PUBLIC_SITE_ALIASES.has(host) && !isPrivate(path_.toLowerCase())) {
      const canonical = new URL("https://play-turf.in");
      canonical.pathname = requestUrl.pathname;
      canonical.search = requestUrl.search;
      res.statusCode = 308;
      res.setHeader("Location", canonical.href);
      res.end();
      return;
    }
    const ua = req.headers["user-agent"] || "";
    const accept = req.headers.accept || "";
    const wantsMarkdown = prefersMarkdown(accept);

    if (path_ === "/privacy") {
      res.statusCode = 301;
      res.setHeader("Location", `/privacy-policy/${requestUrl.search}`);
      return res.end();
    }

    // Native ServerResponse API only — Vercel's Node functions do NOT provide
    // Express-style res.set(...)/res.status(...) chaining.
    const sendHtml = (status, body, robotsTag) => {
      res.statusCode = status;
      res.setHeader("Vary", "Accept, User-Agent");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("X-Robots-Tag", robotsTag);
      res.end(body);
    };
    const sendMarkdown = (status, body) => {
      res.statusCode = status;
      res.setHeader("Vary", "Accept, User-Agent");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("X-Robots-Tag", IS_PREVIEW ? "noindex, nofollow" : "noindex");
      res.end(body);
    };

    // 0. Amendment 5: dynamic sitemap — cached at the CDN, refreshed hourly
    //    without a deploy (DB read with 2s timeout; prebuild statics always kept).
    if (path_ === "/sitemap.xml") {
      let xml;
      try {
        xml = await buildSitemapXml();
      } catch (err) {
        console.error("[serve] sitemap build failed:", err && err.message);
        xml = null;
      }
      if (xml) {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/xml; charset=utf-8");
        res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
        res.setHeader("X-Robots-Tag", "noindex"); // sitemaps are not indexable pages
        res.end(xml);
        return;
      }
      res.statusCode = 503;
      res.setHeader("Retry-After", "60");
      res.end();
      return;
    }

    // 0.7 Phase 2: /turf/:slug — DB-backed metadata (engine-gated), 301/410
    // tombstones first, then published-only metadata; falls through to the
    // pre-engine 404 when the engine is off or the DB is unreachable.
    const turfMatch = SEO_FLAGS.enabled && /^\/turf\/([^/]+)$/.exec(path_);
    if (turfMatch) {
      let slug;
      try {
        slug = decodeURIComponent(turfMatch[1]);
      } catch {
        slug = turfMatch[1];
      }

      // (a) redirects: 301 chains collapsed server-side (seo_resolve_redirect
      // is read-only over seo_redirects, granted to anon), 410 = gone.
      const redirectRows = await fetchSeoPublic(
        "rpc/seo_resolve_redirect",
        `p_path=${encodeURIComponent("/turf/" + slug)}`
      );
      if (redirectRows && redirectRows.length) {
        const rd = redirectRows[0];
        if (rd.status_code === 410 || rd.reason === "gone") {
          if (wantsMarkdown) return sendMarkdown(410, notFoundMarkdown(path_));
          return sendHtml(410, notFoundHtml(path_), "noindex");
        }
        if (rd.reason === "resolved" && rd.to_path) {
          res.statusCode = 301;
          res.setHeader("Location", `${ORIGIN}${rd.to_path}/`);
          res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
          res.setHeader("X-Robots-Tag", "noindex");
          res.end();
          return;
        }
        // loop/chain_too_long → fall through to a 404 (never serve a redirect loop)
      }

      // (b) published-only metadata
      const [metaRows, turfRows] = await Promise.all([
        fetchSeoPublic(
          "seo_public_metadata",
          new URLSearchParams({ select: "*", entity_type: "eq.turf", slug: `eq.${slug}` })
        ),
        fetchSeoPublic(
          "seo_public_turfs",
          new URLSearchParams({ select: "*", slug: `eq.${slug}` })
        ),
      ]);
      const meta = metaRows && metaRows[0];
      const turf = turfRows && turfRows[0];
      if (turf) {
        const citySlug = slugifyServe(turf.city || "");
        const routeObj = {
          title: meta?.seo_title || `${turf.name} | PlayTurf`,
          description: meta?.meta_description || turf.description || `View booking details for ${turf.name} on PlayTurf.`,
          h1: meta?.h1 || turf.name,
          robots: meta?.robots_index ? "index" : "noindex",
          canonical: meta?.canonical_url,
          jsonld: (ROUTES[path_] && ROUTES[path_].jsonld) || [],
          sections: [
            { h2: "About this venue", body: turf.description || turf.name },
            { h2: "Facilities", body: turf.amenities || [] },
            { h2: "Supported sports", body: turf.sport_types || [] },
            {
              h2: "Booking",
              body: [
                `Starting at ₹${turf.price_per_hour}/hour — 1-hour slots.`,
                turf.timing ? `Open ${turf.timing}.` : "Timings as listed on the venue page.",
              ],
            },
          ],
          links: [
            ["Homepage", "/"],
            ["All turfs", "/turfs"],
            ...(citySlug ? [[`Turfs in ${turf.city}`, `/turfs/${citySlug}`]] : []),
          ],
        };
        // Amendment 2: previews stay noindexed even for published metadata.
        const robotsTag = IS_PREVIEW
          ? "noindex, nofollow"
          : routeObj.robots === "index"
            ? "index, follow, max-image-preview:large"
            : "noindex, follow";
        if (wantsMarkdown) return sendMarkdown(200, toMarkdown(routeObj, path_));
        if (BOT_UA.test(ua)) return sendHtml(200, toHtml(routeObj, path_), robotsTag);
        try {
          const html = await getIndexHtml();
          return sendHtml(200, html, robotsTag);
        } catch (err) {
          return sendHtml(200, toHtml(routeObj, path_), robotsTag);
        }
      }

      // (c) legacy raw-id form (/turf/turf_1) → 301 to the canonical slug path
      // (amendment 7). Only for rows that are actually published.
      const legacy = await fetchSeoPublic(
        "seo_public_turfs",
        new URLSearchParams({ select: "slug", id: `eq.${slug}` })
      );
      if (legacy && legacy[0] && legacy[0].slug) {
        res.statusCode = 301;
        res.setHeader("Location", `${ORIGIN}/turf/${legacy[0].slug}/`);
        res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
        res.setHeader("X-Robots-Tag", "noindex");
        res.end();
        return;
      }
      // otherwise → real 404 below (pre-engine behaviour)
    }

    // 1. Real content route
    const route = Object.hasOwn(ROUTES, path_) ? ROUTES[path_] : undefined;
    const aliases = content.venueAliases || {};
    if (!route && Object.hasOwn(aliases, path_)) {
      res.statusCode = 301;
      res.setHeader("Location", `${ORIGIN}${aliases[path_]}/${requestUrl.search}`);
      res.setHeader("X-Robots-Tag", "noindex");
      return res.end();
    }
    if (route) {
      if (wantsMarkdown) return sendMarkdown(200, toMarkdown(route, path_));
      // Amendment 2: preview deployments are noindexed regardless of route.
      const robotsTag = IS_PREVIEW
        ? "noindex, nofollow"
        : route.robots === "noindex" || isPrivate(path_)
          ? "noindex, follow"
          : "index, follow, max-image-preview:large";
      if (BOT_UA.test(ua)) return sendHtml(200, toHtml(route, path_), robotsTag);
      try {
        const html = await getIndexHtml();
        return sendHtml(200, route.legal ? legalSpaHtml(html, route, path_, robotsTag) : html, robotsTag);
      } catch (err) {
        return sendHtml(200, toHtml(route, path_), robotsTag);
      }
    }

    // 2. Valid browser-only routes (private app pages)
    if (SPA_PATHS.has(path_) || path_ === "/index.html" ||
        (isPrivate(path_) && (!isPrivateSpaRoute || isPrivateSpaRoute(path_)))) {
      if (wantsMarkdown) return sendMarkdown(200, privateMarkdown(path_));
      const robotsTag = IS_PREVIEW ? "noindex, nofollow" : "noindex, follow";
      if (BOT_UA.test(ua)) {
        return sendHtml(200, toHtml(
          { title: "PlayTurf", description: "This PlayTurf page requires an authenticated account and is not indexed.", h1: "Private page", sections: [], links: [["Homepage", "/"]] },
          path_,
          { status: 200 }
        ), robotsTag);
      }
      try {
        const html = await getIndexHtml();
        return sendHtml(200, html, robotsTag);
      } catch (err) {
        return sendHtml(200, notFoundHtml(path_), robotsTag);
      }
    }

    // 3. Everything else — a real 404
    if (wantsMarkdown) return sendMarkdown(404, notFoundMarkdown(path_));
    return sendHtml(404, notFoundHtml(path_), "noindex");
  };

  serve.__internals = { prefersMarkdown, normalizePath, isPrivate, toMarkdown, toHtml, notFoundMarkdown };
  return serve;
};
