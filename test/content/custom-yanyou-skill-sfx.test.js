// [CUSTOM 2026-12-23] (owner: "does yan's protection's skill have a sound effect? its' silent right now") 炎佑's 祛恶之焰
// names its Skill_2's official banks as it is cast (the client's enemy-cast sounds are an enemy's only) and stops its
// ON_ABILITY_ON bank at the channel's end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { spawnYanyou, YANYOU_SFX } from '../../server/sim/content/tokens.js';

test('the cast rings Skill_2 start / on and the line projectile hit; the end stops the on bank', () => {
  const h = makeBattle({ timeLimit: 300, autoFinish: false, seed: 9, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e8, speed: 0, atk: 0 }) } },
    units: [{ chessId: 'chess_char_1_02_a', row: 10, col: 3 }], enemies: [{ key: 'e', pos: [9, 5] }] });
  h.step();
  const y = spawnYanyou(h.b, h.b.players[0].playerId, { count: 1 })[0];
  y.skill.sp = 1e9; y.skill.gainSp?.(1e9, 'test');
  const ev = [];
  for (let i = 0; i < 30 * 40 && !ev.some((e) => e[4]?.sfxStop); i++) { h.step(); ev.push(...h.events.splice(0)); }
  const cast = ev.find((e) => e[0] === 'fx' && e[1] === 'ofx' && e[4]?.name === 'enemy_acloon_skill_loop_1_line');
  assert.ok(cast, 'the skill was cast');
  assert.deepEqual(cast[4].sfx, [YANYOU_SFX.start, YANYOU_SFX.on, YANYOU_SFX.proj]);
  const stop = ev.find((e) => e[0] === 'fx' && e[1] === 'ofx' && e[4]?.stop && e[4]?.sfxStop);
  assert.ok(stop, 'the channel ended');
  assert.deepEqual(stop[4].sfxStop, [YANYOU_SFX.on]);
});
