// Start Vite with VITE_SUPABASE_URL=https://score-room-test.invalid and
// VITE_SUPABASE_ANON_KEY=sb_publishable_scoreroom_local_test.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = process.env.SCOREROOM_TEST_ORIGIN ?? 'http://127.0.0.1:4177';
const screenshots = process.env.SCOREROOM_SCREENSHOTS ??
  fileURLToPath(new URL('../audit-results/scoreroom-redesign/', import.meta.url));
await mkdir(screenshots, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.SCOREROOM_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const layouts = {
  'mobile-portrait': { width: 390, height: 844 },
  'mobile-landscape': { width: 844, height: 390 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1440, height: 1000 },
};
const themes = ['premium-teal', 'amoled-black'];
const host = '00000000-0000-4000-8000-000000000001';
const viewer = '00000000-0000-4000-8000-000000000002';
const spectator = '00000000-0000-4000-8000-000000000003';
const id = '00000000-0000-4000-8000-000000000004';
const temporaryPlayer = '00000000-0000-4000-8000-000000000005';
const hostPicture = 'https://lh3.googleusercontent.com/fixture';
const hostCareer = { matches: 1, runs: 64, balls: 40, wickets: 2, innings: 1, not_outs: 1, highest: 64,
  highest_not_out: true, bowling_innings: 1, legal_balls: 24, conceded: 19, best_wickets: 2, best_conceded: 19 };
const calls = [];
const pageErrors = [];
const room = {
  id, code: 'ABC123', host_id: host, scorer_id: host,
  status: 'lobby', innings: 1, runs: 0, wickets: 0, legal_balls: 0, extras: 0,
  version: 0, is_public: true, allow_spectators: true, presence_epoch: 0, toss_result: null,
};
const players = [];
const deliveries = [];
const blocked = new Map();
const connections = new Map();
const suspendedSockets = new Set();
const unavailableSnapshots = new Set();
const presenceTopic = 'realtime:scoreroom:' + id;
const currentPresenceTopic = () => presenceTopic + (room.presence_epoch ? ':' + room.presence_epoch : '');
const canReadRoom = (account) => account && !blocked.has(account) &&
  (room.is_public || players.some((player) => player.user_id === account));
let nextPresenceRef = 0;

function broadcastPresence(topic) {
  const state = {};
  for (const connection of connections.values()) {
    if (connection.presence?.topic === topic) {
      const { phx_ref } = connection.presence;
      state[phx_ref] = { metas: [connection.presence] };
    }
  }
  for (const [socket, connection] of connections) {
    const ref = connection.topics.get(topic);
    if (ref) socket.send(JSON.stringify([ref, null, topic, 'presence_state', state]));
  }
}

function sendUpdate(table = 'score_rooms') {
  const filterId = table === 'score_rooms' ? 1 : 2;
  for (const [socket, { topics, account }] of connections) {
    if (suspendedSockets.has(account) || !canReadRoom(account)) continue;
    for (const topic of topics.keys()) {
      if (topic.startsWith(presenceTopic)) continue;
      socket.send(JSON.stringify([
        null, null, topic, 'postgres_changes', {
          ids: [filterId],
          data: {
            schema: 'public', table, type: 'UPDATE',
            commit_timestamp: new Date().toISOString(), columns: [],
            record: { id, room_id: id },
          },
        },
      ]));
    }
  }
}

function sessionFor(user) {
  return {
    access_token: 'test-token', refresh_token: 'test-refresh', token_type: 'bearer',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  };
}

async function open(account, { signedIn = true } = {}) {
  const context = await browser.newContext({
    viewport: layouts['mobile-portrait'],
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const user = {
    id: account, aud: 'authenticated', role: 'authenticated',
    user_metadata: { name: account === host ? 'Host' : account === viewer ? 'Viewer' : account === temporaryPlayer ? 'Temporary' : 'Spectator' },
  };
  await context.route(hostPicture, (route) => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#148374"/></svg>',
  }));
  if (account && signedIn) {
    await context.addInitScript((session) => {
      localStorage.setItem('playturf.auth', JSON.stringify(session));
    }, sessionFor(user));
  }
  await context.routeWebSocket('wss://score-room-test.invalid/**', (socket) => {
    if (suspendedSockets.has(account)) {
      void socket.close({ code: 1011, reason: 'Test interruption' });
      return;
    }
    const topics = new Map();
    const connection = { topics, account, presence: null };
    connections.set(socket, connection);
    socket.onClose(() => {
      connections.delete(socket);
      if (connection.presence) broadcastPresence(connection.presence.topic);
    });
    socket.onMessage((message) => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(String(message));
      if (event === 'phx_join') {
        topics.set(topic, joinRef);
        const filters = (payload.config.postgres_changes ?? []).map((filter, index) => ({ ...filter, id: index + 1 }));
        socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', {
          status: 'ok', response: { postgres_changes: filters },
        }]));
        if (topic.startsWith(presenceTopic)) broadcastPresence(topic);
      } else if (event === 'presence' && topic.startsWith(presenceTopic)) {
        connection.presence = payload.event === 'track'
          ? { ...payload.payload, topic, phx_ref: String(++nextPresenceRef) } : null;
        socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]));
        broadcastPresence(topic);
      } else if (event === 'heartbeat' || event === 'phx_leave') {
        if (event === 'phx_leave') {
          topics.delete(topic);
          if (connection.presence?.topic === topic) {
            connection.presence = null;
            broadcastPresence(topic);
          }
        }
        socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]));
      }
    });
  });
  await context.route('https://score-room-test.invalid/**', async (route) => {
    const url = new URL(route.request().url());
    const operation = url.pathname.split('/').at(-1);
    const args = route.request().postDataJSON();
    if (operation.startsWith('score_room_')) calls.push({ account, operation, args });
    const respond = (json, status = 200) => route.fulfill({
      status, json, headers: { 'access-control-allow-origin': '*' },
    });
    switch (operation) {
      case 'user':
        return respond(user);
      case 'score_rooms': {
        const code = url.searchParams.get('code');
        const canRead = canReadRoom(account);
        return respond(canRead && (!code || code === 'eq.' + room.code) ? [room] : []);
      }
      case 'score_room_create':
        assert.equal(account, host);
        Object.assign(room, {
          name: args.p_name, team_a: args.p_team_a, team_b: args.p_team_b,
          team_size: args.p_team_size, max_overs: args.p_max_overs, is_public: args.p_public,
        });
        players.push({ id: 'host-player', user_id: host, team: 1, display_name: args.p_display_name, ready: true, is_captain: false });
        return respond(id);
      case 'score_room_snapshot':
        if (unavailableSnapshots.has(account)) return respond({ message: 'Temporary failure' }, 503);
        if (!canReadRoom(account)) return respond(null);
        return respond({ room, players, deliveries, blocked_players: account === host ? [...blocked.values()] : [] });
      case 'score_passport_room':
        assert.ok(account && args.p_room === id);
        return respond(Object.fromEntries(players.filter((player) => player.team > 0 && player.user_id).map((player) => [
          player.id, {
            visible: true, role: player.user_id === host ? 'Wicketkeeper-Batter' : 'All-rounder',
            picture: player.user_id === host ? hostPicture : null,
            stats: args.p_highlights && player.user_id === host ? hostCareer : null,
          },
        ])));
      case 'score_passport_detail':
        if (!args.p_player) return respond({ name: 'Host', role: 'Wicketkeeper-Batter', stats: hostCareer, player_id: host, history: [] });
        assert.equal(args.p_room, id);
        return respond(args.p_player === 'host-player'
          ? { name: 'Host', role: 'Wicketkeeper-Batter', picture: hostPicture, stats: hostCareer }
          : { name: 'Viewer', role: 'All-rounder', stats: null });
      case 'score_room_join':
        assert.ok(account && args.p_code === room.code);
        if (blocked.has(account)) return respond({ message: 'You are blocked from this room' }, 400);
        if (!players.some((player) => player.user_id === account)) {
          if (args.p_team && players.filter((player) => player.team === args.p_team).length >= room.team_size) {
            return respond({ message: 'Team is full' }, 400);
          }
          players.push({ id: account, user_id: account, team: args.p_team, display_name: args.p_name, ready: false });
          sendUpdate('score_room_players');
        }
        return respond(id);
      case 'score_room_add_guest':
        assert.equal(account, host);
        assert.equal(room.status, 'lobby');
        assert.match(args.p_request_id, /^[0-9a-f-]{36}$/);
        if (players.filter((player) => player.team === args.p_team).length >= room.team_size) {
          return respond({ message: 'Team is full' }, 400);
        }
        players.push({ id: 'guest-' + args.p_team, user_id: null, team: args.p_team, display_name: args.p_name, ready: true });
        sendUpdate('score_room_players');
        return respond('guest-' + args.p_team);
      case 'score_room_switch_team': {
        const player = players.find((entry) => entry.user_id === account);
        if (players.filter((entry) => entry.team === args.p_team).length >= room.team_size) {
          return respond({ message: 'Team is full' }, 400);
        }
        Object.assign(player, { team: args.p_team, ready: false, is_captain: false });
        sendUpdate('score_room_players');
        return respond(null);
      }
      case 'score_room_manage_player': {
        const player = players.find((entry) => entry.id === args.p_player);
        if (args.p_action === 'guest_ready') {
          assert.ok(account === host || players.some((entry) => entry.user_id === account && entry.is_captain && entry.team === player.team));
          player.ready = args.p_flag;
        } else {
          assert.equal(account, host);
          if (args.p_action === 'captain') player.is_captain = args.p_flag;
          if (args.p_action === 'guest_name') player.display_name = args.p_name;
          if (args.p_action === 'move') Object.assign(player, { team: args.p_team, ready: false, is_captain: false });
          if (args.p_action === 'remove') {
            players.splice(players.indexOf(player), 1);
            for (const [socket, { topics }] of connections) {
              const topic = currentPresenceTopic();
              const ref = topics.get(topic);
              if (ref) socket.send(JSON.stringify([
                ref, null, topic, 'broadcast', { event: 'roster_changed', payload: {} },
              ]));
            }
          }
        }
        sendUpdate('score_room_players');
        return respond(null);
      }
      case 'score_room_block_player': {
        assert.equal(account, host);
        const player = players.find((entry) => entry.id === args.p_player);
        blocked.set(player.user_id, { user_id: player.user_id, display_name: player.display_name });
        if (room.status === 'lobby') players.splice(players.indexOf(player), 1);
        const oldTopic = currentPresenceTopic();
        room.presence_epoch += 1;
        for (const [socket, { topics }] of connections) {
          const ref = topics.get(oldTopic);
          if (ref) socket.send(JSON.stringify([
            ref, null, oldTopic, 'broadcast', { event: 'roster_changed', payload: {} },
          ]));
        }
        sendUpdate();
        return respond(null);
      }
      case 'score_room_unblock_player':
        assert.equal(account, host);
        blocked.delete(args.p_user);
        sendUpdate();
        return respond(null);
      case 'score_room_ready':
        assert.equal(account, viewer);
        players.find((player) => player.user_id === account).ready = args.p_ready;
        sendUpdate('score_room_players');
        return respond(null);
      case 'score_room_save_toss':
        assert.equal(account, host);
        assert.equal(args.p_room, id);
        assert.equal(room.status, 'lobby');
        assert.match(args.p_result, /^(HEADS|TAILS)$/);
        if (!room.toss_result) {
          room.toss_result = args.p_result;
          room.version += 1;
          sendUpdate();
        }
        return respond(room.toss_result);
      case 'score_room_start':
        assert.equal(account, host);
        assert.equal(args.p_striker, 'host-player');
        assert.equal(args.p_non_striker, 'guest-1');
        assert.equal(args.p_bowler, viewer);
        Object.assign(room, {
          status: 'live', version: room.version + 1, striker_id: args.p_striker,
          non_striker_id: args.p_non_striker, bowler_id: args.p_bowler,
        });
        sendUpdate();
        return respond(null);
      case 'score_room_record':
        assert.equal(account, host);
        assert.equal(args.p_room, id);
        assert.equal(args.p_version, room.version);
        room.runs += args.p_completed_runs;
        room.legal_balls += 1;
        room.version += 1;
        deliveries.push({
          id: args.p_client_id, innings: 1, sequence: 1, active: true, legal: true,
          kind: args.p_kind, batter_id: room.striker_id, bowler_id: room.bowler_id,
          bat_runs: args.p_bat_runs, total_runs: args.p_completed_runs,
        });
        sendUpdate();
        return respond(room);
      case 'score_room_undo':
        deliveries.pop();
        Object.assign(room, { runs: 0, legal_balls: 0, version: room.version + 1 });
        sendUpdate();
        return respond(room);
      default:
        return respond([]);
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(20000);
  page.on('pageerror', (error) => pageErrors.push(error.message));
  return page;
}

const goto = (page, path) => page.goto(origin + path, { waitUntil: 'domcontentloaded' });
const screenshot = async (page, name, fullPage = false) => {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.querySelectorAll('[data-score-room] img'))
      .filter((image) => image.getBoundingClientRect().top < window.innerHeight)
      .map((image) => image.decode().catch(() => {})));
  });
  await page.screenshot({ path: join(screenshots, name + '.png'), fullPage, animations: 'disabled' });
};
const noOverflow = async (page) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    'Document overflow at ' + page.viewportSize().width);
};
async function toggleTheme(page, theme) {
  const label = theme === 'amoled-black' ? 'AMOLED Black' : 'Premium Teal';
  const expected = theme === 'amoled-black' ? 'dark' : 'light';
  if (!await page.locator('html').evaluate((element, value) => element.classList.contains(value), expected)) {
    await page.getByRole('button', { name: 'Switch to ' + label }).click();
  }
  await page.locator('html.' + expected).waitFor({ state: 'attached' });
  await page.waitForFunction((color) => {
    const shell = document.querySelector('[data-score-room]');
    return shell && getComputedStyle(shell).backgroundColor === color;
  }, theme === 'amoled-black' ? 'rgb(0, 0, 0)' : 'rgb(241, 245, 249)');
}
const doubleSubmit = (control) => control.evaluate((button) => {
  button.click();
  button.click();
});
const roster = (page, team) => page.getByRole('region', { name: 'Team ' + team + ' roster' });
const playerRow = (page, team, name) => roster(page, team).getByRole('listitem').filter({ hasText: name });
const assertCrest = async (area, filename) => {
  const image = area.locator(`img[src="/assets/${filename}.png"]`).first();
  await image.waitFor();
  const source = await image.evaluate(async (element) => {
    await element.decode();
    return new URL(element.currentSrc).pathname;
  });
  assert.equal(source, `/assets/${filename}-192.webp`);
};

try {
  const unsigned = await open(null);
  await goto(unsigned, '/');
  await unsigned.getByRole('button', { name: 'Toss Time', exact: true }).click();
  const homeToss = unsigned.getByRole('dialog', { name: 'Coin Toss' });
  await homeToss.getByRole('button', { name: 'Click to flip', exact: true }).click();
  await homeToss.getByText(/^(HEADS|TAILS)$/).waitFor();
  await homeToss.getByRole('button', { name: 'Close toss modal' }).click();
  await goto(unsigned, '/score-room/');
  await unsigned.getByText('Example matchup', { exact: true }).waitFor();
  await assertCrest(unsigned, 'cricket_titans');
  await assertCrest(unsigned, 'night_riders');
  await goto(unsigned, '/score-room/join?code=ABC123');
  await unsigned.getByRole('heading', { name: 'Join match room' }).waitFor();
  assert.equal(await unsigned.getByLabel(/room code/i).inputValue(), 'ABC123');
  await unsigned.getByRole('link', { name: 'Sign in' }).click();
  await unsigned.waitForURL('**/login');
  assert.equal(await unsigned.evaluate(() => history.state.usr.from), '/score-room/join/?code=ABC123&join=1');
  await unsigned.context().close();

  const scorer = await open(host);
  await goto(scorer, '/score-room/create/');
  await scorer.getByRole('button', { name: 'Configure match' }).click();
  const roomNameField = scorer.getByLabel('Room name', { exact: true });
  const defaultNamePattern = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) (Morning|Afternoon|Evening|Night) Clash$/;
  assert.match(await roomNameField.inputValue(), defaultNamePattern);
  const teamAGrid = scorer.getByRole('group', { name: 'Team A catalogue' });
  const teamBGrid = scorer.getByRole('group', { name: 'Team B catalogue' });
  assert.equal(await teamAGrid.getByRole('button').count(), 17);
  await teamAGrid.getByRole('button', { name: 'Boundary Breakers' }).click();
  assert.equal(await scorer.getByLabel('Team A name').inputValue(), 'Boundary Breakers');
  await scorer.getByRole('button', { name: 'Team B', exact: true }).click();
  assert.ok(await teamBGrid.getByRole('button', { name: 'Boundary Breakers' }).isDisabled());
  await teamBGrid.getByRole('button', { name: 'Custom team' }).click();
  await scorer.getByLabel('Team B name').fill('The Tuesday XI');
  assert.equal(await teamBGrid.getByRole('button', { name: 'Custom team' }).getAttribute('aria-pressed'), 'true');
  await scorer.getByRole('button', { name: 'Back', exact: true }).click();
  await scorer.getByRole('button', { name: 'Configure match' }).click();
  assert.equal(await scorer.getByLabel('Team B name').inputValue(), 'The Tuesday XI');
  await teamBGrid.getByRole('button', { name: 'Cricket Commanders' }).click();
  assert.equal(await scorer.getByLabel('Team B name').inputValue(), 'Cricket Commanders');
  await scorer.getByLabel('Team B name').fill('Cricket COMMANDERS');
  const sizeSelect = scorer.getByLabel('Players / team');
  assert.deepEqual(await sizeSelect.locator('option').evaluateAll((nodes) => nodes.map((node) => Number(node.value))),
    Array.from({ length: 12 }, (_, index) => index + 4));
  await scorer.getByLabel('List this room publicly').check();
  for (const theme of themes) {
    await toggleTheme(scorer, theme);
    assert.equal(await scorer.getByLabel('Team B name').inputValue(), 'Cricket COMMANDERS');
    await scorer.setViewportSize(layouts['mobile-portrait']);
    await noOverflow(scorer);
    await scorer.evaluate(() => window.scrollTo(0, 0));
    await screenshot(scorer, 'team-picker-' + theme, true);
  }
  await doubleSubmit(scorer.getByRole('button', { name: 'Create & invite' }));
  await scorer.getByRole('heading', { name: 'Invite your squad' }).waitFor();
  const matchName = room.name;
  assert.match(matchName, defaultNamePattern);
  await scorer.getByAltText('Scan to open the room invite').waitFor();
  await scorer.getByRole('button', { name: 'Copy link' }).click();
  const inviteLink = origin + '/score-room/join/?code=ABC123';
  assert.equal(await scorer.evaluate(() => navigator.clipboard.readText()), inviteLink);
  const publicWhatsApp = new URL(await scorer.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'));
  assert.equal(publicWhatsApp.hostname, 'wa.me');
  assert.match(publicWhatsApp.searchParams.get('text'), /Boundary Breakers vs Cricket COMMANDERS.*6v6/);
  assert.ok(publicWhatsApp.searchParams.get('text').endsWith(inviteLink));
  await scorer.getByRole('button', { name: 'Enter lobby' }).click();
  await scorer.getByRole('heading', { name: matchName, exact: true }).waitFor();
  await scorer.getByText('Live sync', { exact: true }).waitFor();
  const hostRow = playerRow(scorer, 'A', 'Host (you)');
  await hostRow.getByText('160.00', { exact: true }).waitFor();
  assert.equal(await hostRow.getByText('64', { exact: true }).count(), 1);
  assert.equal(await hostRow.getByText('2', { exact: true }).count(), 1);
  assert.equal(await hostRow.locator('img').getAttribute('src'), hostPicture);
  const hostPassport = hostRow.getByRole('button', { name: 'Open Player Passport for Host' });
  await hostPassport.click();
  const passportSheet = scorer.getByRole('dialog', { name: 'Player Passport' });
  await passportSheet.getByRole('heading', { name: 'Career batting' }).waitFor();
  await passportSheet.getByRole('heading', { name: 'Career bowling' }).waitFor();
  await passportSheet.getByRole('heading', { name: 'Career fielding' }).waitFor();
  await passportSheet.getByRole('button', { name: 'Close' }).click();
  await passportSheet.waitFor({ state: 'hidden' });
  assert.equal(await hostPassport.evaluate((button) => document.activeElement === button), true);
  await scorer.setViewportSize({ width: 320, height: 700 });
  await noOverflow(scorer);
  const compactHeight = (await hostRow.boundingBox()).height;
  assert.ok(compactHeight <= 64, `320px viewport roster row height: ${compactHeight}px`);
  assert.ok(await hostRow.getByText('160.00', { exact: true }).evaluate((stat) => stat.scrollWidth <= stat.clientWidth));
  await screenshot(scorer, 'passport-roster-320', true);
  await scorer.setViewportSize(layouts['mobile-portrait']);
  await assertCrest(roster(scorer, 'A'), 'boundary_breakers');
  await assertCrest(roster(scorer, 'B'), 'cricket_commanders');
  assert.ok(await scorer.getByRole('button', { name: 'Start Match', exact: true }).isDisabled());

  const participant = await open(viewer, { signedIn: false });
  await goto(participant, '/score-room/join/?code=ABC123');
  await participant.getByRole('option', { name: 'Team B player' }).waitFor({ state: 'attached' });
  await participant.getByLabel('Join as').selectOption('2');
  await participant.getByLabel('Your display name').fill('Viewer');
  await participant.getByRole('link', { name: 'Sign in', exact: true }).click();
  await participant.waitForURL('**/login');
  const signInReturn = await participant.evaluate(() => history.state.usr.from);
  assert.equal(signInReturn, '/score-room/join/?code=ABC123&join=1');
  await participant.evaluate((session) => {
    localStorage.setItem('playturf.auth', JSON.stringify(session));
  }, sessionFor({ id: viewer, aud: 'authenticated', role: 'authenticated', user_metadata: { name: 'Viewer' } }));
  await goto(participant, signInReturn);
  await participant.waitForURL('**/score-room/' + id);
  await participant.getByText('Live sync', { exact: true }).waitFor();
  await playerRow(scorer, 'B', 'Viewer').getByText('Not Ready', { exact: true }).waitFor();
  await playerRow(scorer, 'B', 'Viewer').getByText('Debut Player', { exact: true }).waitFor();
  await playerRow(scorer, 'B', 'Viewer').getByText('Online', { exact: true }).waitFor();
  assert.equal(await participant.getByRole('button', { name: 'Start Match', exact: true }).count(), 0);
  assert.equal(await participant.getByRole('button', { name: 'Add Guest', exact: true }).count(), 0);
  await participant.getByRole('button', { name: 'Ready up' }).click();
  await playerRow(scorer, 'B', 'Viewer').getByText('Ready', { exact: true }).waitFor();
  await participant.getByLabel('Your team').selectOption('1');
  await playerRow(scorer, 'A', 'Viewer').getByText('Not Ready', { exact: true }).waitFor();
  await participant.getByLabel('Your team').selectOption('2');
  await playerRow(scorer, 'B', 'Viewer').getByText('Not Ready', { exact: true }).waitFor();

  for (const [team, name] of [['1', 'Aarav'], ['2', 'Mira']]) {
    await scorer.getByRole('button', { name: 'Add Guest', exact: true }).click();
    const dialog = scorer.getByRole('dialog', { name: 'Add guest player' });
    await dialog.getByLabel('Player name').fill(name);
    await dialog.getByLabel('Guest team').selectOption(team);
    await doubleSubmit(dialog.getByRole('button', { name: 'Add guest', exact: true }));
    await dialog.waitFor({ state: 'hidden' });
    const row = playerRow(participant, team === '1' ? 'A' : 'B', name);
    await row.getByText('Guest', { exact: true }).waitFor();
    await row.getByText('Ready', { exact: true }).waitFor();
  }

  await scorer.getByRole('button', { name: 'Manage Viewer' }).click();
  let management = scorer.getByRole('dialog', { name: 'Manage Viewer' });
  await management.getByRole('button', { name: 'Appoint captain' }).click();
  await playerRow(participant, 'B', 'Viewer').getByText('Captain', { exact: true }).waitFor();
  assert.equal(await participant.getByRole('button', { name: 'Manage Aarav' }).count(), 0);
  await participant.getByRole('button', { name: 'Manage Mira' }).click();
  management = participant.getByRole('dialog', { name: 'Manage Mira' });
  assert.equal(await management.getByRole('button', { name: 'Remove player' }).count(), 0);
  await management.getByRole('button', { name: 'Mark guest Not Ready' }).click();
  await playerRow(scorer, 'B', 'Mira').getByText('Not Ready', { exact: true }).waitFor();

  await scorer.getByRole('button', { name: 'Manage Mira' }).click();
  management = scorer.getByRole('dialog', { name: 'Manage Mira' });
  await management.getByLabel('Guest display name').fill('Mira West');
  await management.getByRole('button', { name: 'Save guest name' }).click();
  await playerRow(participant, 'B', 'Mira West').waitFor();
  for (const [team, letter] of [['1', 'A'], ['2', 'B']]) {
    await scorer.getByRole('button', { name: 'Manage Mira West' }).click();
    management = scorer.getByRole('dialog', { name: 'Manage Mira West' });
    await management.getByLabel('Move to').selectOption(team);
    await management.getByRole('button', { name: 'Move player', exact: true }).click();
    await playerRow(participant, letter, 'Mira West').waitFor();
  }

  const removed = await open(temporaryPlayer);
  room.is_public = false;
  sendUpdate();
  await scorer.getByText('Invite-only room', { exact: true }).waitFor();
  await scorer.evaluate(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (invite) => { sessionStorage.setItem('smoke-shared-invite', JSON.stringify(invite)); },
    });
  });
  await scorer.getByRole('button', { name: 'Invite players' }).click();
  const privateInvite = scorer.getByRole('dialog', { name: 'Invite players' });
  const privateWhatsApp = new URL(await privateInvite.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'));
  const privateMessage = privateWhatsApp.searchParams.get('text');
  assert.match(privateMessage, /private cricket match/);
  assert.doesNotMatch(privateMessage, /Boundary Breakers|Cricket Commanders|6v6/i);
  assert.ok(!privateMessage.includes(matchName));
  await privateInvite.getByRole('button', { name: 'Share invite' }).click();
  const nativeInvite = await scorer.evaluate(() => JSON.parse(sessionStorage.getItem('smoke-shared-invite')));
  assert.equal(nativeInvite.url, inviteLink);
  assert.equal(nativeInvite.text + '\n' + nativeInvite.url, privateMessage);
  await privateInvite.getByRole('button', { name: 'Close' }).click();
  await goto(removed, '/score-room/join?code=ABC123');
  await removed.getByLabel('Join as').selectOption('1');
  await removed.getByRole('button', { name: 'Enter lobby' }).click();
  await playerRow(scorer, 'A', 'Temporary').getByText('Online', { exact: true }).waitFor();
  await scorer.getByRole('button', { name: 'Manage Temporary' }).click();
  management = scorer.getByRole('dialog', { name: 'Manage Temporary' });
  await management.getByRole('button', { name: 'Remove player' }).click();
  await management.getByRole('button', { name: 'Confirm removal' }).click();
  await playerRow(scorer, 'A', 'Temporary').waitFor({ state: 'hidden' });
  await removed.getByText(/Room unavailable/).waitFor();
  room.is_public = true;
  sendUpdate();
  await goto(removed, '/score-room/join?code=ABC123');
  await removed.getByLabel('Join as').selectOption('1');
  await removed.getByRole('button', { name: 'Enter lobby' }).click();
  await playerRow(scorer, 'A', 'Temporary').getByText('Online', { exact: true }).waitFor();
  await scorer.getByRole('button', { name: 'Manage Temporary' }).click();
  management = scorer.getByRole('dialog', { name: 'Manage Temporary' });
  await management.getByRole('button', { name: 'Block player', exact: true }).click();
  await management.getByRole('button', { name: 'Confirm block', exact: true }).click();
  await removed.getByText(/Room unavailable/).waitFor();
  assert.equal([...connections.values()].some(({ topics, account }) => account === temporaryPlayer && topics.has(currentPresenceTopic())), false);
  await goto(removed, '/score-room/join?code=ABC123');
  await removed.getByRole('button', { name: 'Enter lobby' }).click();
  await removed.getByText('You are blocked from this room', { exact: true }).waitFor();
  await scorer.getByRole('button', { name: 'Unblock Temporary', exact: true }).click();
  await scorer.getByRole('button', { name: 'Unblock Temporary', exact: true }).waitFor({ state: 'hidden' });
  await removed.getByRole('button', { name: 'Enter lobby' }).click();
  await removed.getByText('Live sync', { exact: true }).waitFor();
  await scorer.getByRole('button', { name: 'Manage Temporary' }).click();
  management = scorer.getByRole('dialog', { name: 'Manage Temporary' });
  await management.getByRole('button', { name: 'Remove player', exact: true }).click();
  await management.getByRole('button', { name: 'Confirm removal' }).click();
  await scorer.getByRole('button', { name: 'Manage Temporary' }).waitFor({ state: 'hidden' });
  await removed.context().close();

  await scorer.setViewportSize({ width: 1536, height: 695 });
  const openToss = async (page) => {
    await page.getByRole('button', { name: 'Toss Time', exact: true }).click();
    return page.getByRole('dialog', { name: 'Coin Toss' });
  };
  await scorer.emulateMedia({ reducedMotion: 'no-preference' });
  const toss = await openToss(scorer);
  const participantToss = await openToss(participant);
  await participantToss.getByText('Waiting for toss…').waitFor();
  assert.equal(await participantToss.getByRole('button', { name: 'Click to flip' }).count(), 0);
  const flip = toss.getByRole('button', { name: 'Click to flip', exact: true });
  await flip.waitFor();
  assert.equal(await toss.getByText(/Boundary Breakers|Cricket Commanders|^VS$|bats first/i).count(), 0);
  assert.equal(await toss.locator('img').count(), 2);
  await doubleSubmit(flip);
  const tossResult = toss.getByText(/^(HEADS|TAILS)$/);
  await toss.getByText('Flipping...').waitFor();
  assert.equal(await tossResult.count(), 0);
  await tossResult.waitFor();
  const outcome = (await tossResult.innerText()).trim();
  const face = outcome.toLowerCase();
  await participantToss.getByText(outcome, { exact: true }).waitFor().catch(async (error) => {
    console.error('Participant toss view:', await participantToss.innerText({ timeout: 1000 }).catch(() => ''), pageErrors);
    throw error;
  });
  await toss.getByRole('img', { name: new RegExp(`^${face}$`, 'i') }).evaluate((image) => image.decode());
  await screenshot(scorer, 'lobby-toss-time');
  await participantToss.getByRole('button', { name: 'Close toss modal' }).click();
  await toss.getByRole('button', { name: 'Close toss modal' }).click();
  await scorer.emulateMedia({ reducedMotion: 'reduce' });
  await (await openToss(scorer)).getByText(outcome, { exact: true }).waitFor();
  assert.equal(await flip.count(), 0);
  await toss.getByRole('button', { name: 'Close toss modal' }).click();
  await scorer.setViewportSize(layouts['mobile-portrait']);
  await scorer.getByRole('button', { name: 'Invite players' }).click();
  const invite = scorer.getByRole('dialog', { name: 'Invite players' });
  await invite.getByAltText('Scan to open the room invite').waitFor();
  await invite.getByRole('button', { name: 'Copy room code' }).click();
  assert.equal(await scorer.evaluate(() => navigator.clipboard.readText()), 'ABC123');
  await invite.getByRole('button', { name: 'Close' }).click();

  suspendedSockets.add(viewer);
  unavailableSnapshots.add(viewer);
  for (const [socket, { account }] of connections) {
    if (account === viewer) {
      const disconnected = connections.get(socket);
      connections.delete(socket);
      await socket.close({ code: 1011, reason: 'Test interruption' });
      if (disconnected?.presence) broadcastPresence(disconnected.presence.topic);
    }
  }
  await playerRow(scorer, 'B', 'Viewer').getByText('Disconnected', { exact: true }).waitFor();
  await participant.getByText('Reconnecting', { exact: true }).waitFor();
  await participant.context().setOffline(true);
  await participant.getByText('Disconnected', { exact: true }).waitFor();
  assert.ok(await participant.getByRole('button', { name: 'Ready up' }).isDisabled());
  assert.ok(await playerRow(participant, 'A', 'Aarav').isVisible());
  // A roster change while this participant is offline must arrive on reconnect.
  players.find((player) => player.user_id === viewer).ready = true;
  sendUpdate('score_room_players');
  const failedSnapshot = participant.waitForResponse((response) =>
    response.url().endsWith('/score_room_snapshot') && response.status() === 503);
  await participant.context().setOffline(false);
  await failedSnapshot;
  await participant.getByText('Reconnecting', { exact: true }).waitFor();
  unavailableSnapshots.delete(viewer);
  suspendedSockets.delete(viewer);
  await participant.getByText('Live sync', { exact: true }).waitFor({ timeout: 25000 });
  await playerRow(scorer, 'B', 'Viewer').getByText('Online', { exact: true }).waitFor();
  assert.equal(await participant.getByLabel('Your team').inputValue(), '2');
  await participant.getByRole('button', { name: 'Cancel ready' }).waitFor();
  await participant.getByRole('button', { name: 'Cancel ready' }).click();
  await playerRow(scorer, 'B', 'Viewer').getByText('Not Ready', { exact: true }).waitFor();

  const originalPlayers = players.slice();
  for (const theme of themes) {
    await toggleTheme(scorer, theme);
    room.team_size = 6;
    sendUpdate();
    for (const [layout, viewport] of Object.entries(layouts)) {
      await scorer.setViewportSize(viewport);
      await scorer.getByText('Cricket · 6 overs · 6v6', { exact: true }).waitFor();
      await scorer.evaluate(() => window.scrollTo(0, 0));
      await noOverflow(scorer);
      const first = await roster(scorer, 'A').boundingBox();
      const second = await roster(scorer, 'B').boundingBox();
      assert.equal(first.y === second.y, viewport.width >= 660, layout);
      await screenshot(scorer, 'lobby-' + theme + '-' + layout, layout.startsWith('mobile-'));

      for (let size = 4; size <= 15; size += 1) {
        room.team_size = size;
        sendUpdate();
        await scorer.getByText(`Cricket · 6 overs · ${size}v${size}`, { exact: true }).waitFor();
        assert.equal(await roster(scorer, 'A').getByRole('listitem').count(), size);
        assert.equal(await roster(scorer, 'B').getByRole('listitem').count(), size);
        await noOverflow(scorer);
      }
      room.team_size = 6;
      sendUpdate();
    }
  }

  const longName = 'MaximumLengthPlayerNameWithoutAnySpaces';
  room.team_size = 15;
  while (players.filter((player) => player.team === 1).length < 15) {
    players.push({ id: 'filler-a-' + players.length, user_id: null, team: 1, display_name: longName, ready: true });
  }
  while (players.filter((player) => player.team === 2).length < 15) {
    players.push({ id: 'filler-b-' + players.length, user_id: null, team: 2, display_name: longName, ready: false });
  }
  sendUpdate('score_room_players');
  const watcher = await open(spectator);
  await goto(watcher, '/score-room/join?code=ABC123');
  await watcher.getByLabel('Join as').selectOption('1');
  await watcher.getByRole('button', { name: 'Enter lobby' }).click();
  await watcher.getByText('Team is full', { exact: true }).waitFor();
  const originalName = room.team_a;
  room.team_a = longName;
  sendUpdate();
  for (const theme of themes) {
    await toggleTheme(scorer, theme);
    for (const viewport of [...Object.values(layouts), { width: 320, height: 568 }]) {
      await scorer.setViewportSize(viewport);
      await roster(scorer, 'B').getByText('15/15 joined').waitFor();
      assert.ok(await scorer.getByRole('button', { name: 'Add Guest', exact: true }).isDisabled());
      await noOverflow(scorer);
    }
  }
  players.splice(0, players.length, ...originalPlayers);
  room.team_size = 6;
  room.team_a = originalName;
  sendUpdate();
  await roster(scorer, 'B').getByText('2/6 joined').waitFor();
  await scorer.setViewportSize(layouts['mobile-portrait']);

  await scorer.getByRole('button', { name: 'Start Match', exact: true }).click();
  const lineup = scorer.getByRole('dialog', { name: 'Start Match' });
  const start = lineup.getByRole('button', { name: 'Start live scoring' });
  assert.ok(await start.isDisabled());
  await lineup.getByLabel('Striker', { exact: true }).selectOption('host-player');
  await lineup.getByLabel('Non-striker', { exact: true }).selectOption('guest-1');
  await lineup.getByLabel('Opening bowler').selectOption(viewer);
  await doubleSubmit(start);
  await Promise.all([scorer.waitForURL('**/live'), participant.waitForURL('**/live')]);
  await goto(watcher, '/score-room/join?code=ABC123');
  await watcher.getByRole('button', { name: 'Enter lobby' }).click();
  await watcher.waitForURL('**/live');
  await watcher.getByText('Watching confirmed match updates').waitFor();
  const liveToss = await openToss(watcher);
  await liveToss.getByText(outcome, { exact: true }).waitFor();
  await liveToss.getByRole('button', { name: 'Close toss modal' }).click();
  assert.equal(await watcher.getByRole('button', { name: '4', exact: true }).count(), 0);
  await scorer.getByRole('button', { name: '4', exact: true }).filter({ visible: true }).click();
  await watcher.getByText('4/0', { exact: true }).waitFor();
  const chart = watcher.getByRole('region', { name: 'Match progression' });
  await chart.locator('[data-innings-line="1"]').waitFor();
  await chart.getByText(/4 runs · 0 wickets · 0 extras/).waitFor();
  await watcher.getByRole('button', { name: 'Scorecard', exact: true }).click();
  await assertCrest(watcher.getByRole('heading', { name: /Boundary Breakers.*4\/0/ }), 'boundary_breakers');
  await watcher.getByRole('button', { name: 'Commentary', exact: true }).click();
  const commentary = watcher.getByRole('region', { name: 'Over commentary' });
  await commentary.getByRole('heading', { name: 'Over 1', exact: true }).waitFor();
  await commentary.getByText(/scored 4 runs so far/).waitFor();
  await commentary.getByText('1 four', { exact: true }).waitFor();
  await scorer.getByRole('button', { name: 'Undo', exact: true }).filter({ visible: true }).click();
  await scorer.getByRole('button', { name: 'Confirm undo' }).click();
  await watcher.getByText('0/0', { exact: true }).first().waitFor();
  await commentary.getByText(/summary will appear after the first delivery/).waitFor();
  await watcher.getByRole('button', { name: 'Live', exact: true }).click();
  await chart.getByText('The chart starts with the first delivery.', { exact: true }).waitFor();

  players.push(
    { id: 'extra-a', user_id: null, team: 1, display_name: 'Ishaan' },
    { id: 'extra-b', user_id: null, team: 2, display_name: 'Leena' },
  );
  function seedInnings(innings, balls, batter, bowler) {
    let runs = 0;
    let wickets = 0;
    let legalBalls = 0;
    for (const ball of balls) {
      const sequence = deliveries.length + 1;
      const legal = ball !== 'WD';
      const kind = ball === 'W' ? 'wicket' : legal ? 'run' : 'wide';
      const batRuns = Number.isInteger(ball) ? ball : 0;
      const totalRuns = legal ? batRuns : 1;
      deliveries.push({
        sequence, innings, id: 'chart-fixture-' + sequence, active: true, legal, kind,
        batter_id: batter, bowler_id: bowler, bat_runs: batRuns, total_runs: totalRuns,
      });
      runs += totalRuns;
      wickets += Number(kind === 'wicket');
      legalBalls += Number(legal);
    }
    return { runs, wickets, legalBalls };
  }
  const first = seedInnings(1, [
    4, 2, 0, 4, 2, 1, 'WD', 1, 1, 6, 'W', 0, 0, 0, 0, 4, 2, 1, 1,
    1, 1, 4, 6, 0, 0, 4, 1, 4, 2, 1, 2, 2, 4, 1, 4, 4, 1,
  ], 'host-player', viewer);
  const chase = seedInnings(2, [
    0, 0, 4, 1, 1, 4, 'WD', 4, 0, 4, 6, 'W', 1,
    0, 0, 4, 1, 1, 4, 0, 4, 4, 0, 1, 2,
  ], viewer, 'host-player');
  const target = first.runs + 1;
  Object.assign(room, {
    status: 'live', innings: 2, target, first_runs: first.runs, first_wickets: first.wickets,
    runs: chase.runs, wickets: chase.wickets, legal_balls: chase.legalBalls,
    striker_id: viewer, non_striker_id: 'guest-2', bowler_id: 'host-player',
  });
  sendUpdate();
  await chart.locator('[data-innings-line="2"]').waitFor();
  assert.equal(await chart.locator('[data-wicket-marker]').count(), 2);
  assert.equal(await chart.locator('[data-target-line]').count(), 1);
  await chart.getByText(((target - chase.runs) * 6 / (36 - chase.legalBalls)).toFixed(2), { exact: true }).waitFor();
  await chart.getByRole('button', { name: 'Over 2', exact: true }).hover();
  await chart.getByRole('heading', { name: 'Over 2 breakdown' }).waitFor();
  assert.equal(await chart.getByText(/1 wicket · 1 extra/).count(), 2);
  await chart.getByRole('button', { name: 'Over 2', exact: true }).click();
  await chart.getByRole('button', { name: 'Over 2', exact: true }).press('ArrowRight');
  await chart.getByRole('heading', { name: 'Over 3 breakdown' }).waitFor();
  await chart.getByRole('button', { name: 'Next over', exact: true }).click();
  await chart.getByRole('heading', { name: 'Over 4 breakdown' }).waitFor();
  for (const theme of themes) {
    await toggleTheme(watcher, theme);
    for (const viewport of [layouts['mobile-landscape'], layouts.tablet]) {
      await watcher.setViewportSize(viewport);
      await noOverflow(watcher);
    }
    for (const [view, viewport] of [['mobile', { width: 320, height: 740 }], ['desktop', { width: 1536, height: 695 }]]) {
      await watcher.setViewportSize(viewport);
      await watcher.evaluate(() => window.scrollTo(0, 0));
      await noOverflow(watcher);
      await screenshot(watcher, 'live-worm-' + theme + '-' + view, view === 'mobile');
    }
  }
  await scorer.setViewportSize({ width: 320, height: 740 });
  await noOverflow(scorer);
  await scorer.setViewportSize({ width: 1536, height: 695 });
  await toggleTheme(scorer, 'amoled-black');
  await scorer.getByRole('heading', { name: 'Scorer console' }).waitFor();
  await scorer.getByRole('region', { name: 'Match progression' }).locator('[data-innings-line="2"]').waitFor();
  await scorer.evaluate(() => window.scrollTo(0, 0));
  await noOverflow(scorer);
  await screenshot(scorer, 'live-worm-scorer-amoled');
  await watcher.getByRole('button', { name: 'Commentary', exact: true }).click();
  await commentary.getByRole('heading', { name: 'Over 4', exact: true }).waitFor();
  await commentary.getByText('Second innings', { exact: true }).waitFor();
  assert.equal(await commentary.getByRole('heading', { level: 3 }).count(), 1);
  await screenshot(watcher, 'live-over-commentary');
  await watcher.setViewportSize(layouts['mobile-portrait']);
  Object.assign(room, { status: 'finished', runs: target });
  sendUpdate();
  const result = watcher.getByRole('heading', { name: 'Match complete' }).locator('..');
  await result.getByText(/won by/).waitFor().catch(async (error) => {
    console.error('Match result view:', await watcher.locator('[data-score-room]').innerText({ timeout: 1000 }).catch(() => ''), pageErrors);
    throw error;
  });
  await assertCrest(result, 'boundary_breakers');
  await assertCrest(result, 'cricket_commanders');
  await watcher.reload({ waitUntil: 'domcontentloaded' });
  await result.getByText(/won by/).waitFor();
  await goto(scorer, '/score-room');
  const history = scorer.getByRole('link', { name: matchName });
  await assertCrest(history, 'boundary_breakers');
  await assertCrest(history, 'cricket_commanders');
  await goto(scorer, '/more');
  await scorer.getByRole('link', { name: 'Player Passport' }).click();
  await scorer.getByRole('heading', { name: 'Career batting' }).waitFor();
  await scorer.getByRole('heading', { name: 'Match history' }).waitFor();
  const expectCalls = (name, count, account) => {
    const matching = calls.filter((call) => call.operation === 'score_room_' + name && (!account || call.account === account));
    assert.equal(matching.length, count, 'RPC count for ' + name);
    return matching;
  };
  assert.equal(expectCalls('create', 1)[0].args.p_team_a, 'Boundary Breakers');
  assert.equal(expectCalls('create', 1)[0].args.p_team_b, 'Cricket COMMANDERS');
  assert.equal(expectCalls('join', 1, viewer)[0].args.p_team, 2);
  expectCalls('add_guest', 2);
  expectCalls('ready', 2);
  expectCalls('switch_team', 2);
  expectCalls('manage_player', 7);
  expectCalls('block_player', 1);
  expectCalls('unblock_player', 1);
  expectCalls('save_toss', 1, host);
  expectCalls('start', 1);
  expectCalls('record', 1);
  expectCalls('undo', 1);
  await participant.getByRole('link', { name: 'Go back' }).click();
  await participant.waitForURL('**/score-room');
  const roomTopics = () => [...connections.values()]
    .filter(({ account }) => account === viewer)
    .flatMap(({ topics }) => [...topics.keys()].filter((topic) => topic.startsWith('realtime:score')));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (!roomTopics().length) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.deepEqual(roomTopics(), [], 'Room subscriptions after client navigation');
  assert.deepEqual(pageErrors, []);
  console.log('ScoreRoom passed: both themes and responsive layouts, invites, roster management, presence, reconnect, scoring, the interactive live worm chart, scorecard, history and result.');
  console.log('Screenshots: ' + screenshots);
} finally {
  await browser.close();
}
