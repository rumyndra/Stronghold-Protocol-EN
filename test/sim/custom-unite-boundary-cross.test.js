// [CUSTOM 2026-12-03] (owner: "an enemy that was shifted past the right player board would still try to head towards the
// red box of the right board, it should go to left red box") on the 2-helper 联防 field an enemy carried past the boundary
// checkpoint (act1autochess_escaped_multi [9, 10]) into the left board heads on to the left board's red box, not back
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const P = (id, seat, off) => ({ playerId: id, seat, side: 'L', colOffset: off, units: [], bonds: {}, bandId: null, playerEffects: [] });

test('联防: shifted past the boundary checkpoint into the left board, it walks on left (no walk back to col 10)', () => {
  const h = makeBattle({ kind: 'unite', stageId: 'act1autochess_escaped_multi', waveTemplate: 'act1autochess_escaped_multi', autoFinish: false,
    timeLimit: 100, players: [P('p1', 0, 8), P('p2', 1, 0)], defs: { enemies: { w: enemyRec({ key: 'w', hp: 1e6, speed: 1 }) } },
    spawns: [], enemies: [{ key: 'w', route: 3, time: 0 }] });
  h.step();
  const e = h.b.enemies[0];
  assert.deepEqual(e.route.legs.map((l) => l.c), [10, 2], 'the route crosses at col 10');
  h.run(3);
  assert.ok(e.x > 12, 'still on the right board');
  h.b.displace(e, { x: -1, y: 0 }, e.x - 8);   // carried into the left board (a pull / push)
  assert.ok(e.x < 9.5, `now at ${e.x}`);
  let maxX = 0;
  for (let i = 0; i < 300 && e.alive; i++) { h.step(); maxX = Math.max(maxX, e.x); }
  assert.ok(maxX < 9.5, `never back to the boundary: max x ${maxX}`);
});

test('联防: before the boundary, a push back east still walks on to the checkpoint as before', () => {
  const h = makeBattle({ kind: 'unite', stageId: 'act1autochess_escaped_multi', waveTemplate: 'act1autochess_escaped_multi', autoFinish: false,
    timeLimit: 100, players: [P('p1', 0, 8), P('p2', 1, 0)], defs: { enemies: { w: enemyRec({ key: 'w', hp: 1e6, speed: 1 }) } },
    spawns: [], enemies: [{ key: 'w', route: 3, time: 0 }] });
  h.step();
  const e = h.b.enemies[0];
  h.run(3);
  e.route.pts = null;
  h.step();
  assert.equal(e.route.legIdx, 0, 'still heading for the col-10 checkpoint');
});
