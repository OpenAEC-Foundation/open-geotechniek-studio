import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const out = new URL('../apps/desktop/dist-platform/', import.meta.url);
const html = await readFile(new URL('index.html', out), 'utf8');
assert(!/openaec-analytics-loader|open-aec\.com\/shared\/analytics/.test(html), 'Analytics in managed HTML');
assert(!/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i.test(html), 'Inline script in managed HTML');
for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert(!url.startsWith('/'), `Absolute asset path: ${url}`);
const definitions = JSON.parse(await readFile(new URL('mcp-tools.json', out), 'utf8'));
const source = JSON.parse(await readFile(new URL('../apps/desktop/src/mcp/mcp-tools.json', import.meta.url), 'utf8'));
assert.deepEqual(definitions, source);
assert.equal(new Set(definitions.map(d => d.name)).size, definitions.length);
for (const d of definitions) {
  assert(d.name.startsWith('geotechniek_'));
  assert.equal(typeof d.bevestigen, 'boolean');
  assert.equal(d.inputSchema.additionalProperties, false);
}
const assets = await readdir(new URL('assets/', out));
assert(assets.some(name => /^studioTools-.*\.js$/.test(name)), 'Missing lazy shared Studio operations');
console.log(`Platform verified: relative assets, no analytics/inline scripts, ${definitions.length} tool definitions and lazy shared operations (${fileURLToPath(out)})`);
