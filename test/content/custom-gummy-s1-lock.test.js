// [CUSTOM 2026-12-23] (owner: "her s1 is sometimes in a "in use" state … she's not actually using it because everyone's
// hp is full. She would hold on to this state and never attack until someone loses hp and the s1 goes off") 古米 S1
// 备用军粮 picks its ally as it is cast (skchr_sunbr_1: Trigger selector → the ability's targets, _alwaysIncludeTarget)
// and throws at that ally even if it is full by then; if the ally dies first the skill's SP comes back
// (_recoverSpIfTargetDead).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const ID = 'chess_char_1_10_a', YAK = 'chess_char_1_02_a';
function field() {
  const h = makeBattle({ seed: 7, autoFinish: false, timeLimit: 400, hooks: ['heal', 'skillStart', 'skillEnd', 'damaged'], captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0, atk: 0 }) } },
    units: [{ chessId: ID, row: 9, col: 5, carryState: { sp: 999 } }, { chessId: YAK, row: 10, col: 5 }],
    enemies: [{ key: 'e', pos: [9, 5] }] });
  return { h, u: h.unit(ID), yak: h.unit(YAK) };
}

test('the ally filled by another heal before her throw: the throw still goes to it, the skill ends, she attacks again', () => {
  const { h, u, yak } = field();
  // (cast between two of her attacks: SKILL_RANGE sees the injured ally at once, the throw waits for her attack timer)
  h.runUntil(() => h.hooksOf('damaged').some((c) => c.source === u) && u.atkCd > 0.5, 10);
  assert.ok(u.atkCd > 0.5 && !u.skill.active);
  yak.hp = yak.s.maxHp * 0.5;
  h.runUntil(() => u.skill.active, 10);
  assert.ok(u.skill.active && u.skill.pending, 'cast for the injured ally, the throw waiting');
  yak.hp = yak.s.maxHp;   // healed by someone else
  h.runUntil(() => !u.skill.active, 5);
  assert.ok(!u.skill.active, 'the skill did not stay on');
  h.run(1.5);   // (the ration's flight)
  assert.ok(h.hooksOf('heal').some((c) => c.source === u && c.target === yak), 'thrown at the ally it chose');
  const t0 = h.b.time;
  h.runUntil(() => h.hooksOf('damaged').some((c) => c.source === u && c.t > t0), 10);
  assert.ok(h.hooksOf('damaged').some((c) => c.source === u && c.t > t0), 'her pan attacks go on');
});

test('the chosen ally gone before her throw: the skill ends and its SP comes back', () => {
  const { h, u, yak } = field();
  // (cast between two of her attacks: SKILL_RANGE sees the injured ally at once, the throw waits for her attack timer)
  h.runUntil(() => h.hooksOf('damaged').some((c) => c.source === u) && u.atkCd > 0.5, 10);
  assert.ok(u.atkCd > 0.5 && !u.skill.active);
  yak.hp = yak.s.maxHp * 0.5;
  h.runUntil(() => u.skill.active, 10);
  assert.ok(u.skill.active && u.skill.pending);
  const total = u.skill.spTotal + u.skill.spCost;
  h.b.kill(yak);
  h.step();
  assert.equal(yak.alive, false);
  assert.equal(u.skill.active, false);
  assert.ok(Math.abs(u.skill.spTotal - total) < 0.5, `SP back: ${u.skill.spTotal} vs ${total}`);
  assert.ok(u.skill.ready);
});
