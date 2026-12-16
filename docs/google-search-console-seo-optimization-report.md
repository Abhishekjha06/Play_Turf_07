# PlayTurf technical SEO and Search Console report

**Audit date** December 16, 2026  
**Production origin** https://play-turf.in/  
**Release status** Changes are in the working tree. The production baseline is from Chrome DevTools. The revised application and sitemap were exercised locally.

## Priority findings

| Severity | Affected URLs | Evidence and root cause | Fix and status |
| --- | --- | --- | --- |
| Critical | `https://www.play-turf.in/turfs/?seo=1`, `http://www.play-turf.in/turfs/?seo=1` | Chrome reported `ERR_CERT_COMMON_NAME_INVALID` for both www entries. The HTTP entry reached a TLS failure before a successful redirect to the apex. | Provision a valid certificate for www and configure the hosting redirect. The app’s www redirect preserves the path and query when the request reaches it. Hosting remains open. |
| High | `/`, `/about/`, `/turfs/`, `/sports/`, `/open-games/`, `/blog/*`, and listing pages | Across all 44 live sitemap URLs, 36 returned a homepage canonical for a different page and 37 had the JavaScript placeholder in initial HTML. Crawl requests from the production browser reached HTTP 200 for all 44 with zero duplicate sitemap entries. The server sent a shared Vite shell to ordinary browsers. | Reuse the route manifest to insert the route title, description, canonical, body, links and JSON-LD into the shared shell for browsers and crawlers. React mounts over the initial content. Local handler validation passed. |
| High | `/sitemap.xml`, `/sitemaps/pages.xml` | Production returns one URL set and the child endpoint returns 404. The live code exposed PostgREST’s default row limit and fell back to build dates for static entries. | The index publishes populated child files. Live reads explicitly paginate and refresh through a shared cache. Entries use known modification dates or omit `lastmod`. |
| High | `/turf/greenfield-arena-turf-1/`, `/turf/skyline-rooftop-turf-turf-2/`, `/turf/boxcric-cage-turf-3/`, `/turf/futsal-hub-turf-4/`, `/turf/hilltop-grounds-turf-5/`, `/turf/arena-360-turf-6/` | These production sitemap URLs match the checked-in demo venue identities. The historical publication logic treated them as indexable venues. Some other listings have names that warrant catalog review, including `/turf/artificial-turf-installtion-turf-25/`. | Exclude exact demo ID/name pairs in the site and sitemap, while retaining the working routes. Confirm which remaining records represent bookable venues and use the existing publication status to remove invalid records. |
| High | `/login/`, `/signup/`, `/forgot-password/`, `/bookings/`, `/booking/*`, and auth routes | The deployed robots file disallows these paths and the sampled login and bookings responses emit `noindex`. A robots block prevents clients from reading the indexing directive. | Let public HTTP requests see `noindex` and keep existing auth checks and database policies responsible for authorization. [Google noindex documentation](https://developers.google.com/search/docs/crawling-indexing/block-indexing) |
| Medium | `/turfs/mumbai/chintamani-plaza/`, `/sports/cricket/`, and related discovery links | The existing venue artifact contained generated category and locality links without a corresponding server route. Local audit found 22 broken link targets before filtering the graph. | Validate generated venue links against rendered routes, preserve the existing sport/city URL pattern and add discovery links from the turf directory. Audit referenced targets after the fix. |
| Medium | `/?q=cricket` and other home filters | Filtered variants depend on query-driven client state and can duplicate the homepage. | Emit `noindex, follow` for the app’s filter keys and keep the homepage canonical. Tracking parameters preserve the normal canonical. |
| Medium | `/privacy/`, `/admin/`, `/client/`, arbitrary missing paths | The existing privacy alias resolves to `/privacy-policy/`. Production returned a real 404 for the sampled unknown path and for `/admin/`. The latest repository commit removed both admin and owner UIs. | Regression checks cover query preservation on the alias and true 404 responses for retired and unknown routes. Keep known private SPA routes available to their existing auth flows. |
| Medium | `/` | Chrome’s unthrottled navigation trace recorded 4.176 s LCP, including 3.802 s discovery delay. CLS was 0.03. The initial app splash and lazy first carousel image delay useful content. | Skip the splash for pages with initial content and prioritize the first hero image. Remeasure production after release. |

The apex HTTPS URL loaded with a trusted certificate in Chrome. Opening `http://play-turf.in/turfs/?seo=1` reached the equivalent HTTPS URL with the query intact. A browser navigation does not distinguish HSTS upgrades from a server-side redirect in this check. Direct shell HTTP requests were unavailable in this environment. Repeat raw hop and certificate tests from a network that reaches the origin. [Vercel domain redirects](https://vercel.com/docs/domains/working-with-domains/deploying-and-redirecting)

## Before and after

| Item | Production baseline | Local result |
| --- | --- | --- |
| Sitemap | 44 URLs in a single `urlset` | 37 URLs in five populated child files from the retained route snapshot. An offline clean build emits 16 URLs in four child files. These snapshots do not measure the current database. |
| Initial content | Homepage canonical repeated on 36 other pages | Local audit checks each sitemap URL for a self-canonical, a unique title and description, a main heading, matching crawler/browser responses, and indexable 200 HTML. |
| Robots | Private paths blocked before crawlers can see `noindex` | Publicly reachable excluded pages return indexing directives in the response. Auth, owner and admin authorization remain application and database concerns. |
| Modification dates | Deployment date used as a fallback | Known venue, policy and article dates are used. Other pages omit `lastmod`. |
| Discovery | Generated links included unsupported sport and address-derived paths | Venue links are checked against the route manifest, and emitted links use the trailing-slash page convention. |
| Release protection | Existing workers and tests covered portions of the SEO system | GitHub workflow validates indexing behavior and builds the Vercel output. The Vercel build itself runs the critical SEO audit. |

## Sitemap architecture and eligibility

- `/sitemap.xml` remains the submitted endpoint. Children use `pages.xml`, `turfs.xml`, `cities.xml`, `localities.xml`, `sports.xml`, `open-games.xml`, `tournaments.xml` and `blog.xml` under `/sitemaps/`, with numbered overflow files such as `turfs-2.xml`. Categories with zero eligible URLs have no child. The current snapshot has no standalone city or tournament child. An image sitemap was omitted because a separate image crawl inventory was not required for the current catalog. [Sitemap protocol guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap) · [Sitemap index requirements](https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps)
- Each file uses UTF-8 XML and stays below Google’s 50 MiB and 50,000-entry limits. The generator uses a 4 MiB cap for Vercel and keeps the existing 10,000-URL target. Eligibility and canonical checks run before grouping. Preview sitemap requests and nonexistent children return 404. [Vercel Functions limits](https://vercel.com/docs/functions/limitations)
- Set `SEO_ENGINE_ENABLED=1` and `SEO_SITEMAP_ENABLED=1` on an approved deployment with the public views and read credentials. Enable `SEO_LANDING_PAGES_ENABLED=1` for approved landing-page generation. Live listings must appear in the published turf view and have a matching indexable published metadata record. Distinct public views are read in ID order using bounded pages. A cached refresh serves all XML children and new eligible landings for five minutes, shared per instance with concurrent refreshes coalesced. Edge caches can add another refresh interval. A failed live refresh returns 503 and `Retry-After`. New, edited, withdrawn and deleted turf changes are observed via the live reads after the existing metadata worker has processed relevant changes.
- City, locality and sport/city routes in live mode require current published venues and an eligible approved landing record. Existing authored pilots preserve their own content and thresholds. The existing location taxonomy and scheduled worker still own landing evaluation. The approved-route mapping and expiry behavior need staging verification with live data.
- The home, About, Contact, legal policies, blog guides, venue directory, sports directory, and the Open Games directory can appear in the sitemap. Blog publishing currently comes from repository content and enters the sitemap on build. There are no supported individual public Open Game or tournament permalink routes in this branch, so game creation, game expiry and tournament publication do not add sitemap entries. `/tournaments/` continues as a browser page with `noindex`.
- Account, profile, checkout, receipt, auth and internal search URLs, previews, demo venues, and empty or ineligible landings stay outside the sitemap. Location pages with insufficient supporting content remain excluded. Requests for unknown or withdrawn dynamic venues return 404 when the published source confirms absence. Existing redirects still handle known legacy aliases.

## Search Console operations

1. Select the existing **Domain** property for `play-turf.in`. Preserve existing DNS verification records. If a property owner must verify access, copy the exact TXT value from Search Console, add it as a DNS TXT record for `@` in Cloudflare, wait for propagation and choose **Verify**. [Domain properties](https://support.google.com/webmasters/answer/34592) · [DNS ownership verification](https://support.google.com/webmasters/answer/9008080)
2. After the approved rollout, open **Sitemaps** and confirm the existing `https://play-turf.in/sitemap.xml` submission reads successfully. Use the same endpoint if a submission is needed. Check child fetches, discovered counts and read dates. [Sitemaps report](https://support.google.com/webmasters/answer/7451001)
3. Use **URL Inspection** on the homepage, a qualifying listing, an approved landing, a guide and a policy. Compare tested HTML, declared and Google-selected canonicals, crawl allowances and Google’s actual indexed state. Inspect an excluded URL to confirm Google observed its indexing directive. [URL Inspection](https://support.google.com/webmasters/answer/12482179)
4. Review **Page indexing** for duplicates, soft 404s, blocked URLs and discovered/crawled-but-currently-unindexed examples. In **Performance**, monitor impressions, clicks, CTR and position by query, page, country and device. In **Experience**, check Core Web Vitals and HTTPS. Check relevant rich-result reports, **Manual actions**, **Security issues** and **Crawl stats** after release and during regular monitoring.
5. Search Console API integration remains unconfigured. A future dashboard reader should use an authorized server-side connection with the read-only scope and access to the Domain property. Google’s Indexing API is scoped to supported job posting and livestream pages. [Indexing API scope](https://developers.google.com/search/apis/indexing-api/v3/quickstart)

## Structured data and metadata

The initial HTML contains site identity, page-scoped schema and social metadata. Guides use the shared `BlogPosting` and breadcrumb builders. About and Contact include their corresponding page types. Eligible venues use `SportsActivityLocation` and breadcrumbs from public venue fields. No rating is inferred from the venue’s rating column. Live markup omits unavailable price or address fields and does not derive an Event from a booking slot. The same-origin canonical checks reject foreign origins, including preview hosts, and page-level JSON-LD escapes embedded HTML.

Local validation parses each sitemap page’s JSON-LD and checks type, context and preview URLs. Schema.org Validator accepted the generated football guide in **Code snippet** mode with four items, zero errors and zero warnings. The same snippet was submitted to Google’s Rich Results Test, which returned no visible verdict during the audit. Use **URL** mode after rollout for the homepage, a venue and a guide, and record unsupported types separately from validation errors. [Schema.org Validator](https://validator.schema.org/) · [Google Rich Results Test](https://search.google.com/test/rich-results)

## Core Web Vitals and mobile

| Metric | Objective at p75 | Chrome production baseline |
| --- | --- | --- |
| LCP | At most 2.5 s | 4.176 s lab. TTFB 296 ms, resource load delay 3.802 s, load duration 2 ms, render delay 76 ms. |
| INP | At most 200 ms | Navigation trace had no interaction measurement. |
| CLS | At most 0.1 | 0.03 lab. |

DevTools returned no page-level CrUX field data. The production build uses WebP for carousel and venue assets already encoded as WebP. The first banner is eager with high priority, and later carousel images remain lazy. Build output includes separately loaded booking, PDF and capture code. Large emitted chunks include jsPDF at approximately 379 kB, Supabase at 206 kB, html2canvas at 198 kB and analytics at 194 kB before transfer compression. Chunk sizes are build output, so they do not establish how many bytes are requested on the homepage. Check field CWV and repeat a cold mobile trace against the revised deployment before concluding the performance target is met. [Web Vitals targets and field measurement](https://web.dev/articles/vitals)

The production homepage had no horizontal overflow at 320, 375, 390, 430, 768, 1024 or 1440 CSS px in Chrome’s viewport checks. The screenshots capture the production baseline. [320](seo-audit-screenshots/production-home-320.webp) · [375](seo-audit-screenshots/production-home-375.webp) · [390](seo-audit-screenshots/production-home-390.webp) · [430](seo-audit-screenshots/production-home-430.webp) · [768](seo-audit-screenshots/production-home-768.webp) · [1024](seo-audit-screenshots/production-home-1024.webp) · [1440](seo-audit-screenshots/production-home-1440.webp)

The local Playwright check passed for the homepage, venue directory and Contact at all seven widths (21 combinations), plus an About response with JavaScript disabled using the Googlebot user agent. A complete touch-target, screen-reader and booking/payment interaction check still requires a connected staging environment and suitable test accounts.

## Automated verification

| Check | Result |
| --- | --- |
| TypeScript and Vite production compilation | Passed. Vercel packaging used static routes after the Supabase build reader could not connect. |
| `npm run seo:validate` | Passed for the retained snapshot, with 37 URLs across five child sitemaps and no warnings or failures. The 16-URL offline output also passed. |
| Targeted Vitest suite | 270 passing tests across 18 test files, excluding the three legacy Playwright suites that require venue data. |
| Full Vitest suite with local HTTP server | 275 passed, 9 failed and 6 skipped. Live-data venue and location browser checks timed out or stayed in their loading state. These need a connected staging or fixture database to establish interactive parity. |

## Admin and security review

Commit `b6e6be4c` removed `components/src/admin/pages/AdminSeo.tsx`, the admin layout, the admin client and the owner dashboard routes. There is no existing dashboard in this checkout to extend. The CLI exports local SEO counts, excluded paths and reasons, sitemap status and audit findings as JSON. It provides a validation and local regeneration workflow. RBAC-backed overrides, publication actions, generation logs and Search Console metrics require access to the current admin application or a decision to restore that feature.

The sitemap uses published data and a publishable key or a legacy JWT with an anon role. It rejects a privileged server key in that field. Google credentials and service-role credentials are absent from sitemap and client responses. Existing worker credentials are scoped to their job runners. The request origin is not derived from a client-controlled host for HTML or XML canonical URLs. `noindex` provides search exclusion. Database RLS and existing request checks enforce access. This work did not authenticate as an admin, submit a production form or execute a real payment.

## Deployment and rollback

1. Build with the production origin set to `https://play-turf.in`. In staging, verify the published views, the metadata outbox worker and existing RLS rules. Confirm the admin application location before testing privileged workflows. Leave existing production credentials, verification settings and DNS records in place until approved.
2. Run `npm run sitemap:generate`, `npm run sitemap:validate`, `npm run seo:validate`, and the relevant tests. The audit uses the local serving handler by default. Set `SEO_AUDIT_BASE_URL` to a deployed canonical-equivalent origin for HTTP checks where preview blocking is disabled by the deployment itself. Run the browser audit with `node components/scripts/seo-browser-check.mjs` after building. Production branch protection should require the **seo-validation** GitHub check for branches that deploy.
3. After explicit approval, attach www to the serving Vercel project or Cloudflare routing configuration, provision a certificate valid for www and redirect directly to the HTTPS apex. Test both HTTP and HTTPS for both hosts against a path with a query, then inspect the actual hop chain. Verify the apex, static XML, unknown files, private routes and trailing-slash handling. [Vercel domain setup](https://vercel.com/docs/domains/working-with-domains/deploying-and-redirecting)
4. Roll back in Vercel by promoting the preceding deployment. For a live sitemap data incident, the existing feature flags can restore snapshot mode after an approved rebuild. Re-check robots, sitemap and known URLs after rollback, while keeping the current sitemap submission and verification record. No schema change was required by this patch.

## Modified files

- Serving and hosting — `api/serve.js`, `server/serve-seo.cjs`, `server/sitemap.cjs`, `vercel.json`, `worker/index.mjs`, `wrangler.jsonc`.
- Build and generated output — `api/agent-content.json`, `components/public/robots.txt`, `components/public/sitemap.xml`, `components/public/sitemaps/*.xml`, `components/scripts/generate-agent-content.mjs`, `components/scripts/generate-sitemap.mjs`.
- Browser and schema — `components/main.tsx`, `components/src/components/AppWrapper.tsx`, `components/src/config/seo-demo-turfs.json`, `components/src/home/HeroCarousel.tsx`, `components/src/lib/seo.ts`, `components/src/lib/seo-engine/{associations.shared,canonical.shared,jsonld.turf.shared,turf-metadata.shared}.mjs`, `components/src/lib/seo-engine/usePublicSeoMetadata.ts`, `components/src/pages/Home.tsx`, `components/src/pages/TurfDetail.tsx`.
- Verification — `.github/workflows/seo-validation.yml`, `package.json`, `components/package.json`, `components/scripts/audit-seo.mjs`, `components/scripts/seo-browser-check.mjs`, `components/src/test/seo-{index,serve,sitemap,migration,engine,parity,dom-parity,landing-parity,phase3}.test.ts`, this report and the accompanying screenshots.
