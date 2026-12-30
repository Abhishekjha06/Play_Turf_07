// Production assets + the real edge HTML handler; no dev transforms or API mocks.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { readBuildEnv } from './read-build-env.mjs';
const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, '../..');
const dist = resolve(root, process.env.AUDIT_DIST || 'components/dist');
const env = readBuildEnv();
const handler = require('../../server/serve-seo.cjs')({
  content: JSON.parse(readFileSync(resolve(root, 'api/agent-content.json'), 'utf8')),
  seoConfig: JSON.parse(readFileSync(resolve(root, 'api/seo-config.json'), 'utf8')),
  env, getIndexHtml: async () => readFileSync(resolve(dist, 'index.html'), 'utf8'),
});
const mime = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.json':'application/json', '.webmanifest':'application/manifest+json', '.webp':'image/webp', '.png':'image/png', '.svg':'image/svg+xml', '.xml':'application/xml', '.txt':'text/plain', '.jpg':'image/jpeg', '.ico':'image/x-icon' };
createServer(async (req, res) => {
  const end = res.end.bind(res);
  res.end = (body) => {
    const type = String(res.getHeader('Content-Type') || '');
    if (body && /text\/|javascript|json|xml/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      return end(gzipSync(body));
    }
    return end(body);
  };
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = resolve(dist, '.' + pathname);
  if (pathname !== '/' && file.startsWith(dist + sep) && existsSync(file) && extname(file)) {
    res.setHeader('Cache-Control', /-[\w-]{8}\./.test(pathname) ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate');
    res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
    res.end(readFileSync(file)); return;
  }
  try { await handler(req,res); } catch (e) { console.error(e); res.statusCode=500; res.end('Preview error'); }
}).listen(Number(process.env.AUDIT_PORT || 4173), '127.0.0.1', () => console.log('Production preview ready'));
