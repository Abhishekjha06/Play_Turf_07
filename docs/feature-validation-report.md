# Consolidation feature validation

## Automated checks

Node 24.22.0 and npm 11.19.1 installed all three workspace lockfiles. Lint finished with zero errors and two existing unused-directive warnings. TypeScript, the standard Vite build, the Cloudflare build, Wrangler dry-run, the audit-tool build and strict SEO artifact hygiene passed. Vitest passed 289 tests across 22 files. The Node email and webhook suite passed 11 tests. The Vitest run included Playwright SEO smoke and crawler parity checks against the local app and the shared SEO handler.

The build used 27 public Supabase venues and produced 41 sitemap URLs and 64 agent-content routes. Routes below the landing-page thresholds were omitted as designed. Automated checks exercise production canonicals, metadata, structured data, internal links, crawl controls, previews, sitemap and crawler responses, legacy redirects, and missing routes. Live search indexing and crawler behavior remain unverified.

The Vercel production packaging created `api/spa-index.html` and omitted static copies of the index and sitemap. A local run of the packaged handler returned 200 for the homepage, sitemap and OAuth callback, 404 for an unknown route and `noindex, nofollow` for the preview homepage.

## Chrome production-build checks

Chrome ran against the local Vite preview of the Cloudflare build. The home page and turf directory rendered with zero horizontal overflow at 360, 390, 430, 768, 1024, 1280, 1440 and 1920 px. The browser opened a public venue from the sitemap, chose a sport, reached the booking calendar, and selected a date and available slot without submitting. My Bookings prompted the signed-out visitor to sign in. The Open Games football filter accepted input and the host wizard opened. The light and dark theme control changed the root theme in both directions. The manifest and three icons were reachable. Chrome installed and used the service worker, and an uncached offline navigation returned the offline page.

The Google sign-in control rendered, and a denied OAuth callback returned to login with zero full-screen modal overlays. A separate mocked Google PKCE flow ran through the sign-in button, callback, profile preparation and a usable homepage with no blocking overlay. All provider and database requests in that flow were intercepted. A real Google sign-in still requires a staging account and a configured redirect URL. The admin and owner panel routes redirected to their respective sign-in forms while signed out.

Chrome recorded a missing `/api/vitals` endpoint in local preview, a blocked external image request and some public Supabase 404 and 406 responses. The pages tested still rendered. The app currently emits a vitals beacon and the consolidated platform configurations contain no matching handler. Public requests used the existing public key and did not write to the database. A hosted PWA install prompt and service worker update across two deployed revisions were not verified.

## Feature coverage

| Area | Evidence | Remaining verification |
|---|---|---|
| Venue discovery, listings and details | Local Chrome and SEO integration checks rendered the home page, directory, location-based landings and venue detail. Recommendation ranking has automated tests. | Device location permissions, geolocation sorting and the full search and filter matrix. |
| Booking and account | The venue booking flow reached date and slot selection. Signed-out booking history prompted login. Profile, avatar, ticket and invoice components are present. | Signed-in availability, confirmation, history, cancellation, refunds, invoice and receipt export, profile saves and avatar persistence. |
| Payments | Checkout and finance screens explicitly use simulated transactions. | A gateway and staging credentials are required for real charges, webhook idempotency, refunds and settlements. |
| Authentication | Login and role guard tests, email and phone OTP tests, and Chrome checks for denied and mocked successful Google callbacks. | Live Google redirect, OTP receipt and verification through providers, reset-email delivery, and session refresh with hosted Supabase. |
| Open games and notifications | Open Games filter and host wizard exercised. Push and slot-alert job handlers are present. | Game creation and joining, authenticated notifications, subscription registration and scheduled push delivery. |
| Owner operations | Signed-out owner routing exercised and management pages retained. | Registration, owner-scoped turf, facility and image management, slots, pricing, bookings, revenue and notifications. |
| Admin operations | Signed-out routing plus role and session tests. Admin management routes are retained. | MFA with hosted roles, users and owners, moderation and approvals, payment management, banner controls, reports, categories and settings. |
| Accessibility | Responsive document measurements and named controls in the local browser. The Host Open Game sheet has no dialog role. | Keyboard and screen-reader coverage for the host sheet and a full accessibility sweep across authenticated views. |

Hosted authorization, storage, database concurrency and real third-party provider behavior need a staging environment. No account, reservation or payment was created during these checks.
