# Build and performance audit

The consolidated Cloudflare output was built with Node 24.22.0, npm 11.19.1 and the 27 public venues available at build time. Baselines come from the [Cloudflare deployment fix report](cloudflare-deployment-fix-report.md), which recorded the failed CI scan and two local builds before consolidation.

| Measurement | Original local baseline | Feature branch after optimization | Consolidated build |
|---|---:|---:|---:|
| Files on disk | 165 | 165 | 165 |
| Static output on disk | 33,907,094 B | 11,414,242 B | 11,165,504 B |
| Upload candidates | 163 | 163 | 163 |
| Largest candidate | 2,191,942 B | 639,797 B | 639,797 B |
| Entry JavaScript | 144,273 B | 144,412 B | 144.10 kB |
| Largest JavaScript chunk | 379,036 B | 379,036 B | 379.04 kB |
| Workbox build precache | 110 entries, 2,266.43 KiB | 35 entries, 1,604.41 KiB | 35 entries, 1,359.49 KiB |

Wrangler scanned 168 entries under `components/dist`, down from approximately 46,346 in the failed upload. Preflight counted 11,162,925 bytes of candidate assets. Wrangler reported a 267.25 KiB Worker bundle and 34.84 KiB gzip. These measurements come from dry-run and local filesystem output.

The merged code retains the smaller WebP logo and crests, route-level imports and the limited Workbox precache. The invoice preview and renderer, jsPDF and html2canvas use dynamic imports. Largest emitted JavaScript files are therefore a poor proxy for home-page transfer. The audit did not change the query cache policy, database queries, fonts or CSS. Production Core Web Vitals, cache hit rates and database latency require hosted measurements and remain unverified.

On a fresh Chrome context with the service worker blocked, the home page loaded 35 same-origin requests including the document, transferred 447,490 B, and transferred 361,967 B of JavaScript with no PDF requests. The preceding feature-branch report recorded 501,617 B same-origin and 411,649 B JavaScript in a separate local Chrome run. Exact transfer comparisons depend on cache, response compression and measurement timing. A separate mobile context with the service worker active found 33 installed precache responses and successfully served the offline fallback.
