// [CUSTOM] (owner's report 2026-11-15: 寒霜's ASPD-down ring did not line up with the drone) Effect.SpawnLocation
// GROUND_CENTER (5) is the unit's ground point at its own height — a flyer's at its hover (render/ofx/battle.js
// _placeFx `atHeight`, followed with the hover); 7 / 17 / 26 stay on the ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('GROUND_CENTER rides a flyer\'s hover; the other ground spawns stay on the ground', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /const atHeight = fx\.loc === 5;/);
  // ([CUSTOM 2026-12-19] the ground level, never the unit's tile height: a flyer's hover alone)
  assert.match(src, /z: atHeight \? view\.hover \|\| 0 : 0, frame: 'map'.*groundLevel: true/);
  assert.match(src, /g\.follow = view; g\.ground = !atHeight;/);
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  assert.deepEqual(doc.enemies.enemy_1042_frostd.aura, ['frostd_buff_01_range']);
});
