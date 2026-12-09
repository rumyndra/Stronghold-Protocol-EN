// [CUSTOM 2026-12-08] (owner: "Gladiias s3, when it pulls enemies into a wall or a fence, enemies would ignore wall and
// fence and walk straight towards the blue box", 战场#01 — the 木制瑞印 a 磨砻 leaves) a death spawn's ±0.1 spread lands
// only on a tile a ground child can stand on: a parent pulled up against the planter stood within 0.1 of it, and one
// 木制瑞印 was set down inside it — off every path, it walked straight to the blue box through every wall (ai.js planLeg's
// fallback when no flow field reaches the enemy's tile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

const STAGE = 'act1autochess_m01';   // rows 10–11: planters (tile_fence_bound) at cols 5–7, walkable col 4

function framesInWall(h, units, frames = 900) {
  const g = h.b.grid;
  let n = 0;
  for (let i = 0; i < frames; i++) {
    h.step();
    for (const u of units()) if (u.alive && !g.walkable(Math.round(u.y), Math.round(u.x))) n++;
  }
  return n;
}

test('a 磨砻 dying against the planter leaves its 木制瑞印 on walkable ground, and they walk the path', () => {
  const h = makeBattle({ stageId: STAGE, units: [], timeLimit: 200, autoFinish: false, enemies: [{ key: 'enemy_1195_sfyin', time: 0, route: 1 }] });
  for (let i = 0; i < 60; i++) h.step();
  const p = h.b.enemies.find((e) => e.defId === 'enemy_1195_sfyin');
  p.x = 4.45; p.y = 10.2;   // pulled up against the planter on its right (col 5)
  h.b.kill(p, null, { reason: 'killed' });
  const seen = new Set();
  const kids = () => { const k = h.b.enemies.filter((e) => e.defId === 'enemy_1196_msfyin'); for (const u of k) seen.add(u.id); return k; };
  assert.equal(framesInWall(h, kids), 0);
  assert.equal(seen.size, 2, 'its two 木制瑞印');
});
