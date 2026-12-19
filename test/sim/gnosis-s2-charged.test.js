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
  // ([CUSTOM 2026-12-19] the burst is the skill's own attack: on its strike, not at the press)
  assert.ok(h.runUntil(() => e.findBuff('freeze'), 2), 'two colds: frozen');
});

test('a cast with one charge spends one and chills', () => {
  const h = battle();
  const sk = h.unit(1).skill, e = h.b.enemies[0];
  sk.charges = 1; sk.sp = 0;
  assert.ok(sk.activate('test'));
  assert.equal(sk.charges, 0);
  assert.ok(h.runUntil(() => e.findBuff('cold'), 2));
  assert.ok(!e.findBuff('freeze'));
});

// [CUSTOM 2026-12-19] (owner: "does gnosis s2 have a wind up? and does it work as intended?" → "yes") the burst is the
// skill's own attack (skchr_gnosis_2): his Skill_2 played to his 1.6 s interval, the burst on its strike (0.433 of
// 1.167 s → ≈ 0.59 s), in place of a normal attack; his talent's 1 s chill stays off it (one cold, not a freeze)
test('[CUSTOM] S2 lands on its wind-up (≈ 0.59 s), takes an attack\'s place, one cold only', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60, flags: { allyWindup: true, hitRounds: true },
    units: [{ uid: 1, chessId: 'chess_char_4_13_a', row: 9, col: 4, dir: 'RIGHT' }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 5] }],
  });
  h.step();
  const gn = h.unit(1), sk = gn.skill, e = h.b.enemies[0];
  sk.manual = false;
  h.run(3);   // (his attacks under way)
  const hits = [];
  h.b.on('damaged', (c) => { if (c.source === gn) hits.push([h.b.time, !!c.dmg?.tags?.includes('burst')]); }, { owner: gn });
  for (const b of [...e.buffs]) if (b.key === 'cold' || b.key === 'freeze') e.removeBuff?.(b);
  sk.charges = 1; sk.sp = 0;
  const t0 = h.b.time;
  assert.ok(sk.activate('test'));
  h.run(0.5);
  assert.ok(!hits.some((x) => x[1]), 'nothing before the strike');
  assert.ok(h.runUntil(() => hits.some((x) => x[1]), 0.3), 'the burst');
  const at = hits.find((x) => x[1])[0] - t0;
  assert.ok(at > 0.55 && at < 0.65, `on the strike: ${at.toFixed(3)} s`);
  assert.ok(!e.findBuff('freeze'), 'one cold: the talent\'s chill stays off the burst');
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
