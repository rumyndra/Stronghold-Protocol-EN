// [CUSTOM 2026-11-27] (owner: "carnelian kit audit, the charged effect reads all sp will be consumed wheneer the skill is
// activated but that isn't the case") 卡涅利安 (chess_char_4_24_a / _b): the 蓄力 term (gamedata_const ba.charged, shown by
// her skill and talent texts) says "任何时候开启均消耗全部技力" / "All SP will be consumed whenever the skill is activated".
// Every cast of each of her skills empties the 技力: a charged cast keeps no spare charge (it re-cast her skill the moment
// it ended), an uncharged cast keeps none of the SP towards the next charge; the charged extras still apply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { getDefaultSource } from '../../server/sim/simdata.js';

const ds = getDefaultSource();
const approx = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} ≈ ${b}`);
const dummy = (o = {}) => enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0, ...o });
const IDS = ['chess_char_4_24_a', 'chess_char_4_24_b'];

function setup(id, skillIndex) {
  const h = makeBattle({
    defs: { enemies: { enemy_dummy: dummy() } },
    units: [{ chessId: id, row: 10, col: 4, skillIndex }], timeLimit: 300,
    hooks: ['skillStart', 'skillEnd', 'heal'], captureNoisy: true, seed: 3,
  });
  h.step();
  return { h, u: h.unit(id), d: ds.getChess(id, { skillIndex }) };
}

test('卡涅利安 蓄力: a charged cast of any skill spends every stored charge (no spare re-cast after it ends)', () => {
  for (const id of IDS) {
    for (const si of [0, 1, 2]) {
      const { h, u, d } = setup(id, si);
      const t0 = d.talents[0].bb;
      u.hp = u.s.maxHp * 0.05;
      u.skill.addCharge(2);
      assert.equal(u.skill.charges, 2);
      assert.ok(u.skill.activate('test'), `${id} S${si + 1}: cast`);
      assert.equal(u.skill.charges, 0, `${id} S${si + 1}: no charge left`);
      assert.equal(u.skill.sp, 0, `${id} S${si + 1}: no SP left`);
      assert.equal(u.skill.spTotal, 0);
      assert.equal(u.mem.billroCharged, true, `${id} S${si + 1}: the cast is charged`);
      // the charged extras still apply (生命之餐 ×2)
      approx(u.hp, u.s.maxHp * (0.05 + t0['billro_t_1[enhance].heal_scale']), 1e-6, `${id} S${si + 1}: charged 生命之餐`);
      if (si === 1) approx(u.s.atk, u.base.atk * (1 + d.skill.bb.atk), 1e-9, `${id} S2: charged ATK`);
      // an enemy in range the whole time: after the skill ends she waits for a whole new charge
      h.spawn('enemy_dummy', { pos: [10, 5] });
      assert.ok(h.runUntil(() => !u.skill.active, d.skill.duration + 2), `${id} S${si + 1}: ends`);
      const end = h.b.time;
      h.run(3.5);
      assert.ok(!u.skill.active, `${id} S${si + 1}: no spare-charge re-cast right after the end`);
      assert.ok(h.runUntil(() => u.skill.active, d.skill.spCost + 6), `${id} S${si + 1}: casts again once a charge refilled`);
      assert.ok(h.b.time - end >= d.skill.spCost - 0.2, `${id} S${si + 1}: re-cast only after a full ${d.skill.spCost} SP (${(h.b.time - end).toFixed(2)} s)`);
      assert.equal(u.mem.billroCharged, false, 'that one is uncharged');
      checkInvariants(h.b);
    }
  }
});

test('卡涅利安 蓄力: an uncharged cast also empties the SP towards the next charge', () => {
  for (const id of IDS) {
    for (const si of [0, 1, 2]) {
      const { u, d } = setup(id, si);
      const t0 = d.talents[0].bb;
      u.hp = u.s.maxHp * 0.05;
      u.skill.addCharge(1);
      u.skill.sp = 0;
      u.skill.gainSp(10, 'test', true);
      assert.equal(u.skill.charges, 1);
      approx(u.skill.sp, 10, 1e-9);
      assert.ok(u.skill.activate('test'));
      assert.equal(u.skill.charges, 0, `${id} S${si + 1}`);
      assert.equal(u.skill.sp, 0, `${id} S${si + 1}: the 10 SP towards the 2nd charge are gone`);
      assert.equal(u.mem.billroCharged, false);
      approx(u.hp, u.s.maxHp * (0.05 + t0.heal_scale), 1e-6, `${id} S${si + 1}: plain 生命之餐`);
    }
  }
});

test('卡涅利安 蓄力: the charge sounds (billro_s_N_reach_half / _reach_enhance) ring as the stored count rises', () => {
  for (const si of [0, 1, 2]) {
    const { h, u } = setup('chess_char_4_24_b', si);
    const sfx = () => h.eventsOf('fx').filter((e) => e[1] === 'ofx' && e[4]?.id === u.id && /billro_s_\d_reach/.test(e[4]?.sfx || '')).map((e) => e[4].sfx);
    u.skill.addCharge(1);
    h.run(0.25);
    u.skill.addCharge(1);
    h.run(0.25);
    assert.deepEqual(sfx(), [`battle.ON_BUFF_START.billro_s_${si + 1}_reach_half`, `battle.ON_BUFF_START.billro_s_${si + 1}_reach_enhance`], `S${si + 1}`);
  }
});
