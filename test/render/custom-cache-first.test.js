// [CUSTOM 2026-11-30] (owner: "What changes would need to happen where the server is only needed to download fresh data …
// and not have to check with server when it's needed" → "Do 1") a file the phone already holds is used without waiting on
// the server: plain asset URLs and the served asset lists answer stale-while-revalidate, and no asset fetch forces a
// revalidation (`cache: 'no-cache'`) — maps, effects, the art lists, the board tiles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('server: plain /assets/ (and /media/) files and the asset lists are stale-while-revalidate; code and data stay no-cache', () => {
  const files = read('server/http/files.js');
  assert.match(files, /export const SWR_ASSET_CACHE = 'public, max-age=0, stale-while-revalidate=2592000';/);
  assert.match(files, /export const SWR_LIST_CACHE = 'public, max-age=0, stale-while-revalidate=604800';/);
  assert.match(files, /if \(mountName === 'public' && segments\.length > 1 && segments\[0\] === 'assets'\) return SWR_ASSET_CACHE;\n\s+return 'no-cache';/);
  // [CUSTOM 2026-12-19] (owner: "tidal caster: missing splash sound effect on attack hit") the generated tables the code reads stay no-cache
  assert.match(files, /segments\[segments\.length - 1\]\.startsWith\('_'\)\) return 'no-cache';\n\s+if \(mountName === 'public' && segments\.length > 1 && segments\[0\] === 'assets'\) return SWR_ASSET_CACHE;/);
  const st = read('server/http/static.js');
  assert.equal((st.match(/cacheControl: SWR_LIST_CACHE/g) || []).length, 2, 'ofx-hashes and the three manifest views');
});

test('client: no asset fetch forces a revalidation', () => {
  for (const p of ['public/js/render/board3d/load.js', 'public/js/render/board3d/platformClone.js', 'public/js/render/boardArt.js',
    'public/js/assets.js', 'public/js/render/ofx/battle.js', 'public/js/render/ofx/player.js']) {
    assert.doesNotMatch(read(p), /fetch\([^)\n]*\{ cache: 'no-cache'/, p);
  }
});
