// [CUSTOM 2026-11-22] (owner) 归溟幽灵鲨's 替身: her 技力 cleared as she switches (ghost2_switchbegin ClearCharacterSp), the
// SP bar a timer of the 替身's time left (ghost2_standin[switch] SpShowBuff), and the deployment's 技力 when the 本体 comes
// back with none (SP_RECOVER_STOPPED during the 替身; switchend's OnRallyPointLikeReborn touches no SP; the module's
// switch_recover_sp is its stage 2 / 3 only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { unitTuple } from '../../server/sim/snapshot.js';

test('the 替身 empties the SP, shows its time left, and the 本体 returns with none', () => {
  const h = makeBattle({ seed: 2, timeLimit: 99, autoFinish: false,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e9, atk: 99999, speed: 0, range: 1 }) } },
    units: [{ chessId: 'chess_char_5_13_a', row: 9, col: 3, dir: 'RIGHT' }], enemies: [{ key: 'e', pos: [9, 4] }] });
  const u = h.unit('chess_char_5_13_a');
  while (!u.deployed) h.step();
  u.skill.gainSp(5);
  assert.ok(h.runUntil(() => u.trait.doll, 20), 'she switches');
  assert.equal(u.skill.sp, 0, 'SP cleared');
  for (const e of h.b.enemies.slice()) if (e.alive) h.b.kill(e, null);   // (nothing knocks the 替身 out meanwhile)
  const s0 = unitTuple(u, h.b.time)[5];
  h.run(5);
  const s1 = unitTuple(u, h.b.time)[5];
  assert.ok(s0 > s1 && s1 > 0, `the bar runs down (${s0} → ${s1})`);
  assert.ok(h.runUntil(() => !u.trait.doll, 30), 'back');
  assert.equal(u.skill.sp, 0, 'no SP back');
});
