const { buildSitemapFiles, normalizeCanonical, pageUrl, SITEMAP_PATH } = require("./sitemap.cjs");
const demoTurfs = require("../components/src/config/seo-demo-turfs.json");
const PRIVATE_SPA_PATH = /^\/(?:login(?:\/password)?|signup|forgot-password|bookings|avatar|theme|luxury\/theme|more|score-room(?:\/.*)?|player-passport\/[^/]+|auth\/(?:callback|accept-terms|email\/(?:login|register)|phone\/login|reset-password)|account\/(?:email|phone|player-passport)|booking\/(?:new\/)?[^/]+)$/;
const SITEMAP_TTL = 5 * 60 * 1000;

/** Shared SEO and SPA routing for the Vercel function and Cloudflare Worker. */
module.exports = function createSeoHandler({
  content, seoConfig: SEO_CFG, env, getIndexHtml, renderScoreRoomImage, renderPassportImage, preview = false, sitemapCache = {}, coalesceSitemaps = true,
}) {
  const ROUTES = content.routes || {};
  const SPA_PATHS = new Set(content.knownSpaPaths || []);
  const PRIVATE_PREFIXES = content.privatePrefixes || [];
  // Amendment 2: origin + flags come from the build-time seo-config.json
  // (generated from the single config source); agent-content.origin is the
  // pre-engine fallback.
  const ORIGIN = (SEO_CFG && SEO_CFG.origin) || content.origin || "https://play-turf.in";
  const { productionOrigin, productionAliases } = require("../components/src/config/site-aliases.json");
  const PUBLIC_SITE_ALIASES = new Set(productionAliases);
  const AUTH_CONTINUATION_PATHS = new Set(["/auth/callback", "/auth/reset-password", "/auth/accept-terms"]);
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
  function publicKey(key) {
    if (key?.startsWith("sb_publishable_")) return key;
    try {
      const claims = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
      return claims.role === "anon" ? key : null;
    } catch {
      return null;
    }
  }
  const SB_ANON = publicKey(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY);
  async function withHomeBanners(html) {
    if (!SB_URL || !SB_ANON) return html;
    // Short-lived public content only; never cache bookings or authenticated data.
    if (!sitemapCache.banners || Date.now() - sitemapCache.banners.at > 60000) {
      sitemapCache.bannerRequest ||= fetchSeoPublic('banners', new URLSearchParams({
        select: 'id,title,highlight,subtitle,image,badge,cta_text,cta_link,order', order: 'order.asc,id.asc',
      })).then(rows => {
        if (Array.isArray(rows)) sitemapCache.banners = { rows, at: Date.now() };
        return rows;
      }).finally(() => { delete sitemapCache.bannerRequest; });
      await sitemapCache.bannerRequest;
    }
    const rows = sitemapCache.banners?.rows;
    if (!Array.isArray(rows)) return html;
    const { responsiveImage, HERO_SIZES } = await import('../components/src/lib/responsive-image.shared.mjs');
    const image = rows[0]?.image && responsiveImage(rows[0].image, HERO_SIZES);
    const escape = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const preload = image ? `<link rel="preload" as="image" fetchpriority="high" href="${escape(image.src)}"${image.crossOrigin ? ' crossorigin="anonymous"' : ''}${image.srcSet ? ` imagesrcset="${escape(image.srcSet)}" imagesizes="${escape(image.sizes)}"` : ''}>` : '';
    const data = JSON.stringify(rows).replace(/</g, '\\u003c');
    return html.replace('<!-- HOME_BANNER_PRELOAD -->', `${preload}<script id="home-banners" type="application/json">${data}</script>`);
  }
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

  function slugifyServe(text) {
    return String(text || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  const liveSitemap = SEO_FLAGS.enabled && SEO_FLAGS.sitemapEnabled;
  const staticRoutes = Object.fromEntries(Object.entries(ROUTES).filter(([path]) => !isPrivate(path)));
  const fallbackRoutes = Object.fromEntries(Object.entries(staticRoutes).filter(([path]) =>
    !/^\/(?:turf|turfs|sports)\//.test(path)
  ));

  async function readSitemapRows(view, select, filters = {}) {
    const rows = [];
    const limit = 1000;
    let after;
    for (;;) {
      const page = await fetchSeoPublic(view, new URLSearchParams({
        select, order: "id.asc", limit: String(limit), ...filters,
        ...(after !== undefined && { id: "gt." + after }),
      }));
      if (!Array.isArray(page)) throw new Error("Sitemap source unavailable: " + view);
      if (!page.length) return rows;
      rows.push(...page);
      const next = page.at(-1)?.id;
      if (next == null || next === after) throw new Error("Sitemap pagination stopped: " + view);
      after = next;
    }
  }

  async function refreshSitemaps() {
    const routes = { ...staticRoutes };
    const liveLandings = new Map();
    if (liveSitemap) {
      const [turfs, metadata, landings] = await Promise.all([
        readSitemapRows("seo_public_turfs", "id,slug,name,city,address,sport_types,updated_at"),
        readSitemapRows("seo_public_metadata", "id,entity_id,slug,seo_title,meta_description,canonical_url", {
          entity_type: "eq.turf", robots_index: "eq.true",
        }),
        SEO_FLAGS.landingPagesEnabled
          ? readSitemapRows("seo_public_landing_pages", "id,route_path,is_indexable,status,listing_count")
          : [],
      ]);
      const byTurf = new Map(metadata.map(row => [String(row.entity_id), row]));
      for (const path of Object.keys(routes)) {
        if (path.startsWith("/turf/")) delete routes[path];
      }
      for (const turf of turfs) {
        const meta = byTurf.get(String(turf.id));
        if (!turf.slug || !meta || meta.slug !== turf.slug || demoTurfs[turf.id] === turf.name) continue;
        routes["/turf/" + turf.slug] = {
          title: meta.seo_title, description: meta.meta_description,
          canonical: meta.canonical_url,
          lastmod: turf.updated_at,
        };
      }
      for (const landing of landings) {
        const path = landing.route_path?.replace(/\/+$/, "");
        if (!path || !/^\/(?:turfs\/[a-z0-9-]+(?:\/[a-z0-9-]+)?|sports\/[a-z0-9-]+\/[a-z0-9-]+)$/.test(path)) continue;
        const [, directory, first, second] = path.split("/");
        const city = directory === "sports" ? second : first;
        const venues = (landing.is_indexable && landing.status === "approved" && landing.listing_count > 1)
          ? turfs.filter(turf => demoTurfs[turf.id] !== turf.name && slugifyServe(turf.city) === city && (
              directory === "sports" ? turf.sport_types?.some(sport => slugifyServe(sport) === first)
                : !second || (turf.address || "").toLowerCase().includes(second.replaceAll("-", " "))
            ))
          : [];
        // The cricket pilot has its own sport-specific content and eligibility.
        const existing = Object.hasOwn(routes, path) ? routes[path] : undefined;
        if (venues.length < 2 || path === "/turfs/mumbai/andheri-east") {
          if (existing && venues.length < 2) {
            liveLandings.set(path, { ...existing, robots: "noindex" });
            routes[path] = liveLandings.get(path);
          }
          continue;
        }
        const place = directory === "sports" ? venues[0].city
          : [second?.replaceAll("-", " "), venues[0].city].filter(Boolean).join(", ");
        const sport = directory === "sports"
          ? venues[0].sport_types.find(label => slugifyServe(label) === first) : "Sports";
        const heading = `${sport} Turfs in ${place}`;
        const venueLinks = venues.flatMap(venue => venue.slug ? [[venue.name, `/turf/${venue.slug}`]] : []);
        const page = {
          title: `${heading} | PlayTurf`, h1: heading,
          description: `Explore ${venues.length} venues in ${place}. Compare facilities and see booking details on PlayTurf.`,
          sections: [{ h2: "Venues", body: venues.map(venue => [venue.name, venue.address].filter(Boolean).join(" · ")) }],
          links: [["All turfs", "/turfs"], ...venueLinks],
        };
        liveLandings.set(path, page);
        routes[path] = page;
      }
    }
    return { files: buildSitemapFiles(ORIGIN, routes, SEO_CFG?.sitemapMaxUrlsPerFile), liveLandings };
  }

  async function getSitemaps() {
    if (sitemapCache.snapshot && Date.now() < sitemapCache.expires) return sitemapCache.snapshot;
    if (!coalesceSitemaps) {
      const snapshot = await refreshSitemaps();
      sitemapCache.snapshot = snapshot;
      sitemapCache.expires = Date.now() + SITEMAP_TTL;
      return snapshot;
    }
    if (!sitemapCache.pending) {
      sitemapCache.pending = refreshSitemaps().then(snapshot => {
        sitemapCache.snapshot = snapshot;
        sitemapCache.expires = Date.now() + SITEMAP_TTL;
        return snapshot;
      }).finally(() => { sitemapCache.pending = undefined; });
    }
    return sitemapCache.pending;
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
    if (PRIVATE_SPA_PATH.test(path_)) return true;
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
    const renderLink = ([label, href]) => {
      const normalized = href.startsWith("/") && !href.startsWith("//") && !/[.?#]/.test(href) && !href.endsWith("/")
        ? href + "/" : href;
      return `<li><a href="${escapeHtml(normalized)}">${escapeHtml(label)}</a></li>`;
    };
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

  function routeHead(route, path_, robots, invitation) {
    const canonical = invitation?.url || normalizeCanonical(ORIGIN, pageUrl(ORIGIN, path_), route.canonical);
    let image = new URL("/og-image.jpg", ORIGIN).href;
    try {
      const url = new URL(route.image || image, ORIGIN);
      if (url.protocol === "https:" && !url.username && !url.password &&
          !/\.(?:vercel\.app|workers\.dev|pages\.dev)$/.test(url.hostname)) image = url.href;
    } catch {
      // Retain the site sharing image when the listing image is malformed.
    }
    if (invitation) image = invitation.image;
    const head = [
      `<title>${escapeHtml(route.title)}</title>`,
      `<meta name="description" content="${escapeHtml(route.description)}">`,
      `<meta name="robots" content="${escapeHtml(robots)}">`,
      `<link rel="canonical" href="${escapeHtml(canonical)}">`,
      ...Object.entries({
        "og:title": route.ogTitle || route.title, "og:description": route.ogDescription || route.description,
        "og:url": canonical, "og:image": image, "og:site_name": "PlayTurf",
        "og:type": path_.startsWith("/blog/") ? "article" : "website",
        ...(invitation && {
          "og:image:type": "image/png",
          "og:image:width": invitation.width,
          "og:image:height": invitation.height,
          "og:image:alt": route.title,
        }),
      })
        .map(([property, value]) => `<meta property="${property}" content="${escapeHtml(value)}">`),
      `<meta name="twitter:card" content="summary_large_image">`,
      `<meta name="twitter:title" content="${escapeHtml(route.twitterTitle || route.title)}">`,
      `<meta name="twitter:description" content="${escapeHtml(route.twitterDescription || route.description)}">`,
      `<meta name="twitter:image" content="${escapeHtml(image)}">`,
      ...(invitation ? [`<meta name="twitter:image:alt" content="${escapeHtml(route.title)}">`] : []),
      ...(route.jsonld || []).filter(Boolean).map(data =>
        `<script type="application/ld+json" data-seo-page>${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`),
    ].join("\n  ");
    return head;
  }

  function replaceSpaHead(html, head) {
    return html.replace(/<title>[\s\S]*?<\/title>/i, "")
      .replace(/<(?:meta|link)\b[^>]*(?:name|property|rel)="(?:description|robots|canonical|og:[^"]+|twitter:[^"]+)"[^>]*>/gi, "")
      .replace("</head>", () => `${head}\n</head>`);
  }

  function publicSpaHtml(html, route, path_, robots) {
    return replaceSpaHead(html, routeHead(route, path_, robots))
      .replace(/<noscript>(?:(?!<\/noscript>)[\s\S])*?JavaScript Required[\s\S]*?<\/noscript>/i, "")
      .replace('<div id="root"></div>', () => {
        const indexPolicy = robots === "noindex, nofollow" ? "preview"
          : robots.startsWith("noindex") && path_ !== "/" ? "excluded" : "default";
        return `<div id="root" data-static-seo="${indexPolicy}"${route.legal ? " data-static-legal" : ""}><div class="mx-auto max-w-3xl space-y-4 p-6">${routeBody(route)}</div></div>`;
      });
  }

  function toHtml(route, path_, { status = 200 } = {}) {
    const robots = IS_PREVIEW ? "noindex, nofollow" : route.robots === "noindex" || route.includeInSitemap === false || isPrivate(path_) ? "noindex, follow" : "index, follow, max-image-preview:large";
    return `<!doctype html>
  <html lang="en">
  <head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${routeHead(route, path_, robots)}
  ${content.organization ? `<script type="application/ld+json">${JSON.stringify(content.organization).replace(/</g, "\\u003c")}</script>` : ""}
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
    if (path_ === "/" && requestUrl.searchParams.get("code") && req.headers.host?.toLowerCase() !== "www.play-turf.in") {
      res.statusCode = 307;
      res.setHeader("Location", `/auth/callback/${requestUrl.search}`);
      res.setHeader("Cache-Control", "no-store");
      res.end();
      return;
    }

    // Start new visits and sign-ins on the public domain. In-flight auth
    // pages on the Vercel hosts still need their original browser storage.
    const host = req.headers.host?.toLowerCase();
    if (PUBLIC_SITE_ALIASES.has(host) && (host === "www.play-turf.in" || !AUTH_CONTINUATION_PATHS.has(path_.toLowerCase()))) {
      const canonical = new URL(productionOrigin);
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

    const shareRobots = "noindex, nofollow";
    const sendShareImage = async (render) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", shareRobots);
      res.setHeader("Content-Type", "image/png");
      try {
        return res.end(req.method === "HEAD" ? undefined : await render());
      } catch {
        res.statusCode = 503;
        return res.end();
      }
    };
    const sendSharePage = async (data, url, image, size) => {
      res.setHeader("Cache-Control", "no-store");
      const head = routeHead(data, path_, shareRobots, { url, image, ...size });
      let html;
      try {
        html = replaceSpaHead(await getIndexHtml(), head);
      } catch {
        html = `<!doctype html><html lang="en"><head>${head}</head><body><h1>${escapeHtml(data.title)}</h1><p>${escapeHtml(data.description)}</p></body></html>`;
      }
      return sendHtml(200, html, shareRobots);
    };

    if (renderScoreRoomImage && path_.startsWith("/score-room/")) {
      const { describeInvitation, inviteCode, inviteImagePath, inviteImageSize, inviteJoinPath, inviteUrl } =
        await import("../components/src/scoreroom/invitation.shared.mjs");
      const code = inviteCode(requestUrl.searchParams.get("code"));
      const isImage = path_ === inviteImagePath;
      if (isImage || (code && path_ + "/" === inviteJoinPath)) {
        const rows = code
          ? await fetchSeoPublic("rpc/score_room_invite_preview", new URLSearchParams({ p_code: code }))
          : null;
        const invite = describeInvitation(rows?.[0]);
        if (isImage) return sendShareImage(() => renderScoreRoomImage(invite));
        const url = inviteUrl(ORIGIN, code).href;
        const image = new URL(inviteImagePath, ORIGIN);
        if (invite.match) image.searchParams.set("code", code);
        return sendSharePage(invite, url, image.href, inviteImageSize);
      }
    }

    if (renderPassportImage && path_.startsWith("/player-passport/")) {
      const { passportImagePath, passportRate, passportUrl } =
        await import("../components/src/scoreroom/passport-format.shared.mjs");
      const { inviteImageSize } = await import("../components/src/scoreroom/invitation.shared.mjs");
      const isImage = path_ === passportImagePath;
      const provided = isImage ? requestUrl.searchParams.get("id") : path_.slice("/player-passport/".length);
      const id = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(provided) ? provided.toLowerCase() : null;
      if (isImage || id) {
        const player = id ? await fetchSeoPublic("rpc/score_passport_public", new URLSearchParams({ p_share: id })) : null;
        if (isImage) return sendShareImage(() => renderPassportImage(player));
        const title = player ? `${player.name} | PlayTurf Player Passport` : "Player Passport | PlayTurf";
        const stats = player?.stats;
        const description = stats
          ? `${player.role || "Player"} · ${stats.matches} matches · ${stats.runs} runs · SR ${passportRate(stats.runs, stats.balls, 100)} · ${stats.wickets} wickets`
          : player ? "Debut Player on PlayTurf ScoreRoom." : "PlayTurf cricket career and performance statistics.";
        const image = new URL(passportImagePath, ORIGIN);
        if (player) image.searchParams.set("id", id);
        return sendSharePage({ title, description }, passportUrl(id, ORIGIN).href, image.href, inviteImageSize);
      }
    }

    if (path_ === "/sitemap.xml" || path_ === "/sitemaps" || path_.startsWith("/sitemaps/")) {
      res.setHeader("X-Robots-Tag", "noindex");
      if (IS_PREVIEW || (path_ !== "/sitemap.xml" && !SITEMAP_PATH.test(path_))) {
        res.statusCode = 404;
        res.setHeader("Cache-Control", "no-store");
        return res.end();
      }
      if (requestUrl.pathname.endsWith("/")) {
        res.statusCode = 308;
        res.setHeader("Location", path_ + requestUrl.search);
        return res.end();
      }
      let degraded = false;
      try {
        let files;
        try {
          files = (await getSitemaps()).files;
        } catch (error) {
          console.error("[serve] sitemap refresh failed:", error.message);
          degraded = true;
          files = buildSitemapFiles(ORIGIN, fallbackRoutes, SEO_CFG?.sitemapMaxUrlsPerFile);
        }
        const xml = files.get(path_);
        if (!xml) {
          res.statusCode = degraded ? 503 : 404;
          res.setHeader("Cache-Control", "no-store");
          if (degraded) res.setHeader("Retry-After", "60");
          return res.end();
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/xml; charset=utf-8");
        res.setHeader("Cache-Control", degraded ? "public, max-age=0, s-maxage=30"
          : "public, max-age=0, s-maxage=300, stale-while-revalidate=60");
        return res.end(req.method === "HEAD" ? undefined : xml);
      } catch (error) {
        console.error("[serve] sitemap refresh failed:", error.message);
        res.statusCode = 503;
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Retry-After", "60");
        return res.end();
      }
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
        const destination = rd.to_path?.replace(/\/+$/, "");
        if (rd.reason === "resolved" && /^\/turf\/[a-z0-9-]+$/.test(destination) && destination !== path_) {
          res.statusCode = 301;
          res.setHeader("Location", `${ORIGIN}${destination}/${requestUrl.search}`);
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
        const demo = demoTurfs[turf.id] === turf.name;
        const citySlug = slugifyServe(turf.city || "");
        const { buildTurfJsonLd, buildBreadcrumbJsonLd } = await import("../components/src/lib/seo-engine/jsonld.turf.shared.mjs");
        const { turfMetadata } = await import("../components/src/lib/seo-engine/turf-metadata.shared.mjs");
        const defaults = turfMetadata(turf);
        const schemaOptions = { absoluteUrl: value => new URL(value, ORIGIN).href };
        const routeObj = {
          title: meta?.seo_title?.trim() || defaults.title,
          description: meta?.meta_description?.trim() || defaults.description,
          h1: meta?.h1?.trim() || defaults.h1,
          robots: meta?.robots_index && !demo ? "index" : "noindex",
          nofollow: meta?.robots_follow === false,
          canonical: meta?.canonical_url,
          image: meta?.og_image || turf.image,
          ogTitle: meta?.og_title,
          ogDescription: meta?.og_description,
          twitterTitle: meta?.twitter_title,
          twitterDescription: meta?.twitter_description,
          jsonld: demo ? [] : [
            buildTurfJsonLd(turf, [], schemaOptions),
            buildBreadcrumbJsonLd([["Home", "/"], ["Turfs", "/turfs/"], [turf.name, path_ + "/"]], schemaOptions),
          ],
          sections: [
            { h2: "About this venue", body: [turf.description || turf.name, turf.address].filter(Boolean) },
            { h2: "Facilities", body: turf.amenities || [] },
            { h2: "Supported sports", body: turf.sport_types || [] },
            {
              h2: "Booking",
              body: [
                ...(Number(turf.price_per_hour) > 0 ? [`Hourly rate: ₹${turf.price_per_hour}.`] : []),
                turf.timing ? `Open ${turf.timing}.` : "Timings as listed on the venue page.",
              ],
            },
          ],
          links: [
            ["Homepage", "/"],
            ["All turfs", "/turfs"],
            ...(citySlug && Object.hasOwn(ROUTES, `/turfs/${citySlug}`) ? [[`Turfs in ${turf.city}`, `/turfs/${citySlug}`]] : []),
          ],
        };
        // Amendment 2: previews stay noindexed even for published metadata.
        const robotsTag = IS_PREVIEW ? "noindex, nofollow"
          : [routeObj.robots, routeObj.nofollow ? "nofollow" : "follow",
            ...(routeObj.robots === "index" ? ["max-image-preview:large"] : [])].join(", ");
        if (wantsMarkdown) return sendMarkdown(200, toMarkdown(routeObj, path_));
        try {
          const html = await getIndexHtml();
          return sendHtml(200, publicSpaHtml(html, routeObj, path_, robotsTag), robotsTag);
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
      if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(legacy?.[0]?.slug || "") && legacy[0].slug !== slug) {
        res.statusCode = 301;
        res.setHeader("Location", `${ORIGIN}/turf/${legacy[0].slug}/${requestUrl.search}`);
        res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
        res.setHeader("X-Robots-Tag", "noindex");
        res.end();
        return;
      }
      if (Array.isArray(turfRows) && Array.isArray(legacy)) {
        const target = Object.hasOwn(content.venueAliases || {}, path_) && content.venueAliases[path_];
        if (target && /^\/turf\/[a-z0-9-]+$/.test(target)) {
          const rows = await fetchSeoPublic("seo_public_turfs", new URLSearchParams({
            select: "slug", slug: `eq.${target.split("/").at(-1)}`,
          }));
          if (rows?.length) {
            res.statusCode = 301;
            res.setHeader("Location", `${ORIGIN}${target}/${requestUrl.search}`);
            return res.end();
          }
        }
        if (wantsMarkdown) return sendMarkdown(404, notFoundMarkdown(path_));
        return sendHtml(404, notFoundHtml(path_), "noindex");
      }
    }

    // 1. Real content route
    let route = Object.hasOwn(ROUTES, path_) ? ROUTES[path_] : undefined;
    if (liveSitemap && SEO_FLAGS.landingPagesEnabled && /^\/(?:turfs|sports)\//.test(path_)) {
      try {
        route = (await getSitemaps()).liveLandings.get(path_) || route;
      } catch {
        if (route) route = { ...route, robots: "noindex" };
      }
    }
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
      const filteredHome = path_ === "/" && ["q", "city", "area", "sport", "amenity", "maxPrice", "minRating", "openNow", "nearby"].some(key =>
        requestUrl.searchParams.has(key));
      const robotsTag = IS_PREVIEW
        ? "noindex, nofollow"
        : filteredHome || route.robots === "noindex" || route.includeInSitemap === false || isPrivate(path_)
          ? "noindex, follow"
          : "index, follow, max-image-preview:large";
      try {
        const html = await getIndexHtml();
        const prepared = path_ === '/' && !filteredHome ? await withHomeBanners(html) : html;
        return sendHtml(200, publicSpaHtml(prepared, route, path_, robotsTag), robotsTag);
      } catch (err) {
        return sendHtml(200, toHtml(route, path_), robotsTag);
      }
    }

    // 2. Valid browser-only routes (private app pages)
    if (SPA_PATHS.has(path_) || path_ === "/index.html" ||
        PRIVATE_SPA_PATH.test(path_)) {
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
