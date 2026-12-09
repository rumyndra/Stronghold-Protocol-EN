// [CUSTOM] (owner's report 2026-11-07: "pepe's s3 check for missing fxs") 佩佩 S3's hit on the struck enemy: the game's
// pepe_s_3_fx — pepe_skill_03_hit_range_01 / 02 / 03 by her 震荡 stacks, with its sound bank pepe_s3_hit_0N.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from './helpers/battleHarness.js';

test('S3 hits name the stack\'s range effect and its sound, growing to _03', () => {
  const h = makeBattle({ autoFinish: false, captureNoisy: true, timeLimit: 120, units: [{ uid: 'pepe', chessId: 'chess_char_6_06_a', skillIndex: 2, row: 10, col: 5 }],
    defs: { enemies: { enemy_probe: enemyRec({ key: 'enemy_probe', hp: 1e8, def: 0, res: 0, speed: 0, atk: 0 }) } } });
  h.step();
  const u = h.unit('pepe');
  h.spawn('enemy_probe', { pos: [10, 6] });
  assert.ok(u.skill.activate('test', { free: true }));
  h.run(20);
  const hits = h.eventsOf('fx').filter((e) => e[1] === 'ofx' && /^pepe_skill_03_hit_range_0/.test(e[4]?.name)).map((e) => e[4]);
  assert.ok(hits.length >= 3, String(hits.length));
  assert.equal(hits[0].name, 'pepe_skill_03_hit_range_01');
  assert.equal(hits[0].sfx, 'battle.ON_CUSTOM_TRIGGER.pepe_s3_hit_01');
  assert.equal(hits.at(-1).name, 'pepe_skill_03_hit_range_03');
  assert.equal(hits.at(-1).sfx, 'battle.ON_CUSTOM_TRIGGER.pepe_s3_hit_03');
});
