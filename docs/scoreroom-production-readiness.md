# PlayTurf ScoreRoom production readiness

**Deployment gate:** Apply the migrations to an isolated Supabase staging project, pass the real-connection and load checks, and record deployment approval before applying them to production.

## Security and migration review

- A host can block a registered account from one room and unblock it later. A lobby block frees the slot. A block after match start retains the cricket lineup and delivery history and returns scoring control to the host if necessary. An unblocked lobby player joins again by invite. Guests use the existing guest controls.
- The join RPC checks the block while holding the room lock. Restrictive RLS denies blocked accounts reads of the room, roster, deliveries and snapshots, including public rooms. Only the host can read the room's block list or run the block and unblock RPCs.
- The migration revokes explicit anonymous grants from older ScoreRoom RPCs and scopes restrictive Realtime policies to ScoreRoom topics. The down migration retains anonymous RPC revocation.
- The room lock serializes joins, switching, capacity checks and score writes. Scoring remains tied to the current scorer. A unique room and client-request key protects retries, and the match version rejects conflicting writes.
- The room and membership lookups use the room primary key, unique invite code and unique registered membership indexes. The new composite roster index covers room and side capacity reads. Room blocks use a composite primary key and a user index for account deletion. Check staging query plans and index usage before removing any existing index.
- Supabase caches Realtime channel authorization. A block advances the private Presence topic and sends a payload-free invalidation to the previous topic. Authorized clients switch topics, and idle clients recheck their room access. Presence is advisory. Match state and permissions come from PostgreSQL. Supabase also limits RLS protection for Postgres Changes DELETE payloads. ScoreRoom retains default replica identity and refreshes rosters from authoritative updates. [Realtime authorization](https://supabase.com/docs/guides/realtime/authorization), [Postgres Changes limits](https://supabase.com/docs/guides/realtime/postgres-changes)

## Staging verification

1. Apply the ScoreRoom base, Phase 2 multiplayer and Phase 3 room-block migrations in timestamp order. Apply only migrations missing from the staging ledger. Serve the matching frontend against staging.
2. Run [the real-connection browser suite](../components/scripts/scoreroom-live-smoke.mjs). Configure the staging URL, public key, service key and app origin through the environment variables named in the script. Keep the service key in the harness process.
3. Use distinct accounts on two physical devices. Start a private match on one device and watch on the other. Record a delivery, confirm it on both, take the watcher offline, score again, then reconnect and refresh the watcher. Confirm membership, lineup, score and status. Leave the room and verify that the participant disappears from the previous Presence session. Record each device, browser, network and test time.
4. Run [the staging load suite](../components/scripts/scoreroom-staging-load.mjs). It ramps 10, 50 and 100 rooms with two independent SDK clients per room, two Realtime channels per client, and three scoring waves. It reports client WebSocket counts, received Postgres Changes, Presence syncs, and p50/p95/p99 write and synchronization times. Stop on subscription errors or missing confirmations.
5. Capture [database metrics](../supabase/tests/scoreroom-staging-metrics.sql) before and after each stage. Match the timestamps to staging CPU, connection, replication lag and event reports. The harness measures its own traffic, while dashboard reports show project-wide traffic. [Supabase Realtime reports](https://supabase.com/docs/guides/realtime/reports)

The local checks run with `npm --prefix components run test:local` and `node supabase/tests/scoreroom.mjs`. The latter requires PGlite and accepts an existing install via `SCOREROOM_PGLITE`. Set `SCOREROOM_LOCAL_LOAD=true` to include the single-connection SQL benchmark.

## Production rollout and rollback

1. Verify staging sign-off and deployment approval. Back up the production database and export the ScoreRoom migration ledger. Check production Realtime quotas against staging measurements.
2. Apply missing migrations in order and deploy the matching frontend in the same rollout. Reload existing clients so they use the new Presence routing. Verify creation, invite entry, block and unblock, private access, a score write and subscription cleanup. Monitor database and Realtime errors and connection counts.
3. For a frontend rollback, retain the database access controls. The Phase 2 frontend can read authorized snapshots and Postgres score updates. Rooms whose Presence topics have rotated require the Phase 3 frontend for Presence.
4. Before a database rollback, export room blocks, pause ScoreRoom traffic and approve the return to Phase 2 access behavior. Apply [the Phase 3 down migration](../supabase/rollbacks/20270101000200_scoreroom_room_blocks.sql) and pair it with the Phase 2 frontend. Verify join, score and Presence behavior before reopening. Reapplying Phase 3 creates an empty block table. Restore the approved block list before reopening previously blocked rooms.

The down migration reports a notice and makes no changes when the Phase 3 block table and Presence epoch column are absent. It tolerates a missing Phase 3 policy and can be rerun after a successful rollback. If an earlier SQL Editor run left the transaction aborted, run `ROLLBACK;` on that session before retrying.
