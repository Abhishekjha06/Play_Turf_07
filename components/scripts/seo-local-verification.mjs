// Run the SEO tests against the actual generators, edge handler and SPA with
// a small isolated public catalog. The production artifacts are never written.
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, rm, symlink, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createVite } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const storage = join(root, '.wrangler');
await mkdir(storage, { recursive: true });
const scratch = await mkdtemp(join(storage, 'seo-qa-'));
const app = join(scratch, 'components');
const dependencyLink = join(app, 'node_modules');
const sample = [
  ['turf_1', 'Greenfield Arena', 'Bangalore', 'Indiranagar', ['Football']],
  ['qa_blr', 'Bangalore Verification Turf', 'Bangalore', 'Whitefield', ['Football', 'Futsal']],
  ['qa_del', 'Delhi Verification Turf', 'Delhi', 'Dwarka', ['Football', 'Futsal']],
  ['qa_mum', 'Mumbai Verification Turf', 'Mumbai', 'Powai', ['Cricket']],
].map(([id, name, city, locality, sports]) => ({
  id, name, city, locality, status: 'published',
  address: `${locality}, ${city}`, image: '/og-image.jpg',
  price_per_hour: 1200, description: 'Synthetic venue for isolated SEO verification.',
  timing: '06:00 AM – 10:00 PM', sport_types: sports, amenities: ['Floodlights'],
  gallery: [], lat: 12.97, lng: 77.59, rating: 0, is_popular: true,
  updated_at: '2026-12-31T00:00:00Z',
}));

const fixture = createServer((req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1');
  const headers = {
    'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
    'content-type': 'application/json',
  };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, headers).end();
    return;
  }
  const rows = pathname === '/rest/v1/turfs' || pathname === '/rest/v1/seo_public_turfs'
    ? sample.filter((row) => ['id', 'city', 'status'].every((column) => {
      const filter = searchParams.get(column);
      return !filter?.startsWith('eq.') || row[column] === filter.slice(3);
    }))
    : [];
  if (req.headers.accept?.includes('vnd.pgrst.object')) {
    res.writeHead(rows.length === 1 ? 200 : 406, headers).end(JSON.stringify(rows[0] ?? { code: 'PGRST116', message: 'No matching row' }));
  } else {
    res.writeHead(200, headers).end(JSON.stringify(rows));
  }
});

function run(script, args, env) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd: app, env, stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolveRun() : reject(new Error(`${script} exited with ${code}`)));
  });
}

let vite;
try {
  await new Promise((ready, reject) => {
    fixture.once('error', reject);
    fixture.listen(0, '127.0.0.1', ready);
  });
  const suffix = /^(?:supabase_.*\.sql|vercel\.json|wrangler\.jsonc|package\.json)$/;
  const rootFiles = (await readdir(root)).filter((name) => suffix.test(name));
  await Promise.all([
    ...['api', 'assets', 'server', ...rootFiles].map((name) => cp(join(root, name), join(scratch, name), { recursive: true })),
    cp(join(root, 'components'), app, {
      recursive: true,
      filter: (source) => !['node_modules', 'dist', 'dev-dist', 'audit-results'].includes(source.split(sep).at(-1))
        && !source.split(sep).at(-1).startsWith('.env'),
    }),
  ]);
  await symlink(join(root, 'components', 'node_modules'), dependencyLink, process.platform === 'win32' ? 'junction' : 'dir');
  const testEnv = {
    VITE_SUPABASE_URL: 'http://127.0.0.1:' + fixture.address().port,
    VITE_SUPABASE_ANON_KEY: 'sb_publishable_local_seo_fixture',
    VITE_SEO_ENGINE_ENABLED: 'false', VITE_SITE_ORIGIN: 'https://play-turf.in',
    SEO_REQUIRE_VENUES: 'true',
  };
  const env = { ...process.env, ...testEnv };
  await run('scripts/generate-agent-content.mjs', [], env);
  await run('scripts/generate-sitemap.mjs', [], env);
  Object.assign(process.env, testEnv);
  process.chdir(app);
  vite = await createVite({ root: app, cacheDir: join(scratch, 'vite-cache'), server: { host: '127.0.0.1', port: 0 } });
  await vite.listen();
  env.PARITY_BASE_URL = vite.resolvedUrls.local[0];
  await run('node_modules/vitest/vitest.mjs', ['run', ...process.argv.slice(2)], env);
} finally {
  await vite?.close();
  process.chdir(root);
  fixture.closeAllConnections();
  if (fixture.listening) await new Promise((done) => fixture.close(done));
  await unlink(dependencyLink).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  const temporaryName = relative(storage, resolve(scratch));
  if (!isAbsolute(temporaryName) && /^seo-qa-[^/\\]+$/.test(temporaryName)) {
    await rm(scratch, { recursive: true, force: true });
  }
}
