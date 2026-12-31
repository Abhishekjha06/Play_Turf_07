# Cloudflare Workers deployment

The Worker `play-turf-07` uses the root [`wrangler.jsonc`](../wrangler.jsonc), the `worker/index.mjs` entry point and the `ASSETS` binding backed by `components/dist`. The Worker handles SPA and SEO routing and same-origin email endpoints. No database binding is needed.

| Workers Builds setting | Validated repository configuration |
|---|---|
| Repository | `Abhishekjha06/Play_Turf_07` |
| Production branch | `main` |
| Root directory | Repository root (`/`). If the optional field is absent, confirm the build log uses the checkout root. Root settings are under Worker **Settings → Build**, with `root_directory` available in the Workers Builds API. |
| Build variables | `NODE_VERSION=24.22.0`, `SKIP_DEPENDENCY_INSTALL=1` |
| Build command | `npm ci --include=dev && npm ci --prefix components --include=dev && npm run build:cloudflare` |
| Validation-only deploy and preview command | `npm run cloudflare:check` |
| Production deploy command after review | `npm run deploy:cloudflare` |

Wrangler 4.173.1 is pinned in the root lockfile. The production script invokes the installed Wrangler with `deploy --config wrangler.jsonc`. The build validates the config before Vite starts. Preflight then checks the output, blocks dependency and source paths, rejects files over 25 MiB and reports the total asset bytes. The root configuration controls the output directory. [Workers Builds settings](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Workers Builds API](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/) · [Workers build image](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)

## Recover when `components/dist` is missing

If the log goes directly from the root dependency install to `npx wrangler deploy`, set the **Build command** and validation-only **Deploy command** from the table under **Settings → Build**, then retry. This also works on earlier commits that contain the build scripts. With automatic root dependency installation enabled, `npm run build` is sufficient for the Build command.

On revisions with the Wrangler build hook, the default `npx wrangler deploy` also runs the Cloudflare frontend build when Workers Builds has installed the root dependencies. The deploy and dry-run npm scripts in the table use the output from the separate Build command. [Cloudflare build commands](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Wrangler custom builds](https://developers.cloudflare.com/workers/wrangler/custom-builds/)

## Recover from an old build retry

Build `f2a4ecbe` on December 12 ran commit `392e5455`. Its old commands ran Vite 5 and `npx wrangler deploy`. Because that commit has no root Wrangler config, Wrangler selected `components/`, scanned 46,346 files, and failed on the 32 MiB SWC dependency. The current `main` has the root config and the pinned deployment commands in the table above. [GitHub checks for 392e5455](https://github.com/Abhishekjha06/Play_Turf_07/commit/392e5455cf2c6248f669f97e964117da49a6d22c/checks)

Save the dashboard settings with `npm run cloudflare:check` as the deploy command first. Open build `04226426`, verify its source is `869a7187`, and retry that build. A retry keeps its original source commit and applies the current build settings. A successful validation log reports the `components/dist` directory, the `ASSETS` binding, and `--dry-run: exiting now.` [Build for 869a7187](https://dash.cloudflare.com/8bd9d50cb9c1d13415b7ecbe3f0ec970/workers/services/view/play-turf-07/production/builds/04226426-7a03-4c23-ad81-c81b21cdb71e) · [Cloudflare retry behavior](https://developers.cloudflare.com/api/builds/methods/retry/)

When retrying `869a7187`, use the temporary build command below. Cloudflare's default npm 10.9.2 rejects that revision's frontend lockfile because it needs a nested `source-map@0.6.1` entry. The lockfile correction adds the missing entry, so revisions containing it can use the standard build command above. [Cloudflare build image npm version](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)

```sh
npm ci && npx --yes npm@11.19.1 ci --prefix components && npm run build:cloudflare
```

## Recover from a root-only dependency install

Build `f854a478` ran `npm run build` after Workers Builds installed the root dependencies. The frontend package was missing Vite, so its prebuild stopped with `ERR_MODULE_NOT_FOUND`. When Workers Builds sets `WORKERS_CI=1`, the root build entry point now installs the frontend lockfile with development dependencies and invokes `build:cloudflare`. With automatic root dependency installation enabled, this also supports the dashboard's plain `npm run build` command. [Workers Builds default variables](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#default-variables)

To retry commit `427418dd`, use the explicit Build command in the table and save `npm run cloudflare:check` as the Deploy command before retrying. [Build for 427418dd](https://dash.cloudflare.com/8bd9d50cb9c1d13415b7ecbe3f0ec970/workers/services/view/play-turf-07/production/builds/f854a478-2b6c-4742-832b-ed2b8bac84bb)

## Environment

- Build-time public values include `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable or legacy anon only), `VITE_SITE_ORIGIN=https://play-turf.in`, and `VITE_VAPID_PUBLIC_KEY` when browser push is enabled. Set `VITE_EMAIL_OTP_ENABLED` and `VITE_TURNSTILE_SITE_KEY` according to the intended auth settings. Leave `VITE_EMAIL_OTP_API_ORIGIN` unset for the same-origin Worker API.
- Runtime variables for applicable handlers include `APP_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `EMAIL_OTP_ENABLED`, `EMAIL_OTP_ALLOWED_ORIGINS`, `UPSTASH_REDIS_REST_URL` and `AUTH_FROM_EMAIL`. The configured `keep_vars` retains dashboard-managed runtime variables.
- Runtime secrets for enabled integrations include `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_OTP_SECRET`, `UPSTASH_REDIS_REST_TOKEN`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY`. Use the Worker secret store. Turnstile verification is configured in Supabase Auth, and the separate push job uses a private VAPID key in Supabase Edge Function secrets.
- Required binding is `ASSETS`. The Worker source declares no KV, D1, R2 or queue binding. Supabase job scheduling is separate from this deployment.

## Release and rollback

For a local check, run the two `npm ci` commands, `npm run build:cloudflare` and `npm run cloudflare:check` from the root. In Workers Builds, verify the branch and commit in the build details, confirm `components/dist` in the asset scan, and confirm the dry-run completes without auto-configuration. Confirm staging routes, auth and push before approving a live release. Use the same SHA selected for Vercel. A production-branch push can trigger the configured Worker deployment. This procedure does not require a DNS change.

Record the currently active Worker version before release. If verification fails after release, restore the last verified version in **Deployments**, and revert the offending Git change through review. Confirm the restored health and route behavior. Do not restore the old auto-detected `components/` asset root. [Workers rollbacks](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)
