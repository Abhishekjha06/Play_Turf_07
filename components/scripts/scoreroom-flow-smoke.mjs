// Start Vite with VITE_SUPABASE_URL=https://score-room-test.invalid before running.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath:
    process.env.SCOREROOM_CHROME ??
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const origin = process.env.SCOREROOM_TEST_ORIGIN ?? 'http://127.0.0.1:4177';
const host = '00000000-0000-4000-8000-000000000001';
const viewer = '00000000-0000-4000-8000-000000000002';
const id = '00000000-0000-4000-8000-000000000004';
const calls = [];
const room = {
  id,
  code: 'ABC123',
  name: 'Friday Cricket',
  team_a: 'Titans',
  team_b: 'Owls',
  host_id: host,
  scorer_id: host,
  max_overs: 6,
  team_size: 2,
  innings: 1,
  status: 'lobby',
  runs: 0,
  wickets: 0,
  legal_balls: 0,
  extras: 0,
  version: 0,
};
const players = [
  { id: 'batter-a', user_id: host, team: 1, display_name: 'Host', ready: true },
  { id: 'batter-b', team: 1, display_name: 'Partner', ready: true },
  { id: 'bowler-a', team: 2, display_name: 'Bowler', ready: true },
  { id: 'bowler-b', team: 2, display_name: 'Second bowler', ready: true },
];
const deliveries = [];
const subscriptions = new Map();
function sendScoreUpdate() {
  for (const [socket, topic] of subscriptions) {
    socket.send(
      JSON.stringify([
        null,
        null,
        topic,
        'postgres_changes',
        {
          ids: [1],
          data: {
            schema: 'public',
            table: 'score_rooms',
            type: 'UPDATE',
            commit_timestamp: new Date().toISOString(),
            columns: [],
            record: { id },
          },
        },
      ]),
    );
  }
}
async function open(account) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  const user = {
    id: account,
    aud: 'authenticated',
    role: 'authenticated',
    user_metadata: { name: account === host ? 'Host' : 'Viewer' },
  };
  if (account)
    await context.addInitScript((user) => {
      localStorage.setItem(
        'playturf.auth',
        JSON.stringify({
          access_token: 'test-token',
          refresh_token: 'test-refresh',
          token_type: 'bearer',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user,
        }),
      );
    }, user);
  await context.routeWebSocket('wss://score-room-test.invalid/**', (socket) => {
    socket.onClose(() => subscriptions.delete(socket));
    socket.onMessage((message) => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(String(message));
      if (event === 'phx_join') {
        subscriptions.set(socket, topic);
        const filters = payload.config.postgres_changes.map(
          (filter, index) => ({ ...filter, id: index + 1 }),
        );
        socket.send(
          JSON.stringify([
            joinRef,
            ref,
            topic,
            'phx_reply',
            { status: 'ok', response: { postgres_changes: filters } },
          ]),
        );
      } else if (event === 'heartbeat' || event === 'phx_leave') {
        if (event === 'phx_leave') subscriptions.delete(socket);
        socket.send(
          JSON.stringify([
            joinRef,
            ref,
            topic,
            'phx_reply',
            { status: 'ok', response: {} },
          ]),
        );
      }
    });
  });
  await context.route('https://score-room-test.invalid/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const operation = path.split('/').at(-1);
    const args = route.request().postDataJSON();
    if (operation.startsWith('score_room_'))
      calls.push({ account, operation, args });
    let result = null;
    switch (operation) {
      case 'user':
        result = user;
        break;
      case 'score_rooms':
        result = [room];
        break;
      case 'score_room_snapshot':
        result = { room, players, deliveries };
        break;
      case 'score_room_create':
        result = id;
        break;
      case 'score_room_join':
        result = id;
        break;
      case 'score_room_start':
        Object.assign(room, {
          status: 'live',
          version: 1,
          striker_id: args.p_striker,
          non_striker_id: args.p_non_striker,
          bowler_id: args.p_bowler,
        });
        break;
      case 'score_room_record':
        assert.equal(account, host);
        assert.equal(args.p_room, id);
        assert.equal(args.p_version, room.version);
        Object.assign(room, {
          runs: room.runs + args.p_completed_runs,
          legal_balls: room.legal_balls + 1,
          version: room.version + 1,
        });
        deliveries.push({
          id: args.p_client_id,
          innings: 1,
          sequence: 1,
          active: true,
          legal: true,
          kind: args.p_kind,
          batter_id: room.striker_id,
          bowler_id: room.bowler_id,
          bat_runs: args.p_bat_runs,
          total_runs: args.p_completed_runs,
        });
        result = room;
        break;
      case 'score_room_undo':
        deliveries.pop();
        Object.assign(room, {
          runs: 0,
          legal_balls: 0,
          version: room.version + 1,
        });
        result = room;
        break;
      default:
        result = [];
    }
    await route.fulfill({
      json: result,
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(15000);
  page.on('pageerror', (error) => console.error(error.message));
  return page;
}

try {
  const guest = await open(null);
  await guest.goto(origin + '/score-room/join?code=ABC123', {
    waitUntil: 'domcontentloaded',
  });
  await guest
    .getByRole('heading', { name: 'Join match room' })
    .waitFor()
    .catch(async (error) => {
      console.error(await guest.locator('body').innerText());
      throw error;
    });
  assert.equal(await guest.getByLabel(/room code/i).inputValue(), 'ABC123');
  await guest.getByRole('link', { name: 'Sign in' }).click();
  await guest.waitForURL('**/login');
  assert.equal(
    await guest.evaluate(() => history.state.usr.from),
    '/score-room/join?code=ABC123',
  );

  const scorer = await open(host);
  await scorer.goto(origin + '/score-room', { waitUntil: 'domcontentloaded' });
  await scorer.getByRole('link', { name: 'Create room' }).click();
  await scorer.getByRole('button', { name: 'Configure match' }).click();
  await scorer.getByRole('button', { name: 'Create & invite' }).click();
  await scorer.getByRole('button', { name: 'Enter lobby' }).click();
  await scorer
    .getByRole('combobox', { name: /^Striker/i })
    .selectOption('batter-a')
    .catch(async (error) => {
      console.error(
        await scorer.locator('body').innerText(),
        calls.map((c) => c.operation),
      );
      throw error;
    });
  await scorer
    .getByRole('combobox', { name: /^Non-striker/i })
    .selectOption('batter-b');
  await scorer.getByLabel('Opening bowler').selectOption('bowler-a');
  await scorer.getByRole('button', { name: 'Start live scoring' }).click();
  await scorer.waitForURL('**/live');

  const watcher = await open(viewer);
  await watcher.goto(origin + '/score-room/join?code=ABC123', {
    waitUntil: 'domcontentloaded',
  });
  await watcher.getByRole('button', { name: 'Enter lobby' }).click();
  await watcher.waitForURL('**/live');
  await watcher.getByText('Watching confirmed match updates').waitFor();
  await watcher.getByText('ABC123 · Synced', { exact: true }).waitFor();
  assert.equal(
    await watcher.getByRole('button', { name: '4', exact: true }).count(),
    0,
  );
  await scorer
    .getByRole('button', { name: '4', exact: true })
    .filter({ visible: true })
    .click();
  await scorer.getByText('4/0', { exact: true }).waitFor();
  sendScoreUpdate();
  await watcher.getByText('4/0', { exact: true }).waitFor();
  await scorer
    .getByRole('button', { name: 'Undo', exact: true })
    .filter({ visible: true })
    .click();
  await scorer.getByRole('button', { name: 'Confirm undo' }).click();
  await scorer.getByText('0/0', { exact: true }).waitFor();
  sendScoreUpdate();
  await watcher.getByText('0/0', { exact: true }).waitFor();
  await watcher.reload({ waitUntil: 'domcontentloaded' });
  await watcher.getByText('0/0', { exact: true }).waitFor();
  for (const page of [scorer, watcher]) {
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      390,
    );
  }
  for (const operation of [
    'create',
    'join',
    'start',
    'snapshot',
    'record',
    'undo',
  ]) {
    assert.ok(
      calls.some((call) => call.operation === 'score_room_' + operation),
      operation,
    );
  }
  console.log(
    'Mobile flow passed: invite return, create, lineup, start, late spectator, scoring, refresh, undo, reload and REST call assertions.',
  );
} finally {
  await browser.close();
}
