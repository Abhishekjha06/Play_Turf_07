# PlayTurf Cloudflare deployment and build fix

December 12, 2026 · Worker `play-turf-07` · Production origin `https://play-turf.in`

## Deployment failure and Git verification

The December 11 UTC log shows Vite completing successfully, followed by the legacy `postbuild` script `copy-spa-index.mjs`, which moves `dist/index.html` into the Vercel function and removes it from the static output. The configured deploy command was plain `npx wrangler deploy`. Wrangler could not find the checked-in configuration, installed itself, generated a static-only configuration, and treated `components/` as the asset root. It scanned 46,346 files and rejected the 26.5 MiB native SWC dependency inside `node_modules` against the 25 MiB per-asset limit. The failed log ends during asset validation. [Cloudflare asset limits](https://developers.cloudflare.com/workers/platform/limits/)

The second attempt, started at 19:23:56 UTC on December 11, used the same legacy build command, Vercel postbuild hook and plain deploy command. Wrangler scanned the same 46,346 files and this time stopped at the 32 MiB musl SWC dependency. The different file came from the same incorrect asset directory. Neither log contains a successful upload.

`git ls-remote` confirmed these remote revisions on December 12.

| Ref | Commit | Worker configuration |
|---|---|---|
| `origin/feat/seo-engine` and local `HEAD` | `8fc790d19999aac838f47f7d5e84b2565266d19c` | Includes the deployment fix `d45aa28a`, pinned Wrangler, root config and preflight |
| Comparable pre-fix baseline | `8d26d8684f1a7508a1a85ea0c6e4548122af471d` | Tracks root `wrangler.jsonc` and `worker/index.mjs` |
| `origin/main`, the default remote branch | `392e5455cf2c6248f669f97e964117da49a6d22c` | Contains neither the root Wrangler config nor the Worker tree |

Both logs' lifecycle scripts and missing Wrangler pin match `origin/main`. Neither log includes the exact failed-build SHA or dashboard root setting. The fix is on GitHub in `feat/seo-engine`. A fresh local `npm run cloudflare:check` used Wrangler 4.173.1, read only `components/dist`, found the `ASSETS` binding, and exited in dry-run mode without generating configuration. A successful hosted deployment remains unverified.

## Repository changes

| Files | Change |
|---|---|
| `package.json`, `package-lock.json` | Pin Wrangler `4.173.1`, preflight the Cloudflare build and dry-run, and add an explicit guarded deploy command. |
| `components/scripts/check-cloudflare-assets.mjs`, `components/public/.assetsignore` | Require the root config and real `components/dist`, require the shell and ignore file, reject dependency/source directories, debug output, environment files and symlinks, and enforce the 25 MiB per-file limit and 20,000-file Workers Free limit. |
| `components/package.json`, `components/package-lock.json` | Upgrade React Router to `7.18.7`, Vite to `6.4.6` and Vitest to `4.1.12`. Lock patched Workbox dependencies using scoped overrides for `glob` `14.0.9` and stable `source-map` `0.8.0`. Classify Terser and the Rollup visualizer as development tools. |
| `components/src/test/admin-login-modal.test.tsx`, `admin-route.test.tsx`, `login-methods.test.tsx` | Remove the retired React Router v6 opt-in props from the three test harnesses. Assertions remain intact. |
| `components/src/components/Invoice/InvoiceViewer.tsx`, `components/src/components/Invoice/index.ts`, `components/src/utils/generateInvoice.tsx` | Put invoice preview and generation behind one async import and remove the eager document barrel export. |
| `components/vite.config.ts` | Follow the Rollup graph for the home shell precache, keep PDF and private dashboard route bundles on demand, use the offline document for other public pages, and restrict image runtime caching to same-origin static assets. The push script, manifest and automatic service worker update settings remain enabled. |
| `components/public/playturf-logo.webp`, `components/public/assets/*.png` | Resize the public logo to 768 × 768 and the 16 team crests to a maximum of 512 pixels with the existing URLs, formats and aspect ratios. |
| `docs/cloudflare-deployment-fix-report.md` | Document the fix, verification and rollout. |

The existing [`wrangler.jsonc`](../wrangler.jsonc) already has the required settings. It retains `name: play-turf-07`, `main: ./worker/index.mjs`, compatibility date `2026-12-10`, `nodejs_compat`, `workers_dev: true`, and `keep_vars: true`. It binds `ASSETS` to `./components/dist`, leaves asset HTML and not-found handling to the Worker, and runs the Worker first on `/`, `/index.html`, `/sitemap.xml`, `/api` and `/api/*`. Its text module rules and Worker API, email and SEO handlers are unchanged. `keep_vars` preserves dashboard-managed variables. Keep runtime secrets in the existing dashboard secret store. [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)

## Before and after

The incident figures come from the supplied December 11 log. The comparable baseline was a fresh build of `8d26d868` before editing the frontend, with the same public venue source. File sizes below are bytes unless marked KiB.

| Measurement | Incident | Comparable local baseline | Patched build |
|---|---:|---:|---:|
| Files Wrangler reported scanning | 46,346 | 168 | 168 |
| Files on disk / upload candidates after control files | Unavailable | 165 / 163 | 165 / 163 |
| Static output size on disk | Unavailable | 33,907,094 | 11,414,242 |
| Largest upload candidate | 26.5 MiB GNU SWC first attempt, 32 MiB musl SWC second attempt | 2,191,942 | 639,797 |
| Public logo | 1,422,456-byte PNG in reported older bundle | 26,866 WebP | 17,276 WebP |
| 16 public team crests | Unavailable | 28,985,171 | 6,479,700 |
| Largest emitted JS chunk (`jspdf.es.min`) | `vendor-pdf` at about 1,308 kB | 379,036 | 379,036 |
| Monolithic `vendor-misc` chunk | About 937 kB | Absent | Absent |
| Supabase vendor JS | About 200 kB | 206,152 | 206,152 |
| Analytics vendor JS | About 194 kB | 193,983 | 193,985 |
| Entry JS | Unavailable | 144,273 | 144,412 |
| Workbox build precache | 143 entries, 35,407.68 KiB | 110 entries, 2,266.43 KiB | 35 entries, 1,604.41 KiB |
| Chrome installed precache | Unavailable | 108 responses, 2,321,961 decoded bytes | 33 responses, 1,644,056 decoded bytes |
| Chrome initial same-origin page transfer | Unavailable | 505,145 | 501,617 |
| Chrome initial same-origin JS transfer | Unavailable | 405,588 | 411,649 |

Wrangler reached dry-run completion with the explicitly named config and `ASSETS` binding. It did not generate configuration. The Worker bundle was 267.23 KiB, or 34.85 KiB gzip. These were **dry-runs** with zero assets uploaded. The asset count reported by Wrangler is separate from the preflight’s file enumeration. The comparable local cold-page readings came from Chrome DevTools MCP resource timing on separate localhost origins. The cache totals are decoded response bytes after service worker install and should not be added to page transfer totals. Neither page requested PDF JS. The patched installed precache contained zero admin, owner or PDF bundles and zero API responses. One shared booking UI chunk, `BookingRow`, is a dependency of the public app shell. Static import graph analysis found 103 emitted JS chunks, 11 entry-reachable chunks and zero cycles in both local builds.

## Dependency audits

| Lockfile and scan | Before | After |
|---|---|---|
| Root `npm audit` and `npm audit --omit=dev` | 0 in each | 0 in each |
| Frontend `npm audit` | 11 (2 critical, 2 high, 7 moderate) | 0 |
| Frontend `npm audit --omit=dev` | 11 (2 critical, 2 high, 7 moderate) | 0 |

The supplied count was from an older dependency state. The observed advisories included direct React Router DOM, Vite, Vitest and Vite PWA findings or aggregate dependency findings involving React Router, esbuild, `@vitest/mocker`, Tinypool, Workbox, glob and minimatch. The patched Workbox graph uses the same `globSync` interface. The official Browserslist updater reported installed and registry `caniuse-lite` both at `1.0.30001832`, with no browser-target change.

## Verification

- ESLint passed with two existing warnings. TypeScript passed for application code and the Vite configuration. The Cloudflare production build, preflight and two explicit Wrangler dry-runs passed. Fixture checks rejected missing config, the wrong asset directory, an oversized file and an unexpected source file, and accepted valid output.
- All **300 automated tests passed**, comprising 289 Vitest tests and 11 email and webhook tests. No assertion was weakened. A parallel build initially rewrote an SEO fixture while Vitest read it. The sequential build and final full suite passed.
- The build read **27 public venues**. It generated 41 sitemap URLs and 64 agent-content routes. The homepage canonical, Open Graph origin, sitemap URL origins and robots sitemap line use `https://play-turf.in`. Strict SEO artifact hygiene passed. The local Supabase URL and public browser key were present, `VITE_SITE_ORIGIN` was supplied explicitly for the verification build, and a non-secret marker passed under `SUPABASE_SECRET_KEY` appeared in none of the 165 static files.
- Chrome verified a standalone manifest, both PNG icons over HTTP `200`, service worker installation and the presence of the push manager. Updating a baseline install changed its controller and replaced 108 cached responses with 33. With the preview server stopped, the home shell loaded, `/turfs` showed the offline document, and the owner dashboard returned a network error. The native OS install dialog, delivery of a push notification and authenticated access remain unverified.
- Chrome loaded customer login, signup, the signed-out bookings page and a turf detail page. `/admin/` redirected to the admin sign-in screen, and `/client/dashboard/` redirected to the owner sign-in screen. Separately, the Wrangler-bundled handler exercised under Node with a local asset binding returned expected statuses for homepage, turf detail, admin, owner, sitemap, unknown routes and unknown APIs. This covers application routing and response headers, with Cloudflare execution still to verify on staging.
- A browser-generated invoice fixture produced a QR code and a 7,308-byte PDF with a `%PDF-` signature. The fixture did not create a booking or payment.

## Dashboard settings and rollout

In **Cloudflare → Workers & Pages → play-turf-07 → Settings → Build**, use the repository root (`/`). Select a deployment branch containing the reviewed revision and root `wrangler.jsonc`. Check the build’s commit SHA before deploying. If the Worker is intended to track `main`, land the reviewed changes there through the normal review workflow first. Update the branch only with approval if the change can trigger a production build. [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)

| Setting | Value |
|---|---|
| Root directory | `/` |
| Build variables | `NODE_VERSION=24.22.0`, `SKIP_DEPENDENCY_INSTALL=1` |
| Build command | `npm ci && npm ci --prefix components && npm run build:cloudflare` |
| Deploy command, after production approval | `npx wrangler deploy --config wrangler.jsonc` |
| Build environment | `VITE_SITE_ORIGIN=https://play-turf.in` and the existing `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_VAPID_PUBLIC_KEY` values for the approved environment |

The explicit install commands cover both lockfiles. Cloudflare’s `SKIP_DEPENDENCY_INSTALL` setting avoids duplicating the root install. Runtime secrets stay in Worker settings. Keep database credentials out of `VITE_*`. The local VAPID value was missing or a placeholder, so push subscription and delivery require the configured staging key pair. [Workers build image settings](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)

Run `npm run build:cloudflare` and `npm run cloudflare:check` from the root before release. Use a staging Worker with isolated environment settings for authenticated customer, owner, admin and payment tests. This Windows host blocks `workerd.exe` through Application Control, so local browser verification used Vite preview. Verify the real Worker runtime and hosted deployment on staging. This work did not change DNS, run production migrations, or deploy or push to production.

For rollback after an approved deployment, select the previously verified Worker version if available, then restore the previous reviewed build settings and revert this change through Git. Verify the restored Worker version and static assets. If the previous build failed, use the last confirmed working version and avoid restoring the settings that sent Wrangler into `components/`.
