// [CUSTOM] (owner's report 2026-11-13: "for skills that change the operator's attack, like mostima s3, the skill starts
// immediately when sp reaches max but the next attack still waits for her normal attacks's interval. it should reset her
// attack interval instead") a cast by an every-tick rule (莫斯提马 S3: ACTIVE_RANGE) of a skill with an attack of its own
// starts that attack at once (skills.js _interruptAttack), as the basic strategy's casts do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

test('莫斯提马 S3: her first ripple swing starts as the skill starts', () => {
  const DEFS = { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0 }) } };
  const h = makeBattle({ defs: DEFS, autoFinish: false, timeLimit: 400, seed: 5,
    units: [{ chessId: 'chess_char_4_02_a', row: 10, col: 3 }], enemies: [{ key: 'enemy_dummy', pos: [10, 5] }] });
  const u = h.unit('chess_char_4_02_a');
  assert.equal(u.skill.rule, 'ACTIVE_RANGE');
  let cast = null, swing = null;
  for (let i = 0; i < 30 * 80 && swing == null; i++) {
    h.step(1);
    for (const e of h.events.splice(0)) {
      if (e[0] === 'skill' && e[1] === u.id && e[2]) cast = h.b.time;
      else if (cast != null && e[0] === 'swing' && e[1] === u.id) swing = h.b.time;
    }
  }
  assert.ok(cast != null && swing != null, 'cast, then a swing');
  assert.ok(swing - cast < 0.1, `the swing starts with the skill (${(swing - cast).toFixed(2)} s after it)`);
});
