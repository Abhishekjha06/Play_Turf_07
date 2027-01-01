// Uses only the explicitly configured disposable staging project.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

const {
  SCOREROOM_TEST_SUPABASE_URL: url,
  SCOREROOM_TEST_SUPABASE_ANON_KEY: key,
  SCOREROOM_TEST_SUPABASE_SERVICE_KEY: serviceKey,
} = process.env;
if (!url || !key || !serviceKey) throw new Error('Disposable Supabase staging URL, public key and service key are required.');
const auth = { persistSession: false, autoRefreshToken: false };
const admin = createClient(url, serviceKey, { auth });
const users = [];
const rooms = new Set();
const watchers = new Set();
const request = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const rpc = async (client, operation, args) => request(await client.rpc('score_room_' + operation, args));

async function account(label) {
  const email = 'score-load-' + randomUUID() + '@example.com';
  const password = 'ScoreLoad!42-' + randomUUID();
  const { user } = request(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  users.push(user.id);
  const client = createClient(url, key, { auth });
  const { session } = request(await client.auth.signInWithPassword({ email, password }));
  return { client, user, label, accessToken: session.access_token };
}

async function connect(account, roomId, playerId, receive) {
  const client = createClient(url, key, { accessToken: async () => account.accessToken });
  watchers.add(client);
  let postgresMessages = 0;
  let presenceSyncs = 0;
  const changes = client.channel('scoreroom-load:' + roomId)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'score_rooms', filter: 'id=eq.' + roomId }, ({ new: row }) => {
      postgresMessages += 1;
      receive?.(row);
    });
  const presence = client.channel('scoreroom:' + roomId, { config: { private: true } })
    .on('presence', { event: 'sync' }, () => { presenceSyncs += 1; });
  const ready = (channel) => new Promise((done, fail) => {
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') done();
      else fail(new Error('Realtime subscription ' + status));
    }, 20_000);
  });
  await Promise.all([ready(changes), ready(presence)]);
  assert.equal(await presence.track({ player_id: playerId }), 'ok');
  return {
    client,
    counts: () => ({ postgresMessages, presenceSyncs }),
  };
}

async function destroyRooms() {
  const failures = [];
  await Promise.all([...watchers].map(async (client) => {
    try {
      const statuses = await client.removeAllChannels();
      if (statuses.some((status) => status !== 'ok') || client.getChannels().length) {
        failures.push('Realtime channel teardown was not acknowledged');
      }
    } catch (error) {
      failures.push(error.message);
    } finally {
      client.realtime.disconnect();
      watchers.delete(client);
    }
  }));
  if (rooms.size) {
    const result = await admin.from('score_rooms').delete().in('id', [...rooms]);
    if (result.error) failures.push(result.error.message);
    else rooms.clear();
  }
  if (failures.length) throw new Error(failures.join('; '));
}

const percentile = (samples, fraction) => {
  const sorted = samples.slice().sort((a, b) => a - b);
  return Math.round(sorted[Math.ceil(sorted.length * fraction) - 1]);
};

try {
  const host = await account('Host');
  const viewer = await account('Viewer');
  for (const count of [10, 50, 100]) {
    const stage = [];
    const samples = { writeMs: [], deliveryMs: [], confirmedMs: [] };
    // Ramp up in small batches so the measured phase starts with joined sockets.
    for (let offset = 0; offset < count; offset += 5) {
      const batch = await Promise.all(Array.from({ length: Math.min(5, count - offset) }, async () => {
        const roomId = await rpc(host.client, 'create', {
          p_name: 'ScoreRoom staging load', p_team_a: 'Titans', p_team_b: 'Owls',
          p_team_size: 4, p_max_overs: 6, p_public: false, p_display_name: host.label,
        });
        rooms.add(roomId);
        const [snapshot, batter, bowler] = await Promise.all([
          rpc(host.client, 'snapshot', { p_room: roomId }),
          rpc(host.client, 'add_guest', { p_room: roomId, p_name: 'Batter', p_team: 1 }),
          rpc(host.client, 'add_guest', { p_room: roomId, p_name: 'Bowler', p_team: 2 }),
        ]);
        await rpc(viewer.client, 'join', { p_code: snapshot.room.code, p_name: viewer.label, p_team: 2 });
        const roster = await rpc(host.client, 'snapshot', { p_room: roomId });
        const viewerId = roster.players.find((player) => player.user_id === viewer.user.id).id;
        const hostId = roster.players.find((player) => player.user_id === host.user.id).id;
        await rpc(host.client, 'start', { p_room: roomId, p_striker: hostId, p_non_striker: batter, p_bowler: bowler });
        const room = { id: roomId, version: 1, pending: null };
        room.host = await connect(host, roomId, hostId);
        room.viewer = await connect(viewer, roomId, viewerId, (row) => {
          const pending = room.pending;
          if (!pending || row.version !== pending.version) return;
          room.pending = null;
          clearTimeout(pending.timeout);
          samples.deliveryMs.push(performance.now() - pending.started);
          rpc(room.viewer.client, 'snapshot', { p_room: roomId }).then((result) => {
            assert.equal(result.room.version, pending.version);
            samples.confirmedMs.push(performance.now() - pending.started);
            pending.done();
          }).catch(pending.fail);
        });
        return room;
      }));
      stage.push(...batch);
      await delay(300);
    }
    console.log(JSON.stringify({ event: 'stage_ready', rooms: count, clientSockets: watchers.size, at: new Date().toISOString() }));
    for (let wave = 0; wave < 3; wave += 1) {
      await Promise.all(stage.map(async (room) => {
        const started = performance.now();
        const confirmed = new Promise((done, fail) => {
          const timeout = setTimeout(() => fail(new Error('No confirmed update for room ' + room.id)), 20_000);
          room.pending = { started, version: room.version + 1, timeout, done, fail };
        });
        const write = rpc(host.client, 'record', {
          p_room: room.id, p_client_id: randomUUID(), p_version: room.version,
          p_kind: 'run', p_bat_runs: 1, p_completed_runs: 1,
        }).then((result) => {
          samples.writeMs.push(performance.now() - started);
          room.version = result.version;
        });
        try { await Promise.all([write, confirmed]); } finally {
          if (room.pending) clearTimeout(room.pending.timeout);
        }
      }));
      await delay(500);
    }
    const totals = stage.flatMap(({ host: writer, viewer: spectator }) => [writer.counts(), spectator.counts()]);
    console.log(JSON.stringify({
      event: 'stage_complete', rooms: count, clientSockets: watchers.size,
      subscribedChannels: watchers.size * 2, finishedAt: new Date().toISOString(),
      postgresMessages: totals.reduce((total, item) => total + item.postgresMessages, 0),
      presenceSyncs: totals.reduce((total, item) => total + item.presenceSyncs, 0),
      samples: samples.confirmedMs.length,
      latency: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, {
        p50: percentile(values, 0.5), p95: percentile(values, 0.95), p99: percentile(values, 0.99),
      }])),
    }));
    await destroyRooms();
  }
} finally {
  try { await destroyRooms(); } finally {
    for (const id of users) request(await admin.auth.admin.deleteUser(id));
  }
}
