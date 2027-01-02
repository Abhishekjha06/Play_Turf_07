import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { describeInvitation, inviteUrl } from '@/scoreroom/invitation.shared.mjs';

const require = createRequire(import.meta.url);
const createSeoHandler = require('../../../server/serve-seo.cjs');
const room = {
  is_public: true,
  name: 'Friday "Final" <match>',
  team_a: 'Blue Flame XI',
  team_b: 'Firestorm XI',
  team_size: 6,
  max_overs: 8,
  host_name: 'Aarav',
};
const index = '<html><head><title>PlayTurf</title><meta property="og:image" content="/old.jpg"></head><body><div id="root"></div></body></html>';

async function serve(path: string, userAgent = 'WhatsApp', rows: unknown[] | null = [room]) {
  const fetchPreview = vi.fn(async () => Response.json(rows ?? { message: 'Unavailable' }, { status: rows ? 200 : 503 }));
  vi.stubGlobal('fetch', fetchPreview);
  const renderScoreRoomImage = vi.fn(async () => new Uint8Array([137, 80, 78, 71]));
  const handler = createSeoHandler({
    content: {},
    seoConfig: { origin: 'https://play-turf.in' },
    env: { SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'sb_publishable_fixture' },
    getIndexHtml: async () => index,
    renderScoreRoomImage,
  });
  const headers = new Headers();
  let body: string | Uint8Array | undefined;
  const response = {
    statusCode: 200,
    setHeader: (name: string, value: string) => headers.set(name, value),
    end: (data?: string | Uint8Array) => { body = data; },
  };
  await handler({ method: 'GET', url: path, headers: { 'user-agent': userAgent, accept: '*/*' } }, response);
  return { body, headers, status: response.statusCode, fetchPreview, renderScoreRoomImage };
}

afterEach(() => vi.unstubAllGlobals());

it.each(['WhatsApp', 'Discordbot', 'TelegramBot', 'facebookexternalhit', 'Mozilla/5.0'])(
  'serves the public invite and its SPA shell to %s',
  async (userAgent) => {
    const { body, headers, status, fetchPreview } = await serve('/score-room/join/?code=abc123&join=1', userAgent);
    expect(status).toBe(200);
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(body).toContain('<meta property="og:title" content="Blue Flame XI vs Firestorm XI | PlayTurf ScoreRoom">');
    expect(body).toContain('Friday &quot;Final&quot; &lt;match&gt;');
    expect(body).toContain('6v6 cricket');
    expect(body).toContain('https://play-turf.in/score-room/join/?code=ABC123');
    expect(body).toContain('<meta property="og:image" content="https://play-turf.in/score-room/invite-image.png?code=ABC123">');
    expect(body).toContain('<meta property="og:image:width" content="1200">');
    expect(body).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(body).toContain('<div id="root"></div>');
    expect(body).not.toContain('/old.jpg');
    expect(body).not.toContain('&join=1');
    expect(fetchPreview).toHaveBeenCalledWith('https://fixture.invalid/rest/v1/rpc/score_room_invite_preview?p_code=ABC123',
      expect.objectContaining({ headers: { apikey: 'sb_publishable_fixture' } }));
  },
);

it.each([{ rows: [] }, { rows: [{ ...room, is_public: false }] }, { rows: null }])(
  'serves a generic card when public details are unavailable',
  async ({ rows }) => {
    const { body } = await serve('/score-room/join/?code=ABC123', 'Discordbot', rows);
    expect(body).toContain('Private ScoreRoom invitation | PlayTurf');
    expect(body).toContain('<meta property="og:image" content="https://play-turf.in/score-room/invite-image.png">');
    expect(body).not.toContain('Aarav');
    expect(body).not.toContain('Blue Flame XI');
    expect(body).not.toContain('6v6');
  },
);

it('loads the same public projection for the image and uses the private card without a code', async () => {
  const publicImage = await serve('/score-room/invite-image.png?code=ABC123');
  expect(publicImage.headers.get('content-type')).toBe('image/png');
  expect(publicImage.renderScoreRoomImage).toHaveBeenCalledWith(expect.objectContaining({
    visibility: 'Public Room',
    match: expect.objectContaining({ host: 'Aarav', format: '6v6' }),
  }));
  const privateImage = await serve('/score-room/invite-image.png');
  expect(privateImage.fetchPreview).not.toHaveBeenCalled();
  expect(privateImage.renderScoreRoomImage).toHaveBeenCalledWith(expect.objectContaining({ match: null }));
  expect(describeInvitation({ ...room, is_public: false }).message).not.toContain(room.team_a);
  expect(inviteUrl('https://play-turf.in', 'ABC123').href).toBe('https://play-turf.in/score-room/join/?code=ABC123');
});
