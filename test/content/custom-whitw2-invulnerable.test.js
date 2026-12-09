// [CUSTOM] (owner's report 2026-11-11: "lappland the decadenza's s3 effect looks like it locks on to a invulnerable enemy,
// it should find a new target if it is invulnerable") 荒芜拉普兰德 S3: a drone locked on / chasing an enemy that turns
// invulnerable lets it go and seeks another enemy; an invulnerable enemy takes no drone pulses.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const dummy = (key) => enemyRec({ key, hp: 1e7, speed: 0 });
const DEFS = { enemies: { enemy_dummy: dummy('enemy_dummy'), enemy_dummy2: dummy('enemy_dummy2') } };

test('S3 drones drop an invulnerable enemy and lock on to another one', () => {
  const h = makeBattle({ defs: DEFS, timeLimit: 400, seed: 7, hooks: ['statusApplied'],
    units: [{ chessId: 'chess_char_6_18_a', row: 10, col: 3, carryState: { sp: 68 } }],
    enemies: [{ key: 'enemy_dummy', pos: [10, 8] }, { key: 'enemy_dummy2', pos: [4, 12] }] });
  const u = h.unit('chess_char_6_18_a');
  assert.ok(h.runUntil(() => u.skill.active, 10));
  const [a] = h.b.units.filter((e) => e.defId === 'enemy_dummy');
  const [b] = h.b.units.filter((e) => e.defId === 'enemy_dummy2');
  assert.ok(h.runUntil(() => u.mem.drones?.some((d) => d.t === a), 20), 'a drone takes the nearer enemy');
  h.b.addBuff(a, { key: 'test:invuln', persist: true, flags: { invulnerable: true } });
  h.step();
  assert.ok(u.mem.drones.every((d) => d.t !== a), 'no drone keeps the invulnerable enemy');
  assert.ok(h.runUntil(() => u.mem.drones.some((d) => d.t === b && d.phase === 'lock'), 30), 'they lock on to the other enemy');
  const hp = a.hp;
  h.run(3);
  assert.equal(a.hp, hp, 'no pulse on the invulnerable enemy');
  checkInvariants(h.b);
});
