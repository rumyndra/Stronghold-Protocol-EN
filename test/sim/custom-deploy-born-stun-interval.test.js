// [CUSTOM] (owner's reports 2026-11-14 / 15)
// 1. 砾 redeployed onto an enemy lands (her deploy clip: the drop) before she attacks (battle/deploy.js bornUntil).
// 2. A stun that cuts an enemy's wind-up does not reset its attack interval: the next wind-up starts a full interval
//    after the cut one did (ai.js updateEnemy).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { ALLY_DEPLOY_CLIPS } from '../../shared/allyDeployClips.js';

test('a redeployed operator attacks only after its deploy clip', () => {
  const h = makeBattle({ seed: 2, timeLimit: 300, autoFinish: false,
    defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, atk: 0, speed: 0 }) } },
    units: [{ chessId: 'chess_char_2_12_a', row: 9, col: 5, dir: 'RIGHT' }],
    enemies: [{ key: 'enemy_dummy', pos: [9, 6] }] });
  h.step();
  const g = h.unit('chess_char_2_12_a');
  h.b.retreat(g, { reason: 'test' });
  g.respawnAt = h.b.time;
  const ps = h.b.getPlayer(g.ownerId); if (ps) ps.dp = 99;
  let t0 = null, first = null;
  h.b.on('deploy', (c) => { if (c.unit === g) t0 = h.b.time; });
  h.b.on('attack', (c) => { if (c.attacker === g && first == null) first = h.b.time; });
  h.runUntil(() => first != null, 30);
  assert.ok(t0 != null && first != null, 'redeployed and attacked');
  const born = ALLY_DEPLOY_CLIPS.char_237_gravel;
  assert.ok(born > 0.5);
  assert.ok(first - t0 >= born - 1e-6, `first attack ${first - t0} s after the redeploy, clip ${born} s`);
});

test('a stun cutting an enemy wind-up keeps its attack interval running', () => {
  const run = (stunAt) => {
    // a ranged dummy: 4 s interval, a 2 s wind-up (its attack clip's strike frame)
    const rec = { ...enemyRec({ key: 'enemy_dummy', hp: 1e9, atk: 1, speed: 0, range: 2, bat: 4 }), attackAnim: { clip: 'Attack', dur: 2.5, hit: 2 } };
    const h = makeBattle({ seed: 2, timeLimit: 300, autoFinish: false, defs: { enemies: { enemy_dummy: rec } },
      units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 5, dir: 'RIGHT' }],
      enemies: [{ key: 'enemy_dummy', pos: [9, 6] }] });
    const swings = [];
    let e = null, stunned = false;
    for (let i = 0; i < 30 * 30; i++) {
      h.step();
      e ??= h.b.enemyUnits?.find?.((x) => x.alive) ?? [...h.b.units.values()].find((x) => x.side === 'enemy' && x.alive);
      for (const ev of h.events.splice(0)) if (ev[0] === 'swing' && e && ev[1] === e.id) swings.push(h.b.time);
      if (stunAt && !stunned && swings.length === 2 && h.b.time - swings[1] > 0.5) { stunned = true; h.b.applyStatus(e, 'stun', { duration: 0.1 }); }
      if (swings.length >= 3) break;
    }
    return { swings, iv: e.s.interval };
  };
  const a = run(false), b = run(true);
  assert.ok(a.swings.length >= 3 && b.swings.length >= 3);
  // the swing after the cut one starts a full interval later (+ the 0.1 s stun, the cooldown paused while stunned)
  const gap = b.swings[2] - b.swings[1];
  assert.ok(gap >= b.iv - 0.05, `next wind-up ${gap} s after the cut one (interval ${b.iv})`);
  assert.ok(Math.abs(gap - (a.swings[2] - a.swings[1]) - 0.1) < 0.1, 'as without the stun, + the stun');
});
