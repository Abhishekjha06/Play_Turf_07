# PlayTurf frontend

Run `npm run dev` from the repository root. Keep the dev server running for `npm test` because the SEO browser checks use it. Run `npm run typecheck` and `npm run build` to check types and the production build.

| Path | What belongs here |
| --- | --- |
| `main.tsx`, `index.html`, `index.css` | Browser entry point, HTML shell, and global styles |
| `src/app/` | App providers, route definitions, and query configuration |
| `src/pages/` | Customer and public pages, including search landing pages under `seo/` |
| `src/admin/`, `src/client/` | Admin and venue owner layouts and pages |
| `src/home/`, `src/turf/`, `src/booking/`, `src/open-games/`, `src/cricket/`, `src/offers/` | Components and code used by each feature |
| `src/components/`, `src/layout/`, `src/ui/` | Shared app components, navigation, and UI primitives |
| `src/hooks/`, `src/lib/`, `src/services/`, `src/config/` | Shared behavior, service integrations, and configuration |
| `src/test/` | Frontend tests |
| `public/` | Files served under fixed URLs, including icons, the sitemap, and offline resources |
| `scripts/`, `docs/` | Build and maintenance scripts, and frontend documentation |

Put new feature images next to the feature and import them from code so Vite hashes their URLs. The cricket team logos live under `src/cricket/assets/team-logos/`. Shared images referenced through `@/assets/` live in the repository-level `assets/` directory.
