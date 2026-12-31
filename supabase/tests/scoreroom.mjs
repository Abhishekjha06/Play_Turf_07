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
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated;
  create publication supabase_realtime;
`);
await db
  .exec(
    await readFile(
      new URL('../migrations/20261230000100_scoreroom.sql', import.meta.url),
      'utf8',
    ),
  )
  .catch(async (error) => {
    await db.close();
    throw new Error(error.message + ' at SQL position ' + error.position);
  });
const host = randomUUID();
const spectator = randomUUID();
const player = randomUUID();
await db.query('insert into auth.users values ($1),($2),($3)', [
  host,
  spectator,
  player,
]);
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

try {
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

  await actAs(host);
  const striker = first.players[0].id;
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
  assert.equal((await snapshot()).room.status, 'live');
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
  assert.equal((await record('run', 1, 1)).status, 'finished');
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
  console.log(
    'ScoreRoom PostgreSQL checks passed: room access, joins, readiness, scoring permissions, duplicates, versions, extras, pauses, overs, undo, innings, result, and Realtime publication.',
  );
} finally {
  await db.close();
}
