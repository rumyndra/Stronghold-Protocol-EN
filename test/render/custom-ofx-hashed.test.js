// [CUSTOM 2026-11-26] (owner: "why was it set to ask the server each time if it could use it or not" — "yes") the official
// operator effects load from content-hashed URLs (kept a year, never revalidated) when the server lists their hashes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadOfxHashes, ofxUrl } from '../../public/js/render/ofx/player.js';

test('ofxUrl: hashed when the hash is known, else the plain URL; other folders untouched', async () => {
  assert.equal(ofxUrl('/assets/ofx/', 'docs', 'thorn2', '.json'), '/assets/ofx/thorn2.json', 'before the list: plain');
  await loadOfxHashes(async (url) => ({ ok: url === '/data/ofx-hashes.json', json: async () => ({ docs: { thorn2: '0123456789abcdef' }, tex: { glow_01: 'fedcba9876543210' } }) }));
  assert.equal(ofxUrl('/assets/ofx/', 'docs', 'thorn2', '.json'), '/assets/~0123456789abcdef/ofx/thorn2.json');
  assert.equal(ofxUrl('/assets/ofx/', 'tex', 'glow_01', '.webp'), '/assets/~fedcba9876543210/ofx/tex/glow_01.webp');
  assert.equal(ofxUrl('/assets/ofx/', 'docs', 'nohash', '.json'), '/assets/ofx/nohash.json');
  assert.equal(ofxUrl('/other/', 'docs', 'thorn2', '.json'), '/other/thorn2.json');
});

test('server: /data/ofx-hashes.json from the asset index; the index lists a folder\'s hashes', () => {
  const st = readFileSync(new URL('../../server/http/static.js', import.meta.url), 'utf8');
  assert.match(st, /if \(decoded === '\/data\/ofx-hashes\.json'\)/);
  assert.match(st, /assetIndex\.hashesUnder\('assets\/ofx\/'\)/);
  const idx = readFileSync(new URL('../../server/http/assetIndex.js', import.meta.url), 'utf8');
  assert.match(idx, /hashesUnder\(prefix\) \{/);
  const pl = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  // ([CUSTOM 2026-11-30] owner: "Do 1") the server's cache policy decides, hashed or plain (was `cache: 'no-cache'` when plain)
  assert.match(pl, /\.then\(\(\) => fetch\(ofxUrl\(this\.base, 'docs', key, '\.json'\)\)\)/);
  assert.doesNotMatch(pl, /fetch\([^)\n]*\{ cache: 'no-cache' \}/);
  assert.match(st, /cacheControl: SWR_LIST_CACHE, key: `ofxh:\$\{gen\}`/);
});
