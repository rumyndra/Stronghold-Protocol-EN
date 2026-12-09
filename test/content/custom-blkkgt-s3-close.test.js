// [CUSTOM 2026-12-08] (owner: "Is degenbreacher operator supposed to be able to spam his s3 with swift alliance? Like he
// skips his skill end animation or cuts it short, and starts the s3 again without finishing the skill end animation?")
// 锏 S3 归于宁静 as the game's skill runs it ([uc]skills.ab skchr_blkkgt_3: MultiAttack then EndAttack in sequence,
// `_earlySkillFinishAtAttackFinished` 0, `_allowSpRecoveryWhenAffecting` 0): the closing EndAttack — clip Skill_3_End,
// 1.567 s, its strike at 0.333 s — is the skill's last ability. The client is shown the skill off as that clip starts
// (one 'skill' 0, the SKILL bit off: it plays Skill_3_End then); the skill itself ends — 「技能结束时」, 迅捷's refund,
// SP again — only when the clip is over, so no new cast can cut it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { UF } from '../../shared/constants.js';
import { flagsOf } from '../../server/sim/snapshot.js';

const dummy = (key) => enemyRec({ key, hp: 1e8, speed: 0 });

test('锏 S3: the End clip is part of the skill — shown off as it starts, ended (and SP back) as it ends', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_dummy: dummy('enemy_dummy') } },
    timeLimit: 120, seed: 3,
    units: [{ chessId: 'chess_char_6_19_a', row: 10, col: 5, carryState: { sp: 34 } }],
    enemies: [{ key: 'enemy_dummy', pos: [10, 6] }],
    hooks: ['skillStart', 'skillEnd'],
  });
  const u = h.unit('chess_char_6_19_a');
  const iv = u.def.skill.bb.d_hit_interval;
  assert.ok(h.runUntil(() => u.skill.active, 10));
  const t0 = h.hooksOf('skillStart').find((c) => c.unit === u).t;
  const flagAt = (t) => { h.runUntil(() => h.b.time >= t, 10); return !!(flagsOf(u) & UF.SKILL); };
  assert.equal(flagAt(t0 + 10 * iv - 0.2), true, 'slashing: shown on');
  assert.equal(flagAt(t0 + 10 * iv + 0.5), false, 'its closing clip: shown off');
  assert.equal(u.skill.active, true, '… while the skill goes on');
  assert.equal(u.skill.sp, 0, 'no SP back meanwhile');
  h.runUntil(() => !u.skill.active, 10);
  const end = h.hooksOf('skillEnd').find((c) => c.unit === u);
  assert.ok(Math.abs(end.t - (t0 + 10 * iv + 1.567)) < 0.05, `the skill ends with Skill_3_End (${(end.t - t0).toFixed(3)} s)`);
  // one 'skill' 0, as the clip starts
  const offs = h.eventsOf('skill').filter((e) => e[1] === u.id && e[2] === 0);
  assert.equal(offs.length, 1);
  // a full SP bar given at that end (迅捷's refund, say) casts again only then
  u.skill.sp = u.skill.spCost;
  assert.ok(h.runUntil(() => u.skill.active, 5));
  assert.ok(h.b.time >= end.t, 'the next cast after the clip');
});
