# PlayTurf SQL scripts

These scripts are organized by the area they cover. The [timestamped migrations](../migrations/) stay in the Supabase CLI migration directory.

| Folder | Contents |
| --- | --- |
| [schema](schema/) | Schema snapshots and the webapp schema patch |
| [access](access/) | Admin and client access, roles, MFA, and security policies |
| [bookings](bookings/) | Bookings, open games, payment handling, and RPC fixes |
| [features](features/) | Avatars, banners, and turf recommendations |
| [realtime](realtime/) | Broadcast diagnostics and historical trigger repairs |
| [seo](seo/) | SEO changes and their matching `_down.sql` rollback files |
| [verification](verification/) | SQL checks for row-level security and SEO |

Use the order and prerequisites documented for the change you are applying. The [deployment guide](../../README.md#steps-for-deployment), [production readiness runbook](../../docs/production-readiness.md), and [SEO runbook](../../docs/seo-engine/runbook.md) link to the relevant scripts.
