# Production optimization audit — 30 December 2026

## Scope and measured results

The audited application is the React 18, Vite 6, Tailwind 3, Framer Motion 12, Supabase and Cloudflare Worker project under `components/`. The starting public site was `https://play-turf.in/`. Final Lighthouse tests used the built production assets and the real SEO HTML handler at a local URL, with public Supabase and image CDN access. The local preview served gzip and immutable fingerprinted assets. No production deployment was made.

| Lighthouse | Starting mobile (user-supplied except Best Practices) | Final mobile median of 3 | Starting desktop (user-supplied) | Final desktop, 1 run |
| --- | ---: | ---: | ---: | ---: |
| Performance | 84 | 96 (runs 92, 96, 96) | 98 | 100 |
| Accessibility | 92 | 100 | 92 | 100 |
| Best Practices | 73 in a fresh live audit; user reported 96 earlier | 96 | 96 | 96 |
| SEO | 92 | 100 | 92 | 100 |
| FCP | 0.9 s | 0.92 s (first run only) | not supplied | 0.25 s |
| LCP | 4.3 s | 2.77 s (3-run median) | 1.0 s | 0.81 s |
| TBT | 10 ms | 55.5 ms (3-run median) | not supplied | 0 ms |
| CLS | 0 | 0 (3-run median; one run 0.020) | not supplied | 0.012 |

The final mobile LCP and TBT remain above the requested 2.5 s and 50 ms limits. Desktop CLS increased slightly in the one measured run. No claim is made that the deployed site already has these scores. Raw final Lighthouse reports are in `audit-results/`.

Production JavaScript assets: 2,347,056 bytes / 730,525 gzip bytes before; 2,133,109 bytes / 659,515 gzip bytes after. CSS: 90,637 bytes before, 90,981 after. These are all emitted JS and CSS assets, not just the homepage's loaded subset. The PWA precache shrank from 1,287.29 KiB to 1,067.07 KiB. CDN samples: initial 1200px hero 209,552 bytes before versus optimized 768px hero 107,488 bytes after; Greenfield 1200px image 287,239 bytes before versus 360px card variant 27,931 bytes after. These sample bytes depend on CDN negotiation and are not aggregate page savings.

## Implemented fixes

- The actual first banner is fetched by the public HTML handler, embedded as JSON, and preloaded with the same responsive candidate set, sizing and CORS mode used by the first React image. React starts from those rows and avoids a second initial `banners` query. Dynamic admin ordering remains authoritative, with a 60-second server and client freshness interval.
- Removed the 3.5-second splash gate and mounted the homepage route immediately. The initial carousel slide and text are visible without entrance delays. Offscreen slides load when selected; autoplay pauses on hover/focus and can be paused by the user. Reduced-motion preference stops autoplay.
- Added responsive Unsplash/Pexels image URLs, smaller card candidates, dimensions on important images, lazy offscreen loading and a local image fallback. Signed and Supabase public URLs remain untouched because their transformation availability is unknown. The venue hero is eager/high priority.
- Deferred optional monitoring and feedback UI, kept route splitting for non-home pages, removed unnecessary hover-document prefetch, and retained production console errors for diagnosis. The unused `/api/vitals` request is now conditional on an explicitly configured endpoint.
- Fixed the two generic `/more` labels to “Account,” enlarged carousel controls, corrected heading order, tuned light-theme text contrast, added focus outlines and reduced-motion CSS. The measured mobile and desktop accessibility audits pass.
- Kept the existing SEO route renderer, canonical URLs, robots and sitemap generation. SEO validation reports zero broken internal links and zero duplicate metadata.
- Added `supabase/migrations/20261229000100_event_banners.sql` to create the missing relation, public active-row policy, admin role/MFA-guarded management policy and storage bucket. Read-only production verification returned `PGRST205` for `public.event_banners`; `banners` returned 200 in the same Supabase project. The migration has **not** been applied to production. Apply it only after the unified admin access migration.
- Changed Cloudflare Pages COOP to `same-origin-allow-popups` for authentication popup compatibility, retained the existing CSP and immutable asset caching, and kept service worker files fresh.

## Validation and remaining limits

Production build, TypeScript, lint (zero errors, one pre-existing unused-disable warning), SEO validation, artifact hygiene, Cloudflare asset preflight and Cloudflare dry run completed. The final test suite: 299 passed, 7 failed. Six failures require city landing routes absent from the live-catalog artifact; one expects structured data on a demo venue. These are existing artifact/test expectation mismatches, not failures in the new image test. Public homepage, route HTML, venue and search pages were exercised by existing Playwright tests and Lighthouse. Authenticated booking, payment, admin banner management, OAuth, notification and PWA update flows require a staging account, test gateway and the migration; they were not claimed as verified.

The remaining Best Practices deduction is the real `event_banners` 404 and corresponding console error until the migration is applied. The image CDN and JavaScript parse/evaluation remain the major mobile LCP cost. Supabase image transformation cannot be enabled safely without verifying the plan and storage settings. The worker's static assets are already configured for long-lived immutable caching; the local preview is only an approximation of Cloudflare's compression and network behavior.

Modified areas: `server/serve-seo.cjs`, `components/index.html`, `components/main.tsx`, `components/App.tsx`, `components/vite.config.ts`, `components/tailwind.config.ts`, `components/index.css`, `components/public/_headers`, the home, carousel, image, navigation, theme, monitoring, venue and booking components under `components/src/`, and generated SEO artifacts in `api/` and `components/public/sitemaps/`. New reusable image code, bootstrap helper, preview harness and targeted image test are under `components/src/` and `components/scripts/`. The migration is the only database change prepared; no data or schema was mutated remotely.
