# Vercel deployment

The production apex is `https://play-turf.in`. Configure the existing PlayTurf project to build the same reviewed `main` revision as Workers. Use the repository-root [`vercel.json`](../vercel.json) so Vercel includes `api/serve.js` and the email functions. The separate `components/vercel.json` supports a legacy frontend-only setup and is retained pending project inventory.

| Vercel setting | Validated repository configuration |
|---|---|
| Production branch | `main` |
| Root Directory | Repository root |
| Framework preset | Vite |
| Node.js | 24.x, validated locally with 24.22.0 |
| Install command | `npm ci --prefix components` |
| Build command | `npm --prefix components run build:vercel` |
| Output directory | `components/dist` |
| Production domain | `play-turf.in` |

The Vercel postbuild embeds the SPA shell in `api/spa-index.html` and removes the static HTML index, sitemap index and all child sitemaps from `components/dist`. The function serves the sitemap tree and crawler responses. The separate Cloudflare build retains these assets. Trailing slashes are enabled for page URLs. Validate `/auth/callback/`, sign-in entry points and true `404` behavior on the built revision before promotion.

Set `VITE_SITE_ORIGIN=https://play-turf.in` in Production and use public `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and the public `VITE_VAPID_PUBLIC_KEY` if push is enabled. Use explicitly scoped preview and staging settings and Supabase OAuth redirect allowlists. Hosted secret names and runtime integration variables are listed in the [Cloudflare guide](cloudflare-deployment-guide.md) and root `.env.example`. Runtime defaults and values should be checked in the existing Vercel project. Preview routes use `noindex` and should never promote a preview hostname to the canonical origin.

For live sitemap generation, confirm that the published SEO views are available to the anonymous Supabase role. The [SEO migration runbook](seo-engine/runbook.md) documents how to stage the foundation migration and populate SEO slugs and metadata. Once the published views return the expected data, set `SEO_ENGINE_ENABLED=1` and `SEO_SITEMAP_ENABLED=1` in the Vercel Production build environment. Set `SEO_LANDING_PAGES_ENABLED=1` if approved database-backed landings are enabled on the site. The serving function needs the public Supabase URL and anon or publishable key at runtime. A successful sitemap refresh is cached for five minutes. During a source outage, the index and its available children serve core pages with a 30-second shared cache. Requests for temporarily unavailable children return `503` with `Retry-After: 60`.

After deployment, run `npm run seo:audit` with `SEO_AUDIT_BASE_URL=https://play-turf.in`. Confirm the index and every child return XML directly to both ordinary and Googlebot user agents. Check that `/sitemaps/turfs.xml` comes from the function and that its listings match the published source. In Search Console, resubmit `https://play-turf.in/sitemap.xml` in the apex property, then verify the read date, fetch status and discovered count.

Vercel normally deploys pushes or merges to its configured Production branch automatically. Check **Settings → Environments → Production → Branch Tracking** and the auto-assignment setting before publishing `main`. If manual promotion is required, disable automatic assignment through the approved dashboard workflow, validate the resulting deployment URL, then promote the verified SHA. The public apex entry bundle matched the successful Vercel production deployment for `65185c62cc199183fefd6c7763241b401dc9430a`. Deployment auto-assignment settings require dashboard access. [GitHub deployment status](https://api.github.com/repos/Abhishekjha06/Play_Turf_07/deployments/8481110475/statuses) · [Vercel Git integration](https://vercel.com/docs/git) · [Vercel staged production](https://vercel.com/docs/deployments/environments)

Record the last known-good Vercel deployment ID. Use **Instant Rollback** if a released version fails verification, then revert through Git review and confirm the restored domain and auth callback. [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback)
