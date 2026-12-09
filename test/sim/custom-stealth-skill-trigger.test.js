// [CUSTOM 2026-11-23] (owner: "Invisible enemies should not cause operators to use skills, because they can't see them")
// A SKILL_RANGE skill (诗怀雅 S1, its own 技能范围) waits while the only enemy on that range is an unblocked 隐匿 one, and
// casts once that enemy is revealed. server/sim/battle/queries.js anyEnemyInKeys `{ seen: true }`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const CHESS = JSON.parse(fs.readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8'));
const ID = 'chess_char_3_03_a';   // 诗怀雅
const SKILL = 'skchr_swire_1';
const dummy = () => enemyRec({ key: 'enemy_dummy', hp: 1e8, atk: 0, speed: 0 });

function cast({ reveal }) {
  const index = CHESS[ID].skills.find((s) => s.skillId === SKILL).index;
  const h = makeBattle({
    defs: { enemies: { enemy_dummy: dummy() } }, timeLimit: 60, autoFinish: false,
    units: [{ chessId: ID, row: 10, col: 3, dir: 'RIGHT', skillIndex: index, carryState: { sp: 999 } }],
  });
  h.step();
  const u = h.unit(ID);
  assert.equal(u.skill.id, SKILL);
  assert.equal(u.skill.rule, 'SKILL_RANGE');
  const e = h.spawn('enemy_dummy', { pos: [10, 4] });   // one tile ahead: inside the 技能范围
  h.b.addBuff(e, { key: 'test:stealth', flags: { stealth: true }, persist: true });
  if (reveal) h.b.addBuff(e, { key: 'test:reveal', flags: { reveal: true }, persist: true });
  let at = null;
  h.b.on('skillStart', (ctx) => { if (ctx.unit === u && at == null) at = h.b.time; }, { priority: 1000 });
  h.run(5);
  checkInvariants(h.b);
  return { h, e, u, at: () => at };
}

test('SKILL_RANGE: an unseen 隐匿 enemy on the skill range does not start the skill; a revealed one does', () => {
  const hidden = cast({ reveal: false });
  assert.equal(hidden.at(), null, 'no cast on an enemy the operator cannot see');
  hidden.h.b.addBuff(hidden.e, { key: 'test:reveal', flags: { reveal: true }, persist: true });
  hidden.h.run(3);
  assert.notEqual(hidden.at(), null, 'casts once the enemy is revealed');
  const seen = cast({ reveal: true });
  assert.notEqual(seen.at(), null, 'revealed from the start: casts');
});
