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

## Hosted GitHub audit

On release commit `869a7187`, the GitHub audit failed during dependency installation and its SARIF upload reported insufficient permissions. The follow-up workflow uses the same Node 24.22.0 toolchain as the local build, scopes the SARIF permission to the audit job, and uploads only a generated report on events with write access. Generated reports are ignored. The audit install step’s hosted error still requires the job log. [GitHub audit check](https://github.com/Abhishekjha06/Play_Turf_07/actions/runs/48974589436/job/150632921427) · [GitHub SARIF permissions](https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/integrate-with-existing-tools/upload-sarif-file)

Both dependency installs and the audit-tool compilation passed locally on Node 24.22.0. The scan generated fresh SARIF and reported 13 heuristic findings and 34 import warnings. It exited with two critical secret matches. Review identified the literals as the relative module path for the notification provider and an embedded AVIF image used for browser detection. The remaining heuristic findings require review. The scan’s findings are distinct from the npm advisory counts above.
