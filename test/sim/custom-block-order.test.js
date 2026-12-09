// test/sim/custom-block-order.test.js — [CUSTOM] (user report 2026-10-17) an operator blocking several enemies attacks the
// one it blocked first (Arknights wiki 仇恨 / Aggression: "If one friendly unit blocks several enemies, the enemy blocked
// first gets priority"), not whichever is a hair nearer the goal (targeting.js sortEnemyTargets).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortEnemyTargets } from '../../server/sim/targeting.js';

const enemy = (id, d, extra = {}) => ({ id, spawnSeq: id, s: { taunt: 0, def: 0, flags: {} }, hp: 100, hpRatio: 1, base: {}, x: 0, y: 0, d, ...extra });
const battle = { remainingDistance: (e) => e.d };

test('the first blocked enemy first, even when a later one is nearer the goal', () => {
  const u = { x: 0, y: 0, blocking: [] };
  const a = enemy(1, 5.2), b = enemy(2, 5.0);
  a.blockedBy = u; b.blockedBy = u; u.blocking.push(a, b);
  assert.deepEqual(sortEnemyTargets(battle, u, [b, a], null).map((e) => e.id), [1, 2]);
});

test('blocked enemies still come before unblocked ones nearer the goal', () => {
  const u = { x: 0, y: 0, blocking: [] };
  const a = enemy(1, 5.2), c = enemy(3, 1.0);
  a.blockedBy = u; u.blocking.push(a);
  assert.deepEqual(sortEnemyTargets(battle, u, [c, a], null).map((e) => e.id), [1, 3]);
});

test('once the first blocked enemy is gone, the next blocked one', () => {
  const u = { x: 0, y: 0, blocking: [] };
  const a = enemy(1, 5.2), b = enemy(2, 5.0), d = enemy(4, 4.0);
  a.blockedBy = u; b.blockedBy = u; d.blockedBy = u; u.blocking.push(a, b, d);
  u.blocking.splice(0, 1); a.blockedBy = null;
  assert.deepEqual(sortEnemyTargets(battle, u, [d, b], null).map((e) => e.id), [2, 4]);
});
