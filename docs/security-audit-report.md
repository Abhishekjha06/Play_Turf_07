# Consolidation security checks

The staged tree scan found no common private-key markers, Supabase secret-key prefixes, service-role JWTs, GitHub tokens or live payment-key prefixes. A marker scan cannot establish that history or runtime stores contain no secrets. Only validated public Supabase configuration was copied into an ignored test environment for public venue reads.

The merge untracks the local backend environment file and SQLite database, compiled audit-tool output and Python bytecode. These artifacts remain in the original checkout or local recovery bundle. Historical Git objects are untouched. Existing `.gitignore` rules cover them. The merged frontend `.env.example` uses placeholders for Supabase and push settings.

The alert and push job handlers retained from `main` use a named secret authentication wrapper. Their `verify_jwt = false` settings accompany that wrapper, which uses a provider secret rather than an end-user session. Their hosted secret, function deployments, scheduler and queue RPCs require staging verification. Pending migrations are preserved in filename order. No remote database migration or write was run.

The existing automated suite exercises login, admin session and role guards, email OTP restrictions, webhook verification and SEO policy checks. Storage authorization, cross-owner access, booking concurrency, payment idempotency, push delivery and hosted RLS require isolated staging credentials and data. No secret value is included in these reports.

| Dependency tree | Full npm audit | Production-only npm audit |
|---|---:|---:|
| Root tools | 0 | 0 |
| Frontend | 0 | 0 |
| Audit tool | 0 | 0 |

All three lockfiles installed with `npm ci`. The npm install-script warnings did not prevent installation or compilation. The release build uses supported local tool versions and lockfiles. The two active hosting configurations read the same application source.
