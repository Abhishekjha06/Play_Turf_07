// Apply both ScoreRoom migrations to a disposable Supabase stack. Start PlayTurf
// on the same stack with its public URL and anon/publishable key before running.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright-core';

const {
  SCOREROOM_TEST_SUPABASE_URL: url,
  SCOREROOM_TEST_SUPABASE_ANON_KEY: anonKey,
  SCOREROOM_TEST_SUPABASE_SERVICE_KEY: serviceKey,
  SCOREROOM_TEST_ORIGIN: appOrigin = 'http://127.0.0.1:4177',
  SCOREROOM_CHROME: executablePath = process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : undefined,
} = process.env;
if (!url || !anonKey || !serviceKey) {
  throw new Error('Set SCOREROOM_TEST_SUPABASE_URL, SCOREROOM_TEST_SUPABASE_ANON_KEY and SCOREROOM_TEST_SUPABASE_SERVICE_KEY for a disposable Supabase stack.');
}
const options = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient(url, serviceKey, options);
const browser = await chromium.launch({ executablePath, headless: true });
const userIds = [];
const roomIds = [];

function value({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}
function call(account, operation, args) {
  return account.client.rpc('score_room_' + operation, args);
}
async function testUser(name) {
  const email = 'scoreroom-' + randomUUID() + '@example.com';
  const password = 'ScoreRoom!5-' + randomUUID();
  const { user } = value(await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: name },
  }));
  userIds.push(user.id);
  const client = createClient(url, anonKey, options);
  const { session } = value(await client.auth.signInWithPassword({ email, password }));
  return { name, user, client, session };
}
async function openRoom(account, roomId) {
  const context = await browser.newContext({ viewport: { width: 900, height: 720 }, serviceWorkers: 'block' });
  const sockets = [];
  const joinedTopics = new Set();
  let interrupting = false;
  await context.routeWebSocket('**/realtime/v1/websocket**', (socket) => {
    if (interrupting) {
      void socket.close({ code: 1011, reason: 'Test network interruption' });
      return;
    }
    const upstream = socket.connectToServer();
    sockets.push({ socket, upstream });
    socket.onMessage((message) => {
      const [, , topic, event] = JSON.parse(String(message));
      if (typeof topic === 'string' && topic.startsWith('realtime:score')) {
        if (event === 'phx_join') joinedTopics.add(topic);
        if (event === 'phx_leave') joinedTopics.delete(topic);
      }
      upstream.send(message);
    });
  });
  await context.addInitScript((session) => {
    if (!localStorage.getItem('playturf.auth')) localStorage.setItem('playturf.auth', JSON.stringify(session));
  }, account.session);
  const page = await context.newPage();
  page.setDefaultTimeout(25_000);
  await page.goto(new URL('/score-room/' + roomId, appOrigin).href);
  await page.getByText('Live sync', { exact: true }).waitFor();
  return {
    page,
    async interrupt() {
      interrupting = true;
      joinedTopics.clear();
      await context.setOffline(true);
      await Promise.all(sockets.splice(0).map(async ({ socket, upstream }) => {
        const close = (route) => route.close({ code: 1011, reason: 'Test network interruption' });
        await Promise.allSettled([close(socket), close(upstream)]);
      }));
    },
    async reconnect() {
      interrupting = false;
      await context.setOffline(false);
    },
    async verifyLeftRoom() {
      await page.getByRole('link', { name: 'Go back' }).click();
      await page.waitForURL('**/score-room');
      for (let count = 0; count < 50 && joinedTopics.size; count += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.deepEqual([...joinedTopics], [], 'room subscriptions must leave after navigating away');
    },
  };
}
const row = (page, side, name) => page.getByRole('region', { name: 'Team ' + side + ' roster' })
  .getByRole('listitem').filter({ hasText: name });

try {
  const [host, first, second, spectator] = await Promise.all([
    testUser('Host'), testUser('First player'), testUser('Second player'), testUser('Removed player'),
  ]);
  const roomId = value(await call(host, 'create', {
    p_name: 'ScoreRoom live verification', p_team_a: 'Boundary Breakers', p_team_b: 'Cricket Commanders',
    p_team_size: 4, p_max_overs: 2, p_public: false, p_display_name: host.name,
  }));
  roomIds.push(roomId);
  const snapshot = async (account = host) => value(await call(account, 'snapshot', { p_room: roomId }));
  const { room: { code }, players: [hostPlayer] } = await snapshot();
  const joinRoom = (account) => call(account, 'join', { p_code: code, p_name: account.name, p_team: 0 });
  const joins = await Promise.all([joinRoom(first), joinRoom(first), joinRoom(second), joinRoom(spectator)]);
  assert.ok(joins.every((result) => value(result) === roomId));
  assert.equal((await snapshot()).players.filter((player) => player.user_id === first.user.id).length, 1);
  const addGuest = (name, side, request = randomUUID()) => call(host, 'add_guest', {
    p_room: roomId, p_name: name, p_team: side, p_request_id: request,
  });
  const request = randomUUID();
  const twins = await Promise.all([addGuest('Guest A', 1, request), addGuest(' guest A ', 1)]);
  assert.equal(value(twins[0]), value(twins[1]));
  value(await addGuest('Guest A2', 1));
  const guestB = value(await addGuest('Guest B', 2));
  const switchTeam = (account, team) => call(account, 'switch_team', { p_room: roomId, p_team: team });
  const contenders = await Promise.all([switchTeam(first, 1), switchTeam(second, 1)]);
  assert.equal(contenders.filter(({ error }) => error === null).length, 1);
  assert.match(contenders.find(({ error }) => error).error.message, /Team is full/);
  assert.equal((await snapshot()).players.filter((player) => player.team === 1).length, 4);
  const [captain, bowler] = contenders[0].error ? [second, first] : [first, second];
  value(await switchTeam(bowler, 2));
  const teams = (await snapshot()).players;
  const getPlayer = (account) => teams.find((player) => player.user_id === account.user.id);
  assert.match((await call(captain, 'manage_player', {
    p_room: roomId, p_player: getPlayer(bowler).id, p_action: 'remove',
  })).error.message, /Host access/);

  const hostWindow = await openRoom(host, roomId);
  const captainWindow = await openRoom(captain, roomId);
  const bowlerWindow = await openRoom(bowler, roomId);
  const removedWindow = await openRoom(spectator, roomId);
  const hostPage = hostWindow.page;
  await row(hostPage, 'A', captain.name).getByText('Online', { exact: true }).waitFor();
  await hostPage.getByRole('button', { name: 'Manage ' + captain.name, exact: true }).click();
  await hostPage.getByRole('button', { name: 'Appoint captain', exact: true }).click();
  await row(captainWindow.page, 'A', captain.name).getByText('Captain', { exact: true }).waitFor();
  await captainWindow.page.getByRole('button', { name: 'Manage Guest A', exact: true }).click();
  await captainWindow.page.getByRole('button', { name: 'Mark guest Not Ready', exact: true }).click();
  await row(hostPage, 'A', 'Guest A').filter({ hasNotText: 'Guest A2' }).getByText('Not Ready', { exact: true }).waitFor();
  assert.equal(await captainWindow.page.getByRole('button', { name: 'Manage Guest B', exact: true }).count(), 0);

  await bowlerWindow.page.getByRole('button', { name: 'Ready up', exact: true }).click();
  await row(hostPage, 'B', bowler.name).getByText('Ready', { exact: true }).waitFor();
  await bowlerWindow.interrupt();
  await row(hostPage, 'B', bowler.name).getByText('Disconnected', { exact: true }).waitFor();
  await bowlerWindow.reconnect();
  await bowlerWindow.page.getByText('Live sync', { exact: true }).waitFor();
  await row(hostPage, 'B', bowler.name).getByText('Online', { exact: true }).waitFor();
  assert.equal(await bowlerWindow.page.getByLabel('Your team').inputValue(), '2');
  await bowlerWindow.page.getByRole('button', { name: 'Cancel ready', exact: true }).waitFor();

  await hostPage.getByRole('button', { name: 'Manage ' + spectator.name, exact: true }).click();
  await hostPage.getByRole('button', { name: 'Block player', exact: true }).click();
  await hostPage.getByRole('button', { name: 'Confirm block', exact: true }).click();
  await removedWindow.page.getByText(/Room unavailable/).waitFor();
  assert.equal(await snapshot(spectator), null);
  assert.match((await joinRoom(spectator)).error.message, /blocked from this room/);
  await hostPage.getByRole('button', { name: 'Unblock ' + spectator.name, exact: true }).click();
  await hostPage.getByRole('button', { name: 'Unblock ' + spectator.name, exact: true }).waitFor({ state: 'hidden' });
  value(await joinRoom(spectator));

  await hostPage.getByRole('button', { name: 'Start Match', exact: true }).click();
  const lineup = hostPage.getByRole('dialog', { name: 'Start Match' });
  await lineup.getByLabel('Striker', { exact: true }).selectOption(hostPlayer.id);
  await lineup.getByLabel('Non-striker', { exact: true }).selectOption(getPlayer(captain).id);
  await lineup.getByLabel('Opening bowler').selectOption(guestB);
  await lineup.getByRole('button', { name: 'Start live scoring', exact: true }).click();
  await Promise.all([hostPage.waitForURL('**/live'), bowlerWindow.page.waitForURL('**/live')]);
  const current = (await snapshot()).room;
  assert.match((await call(bowler, 'record', {
    p_room: roomId, p_client_id: randomUUID(), p_version: current.version,
    p_kind: 'run', p_bat_runs: 4, p_completed_runs: 4,
  })).error.message, /Scorer access/);
  await hostPage.getByRole('button', { name: '4', exact: true }).filter({ visible: true }).click();
  await bowlerWindow.page.getByText('4/0', { exact: true }).waitFor();
  const beforeRace = await snapshot();
  const scoreArgs = {
    p_room: roomId, p_client_id: randomUUID(), p_version: beforeRace.room.version,
    p_kind: 'run', p_bat_runs: 2, p_completed_runs: 2,
  };
  const race = await Promise.all([
    call(host, 'record', scoreArgs),
    call(host, 'record', scoreArgs),
  ]);
  assert.ok(race.every((result) => value(result).runs === 6));
  assert.match((await call(host, 'record', { ...scoreArgs, p_client_id: randomUUID() })).error.message, /Score changed/);
  assert.equal((await snapshot()).deliveries.length, beforeRace.deliveries.length + 1);
  await bowlerWindow.page.getByText('6/0', { exact: true }).waitFor();
  await bowlerWindow.page.reload();
  await bowlerWindow.page.getByText('6/0', { exact: true }).waitFor();
  await bowlerWindow.page.getByText(new RegExp(code + ' · Synced')).waitFor();
  await bowlerWindow.verifyLeftRoom();
  console.log('Real Supabase passed: concurrent joins, slot conflicts, guest retries, blocks, private presence, reconnect, reload, subscription cleanup, and simultaneous score idempotency.');
} finally {
  await browser.close();
  const cleanup = [
    ...await Promise.all(roomIds.map((roomId) => admin.from('score_rooms').delete().eq('id', roomId))),
    ...await Promise.all(userIds.map((userId) => admin.auth.admin.deleteUser(userId))),
  ];
  const errors = cleanup.flatMap(({ error }) => error ? [error.message] : []);
  if (errors.length) throw new Error('Test fixture cleanup failed: ' + errors.join(', '));
}
