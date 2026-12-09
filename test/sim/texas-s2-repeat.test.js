// [CUSTOM] (owner's request 2026-11-02) 德克萨斯 S2 剑雨: two waves 0.7667 s apart ([uc]skills.ab skchr_texas_2
// _additionalTimes 1, _triggerDelta 0.7667), each stunning. (owner's report 2026-11-08) The game's timing: the ability
// fires after its 0.5 s pre-delay; each wave is one sword per enemy (projectile_sword_rain), born after a random delay
// below 0.5 s with its falling effect on the target, hitting 0.2 s later (TEXAS_S2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { TEXAS_S2_REPEAT, TEXAS_S2 } from '../../server/sim/content/kits/ops/chess_char_1_08-texas.js';

test('剑雨: the second hit lands 0.7667 s after the first', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    units: [{ uid: 1, chessId: 'chess_char_1_08_a', row: 9, col: 4, dir: 'RIGHT', skillIndex: 1 }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 5] }],
  });
  h.step();
  const u = h.unit(1), e = h.b.enemies[0];
  assert.equal(u.skill.id, 'skchr_texas_2');
  const hits = [];
  h.b.on('damaged', (c) => { if (c.source === u && c.target === e && c.dmg?.isSkill) hits.push(h.b.time); });
  u.skill.manual = false; u.skill.sp = u.skill.spCost; u.skill.charges = Math.max(1, u.skill.maxCharges || 1);
  const t0 = h.b.time;
  assert.ok(u.skill.activate('test'));
  for (let i = 0; i < 75; i++) h.step();
  assert.equal(hits.length, 2);
  const lo = (w) => t0 + TEXAS_S2.preDelay + w * TEXAS_S2_REPEAT + TEXAS_S2.life;
  for (const [i, t] of hits.entries()) {
    assert.ok(t >= lo(i) - 0.05 && t <= lo(i) + TEXAS_S2.bornDelayMax + 0.05, `hit ${i + 1} at ${(t - t0).toFixed(3)} s after the cast`);
  }
  const fx = h.eventsOf('fx').filter((f) => f[1] === 'ofx');
  assert.equal(fx.filter((f) => f[4]?.name === TEXAS_S2.sword && f[4].on === e.id).length, 2, 'a falling sword on it per wave');
  assert.equal(fx.filter((f) => f[4]?.sfx === TEXAS_S2.hit && f[4].on === e.id).length, 2, 'its hit sound per sword');
});
