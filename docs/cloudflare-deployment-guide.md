# Cloudflare Workers deployment

The Worker `play-turf-07` uses the root [`wrangler.jsonc`](../wrangler.jsonc), the `worker/index.mjs` entry point and the `ASSETS` binding backed by `components/dist`. The Worker handles SPA and SEO routing and same-origin email endpoints. No database binding is needed.

| Workers Builds setting | Validated repository configuration |
|---|---|
| Repository | `Abhishekjha06/Play_Turf_07` |
| Production branch | `main` once the verified merge is published |
| Root directory | Repository root (`/`). If the optional field is absent, confirm the build log uses the checkout root. Root settings are under Worker **Settings → Build**, with `root_directory` available in the Workers Builds API. |
| Build variables | `NODE_VERSION=24.22.0`, `SKIP_DEPENDENCY_INSTALL=1` |
| Build command | `npm ci && npm ci --prefix components && npm run build:cloudflare` |
| Validation-only deploy and preview command | `npm run cloudflare:check` |
| Production deploy command after review | `npm run deploy:cloudflare` |

Wrangler 4.173.1 is pinned in the root lockfile. The production script invokes the installed Wrangler with `deploy --config wrangler.jsonc`. The build validates the config before Vite starts. Preflight then checks the output, blocks dependency and source paths, rejects files over 25 MiB and reports the total asset bytes. The root configuration controls the output directory. [Workers Builds settings](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Workers Builds API](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/) · [Workers build image](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)

## Environment

- Build-time public values include `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable or legacy anon only), `VITE_SITE_ORIGIN=https://play-turf.in`, and `VITE_VAPID_PUBLIC_KEY` when browser push is enabled. Set `VITE_EMAIL_OTP_ENABLED` and `VITE_TURNSTILE_SITE_KEY` according to the intended auth settings. Leave `VITE_EMAIL_OTP_API_ORIGIN` unset for the same-origin Worker API.
- Runtime variables for applicable handlers include `APP_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `EMAIL_OTP_ENABLED`, `EMAIL_OTP_ALLOWED_ORIGINS`, `UPSTASH_REDIS_REST_URL` and `AUTH_FROM_EMAIL`. The configured `keep_vars` retains dashboard-managed runtime variables.
- Runtime secrets for enabled integrations include `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_OTP_SECRET`, `UPSTASH_REDIS_REST_TOKEN`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`. Use the Worker secret store. Turnstile verification is configured in Supabase Auth, and the separate push job uses a private VAPID key in Supabase Edge Function secrets.
- Required binding is `ASSETS`. The Worker source declares no KV, D1, R2 or queue binding. Supabase job scheduling is separate from this deployment.

## Release and rollback

For a local check, run the two `npm ci` commands, `npm run build:cloudflare` and `npm run cloudflare:check` from the root. In Workers Builds, verify the branch and commit in the build details, confirm `components/dist` in the asset scan, and confirm the dry-run completes without auto-configuration. Confirm staging routes, auth and push before approving a live release. Use the same SHA selected for Vercel. A production-branch push can trigger the configured Worker deployment. This procedure does not require a DNS change.

Record the currently active Worker version before release. If verification fails after release, restore the last verified version in **Deployments**, and revert the offending Git change through review. Confirm the restored health and route behavior. Do not restore the old auto-detected `components/` asset root. [Workers rollbacks](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)
