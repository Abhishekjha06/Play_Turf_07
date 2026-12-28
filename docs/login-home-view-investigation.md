# PlayTurf Home changes after login

**Production investigation · 28 December 2026**

**Status** The full venue swap was absent from fresh Chrome visits and a simulated sign-in using the deployed frontend. A real customer login still needs verification. A separate rating inconsistency was reproduced and fixed locally. No production settings or deployments changed.

## What explains the two screenshots

The strongest clue is the combination of **a different hostname and the exact sample catalog**. The first screenshot shows `play-turf.in`. The second shows `play-turf-abhishekjha06s-projects.vercel.app` with a sign-in code at the root. That shows where the browser landed. It does not establish that the account was signed in.

| Item | Before login in the screenshot | After login in the screenshot | Fresh production Home |
| --- | --- | --- | --- |
| Popular Turfs, in order | Furnishturf, Nine Stars, Greenfield, Skyline | Greenfield, Skyline, BoxCric, Futsal Hub | Furnishturf, Greenfield, Nine Stars, Skyline |
| Greenfield Arena | Indiranagar, Bangalore · 4.3 | Indiranagar, Virar · 4.8 | Indiranagar, Bangalore · 4.3 |
| BoxCric Cage | Outside the visible Popular row | Gachibowli, Vasai · 4.6 | Gachibowli, Hyderabad in Top Picks |
| Recently Viewed | Greenfield and Nine Stars | BoxCric, Skyline and Hilltop | Empty on first visit. Greenfield remained after opening it and reloading Home. |

**Why this matters.** The four after-login cards match the [sample venues](../components/src/data/seed.ts#L150) in order, address, rating and price. Even “Saket, Nalasopara” matches. The first four Top Picks also match the sample list marked nearby. Changing the sort order cannot move a venue to another city.

An older version of Home explicitly substituted sample venues, banners and offers when requests failed. Revision `7669ddf9` shows this in `components/src/pages/Home.tsx` lines 118–143. Its `TurfCard.tsx` line 122 displayed the stored rating. Revision `aa6241da` removed the Home fallback on 14 December. The [current Home page](../components/src/pages/Home.tsx#L105) displays a retry option on failure.

**Most likely explanation.** The second capture shows an older copy of the app using its fallback, or a backend populated with the same sample records. The original browser's cached files, network responses and completed session are unavailable. A stale tab, an older deployment and a different data source remain possibilities. The previous report gave too much weight to account permissions. They cannot by themselves explain this exact sample-data match.

## What Chrome showed today

| Check | Observed result |
| --- | --- |
| Direct Home and a separate visit to the Vercel alias | The alias returned HTTP 308 to `https://play-turf.in/`. Both visits displayed the same four popular venues. |
| Google sign-in from production | The outgoing Supabase request asked for `https://play-turf.in/auth/callback/`. Google opened its sign-in screen. No signed-in customer profile was available. The actual return after Google approval remains unverified. |
| Alias callback with a synthetic invalid code in a clean browser | HTTP 307 to the same alias at `/auth/callback/`, then production `/login/?auth=retry`. The test left no code in the final URL. The original screenshot code was never replayed. |
| Deployed files | Both the alias callback and production loaded `index-BUkpNy05.js`. Home loaded `Home-PYHVwM6G.js`. The 22 scripts checked on Home contained none of the three distinctive sample addresses. |
| Data requests | Venues, banners, offers and reviews returned HTTP 200. The optional `event_banners` request returned 404. [Its error handler](../components/src/lib/api/eventBanners.ts#L17) keeps the header gradient. This does not replace venue records. |
| Header and navigation | At 966 × 710 the header and navigation were in normal page flow. At 390 × 844 the header scrolled with the page and the bottom bar stayed fixed. At the bottom, the Terms link cleared the bar by about 94 pixels. |
| Email code | No Turnstile widget loaded. **Send code** was disabled. Both an OPTIONS request and an empty POST to `/api/email-otp/` returned 503. No email was sent. |

The older layout used a fixed header and a 300-pixel spacer. That fits the blank area and overlay in both full-page captures. The [header](../components/src/layout/AppHeader.tsx#L222) and [bottom navigation](../components/src/layout/BottomNav.tsx#L20) now reserve space. I found no need for another layout change.

Different carousel slides are expected because [the banner rotates every 4.5 seconds](../components/src/home/HeroCarousel.tsx#L8). [Recently Viewed](../components/src/pages/Home.tsx#L117) uses history stored separately for each [browser origin](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage). The notification count alone cannot confirm login. A confirmed customer can also see personal favorites and bookings.

## What I reproduced and fixed

I ran the published JavaScript in isolated Chrome, with simulated Google authorization, Supabase sessions and catalog responses. The test deliberately gave public and customer requests different responses to reveal which one Home used. The following ratings are **test values**. They do not represent a real customer's production reviews.

| Controlled check | Published frontend | Locally fixed frontend |
| --- | --- | --- |
| Venue list, banners, event banners and offers | Public before and after sign-in | Public before and after sign-in |
| Rating before → after → refresh | 4.3 → 3.1 → 3.1 | **4.3 → 4.3 → 4.3** |
| Bookings and favorites after sign-in | Customer session | Customer session |

I also simulated a 503 venue response on the published frontend. Home displayed the loading error, offered a retry and showed zero sample cards before sign-in, after sign-in and after refresh.

[Venue cards](../components/src/turf/TurfCard.tsx#L23) calculate stars separately from the venue list. [The rating query](../components/src/lib/api/turfs.ts#L403) now reads the same public reviews for everyone. This prevents role-dependent ratings if permissions differ. It cannot change photos, prices or addresses. Account actions still use the customer session.

The [regression test](../components/src/test/public-catalog-session.test.ts#L35) forces a new review request after the one-minute cache expires. It failed on the customer review request before the patch and passed afterward. The wider run passed **114 tests in 12 files**, TypeScript checks and a production-mode Vite build using test settings. The change is local.

## How to finish the production fix

1. **Select the project serving the actual domain.** The connected Vercel project `play_turf_07` listed only `playturf07.vercel.app`. Vercel returned 403 for the `abhishekjha06s-projects` scope and the CLI could not access that scope. Check **Settings → Domains** for `play-turf.in` before changing variables or releasing the rating patch. The current Supabase dashboard settings were unavailable.
2. **Verify the return destination.** In the production Supabase project, open **Authentication → URL Configuration**. Set Site URL to `https://play-turf.in` and allow the exact production URLs below. [Supabase can fall back to an allowed referring origin or the Site URL](https://supabase.com/docs/guides/auth/redirect-urls) if a requested destination is missing or disallowed. The outgoing Google request already used the correct URL. The return still requires a real test.

   - `https://play-turf.in/auth/callback/` for Google and email changes
   - `https://play-turf.in/auth/callback` for the current signup flow
   - `https://play-turf.in/auth/reset-password/` for password recovery

   Keep new sign-ins on the production domain from the start. The [server](../server/serve-seo.cjs#L449) intentionally lets an in-progress callback finish on its original host because the [PKCE verifier](https://supabase.com/docs/guides/auth/sessions/pkce-flow) is stored locally. A [successful alias callback](../components/src/pages/AuthCallbackRoute.tsx#L52) can still navigate within the alias. Do not forward sign-in codes across hosts. If Google returns to the Vercel root, check the allowed redirects and Site URL first.
3. **Restore email sign-in separately.** Under the correct Vercel project's **Settings → Environment Variables → Production**, set `VITE_TURNSTILE_SITE_KEY` to the public widget key for `play-turf.in`. Configure its private counterpart in Supabase Auth CAPTCHA settings. The [form](../components/src/pages/EmailOtp.tsx#L205) shows this initial warning when the site key is absent. Check `APP_URL=https://play-turf.in` and any optional `EMAIL_OTP_ALLOWED_ORIGINS` first. The [handler](../api/email-otp.mjs#L42) expects an allowed preflight to return 204 before it checks Redis or feature flags. Then verify `EMAIL_OTP_ENABLED=true`, the Supabase URL and public key, Upstash Redis URL and token, and server-only `AUTH_OTP_SECRET`. See the [project setup guide](playturf-email-auth.md) and [Cloudflare widget keys](https://developers.cloudflare.com/turnstile/get-started/). [Redeploy to apply variable changes](https://vercel.com/docs/environment-variables/managing-environment-variables).
4. **Verify with an actual customer.** In one Chrome tab, open `https://play-turf.in/`, record the four cards and open one venue. Return Home, sign in, open Bookings to verify the session, then return Home and refresh. Use the same filters and viewport. The final address should stay on `play-turf.in` with no sign-in parameters. Venue IDs, cities, photos, prices, ratings and Recently Viewed should agree when the underlying records are unchanged.
5. **If the swap returns**, compare the affected browser with a fresh window before clearing anything. Record only the hostname, path, frontend asset filename, request status and public venue fields. If only the old browser shows demo data, update the installed app or service worker and reload. If the live venue response itself contains the sample addresses, check the deployed Supabase project and its published rows. If those rows are correct but the UI shows sample data, inspect the loaded frontend version. Keep authorization codes, tokens and request headers out of screenshots and reports.
