// (owner's report 2026-11-02) 灵知 S2 零度爆发 cast with both charges stored spends them all (gnosis_s_2_enhance_judge:
// ClearCharacterSp when CompareCharSkillAvailableCnt ≥ 2) and its two colds freeze the enemies in range; cast with one,
// one cold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

function battle() {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    units: [{ uid: 1, chessId: 'chess_char_4_13_a', row: 9, col: 4, dir: 'RIGHT' }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 5] }],
  });
  h.step();
  return h;
}

test('a cast with both charges stored spends both and freezes', () => {
  const h = battle();
  const gn = h.unit(1), sk = gn.skill, e = h.b.enemies[0];
  sk.manual = false;
  sk.charges = sk.maxCharges; sk.sp = sk.spCost;
  assert.ok(sk.maxCharges >= 2);
  assert.ok(sk.activate('test'));
  assert.equal(sk.charges, 0);
  assert.equal(sk.sp, 0);
  assert.ok(e.findBuff('freeze'), 'two colds: frozen');
});

test('a cast with one charge spends one and chills', () => {
  const h = battle();
  const sk = h.unit(1).skill, e = h.b.enemies[0];
  sk.charges = 1; sk.sp = 0;
  assert.ok(sk.activate('test'));
  assert.equal(sk.charges, 0);
  assert.ok(e.findBuff('cold') && !e.findBuff('freeze'));
});

test('[CUSTOM] the charge sounds: audio1 at the first stored charge, audio2 at the second (gnosis_s_2[eff_cond])', () => {
  const h = battle();
  const sk = h.unit(1).skill;
  sk.manual = true; sk.charges = 0; sk.sp = 0;
  const seen = () => h.eventsOf('fx').filter((x) => x[1] === 'ofx' && /gnosis_s_2\[audio/.test(x[4]?.sfx || '')).map((x) => x[4].sfx);
  h.step(); h.step();
  sk.charges = 1; for (let i = 0; i < 10; i++) h.step();
  sk.charges = 2; for (let i = 0; i < 10; i++) h.step();
  assert.deepEqual(seen(), ['battle.ON_BUFF_START.gnosis_s_2[audio1]', 'battle.ON_BUFF_START.gnosis_s_2[audio2]']);
});

test('[CUSTOM] a cold pair freezing rings c2e_freeze', () => {
  const h = battle();
  const e = h.b.enemies[0], u = h.unit(1);
  h.b.applyStatus(e, 'cold', { duration: 3, source: u });
  h.b.applyStatus(e, 'cold', { duration: 3, source: u });
  assert.ok(e.findBuff('freeze'));
  assert.ok(h.eventsOf('fx').some((x) => x[1] === 'ofx' && x[4]?.sfx === 'battle.ON_BUFF_SHOW_EFFECT.c2e_freeze' && x[4].id === e.id));
});
