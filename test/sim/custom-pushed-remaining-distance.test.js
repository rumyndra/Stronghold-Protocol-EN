// [CUSTOM] (owner's report 2026-11-15: 野鬃 S2 hit the enemy she had pushed back again instead of the one walking up)
// an enemy displaced off its waypoints (route.pts dropped until it walks again) is ranked by the same path length it
// will walk (ai.js remainingDistance → legPathLength: planLeg's flow-field chain), not by the straight line to its leg's
// end — the ally targeting's "nearest the goal" order (targeting.js sortEnemyTargets) compares it with walking enemies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

test('a pushed enemy measures the path it will walk, as a walking one does', () => {
  const route = { motion: 'WALK', start: [5, 10], end: [2, 2], checkpoints: [] };
  const h = makeBattle({ seed: 7, autoFinish: false, timeLimit: 400, units: [],
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 1, atk: 0 }) } }, enemies: [{ key: 'e', time: 0, route }] });
  h.run(3);
  const e = h.enemies()[0];
  h.b.push(e, 1, { dir: { x: 1, y: 0 } });
  assert.equal(e.route.pts, null, 'off its waypoints');
  const pushed = h.b.remainingDistance(e);
  e.unbalanceUntil = -Infinity;
  h.step();
  assert.ok(e.route.pts, 'walking again');
  assert.ok(Math.abs(pushed - h.b.remainingDistance(e)) < 0.05, `${pushed} ≈ ${h.b.remainingDistance(e)}`);
});
