// test/render/custom-busy-fight-uploads.test.js — [CUSTOM 2026-11-28] (owner: a busy fight bound by one CPU core — the
// GPU idle, the bus interface load at 100 %, 40 fps on a full board) the per-frame upload work of the renderer:
//   * an effect batch (render/ofx/player.js Batch) uploads ONE interleaved vertex buffer and its indices — two uploads a
//     frame instead of six — and its GPU buffers are allocated at the batch's capacity once (not again each time its
//     vertex count grows);
//   * a finished effect's geometry is pooled and reused by the next effect's batch (no new GPU buffers per attack);
//   * PIXI's one shared batch buffer is updated in place again on desktop PCs only — never on Apple GPUs or on a phone /
//     tablet, whose tiled GPUs stall on it (render/app.js);
//   * clipped skeletons get full-size atlas pages (render/impostor.js) and a refused slot is asked for again after a
//     second, not every frame (render/units.js).
// Measured in a recreated boss fight (7 叙拉古 at 400 stacks, outfits): per frame ~840 → ~300 buffer updates, ~205 → ~45
// buffer allocations, ~2 MB → ~0.9 MB uploaded.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../../public/js/${f}`, import.meta.url), 'utf8');

test('an effect batch uploads one interleaved vertex buffer and its indices, sized once at its capacity', () => {
  const src = read('render/ofx/player.js');
  assert.match(src, /const VERT = 16;/);
  assert.match(src, /this\.bufs = \{ vert: new P\.Buffer\(this\.inter, false, false\), idx: new P\.Buffer\(idx, false, true\) \};/);
  for (const [name, size, off] of [['aVertexPosition', 2, 0], ['aUV', 2, 8], ['aColor', 4, 16], ['aC1', 4, 32], ['aC2', 4, 48]]) {
    assert.match(src, new RegExp(`addAttribute\\('${name}', this\\.bufs\\.vert, ${size}, false, F, B, ${off}\\)`), name);
  }
  assert.match(src, /if \(this\.fullNext\) \{ this\.fullNext = false; b\.vert\.update\(I\); b\.idx\.update\(this\.idx\); \} else \{ b\.vert\.update\(I\.subarray\(0, nv \* VERT\)\); b\.idx\.update\(this\.idx\.subarray\(0, this\.ni\)\); \}/);
  assert.ok(!/b\.pos\.update|b\.uv\.update|b\.col\.update|b\.c1\.update|b\.c2\.update/.test(src), 'no separate stream uploads left');
});

test('a finished effect batch gives its geometry to the pool; the next batch takes it', () => {
  const src = read('render/ofx/player.js');
  assert.match(src, /const g = pool\.pop\(\);/);
  assert.match(src, /this\.geom\.refCount\+\+;   \/\/ the pool's reference/);
  assert.match(src, /pool\.push\(\{ geom, bufs, pos, uv, col, c1, c2, idx, inter, cap \}\);/);
  assert.match(src, /const BATCH_POOL_MAX = \d+, BATCH_POOL_CAP = \d+;/);
});

test('the shared batch buffer is updated in place except on Apple GPUs; clip pages full size; a refused slot waits', () => {
  // ([CUSTOM 2026-11-29] owner's phone: on a phone's tiled GPU it stalled — 35 fps in idle prep against 120 without it)
  assert.match(read('render/app.js'), /P\.BatchRenderer\.canUploadSameBuffer = !apple && !mobile;/);
  assert.match(read('render/app.js'), /const mobile = nav\.userAgentData\?\.mobile === true \|\| \/Android\|Mobi\|iPhone\|iPad\|iPod\|Tablet\/i\.test/);
  const imp = read('render/impostor.js');
  assert.match(imp, /const MAX_PAGES = \{ main: 3, clip: 3 \};\nconst PAGE_PX = \{ main: 2048, clip: 2048 \};/);
  const units = read('render/units.js');
  assert.match(units, /const IMP_RETRY_MS = 1000;/);
  assert.match(units, /!imp\.refusedAt \|\| now - imp\.refusedAt > IMP_RETRY_MS \? atlas\.alloc\(w, h, \{ clip \}\) : null/);
});
