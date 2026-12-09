// [CUSTOM 2026-12-01] (owner: "check if the operator is supposed to be drawn behind the smoke? I do remember operator looking
// kind of different when they are on the tile vs off") the 排气格栅's stealth effect common_invisible_02 spawns at the ground
// (SpawnLocation 5) but stands up in front of the operator: a camera-facing quad 1.1 × 1.5 tiles at 0.35 up (andi_01, sorting
// order 1) and its smoke (order 2) — drawn over the operator in the game. ofx stealthFx passes `stand`, so the ground spawn
// sorts with the units just in front of its unit (render/ofx/battle.js _placeFx) instead of the ground layer under them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('the grille veil stands in front of its operator', () => {
  const pf = JSON.parse(read('public/assets/ofx/common.json')).prefabs.common_invisible_02;
  assert.equal(pf.fx.loc, 5, 'a ground spawn');
  const quad = pf.nodes.find((n) => n.n === 'andi_01');
  assert.equal(quad.mr.so, 1, 'drawn after the operator (order 0)');
  assert.ok(quad.t[2] < -0.3, 'raised off the ground (z = −height)');
  const src = read('public/js/render/ofx/battle.js');
  assert.match(src, /if \(c\.stand\) \{ g\.stand = true; g\.depth = this\._before\(view\); \}/);
  assert.match(src, /atFeet: true, keepAlpha: true, hold: true, stand: true \}\);/);
  // (the player puts a map-frame effect with `stand` and a depth in the units layer — ofx/player.js)
  assert.match(read('public/js/render/ofx/player.js'), /opts\.frame === 'map' && !\(opts\.stand && opts\.depth != null && player\.units\) \? player\.ground/);
});
