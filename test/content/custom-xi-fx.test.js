// [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies" → "start wiring") “自在”'s effects as its prefab gives them:
// 破桎而出's three barrier layers (ShieldBurst _buffs enemy_xi_s2[shield][a] / [b] / [c], each its own effect while it
// stands — reported by official key), a blocked hit's enemy_xi_skill_02_buff_hit, the last layer's break
// enemy_xi_skill_02_buff_03 (no blast then), and 【纬地经天】's mark enemy_xi_skill_01_buff_02 on the unit its cross would
// strike.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, checkInvariants } from '../helpers/battleHarness.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';

const xi = (units = []) => {
  const h = makeBattle({ content: 'generic', extraContent: [enemiesMod], autoFinish: false, captureNoisy: true,
    defs: { chess: { dummy: chessRec({ id: 'dummy', profession: 'SNIPER', projectile: 'none', stats: { atk: 1, maxHp: 1e9, bat: 99, blockCnt: 0 } }) } },
    units, enemies: [{ key: 'enemy_1517_xi', pos: [10, 7], mods: { speedMul: 0 } }] });
  h.step();
  return { h, e: h.enemy('enemy_1517_xi') };
};
const ofx = (h, pred, from = 0) => h.events.slice(from).filter((ev) => ev[0] === 'fx' && ev[1] === 'ofx' && pred(ev[4] || {}));
const tfx = (h, from = 0) => h.events.slice(from).filter((ev) => ev[0] === 'tfx');

// (破桎而出 waits for a swing at the attack's target: a unit in its reach)
const TARGET = [{ chessId: 'dummy', row: 10, col: 6 }];

test('破桎而出: three layers by official key, spent in order; each blocked hit and the last break show; no blast after a break', () => {
  const { h, e } = xi(TARGET);
  h.runUntil(() => e.hasBuff('ab:xiShield_a'), 60);
  const on = tfx(h).filter((t) => t[1] === e.id && t[3] > 0).map((t) => t[2]);
  assert.deepEqual(on, ['enemy_xi_s2[shield][a]', 'enemy_xi_s2[shield][b]', 'enemy_xi_s2[shield][c]']);
  const layer = (t) => e.buffs.find((b) => b.key === `ab:xiShield_${t}`);
  const third = layer('a').shield;
  assert.ok(third > 0 && Math.abs(layer('b').shield - third) < 1e-9 && Math.abs(layer('c').shield - third) < 1e-9);
  // (arts damage meets its RES first: the share of a hit the barrier takes)
  const from = h.events.length;
  h.b.dealDamage(null, e, { type: 'arts', amount: 100 }); h.step();
  const k = (third - layer('a').shield) / 100;
  assert.ok(k > 0);
  assert.equal(ofx(h, (x) => x.name === 'enemy_xi_skill_02_buff_hit', from).length, 1, 'a blocked hit');
  assert.ok(layer('a') && layer('b') && layer('c'), 'the first layer only dented');
  const spend = (amount) => { h.b.dealDamage(null, e, { type: 'arts', amount: amount / k }); h.step(); };
  spend(layer('a').shield + third + third * 0.5);
  assert.ok(!layer('a') && !layer('b') && layer('c'), 'a and b spent first');
  assert.equal(tfx(h, from).filter((t) => t[3] === 0).map((t) => t[2]).join(), 'enemy_xi_s2[shield][a],enemy_xi_s2[shield][b]');
  const hp = e.hp;
  spend(layer('c').shield + 50);
  assert.ok(!layer('c'));
  assert.equal(ofx(h, (x) => x.name === 'enemy_xi_skill_02_buff_03', from).length, 1, 'the last layer\'s break');
  assert.ok(e.hp < hp, 'what passes the last layer hurts');
  h.run(20);
  assert.equal(h.events.slice(from).filter((ev) => ev[0] === 'fx' && ev[1] === 'explode').length, 0, 'broken: no blast');
  checkInvariants(h.b); assert.deepEqual(h.b.errors, []);
});

test('破桎而出 held: the last layer\'s expiry is the blast', () => {
  const { h, e } = xi(TARGET);
  h.runUntil(() => e.hasBuff('ab:xiShield_c'), 60);
  const from = h.events.length;
  h.runUntil(() => !e.hasBuff('ab:xiShield_c'), 30);
  assert.equal(h.events.slice(from).filter((ev) => ev[0] === 'fx' && ev[1] === 'explode').length, 1);
  assert.equal(ofx(h, (x) => x.name === 'enemy_xi_skill_02_buff_03', from).length, 0, 'not broken');
});

test('纬地经天\'s mark: on the nearest unit, moving with it; gone with “自在”\'s KO', () => {
  const { h, e } = xi([{ chessId: 'dummy', row: 10, col: 5 }, { chessId: 'dummy', row: 10, col: 1 }]);
  const near = h.b.units.find((u) => u.side === 'ally' && u.tileC === 5), far = h.b.units.find((u) => u.side === 'ally' && u.tileC === 1);
  h.run(0.5);
  const put = ofx(h, (x) => x.name === 'enemy_xi_skill_01_buff_02');
  assert.equal(put.length, 1);
  assert.equal(put[0][4].on, near.id);
  const key = put[0][4].key;
  h.b.kill(near, null);
  h.run(0.5);
  const now = ofx(h, (x) => x.name === 'enemy_xi_skill_01_buff_02');
  assert.equal(now.length, 2);
  assert.equal(now[1][4].on, far.id, 'moved to the next nearest');
  assert.ok(ofx(h, (x) => x.key === key && x.stop).length >= 1);
  const from = h.events.length;
  h.b.kill(e, null);
  h.run(0.2);
  assert.ok(ofx(h, (x) => x.key === key && x.stop, from).length >= 1, 'its mark goes with the KO');
});
