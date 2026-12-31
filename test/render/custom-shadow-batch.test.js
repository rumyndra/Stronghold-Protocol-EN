// [CUSTOM 2026-12-31] (owner: "what tricks can we do to optimize it better, generate less heat and use less battery while
// maintaining quality and performance" → "1 and 2") the unit shadows batch: a shadow is masked only when an occluding
// silhouette's box reaches it (the mask is its rect minus those silhouettes: the same pixels without it), and the masked
// ones are drawn after the plain ones (batchShadows: Pixi batches a run of plain sprites of one texture; a masked sprite
// between them broke the run). Same look: every shadow is the one dark texture, blended normally — any order, one colour.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi } from './fakepixi.js';

let fake, U;
before(async () => { fake = installFakePixi(); U = await import('../../public/js/render/units.js'); });
after(() => fake.restore());

test('polyBoxHits: the polygon box against the shadow box', () => {
  const sq = [0, 0, 10, 0, 10, 10, 0, 10];
  assert.equal(U.polyBoxHits(sq, 5, 15, 5, 15), true);
  assert.equal(U.polyBoxHits(sq, 11, 20, 0, 10), false, 'right of it');
  assert.equal(U.polyBoxHits(sq, 0, 10, 10.5, 20), false, 'below it');
  assert.equal(U.polyBoxHits(sq, 10, 20, 0, 10), false, 'touching edges only');
});

test('batchShadows: masked shadows after the plain ones, each run in its order; nothing moved when already so', () => {
  const m = {};
  const s = (id, mask = null) => ({ id, mask });
  const layer = { children: [s(1), s(2, m), s(3), s(4, m), s(5)] };
  U.batchShadows(layer);
  assert.deepEqual(layer.children.map((c) => c.id), [1, 3, 5, 2, 4]);
  const arr = layer.children;
  U.batchShadows(layer);
  assert.equal(layer.children, arr);
  assert.deepEqual(layer.children.map((c) => c.id), [1, 3, 5, 2, 4]);
});

test('the field calls it every frame, before the draw', () => {
  const src = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(src, /batchShadows\(layers\.shadow\);/);
});
