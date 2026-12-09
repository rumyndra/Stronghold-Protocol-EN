// [CUSTOM 2026-12-08] (owner: "not sure why there exists a fallback where enemies can go straight line to blue box" —
// "Our standin must go") A ground enemy on a tile no path reaches stands where it is — the game's own rule
// (DirectionCursor.GetNextDirection: the next-map node of its tile was never reached by SPFA → the zero direction) —
// instead of walking straight at the blue box through walls (ai.js planLeg's old fallback). It walks again once
// something moves it onto open ground. 诱导 alike (TracePositionCursor.GetNextDirection).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

const STAGE = 'act1autochess_m01';   // rows 10–11: planters (tile_fence_bound) at cols 5–7, walkable col 4

function setup() {
  const h = makeBattle({ stageId: STAGE, units: [], timeLimit: 200, autoFinish: false, enemies: [{ key: 'enemy_1007_slime', time: 0, route: 1 }] });
  for (let i = 0; i < 30; i++) h.step();
  const e = h.b.enemies.find((u) => u.defId === 'enemy_1007_slime');
  return { h, e };
}

test('an enemy inside a planter stands there: no straight walk to the blue box', () => {
  const { h, e } = setup();
  assert.equal(h.b.grid.walkable(10, 6), false, 'the planter');
  e.x = 6; e.y = 10; e.route.pts = null;   // set down inside it (moved by content)
  for (let i = 0; i < 300; i++) h.step();
  assert.ok(e.alive, 'not leaked');
  assert.equal(e.x, 6);
  assert.equal(e.y, 10);
  assert.equal(e.moving, false);
});

test('moved back onto open ground, it walks its route again', () => {
  const { h, e } = setup();
  e.x = 6; e.y = 10; e.route.pts = null;
  for (let i = 0; i < 30; i++) h.step();
  e.x = 4; e.y = 10; e.route.pts = null;   // a push / pull onto the walkable column beside it
  for (let i = 0; i < 30; i++) h.step();
  assert.ok(e.x !== 4 || e.y !== 10, 'it walks on');
  for (let i = 0; i < 600; i++) {
    h.step();
    if (!e.alive) break;
    assert.ok(h.b.grid.walkable(Math.round(e.y), Math.round(e.x)), `on open ground (${e.x.toFixed(2)}, ${e.y.toFixed(2)})`);
  }
});
