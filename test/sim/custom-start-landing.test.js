// [CUSTOM 2026-11-21] (owner: "Battle start should wait for deploy animation too") the battle-start board lands like a
// mid-battle deploy: no attack and no skill of its own before its deploy clip ends (bornUntil); a skill that starts with
// the deployment (activateOnDeploy) still goes off as it lands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { ALLY_DEPLOY_CLIPS } from '../../shared/allyDeployClips.js';

test('the battle-start board waits for its deploy clip before acting', () => {
  const h = makeBattle({ seed: 3, timeLimit: 30, autoFinish: false, flags: { startLanding: true },
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e9, atk: 0, speed: 0 }) } },
    units: [{ chessId: 'chess_char_2_18_a', row: 9, col: 3, dir: 'RIGHT' }],
    enemies: [{ key: 'e', pos: [9, 4] }] });
  const u = h.unit('chess_char_2_18_a');
  while (!u.deployed) h.step();
  const clip = ALLY_DEPLOY_CLIPS[u.def.spine ?? u.def.charId] || 0;
  assert.ok(clip > 0, 'a deploy clip');
  assert.ok(Math.abs(u.bornUntil - (h.b.time + clip)) < 0.05 + 1e-9, 'landing until its clip ends');
  assert.equal(u.skill.activate('test'), false, 'no cast while landing');
});

test('the harness default keeps the start board landing at once', () => {
  const h = makeBattle({ seed: 3, timeLimit: 5, autoFinish: false,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e9, atk: 0, speed: 0 }) } },
    units: [{ chessId: 'chess_char_2_18_a', row: 9, col: 3, dir: 'RIGHT' }], enemies: [{ key: 'e', pos: [9, 4] }] });
  const u = h.unit('chess_char_2_18_a');
  while (!u.deployed) h.step();
  assert.equal(u.bornUntil, 0);
});
