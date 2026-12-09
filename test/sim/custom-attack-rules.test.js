// [CUSTOM] (owner's report 2026-11-17) a committed attack whose target dies before the strike follows the game's own rule
// for that attack (shared/allyAttackRules.js, server/sim/ai.js resolveSwing): 灰毫's shell (_allowNoTarget) still flies
// to the spot and bursts there; an attack with no such rule lands nothing and its attack interval runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { ALLY_ATTACK_RULES } from '../../shared/allyAttackRules.js';

function swingThenKill(chessId) {
  const h = makeBattle({ units: [{ chessId, row: 10, col: 3 }], enemies: [{ key: 'enemy_1007_slime', time: 0, route: 0, count: 3, interval: 0.05 }],
    seed: 2, timeLimit: 60, flags: { allyWindup: true, startOpCooldown: 0 } });
  const u = h.battle.allyUnits[0];
  for (let i = 0; i < 1800 && !u.swing; i++) h.run(1 / 30);
  assert.ok(u.swing, 'a committed attack started');
  const t = u.swing.targets[0], rule = u.swing.rule;
  const others = h.battle.enemies.filter((e) => e !== t && e.alive);
  h.battle.kill(t, null);
  const n0 = h.eventsOf('dmg').length;
  h.run(4);
  return { h, u, t, rule, others, dmg: h.eventsOf('dmg').slice(n0) };
}

test('the rule table holds 灰毫: her shell fires with no target left', () => {
  assert.deepEqual(ALLY_ATTACK_RULES.char_431_ashlok.a.r, [0, 1, 0]);
});

test('灰毫: her target dies in the wind-up — the shell still lands where it stood and bursts on the enemies around it', () => {
  const { t, rule, others, dmg } = swingThenKill('chess_char_2_18_a');
  assert.deepEqual(rule, [0, 1, 0]);
  const hit = new Set(dmg.map((d) => d[1]));
  assert.ok(others.some((e) => hit.has(e.id)), 'the burst hit an enemy near the spot');
  assert.ok(!hit.has(t.id), 'not the dead target');
});
