# PlayTurf email authentication

## Status and architecture

The Email address option on the web app opens the email-code form. The Vercel endpoint requires `EMAIL_OTP_ENABLED=true` and its server configuration to send and verify codes. `VITE_EMAIL_OTP_ENABLED` controls the separate, optional registration form with a name field.

For registration and sign-in, the app sends an email address and a Turnstile token to the Vercel endpoint. The endpoint reserves the request in Upstash Redis and forwards the token to Supabase Auth for validation. Supabase generates, sends via Resend SMTP, expires, and verifies the code. The browser adopts the resulting Supabase session through its existing client. Password sign-in is available from the secondary sign-in link.

Customer email sign-in and registration can create accounts. Admin sign-in by email code uses existing accounts and still requires server-side admin authorization. The profile migration inserts a verified user’s own customer profile once and preserves all fields if the profile already exists. The existing schema uses `0000000000` as the contact-phone fallback for email-only accounts.

Password recovery uses Supabase’s dedicated PKCE recovery link. The reset form requires the session issued by the recovery exchange, and a successful reset requests global Supabase logout. Supabase’s current Auth implementation uses the same token slot for magic-link login and password recovery, so the wrapper offers no recovery-code verification action. Email changes use Supabase’s secure confirmation links for the old and new inboxes. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates), [Supabase Auth verification implementation](https://github.com/supabase/auth/blob/master/internal/api/verify.go).

## Staging and local development

1. Install app dependencies with `npm --prefix components ci`. Run `npm --prefix components run dev` for the existing frontend. Use `vercel dev` from the repository root when exercising the API functions and use that server’s origin as `APP_URL`. Use an existing staging Vercel project or an independently approved local CLI setup.
2. Use a separate staging Supabase project and a dedicated Redis database or namespace isolation. Apply the existing PlayTurf schema and admin setup/hardening before the two migrations under `supabase/migrations`. The first migration needs the existing profile columns. The metrics migration also needs `profiles.is_suspended`. The repo’s earlier base schema lives in standalone SQL files, so start with an initialized PlayTurf database rather than expecting these two migrations to bootstrap an empty project.
3. The local Supabase config sets 6 digits, 300 seconds, 60-second SMTP minimum frequency, double confirmation for email changes, and email confirmation. Configure local Turnstile via the commented provider settings and install the test secret with the local stack. Use the local SMTP inbox or controlled staging addresses. Use matching browser origin, Auth site URL and redirect allowlist.
4. Run `npm --prefix components run lint`, `npm --prefix components run typecheck`, `node --test server/email-otp.test.mjs`, `npm --prefix components test` and `npm --prefix components run build:vercel`. The last command regenerates tracked SEO artifacts from project data; keep fixture changes out of an auth-only patch.

## Hosted setup

### Vercel variables

| Variable | Where used |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Existing browser and Vercel Supabase configuration |
| `APP_URL` | Primary origin for the Vercel OTP endpoint and QStash destination checks |
| `EMAIL_OTP_ALLOWED_ORIGINS` | Optional comma-separated exact origins for the email-code endpoint, such as a Vercel alias. Add their callback URLs to Supabase and hostnames to Turnstile too |
| `EMAIL_OTP_ENABLED` | Enables email OTP requests on Vercel |
| `VITE_EMAIL_OTP_ENABLED` | Enables the optional standalone registration form |
| `VITE_EMAIL_OTP_API_ORIGIN` | Build-time HTTPS origin of the Vercel API for a frontend deployed separately |
| `VITE_TURNSTILE_SITE_KEY` | Public widget site key |
| `AUTH_OTP_SECRET` | Server-only random secret of at least 32 bytes for hashing Redis identifiers |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Server-only Redis REST credentials |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only worker and webhook database access |
| `RESEND_API_KEY`, `AUTH_FROM_EMAIL` | Server-side welcome delivery. Use a separate sending key from SMTP when practical |
| `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Server-only QStash signature verification |
| `RESEND_WEBHOOK_SECRET` | Server-only delivery webhook signing key |

The Turnstile secret belongs in Supabase Auth. The Resend SMTP password belongs in Supabase SMTP settings. `BOOKING_FROM_EMAIL` is reserved for a future booking email workflow.

### Production verification

On December 26, Chrome showed that the production email-code form had no Turnstile widget and disabled **Send code**. The deployed app displays that state when `VITE_TURNSTILE_SITE_KEY` is unset. An `OPTIONS` request to `https://play-turf.in/api/email-otp/` with origin `https://play-turf.in` also returned `503`. In the current handler, an allowed preflight returns `204` before feature flags, Redis, or Supabase requests are checked. Check that `APP_URL` is set to `https://play-turf.in` and any extra allowed origins are valid URLs.

After updating Production variables and redeploying, repeat the preflight and submit an empty JSON object to the endpoint with the same origin. Expect `204` for the preflight and `400` with `invalid` for the empty object. Neither probe sends an email. Then use a controlled test inbox in Chrome to confirm the security widget loads, an email code arrives, verification creates a session, and the browser remains on `play-turf.in`.

For a Cloudflare Pages frontend, set `VITE_EMAIL_OTP_API_ORIGIN=https://play-turf-abhishekjha06s-projects.vercel.app` in Pages and include the Pages origin in `APP_URL` or `EMAIL_OTP_ALLOWED_ORIGINS` on Vercel. The frontend uses `/api/email-otp/` with the trailing slash expected by Vercel. If you use a different API hostname, add it to `connect-src` in the frontend's Content Security Policy.

### Supabase Auth, Resend and Turnstile

1. Verify the existing `play-turf.in` sending domain in Resend. Use the exact DNS records it shows for SPF and DKIM. Set DMARC according to the domain’s mail policy, and check that the production logo is publicly reachable over HTTPS with no authentication. Disable open and link tracking for authentication mail and test templates in the inbox clients PlayTurf supports. [Resend Supabase integration](https://resend.com/supabase).
2. In Supabase Auth, enable Custom SMTP and set sender name `PlayTurf`, sender email `auth@play-turf.in`, host `smtp.resend.com`, port `465`, SMTP login `resend`, SMTP password to the Resend API key, and minimum resend interval to 60 seconds. Set the OTP length to 6 and Auth email OTP expiry to 300 seconds. That expiry also applies to email verification links, including recovery and email changes. Enable email confirmation and secure email change.
3. In the Supabase template editor, install files from `supabase/templates`. Map `signup.html` to Confirm signup, `login.html` to Magic link or OTP, `recovery.html` to Reset password, and `email-change.html` to Change email address. Enable the Password changed notification and use `security.html`. The welcome worker uses `welcome.html`. The signup template retains a confirmation link for the existing password-registration flow. [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [Supabase templates](https://supabase.com/docs/guides/auth/auth-email-templates).
4. Set the production Site URL to `https://play-turf.in`. List the exact deployed callback paths, including any existing slash variants used by the frontend: `/auth/callback`, `/auth/callback/`, and `/auth/reset-password/`. Use explicit staging origins on the staging project. Verify that the Google OAuth callback remains configured. Avoid wildcard preview origins.
5. Create a Managed Turnstile widget for the exact deployment hostnames. Expose its site key in the app and enter its secret in Supabase Auth bot protection. Deploy the CAPTCHA-capable frontend before enabling native CAPTCHA, as it also affects password sign-in, account confirmation and recovery. Verify that invalid and replayed widget tokens fail at Supabase. Enable the production server flag after the staging smoke checks pass. [Turnstile setup](https://developers.cloudflare.com/turnstile/get-started/), [Supabase Auth limits](https://supabase.com/docs/guides/auth/rate-limits).
6. In Upstash, use a Redis region near the Vercel function and Supabase project. The server uses Redis REST and atomic Lua operations. No JavaScript Redis client was present in the Vercel app; installing the Upstash packages failed under the workspace network restriction, so the checked-in implementation uses the Redis REST commands without adding dependencies.

### Google and SMS sign-in

- For Google sign-in, enable Google in Supabase Auth, use the Supabase Auth callback URL in the Google OAuth client, and allow the exact PlayTurf `/auth/callback/` URL for every intended app origin. [Supabase Google sign-in guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).
- For SMS sign-in, enable the Phone provider and configure SMS delivery and phone confirmation in Supabase Auth. Existing users can sign in with another method, open **More → Verify phone number**, and enter the SMS code to link the number to their account. A contact number saved on a PlayTurf profile does not count as a verified sign-in number. SMS sign-in uses existing accounts and does not create a new account. Verify SMS delivery with a test account before relying on the method. [Supabase phone sign-in guide](https://supabase.com/docs/guides/auth/phone-login).

### Welcome delivery and monitoring

After applying the welcome migration in a test project, create a QStash schedule to POST to the exact endpoint `https://play-turf.in/api/welcome-email`, or the staging equivalent, every minute with retry enabled. Configure the destination signature and both signing keys. One signed invocation claims up to ten jobs. Retry scheduling lives in PostgreSQL. The worker uses a stable Resend idempotency key per account and stops automatic retries before Resend’s deduplication window ends. Existing verified users are not backfilled. The first confirmation of a just-created pending account can enqueue one welcome message. [QStash signatures](https://upstash.com/docs/qstash/howto/signature), [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys).

Set up a Resend webhook for `/api/resend-email-events` for sent, delivered, delayed, failed, bounced, complained and suppressed events supported by the account. The handler verifies the raw message signature and timestamp, filters to the configured Auth sender, deduplicates by event ID, and stores only provider IDs and event types. The admin Email Authentication tab displays UTC-day aggregates to verified, MFA-authenticated Super Admins. Test SMTP delivery event visibility in your Resend project. Establish retention for operational event rows in PostgreSQL before high volume; Redis counters expire automatically after 30 days.

Booking confirmations, cancellations, payment receipts, booking and open-game reminders, owner booking messages, and settlement emails are not wired into this welcome outbox. PlayTurf already has booking notifications and a slot availability worker. Adding producer hooks requires verifying the authoritative events, recipients and deduplication for each workflow.

## Security and release checks

The wrapper reserves rolling hourly quotas of 5 sends per normalized address and 20 sends per trusted Vercel IP, plus a 60-second cooldown. It enforces at most five verification attempts per challenge and sets a 15-minute address lock on the fifth attempt. A successful fifth attempt clears the lock. An additional IP verification budget limits challenge abuse. Redis failure stops requests before verification or email dispatch. Redis holds HMAC identifiers, random challenge IDs, counters, and leases rather than OTPs or sessions. Supabase errors are sanitized and address-specific send outcomes use a generic response.

**Hosted launch limit.** The public Supabase Auth endpoint still applies its own rates and CAPTCHA to direct traffic. Redis limits are scoped to this Vercel endpoint. Hosted Auth provides no email-OTP verification-attempt hook and a Vercel proxy does not disable the project’s public Auth URL. Keep the flags off if exact limits must cover all API entry points. Launch under that requirement needs a privately reachable Auth service behind an enforced ingress with equivalent protections on every allowed route, or an approved provider-side capability. Verify native rates with the provider before changing that deployment architecture. Proxy traffic can also share a provider IP budget; validate client-IP forwarding via Supabase’s documented trusted option on staging before scaling. [Supabase Auth hooks](https://supabase.com/docs/guides/auth/auth-hooks), [Supabase rate limits and trusted IP forwarding](https://supabase.com/docs/guides/auth/rate-limits).

Before an approved production rollout, use dedicated test accounts to check registration and repeat login, concurrent resend and verification, actual expiry and replay, Redis outage, invalid/reused CAPTCHA, SMTP rejection and bounces, mobile and desktop interaction, profile idempotency and role enforcement, password recovery and email change, protected routes and session persistence/logout. Verify that direct provider traffic cannot bypass any policy you intend to advertise as universal. Include a password-based admin with enrolled MFA, a turf owner and a regular customer. Test QStash duplicate delivery, Resend delivery retries and webhook receipt with controlled test addresses. These live provider checks were not run in this workspace.

## Capacity and cost

Treat 100,000 accounts, 10,000 daily active users, 1,000 venue owners and 5,000 daily bookings as design targets. Model the proportion that needs a fresh email challenge, resends, signup and recovery rates, and any future transactional booking mail separately. For example, 10,000 sign-in emails per day would be roughly 300,000 emails in a 30-day month even before booking mail. Persistent sessions reduce that demand. Check Supabase project send and request limits, Resend account throughput and suppression, worker backlog and database concurrency under staging load.

- Supabase Pro starts around US$25/month with 100,000 monthly active users included under the published plan. Compute and extra projects can change the total. [Supabase pricing](https://supabase.com/pricing)
- Resend lists a 3,000/month free tier limited to 100/day, and a US$20/month transactional option at 50,000 emails. Choose capacity based on total email volume. [Resend pricing](https://resend.com/pricing?product=transactional)
- Upstash publishes usage-based Redis command and QStash message pricing. A one-minute schedule is about 43,200 invocations over 30 days before retries. Account quota, storage, region placement and Redis command volume determine cost. [Redis pricing](https://upstash.com/pricing/redis), [QStash pricing](https://upstash.com/pricing/qstash)
- Turnstile has a free plan. Vercel costs depend on the deployment plan, compute, invocations and transfer. [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/), [Vercel pricing](https://vercel.com/pricing)


## Verification results

- Lint passed with two warnings in existing SEO files. Type checking and the Vercel production build passed. The build used static-only SEO output because this workspace could not reach Supabase. The generated SEO output was restored after the check.
- The targeted frontend and admin test run passed 21 tests. The server contract and signature test run passed 8 tests.
- A mocked Chrome exercise at 360 and 1440 CSS pixels covered registration form submission, masked address, the six-digit form, a rejected code, changing the address, the direct-reset guard, and horizontal fit.
- The full suite recorded 236 passes, 11 failures, and 6 skipped tests. Failing SEO browser suites reported missing venue routes, page timeouts, or parity setup failures. No auth test failed.
- The PostgreSQL migrations, true Redis concurrency, hosted CAPTCHA, SMTP delivery, QStash scheduling, and signed Resend delivery callbacks still need provider-backed staging verification.

## Files

Created

- `api/email-otp.mjs`, `api/welcome-email.mjs`, `api/resend-email-events.mjs`
- `server/email-otp-limits.mjs`, `server/email-webhooks.mjs`, `server/email-otp.test.mjs`
- `components/src/pages/EmailOtp.tsx`, `EmailSettings.tsx`, `ResetPassword.tsx`
- `components/src/components/AuthTurnstile.tsx`, `OtpInput.tsx`
- `components/src/lib/email-otp.ts`
- `components/src/admin/EmailAuthMetrics.tsx`
- `components/src/test/email-otp.test.tsx`
- `supabase/migrations/20261204000100_email_otp_profile.sql`, `20261204000200_email_notifications.sql`
- `supabase/templates/signup.html`, `login.html`, `recovery.html`, `email-change.html`, `welcome.html`, `security.html`
- `docs/playturf-email-auth.md`

Modified for email auth

- `.env.example`, `components/.env.example`, `vercel.json`, `components/vercel.json`, `supabase/config.toml`
- `api/agent-content.json`, `components/public/_headers`, `components/scripts/generate-agent-content.mjs`, `components/App.tsx`
- `components/src/admin/AdminLogin.tsx`, `components/src/admin/admin-mfa.ts`, `components/src/admin/pages/AdminSecurity.tsx`, `components/src/admin/pages/AdminSettings.tsx`
- `components/src/lib/api.ts`, `components/src/lib/api/auth.ts`, `components/src/lib/supabase.ts`
- `components/src/pages/AuthCallbackRoute.tsx`, `ClientLogin.tsx`, `ForgotPassword.tsx`, `Login.tsx`, `More.tsx`, `Signup.tsx`
