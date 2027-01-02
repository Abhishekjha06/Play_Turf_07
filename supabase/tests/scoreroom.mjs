// Run against an isolated PostgreSQL database using PGlite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const modulePath = process.env.SCOREROOM_PGLITE;
const { PGlite } = await import(
  modulePath ? pathToFileURL(resolve(modulePath)).href : '@electric-sql/pglite'
);
const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb, raw_app_meta_data jsonb);
  create table public.profiles (id uuid primary key, full_name text, avatar_id text);
  create function auth.uid() returns uuid language sql stable as
    $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated;
  create publication supabase_realtime;
  create schema realtime;
  create table realtime.messages (
    topic text, extension text, payload jsonb, event text, private boolean
  );
  alter table realtime.messages enable row level security;
  grant usage on schema realtime to authenticated;
  grant select, insert on realtime.messages to authenticated;
  create function realtime.topic() returns text language sql stable as
    $$select nullif(current_setting('realtime.topic',true),'')$$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean)
    returns void language sql as
    $$insert into realtime.messages values(topic, 'broadcast', payload, event, private)$$;
`);
async function applyMigration(file) {
  await db
    .exec(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'))
    .catch(async (error) => {
      await db.close();
      throw new Error(file + ': ' + error.message + ' at SQL position ' + error.position);
    });
}
const phase3Rollback = '../rollbacks/20270101000200_scoreroom_room_blocks.sql';
const presencePolicies = async () => (await db.query(`
  select policyname from pg_policies
  where schemaname='realtime' and tablename='messages' and policyname like 'ScoreRoom%'
  order by policyname
`)).rows.map(({ policyname }) => policyname);
await applyMigration('20261230000100_scoreroom.sql');
const host = randomUUID();
const spectator = randomUUID();
const player = randomUUID();
const teammate = randomUUID();
await db.query('insert into auth.users (id) values ($1),($2),($3),($4)', [
  host,
  spectator,
  player,
  teammate,
]);
await db.query(`update auth.users set raw_user_meta_data='{"name":"Verified Host","picture":"https://lh3.googleusercontent.com/example"}',
  raw_app_meta_data='{"provider":"google"}' where id=$1`, [host]);
await db.exec('set role authenticated');
const actAs = (id) =>
  db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
const call = async (name, args) => {
  const parameters = args.map((_, i) => '$' + (i + 1)).join(',');
  return (
    await db.query(
      'select to_jsonb(public.score_room_' +
        name +
        '(' +
        parameters +
        ')) as value',
      args,
    )
  ).rows[0].value;
};
const invitePreview = async (code) =>
  (await db.query('select * from public.score_room_invite_preview($1)', [code])).rows;
const passport = async (operation, args = []) => (await db.query(
  'select public.score_passport_' + operation + '(' + args.map((_, i) => '$' + (i + 1)).join(',') + ') as value', args,
)).rows[0].value;

try {
  await actAs(host);
  const legacyRoom = await call('create', ['Existing room', 'Boundary Breakers', 'Cricket Commanders', 3, 2, false, 'Host']);
  const legacyGuest = await call('add_guest', [legacyRoom, 'Existing guest', 2]);
  await db.exec('reset role');
  await applyMigration(phase3Rollback);
  assert.deepEqual(await presencePolicies(), []);
  await applyMigration('20270101000100_scoreroom_multiplayer.sql');
  const phase2Policies = await presencePolicies();
  assert.equal(phase2Policies.length, 2);
  await applyMigration(phase3Rollback);
  assert.deepEqual(await presencePolicies(), phase2Policies);
  await applyMigration('20270102000300_player_passport.sql');
  await db.exec('set role authenticated');
  const legacyHost = (await call('snapshot', [legacyRoom])).players.find((member) => member.user_id === host);
  assert.equal((await passport('room', [legacyRoom, true]))[legacyHost.id].visible, true);
  assert.equal((await passport('detail', [legacyHost.id, legacyRoom])).name, 'Verified Host');
  await actAs(player);
  assert.deepEqual(await passport('room', [legacyRoom, true]), {});
  assert.equal(await passport('detail', [legacyHost.id, legacyRoom]), null);
  await db.exec('reset role');
  await db.exec('begin; create table public.score_room_blocks (room_id uuid, user_id uuid)');
  await db.query('insert into public.score_room_blocks values ($1, $2)', [legacyRoom, host]);
  await db.exec('set local role authenticated');
  await actAs(host);
  assert.deepEqual(await passport('room', [legacyRoom, true]), {});
  assert.equal(await passport('detail', [legacyHost.id, legacyRoom]), null);
  await db.exec('rollback');
  await actAs(host);
  await db.exec(`
    grant execute on function public.score_room_join(text,text,integer) to anon;
    create policy "Project-wide Realtime fixture" on realtime.messages for all to authenticated
      using (true) with check (true);
  `);
  await applyMigration('20270101000200_scoreroom_room_blocks.sql');
  await applyMigration('20270102000100_scoreroom_toss_result.sql');
  await applyMigration('20270102000200_scoreroom_invite_preview.sql');
  await db.exec('set role authenticated');
  const upgraded = await call('snapshot', [legacyRoom]);
  assert.deepEqual([upgraded.room.team_a, upgraded.room.team_b], ['Boundary Breakers', 'Cricket Commanders']);
  assert.equal(upgraded.room.toss_result, null);
  assert.ok(upgraded.players.every((row) => row.is_captain === false));
  assert.equal(upgraded.players.find((row) => row.id === legacyGuest).ready, true);
  await db.exec('set role anon');
  assert.deepEqual(await invitePreview(upgraded.room.code), []);
  assert.deepEqual(await invitePreview('ABC123'), []);
  await assert.rejects(db.query('select * from public.score_rooms'), /permission denied/);
  await assert.rejects(call('join', ['ABC123', 'Anonymous', 0]), /permission denied/);
  await assert.rejects(call('switch_team', [legacyRoom, 2]), /permission denied/);
  await assert.rejects(call('manage_player', [legacyRoom, legacyGuest, 'remove']), /permission denied/);
  await assert.rejects(call('save_toss', [legacyRoom, 'HEADS']), /permission denied/);
  await db.exec('set role authenticated');

  await actAs(host);
  const lobby = await call('create', ['Roster test', 'Titans', 'Owls', 2, 2, false, 'Host']);
  const roster = async () => (await call('snapshot', [lobby])).players;
  const lobbyCode = (await call('snapshot', [lobby])).room.code;
  const hostPlayer = (await roster())[0];
  const topic = 'scoreroom:' + lobby;
  await db.query("select set_config('realtime.topic',$1,false)", [topic]);
  await db.query("insert into realtime.messages (topic, extension) values ($1, 'presence')", [topic]);
  await assert.rejects(
    db.query("insert into realtime.messages (topic, extension) values ($1, 'broadcast')", [topic]), /row-level security/,
  );
  const guestKey = randomUUID();
  const firstGuest = await call('add_guest', [lobby, 'Guest One', 1, guestKey]);
  assert.equal(await call('add_guest', [lobby, ' Guest ONE ', 1]), firstGuest);
  assert.equal(await call('add_guest', [lobby, 'Guest One', 1, randomUUID()]), firstGuest);
  await assert.rejects(call('add_guest', [lobby, 'Overflow', 1, randomUUID()]), /Team is full/);
  const otherGuest = await call('add_guest', [lobby, 'Guest Two', 2, randomUUID()]);

  await actAs(player);
  await assert.rejects(
    db.query("insert into realtime.messages (topic, extension) values ($1, 'presence')", [topic]), /row-level security/,
  );
  assert.equal((await db.query('select * from realtime.messages')).rows.length, 0);
  await assert.rejects(call('switch_team', [lobby, 2]), /membership/);
  await call('join', [lobbyCode, 'Player', 0]);
  assert.equal(await call('join', [lobbyCode, 'Player', 2]), lobby);
  assert.equal((await roster()).find((row) => row.user_id === player).team, 0);
  await assert.rejects(call('switch_team', [lobby, 1]), /Team is full/);
  await call('switch_team', [lobby, 2]);
  await call('ready', [lobby, true]);
  const playerId = (await roster()).find((row) => row.user_id === player).id;
  assert.equal((await db.query('select * from realtime.messages')).rows.length, 1);
  await assert.rejects(call('manage_player', [lobby, firstGuest, 'remove']), /Host access/);
  await assert.rejects(call('manage_player', [lobby, playerId, 'captain', null, true]), /Host access/);
  await assert.rejects(db.query('update public.score_room_players set is_captain = true where id = $1', [playerId]), /permission denied/);
  await assert.rejects(call('record', [lobby, randomUUID(), 0, 'run', 1, 1]), /Scorer access/);

  await actAs(host);
  await assert.rejects(call('manage_player', [lobby, otherGuest, 'captain', null, true]), /registered/);
  await assert.rejects(call('manage_player', [lobby, hostPlayer.id, 'remove']), /cannot be removed/);
  await call('manage_player', [lobby, playerId, 'captain', null, true]);
  await actAs(player);
  await call('manage_player', [lobby, otherGuest, 'guest_ready', null, false]);
  assert.equal((await roster()).find((row) => row.id === otherGuest).ready, false);
  await assert.rejects(call('manage_player', [lobby, firstGuest, 'guest_ready', null, false]), /own team/);
  await assert.rejects(call('manage_player', [lobby, otherGuest, 'guest_name', null, null, 'New name']), /Host access/);
  await assert.rejects(call('manage_player', [lobby, otherGuest, 'guest_ready', null, null]), /team guest/);

  await actAs(host);
  await call('manage_player', [lobby, firstGuest, 'remove']);
  assert.equal(await call('add_guest', [lobby, 'Guest One', 1, guestKey]), firstGuest);
  assert.equal((await roster()).some((row) => row.id === firstGuest), false);
  await actAs(player);
  await call('switch_team', [lobby, 1]);
  const switched = (await roster()).find((row) => row.id === playerId);
  assert.deepEqual([switched.team, switched.ready, switched.is_captain], [1, false, false]);
  await actAs(teammate);
  await call('join', [lobbyCode, 'Teammate', 2]);
  const teammateId = (await roster()).find((row) => row.user_id === teammate).id;
  await actAs(host);
  await call('manage_player', [lobby, teammateId, 'captain', null, true]);
  await call('manage_player', [lobby, playerId, 'captain', null, true]);
  await call('manage_player', [lobby, hostPlayer.id, 'captain', null, true]);
  assert.equal((await roster()).find((row) => row.id === playerId).is_captain, false);
  await assert.rejects(call('manage_player', [lobby, playerId, 'move', 2]), /Team is full/);
  await call('manage_player', [lobby, otherGuest, 'guest_name', null, null, 'Renamed guest']);
  assert.equal((await roster()).find((row) => row.id === otherGuest).display_name, 'Renamed guest');
  await call('manage', [lobby, 'transfer', teammate]);
  await call('manage_player', [lobby, teammateId, 'remove']);
  assert.equal((await call('snapshot', [lobby])).room.scorer_id, host);
  assert.ok((await db.query("select 1 from realtime.messages where event = 'roster_changed'")).rows.length);
  await actAs(teammate);
  assert.equal(await call('snapshot', [lobby]), null);
  await assert.rejects(call('manage_player', [lobby, otherGuest, 'guest_ready', null, true]), /Host access/);
  await assert.rejects(db.query("insert into realtime.messages (topic, extension) values ($1, 'presence')", [topic]), /row-level security/);
  await actAs(host);
  await call('manage_player', [lobby, otherGuest, 'move', 2]);
  const replacement = await call('add_guest', [lobby, 'Replacement', 2, randomUUID()]);
  await call('start', [lobby, hostPlayer.id, playerId, replacement]);
  await assert.rejects(call('save_toss', [lobby, 'HEADS']), /recorded in the lobby/);
  await assert.rejects(call('manage_player', [lobby, otherGuest, 'remove']), /requires a lobby/);
  await assert.rejects(call('add_guest', [lobby, 'Late', 1, randomUUID()]), /Host lobby/);
  await actAs(player);
  await assert.rejects(call('switch_team', [lobby, 2]), /Lobby membership/);
  await assert.rejects(call('undo', [lobby, 1]), /Scorer access/);

  await actAs(host);
  const id = await call('create', [
    'Friday Cricket',
    'Titans',
    'Owls',
    3,
    2,
    false,
    'Host',
  ]);
  const snapshot = () => call('snapshot', [id]);
  const first = await snapshot();
  const code = first.room.code;
  assert.match(code, /^[A-Z0-9]{6}$/);
  await assert.rejects(
    call('start', [
      id,
      first.players[0].id,
      first.players[0].id,
      first.players[0].id,
    ]),
    /two players/,
  );
  const guestA = await call('add_guest', [id, 'Batter A', 1]);
  const guestB = await call('add_guest', [id, 'Bowler B', 2]);
  await actAs(spectator);
  assert.equal(await snapshot(), null);
  await assert.rejects(call('join', ['000000', 'Watcher', 0]), /not found/);
  await actAs(player);
  assert.equal(await call('join', [code.toLowerCase(), 'Player B', 2]), id);
  assert.equal(await call('join', [code, 'Player B', 2]), id);
  await call('ready', [id, true]);
  const playerB = (await snapshot()).players.find((p) => p.user_id === player);
  assert.equal(playerB.ready, true);
  await assert.rejects(call('add_guest', [id, 'Illegal', 2]), /Host/);
  await assert.rejects(call('save_toss', [id, 'HEADS']), /Host access/);

  await actAs(host);
  await assert.rejects(call('save_toss', [id, 'edge']), /Expected heads or tails/);
  await assert.rejects(call('save_toss', [id, null]), /Expected heads or tails/);
  const lobbyVersion = (await snapshot()).room.version;
  assert.equal(await call('save_toss', [id, 'TAILS']), 'TAILS');
  assert.equal(await call('save_toss', [id, 'HEADS']), 'TAILS');
  assert.equal((await snapshot()).room.version, lobbyVersion + 1);
  await actAs(player);
  assert.equal((await snapshot()).room.toss_result, 'TAILS');
  await actAs(host);
  const striker = first.players[0].id;
  assert.equal((await passport('detail')).stats, null);
  await call('start', [id, striker, guestA, guestB]);
  const record = async (
    kind,
    bat,
    completed,
    details = [null, null, null],
    client = randomUUID(),
    version = undefined,
  ) => {
    const room = (await snapshot()).room;
    return call('record', [
      id,
      client,
      version ?? room.version,
      kind,
      bat,
      completed,
      ...details,
    ]);
  };
  await actAs(spectator);
  await assert.rejects(call('join', [code, 'Watcher', 1]), /started/);
  await call('join', [code, 'Watcher', 0]);
  const liveRoom = (await snapshot()).room;
  assert.equal(liveRoom.status, 'live');
  assert.equal(liveRoom.toss_result, 'TAILS');
  assert.equal(liveRoom.striker_id, striker);
  await assert.rejects(call('ready', [id, true]), /Lobby/);
  await assert.rejects(record('run', 6, 6), /Scorer/);
  await assert.rejects(
    db.query('update public.score_rooms set runs=999 where id=$1', [id]),
    /permission denied/,
  );
  await actAs(host);
  await call('manage', [id, 'transfer', player]);
  await assert.rejects(record('run', 6, 6), /Scorer/);
  await call('manage', [id, 'transfer', host]);
  const key = randomUUID();
  const score = await record('run', 1, 1, undefined, key);
  assert.equal(score.striker_id, guestA);
  assert.equal(
    (await record('run', 1, 1, undefined, key, score.version - 1)).runs,
    1,
  );
  await assert.rejects(
    record('run', 4, 4, undefined, randomUUID(), score.version - 1),
    /Score changed/,
  );
  assert.equal((await record('no_ball', 2, 2)).free_hit, true);
  assert.equal((await record('wide', 0, 0)).free_hit, true);
  await assert.rejects(
    record('wicket', 0, 0, ['Bowled', guestA, null]),
    /Invalid dismissal/,
  );
  await call('manage', [id, 'pause', null]);
  await assert.rejects(record('run', 0, 0), /not ready/);
  await call('manage', [id, 'resume', null]);
  await record('bye', 0, 1);
  for (let i = 0; i < 4; i++) await record('run', 0, 0);
  assert.equal((await snapshot()).room.awaiting_bowler, true);
  await assert.rejects(call('set_bowler', [id, guestB]), /different/);
  await call('set_bowler', [id, playerB.id]);
  const wicket = await record('wicket', 0, 0, [
    'Bowled',
    (await snapshot()).room.striker_id,
    null,
  ]);
  assert.equal(wicket.status, 'innings_break');
  assert.equal((await call('undo', [id, wicket.version])).status, 'live');
  await record('wicket', 0, 0, [
    'Bowled',
    (await snapshot()).room.striker_id,
    null,
  ]);
  await call('next_innings', [id, guestB, playerB.id, striker]);
  await assert.rejects(
    call('undo', [id, (await snapshot()).room.version]),
    /Previous innings/,
  );
  const result = await record('run', 6, 6);
  assert.equal(result.target, 7);
  assert.equal(result.status, 'live');
  const completedKey = randomUUID();
  const finished = await record('run', 1, 1, undefined, completedKey);
  assert.equal(finished.status, 'finished');
  const own = await passport('detail');
  assert.equal(own.stats.matches, 1);
  assert.equal(own.stats.runs, 1);
  assert.equal(own.stats.conceded, 7);
  assert.equal(own.picture, 'https://lh3.googleusercontent.com/example');
  assert.equal(own.history[0].room_id, id);
  assert.equal(own.history[0].result, 'Loss');
  await record('run', 1, 1, undefined, completedKey);
  assert.deepEqual((await passport('detail')).stats, own.stats);
  await call('undo', [id, finished.version]);
  assert.equal((await passport('detail')).stats, null);
  await record('run', 1, 1);
  assert.deepEqual((await passport('detail')).stats, own.stats);
  const shareId = await passport('save', ['Wicketkeeper-Batter', false, false, false]);
  await actAs(player);
  assert.equal((await passport('detail')).stats.wickets, 1);
  assert.equal((await passport('room', [id, true]))[striker].visible, false);
  assert.equal(await passport('detail', [striker, id]), null);
  assert.equal(await passport('detail', [guestA, id]), null);
  await actAs(host);
  assert.equal(await passport('save', ['Wicketkeeper-Batter', true, false, false]), shareId);
  await db.exec('set role anon');
  const published = await passport('public', [shareId]);
  assert.equal(published.role, 'Wicketkeeper-Batter');
  assert.equal(published.picture, null);
  assert.equal(published.history, undefined);
  assert.equal(published.player_id, undefined);
  await assert.rejects(passport('detail'), /permission denied/);
  await assert.rejects(db.query('select * from public.score_passport_settings'), /permission denied/);
  await db.exec('set role authenticated');
  await actAs(host);
  await passport('save', ['Wicketkeeper-Batter', false, true, false]);
  await db.exec('set role anon');
  assert.equal(await passport('public', [shareId]), null);
  await db.exec('set role authenticated');
  await actAs(spectator);
  const final = await snapshot();
  assert.equal(final.room.runs, 7);
  assert.equal(final.deliveries.filter((d) => d.kind === 'wicket').length, 1);
  assert.equal(
    final.deliveries.some((d) => 'before_state' in d),
    false,
  );
  const changes = await db.query(
    "select count(*)::int as count from pg_publication_tables where pubname='supabase_realtime'",
  );
  assert.equal(changes.rows[0].count, 3);

  await actAs(host);
  const publicRoom = await call('create', ['Public block test', 'Titans', 'Owls', 4, 2, true, 'Host']);
  const publicSnapshot = () => call('snapshot', [publicRoom]);
  const publicRoomState = await publicSnapshot();
  const publicCode = publicRoomState.room.code;
  const publicHost = publicRoomState.players.find((row) => row.user_id === host);
  await passport('save', ['Wicketkeeper-Batter', true, true, false]);
  await db.exec('set role anon');
  assert.deepEqual(await invitePreview(publicCode.toLowerCase()), [{
    is_public: true, name: 'Public block test', team_a: 'Titans', team_b: 'Owls',
    team_size: 4, max_overs: 2, host_name: 'Host',
  }]);
  await db.exec('set role authenticated');
  await actAs(host);
  await actAs(player);
  await call('join', [publicCode, 'Player', 2]);
  const target = (await publicSnapshot()).players.find((p) => p.user_id === player);
  await assert.rejects(call('block_player', [publicRoom, target.id]), /Host access/);
  await assert.rejects(call('unblock_player', [publicRoom, player]), /Host access/);
  await actAs(host);
  await assert.rejects(call('block_player', [publicRoom, (await publicSnapshot()).players[0].id]), /cannot be blocked/);
  await assert.rejects(call('block_player', [publicRoom, playerB.id]), /registered room player/);
  await call('block_player', [publicRoom, target.id]);
  assert.equal((await publicSnapshot()).blocked_players[0].user_id, player);
  assert.equal((await publicSnapshot()).room.presence_epoch, 1);
  assert.equal((await publicSnapshot()).players.some((p) => p.user_id === player), false);
  await db.query("select set_config('realtime.topic',$1,false)", ['scoreroom:' + publicRoom]);
  await assert.rejects(db.query("insert into realtime.messages (extension) values ('presence')"), /row-level security/);
  await actAs(player);
  await assert.rejects(call('join', [publicCode, 'Player', 0]), /blocked from this room/);
  assert.equal(await publicSnapshot(), null);
  assert.deepEqual(await passport('room', [publicRoom, true]), {});
  assert.equal(await passport('detail', [publicHost.id, publicRoom]), null);
  assert.equal((await db.query('select * from public.score_room_players where room_id=$1', [publicRoom])).rows.length, 0);
  await db.query("select set_config('realtime.topic',$1,false)", ['scoreroom:' + publicRoom + ':1']);
  await assert.rejects(db.query("insert into realtime.messages (extension) values ('presence')"), /row-level security/);
  assert.equal((await db.query('select * from realtime.messages')).rows.length, 0);
  assert.ok(await snapshot());
  await actAs(host);
  await call('unblock_player', [publicRoom, player]);
  await actAs(player);
  assert.equal(await call('join', [publicCode, 'Player', 2]), publicRoom);
  assert.deepEqual((await publicSnapshot()).blocked_players, []);
  assert.equal((await passport('detail', [publicHost.id, publicRoom])).name, 'Verified Host');
  await db.query("insert into realtime.messages (extension) values ('presence')");

  await actAs(host);
  await call('manage', [publicRoom, 'abandon']);
  assert.deepEqual(await invitePreview(publicCode), []);
  const livePlayer = (await roster()).find((p) => p.user_id === player);
  await call('manage', [lobby, 'transfer', player]);
  await call('block_player', [lobby, livePlayer.id]);
  assert.equal((await call('snapshot', [lobby])).room.scorer_id, host);
  assert.ok((await roster()).some((p) => p.id === livePlayer.id));
  await assert.rejects(call('manage', [lobby, 'transfer', player]), /Action unavailable/);
  await actAs(player);
  assert.equal(await call('snapshot', [lobby]), null);
  await assert.rejects(call('join', [lobbyCode, 'Player', 0]), /blocked from this room/);
  await assert.rejects(call('record', [lobby, randomUUID(), 0, 'run', 2, 2]), /Scorer access/);
  await assert.rejects(db.query('delete from public.score_room_blocks where room_id=$1', [lobby]), /permission denied/);
  await actAs(host);
  await call('unblock_player', [lobby, player]);
  const roomVersion = (await call('snapshot', [lobby])).room.version;
  const requestId = randomUUID();
  const scoreArgs = [lobby, requestId, roomVersion, 'run', 2, 2];
  const submissions = await Promise.all([call('record', scoreArgs), call('record', scoreArgs)]);
  assert.ok(submissions.every((row) => row.runs === 2));
  await assert.rejects(call('record', [lobby, randomUUID(), roomVersion, 'run', 2, 2]), /Score changed/);
  assert.equal((await call('snapshot', [lobby])).deliveries.length, 1);
  console.log('ScoreRoom PostgreSQL checks passed: upgrades, blocks, access, topic rotation, capacity, captain permissions, guest replay, scoring permissions, score idempotency, and cricket scoring.');
  console.log('Player Passport PostgreSQL checks passed: finalized careers, corrections, privacy, guest separation and public sharing.');

  if (process.env.SCOREROOM_LOCAL_LOAD === 'true') {
    for (const roomCount of [10, 50, 100]) {
      const active = [];
      for (let index = 0; index < roomCount; index += 1) {
        const roomId = await call('create', ['Benchmark room', 'Titans', 'Owls', 4, 6, false, 'Host']);
        const { players: [owner] } = await call('snapshot', [roomId]);
        const batter = await call('add_guest', [roomId, 'Batter', 1]);
        const bowler = await call('add_guest', [roomId, 'Bowler', 2]);
        await call('add_guest', [roomId, 'Fielder', 2]);
        await call('start', [roomId, owner.id, batter, bowler]);
        active.push({ roomId, version: 1 });
      }
      const started = performance.now();
      const samples = [];
      for (let delivery = 1; delivery <= 3; delivery += 1) {
        await Promise.all(active.map(async (room) => {
          const queued = performance.now();
          const score = await call('record', [room.roomId, randomUUID(), room.version, 'run', 1, 1]);
          room.version = score.version;
          const confirmed = await call('snapshot', [room.roomId]);
          assert.equal(confirmed.room.runs, delivery);
          samples.push(performance.now() - queued);
        }));
      }
      const wallMs = Math.round(performance.now() - started);
      const sorted = samples.sort((a, b) => a - b);
      const { rows: [usage] } = await db.query('select pg_database_size(current_database())::int as database_bytes');
      console.log(JSON.stringify({
        mode: 'PGlite single-connection queue', rooms: roomCount, scoreWrites: samples.length,
        snapshots: samples.length, wallMs, p50Ms: Math.round(sorted[Math.ceil(sorted.length * 0.5) - 1]),
        p95Ms: Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1]), databaseBytes: usage.database_bytes,
      }));
      for (const { roomId } of active) {
        await db.exec('reset role');
        await db.query('delete from public.score_rooms where id=$1', [roomId]);
        await db.exec('set role authenticated');
      }
    }
  }
  await db.exec('reset role');
  await applyMigration(phase3Rollback);
  assert.deepEqual(await presencePolicies(), phase2Policies);
  await applyMigration(phase3Rollback);
  assert.deepEqual(await presencePolicies(), phase2Policies);
  await db.exec('set role authenticated');
  await actAs(host);
  const rolledBack = await call('snapshot', [lobby]);
  assert.equal(rolledBack.room.presence_epoch, undefined);
  assert.equal(rolledBack.blocked_players, undefined);
  assert.equal(rolledBack.deliveries.length, 1);
  assert.equal((await roster()).some((row) => row.is_captain), true);
  await db.exec('reset role');
  await applyMigration('20270101000200_scoreroom_room_blocks.sql');
  await db.exec('drop policy "ScoreRoom viewers receive current presence and notices" on realtime.messages');
  await applyMigration(phase3Rollback);
  assert.deepEqual(await presencePolicies(), phase2Policies);
  await applyMigration('20270101000200_scoreroom_room_blocks.sql');
  await db.exec('set role authenticated');
  assert.equal((await call('snapshot', [lobby])).room.presence_epoch, 0);
  console.log('ScoreRoom Phase 3 rollback passed before installation, after installation, after policy drift, and on repeat execution.');
} finally {
  await db.close();
}
