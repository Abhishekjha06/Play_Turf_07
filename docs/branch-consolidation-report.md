# Branch consolidation

## Comparison before the merge

| Ref | Tip | Decision |
|---|---|---|
| `origin/main` | `392e5455cf2c6248f669f97e964117da49a6d22c` | Base the merge here. Two commits unique to this line include browser push and slot-alert work, and a legacy Cloudflare Pages checkout fix. |
| `feat/seo-engine` / `origin/feat/seo-engine` | `65185c62cc199183fefd6c7763241b401dc9430a` | Merge its 27 commits. They include the SEO engine, unified auth, Vercel shell handling, Worker configuration and build fixes. |
| Local `main` | `1bd912d9fd7674f18642a4abc801e9b33dfdc656` | Common ancestor. Eligible for a fast-forward after validation. |
| `fix/admin-post-login` | `8e82e2a8b27cf2cc7ab700b07dacb88464e7fe4e` | The feature branch carries the equivalent positioning and admin bypass fix via `5a9b4994`. Verify its tests. |
| `backup-akshay` | `8ef9c31fc99f8295670fc7dc175239e23b1bcb38` | Preserve as a historical WIP snapshot. It contains older booking/auth work mixed with tracked dependency caches and an embedded JDK. |
| `backup-before-restore` | `6aa2b3a5052619f9519dcef56f2bd0d9b6452ed9` | Preserve the old merge snapshot, which includes the `backup-akshay` WIP. |
| `stash@{0}` | `a86ede2fee7d15f8efc11eedc79cde9006d327fd` | Preserve the stored work. The original checkout was clean. |

GitHub reports two remote branches and `main` as its default. The current trees have no registered submodule; the older Pages repair removed a stale gitlink. A trial merge reported one content conflict in `components/.env.example`.

A verified Git bundle was saved locally at `.wrangler/consolidation-backup/pre-consolidation.bundle`. It contains the original refs and stash. SHA-256 is `7D2FC8FEF55E1F2EA2ABDA6A10725DFBC8FF7AEC84075720F7821AFEBD42D003`. The bundle contains historical repository objects and should stay private. Recover into a separate clone with `git clone <path-to-bundle> <recovery-folder>`. Use `git bundle list-heads <path-to-bundle>` for the other saved refs.

## Merge and rollout

The merge keeps both Git histories. The environment example retains public Supabase and VAPID placeholders. The main-only push notification and slot-alert jobs remain in the tree. The notification type now matches the mapped field used by the UI. The SEO database workflow can run on `main` and the scheduled production SEO job requires both a schedule event and its existing opt-in. Neither job ran during local validation.

The public apex and the successful Vercel deployment reported for `65185c62cc199183fefd6c7763241b401dc9430a` served the same hashed entry asset. GitHub records the deployment as `8481110475`. The active Cloudflare Worker version requires dashboard access. Roll back using the respective [Cloudflare](cloudflare-deployment-guide.md#release-and-rollback) and [Vercel](vercel-deployment-guide.md) procedures. For source rollback, open a reviewed revert based on the release commit. A revert of the merge uses the first parent, the original `origin/main`, and would also undo other changes in the merge. Prefer a targeted revert when the failure is isolated. [GitHub deployment](https://api.github.com/repos/Abhishekjha06/Play_Turf_07/deployments/8481110475)

After hosted verification, the merged feature branch and the local review branch are candidates for deletion with approval. The admin fix branch is a candidate after confirming the equivalent fix on the deployed revision. The two historical WIP refs and the stash retain unique changes and should stay available. The older Android scaffold and historical booking changes in those snapshots were not released or runtime-certified.

For GitHub, protect `main` against force pushes and deletion, require reviewed pull requests and passing build and test checks, and scope production secrets to protected environments with approval for production jobs. Tie promotion to a SHA that passes both platform builds. Repository settings remain unverified.
