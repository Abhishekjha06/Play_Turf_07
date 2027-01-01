# PlayTurf production performance optimization

Branch `perf/production-optimization` starts from `6c405a0b`. The application is a React 18 SPA built with Vite, Rollup and Terser. Vercel and Cloudflare share the server-side HTML, redirects, metadata and sitemap handler. Supabase supplies public venue data, authenticated booking data and ScoreRoom Realtime. The scope covers the customer application and shared deployment code in this checkout.

## Audit and changes

- **Startup and routes**. The baseline bundled Home into the common entry even for deep links. The optimized entry loads Home on demand, and the shared server advertises its fingerprinted module early for home requests. ScoreRoom, turf detail, booking, login and signup already had route boundaries. The Home booking row waits until an authenticated user has bookings. Invoice and ticket libraries remain behind their existing on-demand imports. `date-fns` had no runtime consumer and was removed from the app dependencies. Vite still performs tree shaking, minification and CSS splitting. The two build warnings originate from upstream Zod annotation placement, which Rollup safely strips.
- **Images, fonts and maps**. The shared HTML/React hero image contract uses identical responsive candidates and eager priority for the first slide. Remote image providers that support responsive transformation deliver smaller candidates at mobile widths. Unsplash negotiates the browser format and Pexels requests WebP. Signed and unsupported storage URLs pass through unchanged. Small mascot avatars now use 144-pixel WebP variants that total 13,648 bytes, compared with 70,842 bytes for the full-size images. Full-size artwork is available in the avatar picker. Plus Jakarta Sans and Inter use local variable WOFF2 files with `font-display: swap`. The TurfDetail map iframe loads when its reserved space approaches the viewport.
- **Catalog and private reads**. Home and search request a narrow venue projection and pass cancellation signals to Supabase. Standard search uses 24 results and fetches one extra row to determine whether to offer the next page. Open-now and distance filters retain whole-result evaluation within the existing catalog response so filtering and sorting happen before display. Public offer queries use explicit fields. Concurrent venue cards share a public review-stat request, and a successful review write invalidates the result. Signed-in cards share an in-flight favorites request scoped to the current user, with no stored result. Upcoming bookings are fetched only while the signed-in Home overview is active.
- **ScoreRoom**. The active lobby or scoreboard owns one room-filtered Realtime channel. It cancels the snapshot read and removes the channel when leaving. Change bursts share one read and at most one queued follow-up at a time. Reconnect and visibility changes trigger authoritative snapshots. A 15-second fallback runs when the socket is disconnected and the page is online and visible. The score and roster are drawn from the authoritative snapshot, including deliveries needed for scorecards. The existing RPCs continue to enforce scorer permissions, expected score versions and idempotent delivery IDs.
- **Analytics**. GA4 sends explicit, deduplicated route views after opt-in and omits query strings and private route views. PostHog loads during idle time and captures explicit events after opt-in. Session replay and autocapture are disabled. Configured Sentry error reporting initializes during idle time. Visitors can manage optional analytics in Account settings, subject to their browser privacy preferences. Google OAuth and the booking payment flow use the application's existing integrations. This checkout uses a demo confirmation flow and has no Razorpay checkout SDK or admin/owner dashboard routes.

## Cache rules and invalidation

| Data | Policy | Invalidation |
| --- | --- | --- |
| Fingerprinted JS and CSS | One-year immutable HTTP caching on both hosts. Workbox precaches the home shell and bounds its runtime code cache to 60 entries and 30 days. | A content change produces a new URL. On activation Workbox cleans old precaches and PlayTurf removes the previous runtime cache names. |
| Fingerprinted images and fonts | One-year immutable HTTP caching. Workbox limits image and font entries. The unversioned logo revalidates after one hour. | Fingerprints replace updated files. The unversioned logo revalidates at expiry. |
| Public venue listings and location/category data | Home keeps public fields in the in-memory query cache. The list and ordinary search results become stale after one minute and refetch on the next eligible mount or reconnect. Location/category options derive from the public list. Open-now search results are marked stale immediately. | Filter changes select a new query key. Changes from external venue administration become eligible for refetch at the TTL. |
| Public banners, offers and review aggregates | The shared HTML handler has a one-minute public banner snapshot. Client public queries have bounded in-memory freshness. Review stats have a one-minute TTL. | Adding a review clears the aggregate cache immediately. Public content edited outside this app refreshes through the relevant TTL and public refetch. |
| Sessions, profiles, bookings, payment responses, live availability and private scores | Supabase requests use `no-store`. Workbox uses the network for Supabase and skips offline navigation fallbacks for private routes. Only the public shell and static offline page are precached. | Reads follow current authentication and the server's current state. ScoreRoom resynchronizes on Realtime and reconnect. |

Static header rules are documented by [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/headers/) and [Vercel](https://vercel.com/docs/caching/cache-control-headers).

## Mobile Lighthouse results

Lighthouse 13.9.1 ran with the default mobile profile against the shared production HTML handler on loopback. Each column is the median of three fresh Chrome runs with the public catalog and hero preload available. These are laboratory measurements. Field INP requires real interactions and was unavailable.

| Home metric | Baseline | Optimized | Goal |
| --- | ---: | ---: | ---: |
| Performance | 96 | 94 | 90+ |
| Accessibility | 100 | 100 | 95+ |
| Best Practices | 96 | 96 | 95+ |
| SEO | 100 | 100 | 95+ |
| LCP | 2.77 s | 3.01 s | ≤ 2.50 s |
| CLS | 0.000 | < 0.001 | ≤ 0.100 |
| Total Blocking Time | 56 ms | 9 ms | Lab diagnostic |
| Total network transfer | 664,670 B | 651,331 B | |
| JavaScript transfer | 262,555 B | 282,049 B | |
| Hero image transfer | 80,038 B | 63,588 B | |
| Venue listing response | 5,010 B | 3,448 B | |
| Review-stat requests | 4 | 1 | |

The optimized home page passed the score targets and reduced blocking time. Its median LCP regressed by 0.24 seconds, with the remote hero still the LCP element. The new Home boundary reduced the common entry and increased the total JavaScript transferred by the home route by 7.4%. Hosted field measurements and a staging load test remain open.

## Production bundle analysis

These are minified file sizes and gzip sizes in bytes. Shared dependencies are counted separately by the Lighthouse network audit.

| Chunk | Baseline raw / gzip | Optimized raw / gzip |
| --- | ---: | ---: |
| Common entry | 173,182 / 52,772 | 116,494 / 44,511 |
| Home | In common entry | 35,816 / 10,670 |
| ScoreRoom | 39,904 / 10,945 | 40,538 / 11,208 |
| Login | 10,641 / 4,232 | 10,785 / 4,302 |
| Signup | 7,770 / 2,581 | 7,807 / 2,629 |
| Booking | 79,513 / 20,646 | 79,664 / 20,725 |
| Booking detail | 13,283 / 4,190 | 13,398 / 4,243 |
| Turf detail | 47,278 / 13,945 | 47,859 / 14,183 |

The common entry is 32.7% smaller before compression and 15.7% smaller over gzip. The largest emitted JS file is the lazy jsPDF chunk at 378,953 bytes. Wrangler scanned 153 entries and preflight counted 146 upload candidates totaling 10,399,066 bytes. The largest was `blue_flame.png` at 639,797 bytes, below the 25 MiB per-file limit. Wrangler's dry-run Worker bundle was 285.74 KiB, or 46.33 KiB gzip. The optimized build includes local font subsets and additional avatar thumbnails. The frontend output scan found zero Supabase service-role tokens or `sb_secret_` keys. The shell's environment contained only the public Supabase credentials, so an exact match against deployed server secrets was unavailable.

On a separate cold mobile login visit, encoded JS fell from 317,541 to 313,726 bytes across 23 and 27 requests respectively. The optimized login visit issued no request for the Home chunk.

## Verification

- TypeScript, the Cloudflare production build and dry run, and the Vercel build and SEO validator passed. The SEO validator reported six child sitemaps, zero duplicate metadata entries and zero broken internal links.
- Twenty focused tests passed, including Google sign-in initiation, login options, demo payment disclosures, private booking account scoping, public listing projection, image behavior and ScoreRoom reconnect/cleanup. The full suite reported 294 passing tests, eight failing tests and six skips, with one additional Playwright suite setup timeout. The same failures reproduced when the affected suites ran against the baseline production build and public catalog. They rely on legacy demo or city routes that the current catalog does not provide for parity checking.
- Chrome verified direct rendering at 360 pixels without horizontal overflow on Home, login, signup, venue browsing, a current venue, bookings, ScoreRoom and Join Match Room. Mobile navigation, map viewport loading, entry to booking without creating a reservation, sitemap, robots, 404s and the public offline fallback passed. A protected ScoreRoom deep link required the network when offline.
- The existing public deployment returned HTTP 200 for Home, login, signup, venue browsing, bookings, ScoreRoom, robots and sitemap. The optimized branch was exercised through local production output. Live Google account sign-in, signup completion, a real payment or booking, authenticated multiplayer across devices, and privileged dashboards need a hosted staging environment and test accounts. Production deployment did not run.

## Database and deployment

No new database migration is required. The application expects the published-venue SEO schema and the existing ScoreRoom migration, `supabase/migrations/20261230000100_scoreroom.sql`. Existing schema files define indexes for venue status and city/locality, reviews by venue, bookings by account and venue, and ScoreRoom roster and delivery lookups. Only public Supabase access was available for this audit. Production query plans, index usage and service role settings could not be verified. For a staging plan review, use representative values for `turfs` filters with the `id` sort, `bookings` lookups by `user_id`, status and date, and `score_room_snapshot` on a room with a full delivery history. Check actual row counts and buffer reads before proposing an index.

- **Vercel preview**. Point the existing project at the performance branch and verify its preview build from the repository root. The checked-in commands use `npm ci --prefix components` and `npm --prefix components run build:vercel`. Verify `components/dist`, the `/api/serve` rewrite, the sitemap and venue deep links on the preview URL.
- **Cloudflare preview**. Install dependencies with `npm ci` and `npm ci --prefix components`. Run `npm run build:cloudflare` and `npm run cloudflare:check`. The build uses `components/dist` with `wrangler.jsonc`. Use the team's configured non-production Worker or preview environment for the hosted test. The production deployment script is `npm run deploy:cloudflare` once the staging checks pass.
- **Environment**. Supply a Supabase URL and anon/publishable key in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, plus the canonical `VITE_SITE_ORIGIN`. Configure existing preview OAuth redirect URLs and the relevant server-side bindings. Keep service role keys and payment, database and email credentials on the server. The earlier local Wrangler observability edit is a separate workspace change.
- **Rollback**. Revert the performance commit and rebuild the preceding revision, or promote the previous verified deployment on the same provider. Test a fresh browser and an existing installed PWA after rollback so the browser receives that revision's service worker and fingerprinted assets. The database requires no down migration.

## Modified files

Paths are relative to the repository root.

- **Build and serving** — `components/App.tsx`, `components/index.css`, `components/index.html`, `components/main.tsx`, `components/package.json`, `components/package-lock.json`, `components/public/_headers`, `components/public/font-licenses.txt`, `components/public/push-sw.js`, `components/tailwind.config.ts`, `components/vite.config.ts`, `server/serve-seo.cjs`, `vercel.json`.
- **Catalog and presentation** — `components/src/booking/BookingTicket.tsx`, `components/src/data/seed.ts`, `components/src/home/CategoryPills.tsx`, `components/src/home/LocationFilter.tsx`, `components/src/layout/AppHeader.tsx`, `components/src/lib/api.ts`, `components/src/lib/api/turfs.ts`, `components/src/lib/avatars.ts`, `components/src/lib/responsive-image.shared.mjs`, `components/src/offers/OfferCard.tsx`, `components/src/pages/Home.tsx`, `components/src/pages/TurfDetail.tsx`, `components/src/services/offerService.ts`, `components/src/turf/CompactTurfCard.tsx`, `components/src/turf/TurfCard.tsx`, `components/src/ui/MascotAvatar.tsx`.
- **ScoreRoom** — `components/src/pages/ScoreRoomFlow.tsx`, `components/src/scoreroom/api.ts`.
- **Analytics** — `components/src/components/GA4RouteTracker.tsx`, `components/src/lib/analytics-consent.ts`, `components/src/lib/analytics.ts`, `components/src/lib/ga4.ts`, `components/src/lib/monitoring.ts`, `components/src/lib/performance.ts`, `components/src/pages/Login.tsx`, `components/src/pages/More.tsx`, `components/src/pages/Signup.tsx`.
- **Avatar thumbnails** — `assets/avatars/blushsy-144.webp`, `assets/avatars/budly-144.webp`, `assets/avatars/mintly-144.webp`, `assets/avatars/skylyt-144.webp`, `assets/avatars/yetiky-144.webp`.
- **Tests and report** — `components/src/test/public-catalog-session.test.ts`, `components/src/test/scoreroom-realtime.test.tsx`, `docs/production-performance-optimization.md`.
