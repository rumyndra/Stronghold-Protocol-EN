// [CUSTOM] (user report 2026-10-31) a ground unit in the 深水区 sinks and takes the water profile's tint
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SUBMERGE, submergeMatrix } from '../../public/js/render/units.js';

test('SUBMERGE: the official WE_Static_WEProfiles spineTintColor, a measured sink', () => {
  assert.deepEqual(SUBMERGE.tint, [0, 0.5431034564971924, 0.7720588445663452]);
  assert.equal(SUBMERGE.tintK, 0.546999990940094);
  assert.ok(SUBMERGE.sink > 0 && SUBMERGE.sink < 1);
});

test('submergeMatrix: lerp(colour, tint, k) on every channel, alpha kept', () => {
  const apply = (m, [r, g, b, a]) => [0, 1, 2, 3].map((i) => m[i * 5] * r + m[i * 5 + 1] * g + m[i * 5 + 2] * b + m[i * 5 + 3] * a + m[i * 5 + 4]);
  const k = SUBMERGE.tintK;
  const out = apply(submergeMatrix(k), [0.6, 0.6, 0.6, 1]);
  SUBMERGE.tint.forEach((t, i) => assert.ok(Math.abs(out[i] - (0.6 * (1 - k) + t * k)) < 1e-9));
  assert.equal(out[3], 1);
  assert.deepEqual(apply(submergeMatrix(0), [0.2, 0.4, 0.6, 0.5]), [0.2, 0.4, 0.6, 0.5]);
});

// [CUSTOM] (owner's report 2026-11-05: units in deep water looked blurry) the tint filter renders at the screen's density
test('the water filter takes the renderer resolution (Pixi filters default to 1 — a blurry body on a dense screen)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../public/js/render/units.js', import.meta.url), 'utf8');
  assert.match(src, /this\._waterFilter = new CM\(\);[\s\S]{0,700}this\._waterFilter\.resolution = 0;/);
  // Pixi 7's FilterSystem.push picks `filters[0].resolution || renderer.resolution`
  const pixi = readFileSync(new URL('../../public/vendor/pixi.min.js', import.meta.url), 'utf8');
  assert.match(pixi, /let f=e\[0\]\.resolution\|\|c/);
});
