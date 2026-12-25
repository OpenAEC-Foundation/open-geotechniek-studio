// Local, synthetic host for manual verification of the opaque-origin platform bundle.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const app = resolve(root, 'apps/desktop/dist-platform');
const harness = resolve(root, 'tests/platform');
const types = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.ttf':'font/ttf', '.png':'image/png' };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const base = url.pathname.startsWith('/app/') ? app : harness;
  const name = decodeURIComponent(url.pathname.startsWith('/app/') ? url.pathname.slice(5) : url.pathname.slice(1)) || 'index.html';
  const path = resolve(base, name);
  if (!path.startsWith(base + sep)) { res.writeHead(403).end(); return; }
  try {
    let body = await readFile(path);
    if (path === resolve(app, 'index.html')) body = Buffer.from(body.toString().replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="connect-src &apos;none&apos;; form-action &apos;none&apos;"><script src="/test-host.js"></script>'));
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('Build first: cd apps/desktop && npm run build:platform'); }
}).listen(3022, '127.0.0.1', () => console.log('Sandbox/Docs test: http://127.0.0.1:3022 (synthetic files only)'));
