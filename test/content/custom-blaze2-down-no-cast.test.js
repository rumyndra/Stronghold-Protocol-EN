// [CUSTOM 2026-12-21] (owner: "she was downed, but her sp bar didn't change into the blue sp bar where she gains sp slowly,
// until it's full and she stands back up. It was still bullets even when she has her shield, and she's crouching. Her S3
// aura and border effects were active as well. and no matter how long it took she didn't get back up") 烛煌's 绝处重燃 down
// is the game's reborn mode (buff_template_holder blaze2_t_2 → ability blaze2[to_reborn_state]: mode 1), which has no
// skill: the official basic strategy's 0.2 s check (battle flag skillGrid) cast her S3 while she lay there, and its burn
// outpaced the down's regen. Now she casts nothing while down (buff flag noCast, skills.js activate) and stands at full HP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { TICK } from '../../server/sim/constants.js';

test('烛煌 S3 is not cast while she is down; she stands up, then casts it', () => {
  const h = makeBattle({ autoFinish: false, timeLimit: 120, flags: { skillGrid: true },
    units: [{ uid: 1, chessId: 'chess_char_5_03_a', row: 9, col: 4, dir: 'RIGHT', skillIndex: 2 }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e8, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 6] }] });
  const u = h.unit(1);
  let downedCast = false, stoodAt = null, castAfter = false, killed = false;
  for (let i = 0; i < Math.round(70 / TICK); i++) {
    if (!killed && h.b.time > 2) { h.b.dealDamage(null, u, { amount: 1e9, type: 'true', isAttack: false }); killed = true; assert.equal(u.mem.downed, true); }
    h.step(1);
    if (!killed) continue;
    if (u.mem.downed && u.skill.active) downedCast = true;
    if (!u.mem.downed && stoodAt == null) stoodAt = h.b.time;
    if (stoodAt != null && u.skill.active) castAfter = true;
  }
  assert.equal(downedCast, false, 'no cast while down');
  assert.ok(stoodAt != null && stoodAt < 45, `stood up (${stoodAt})`);
  assert.ok(castAfter, 'cast once she stood');
});
