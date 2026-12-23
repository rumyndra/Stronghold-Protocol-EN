// [CUSTOM 2026-12-23] (owner, of 异客 S3: "Fix it for every skill") an instant / charge skill the game casts in its SKILL
// state with no attack of its own (shared/skillAttackModes.js [2]) holds the operator's attacks for its clip
// (shared/allyAttackClips.js `s`) and its effect comes at the clip's strike (SkillSpec onStrike) — not if she has left or
// been knocked out by then (server/sim/skills.js _holdForCast).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, castStrike } from '../helpers/battleHarness.js';
import { ALLY_ATTACK_CLIPS } from '../../shared/allyAttackClips.js';

const field = (o = {}) => makeBattle({ seed: 3, autoFinish: false, timeLimit: 200, captureNoisy: true,
  flags: { allyWindup: true }, defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e8, speed: 0, atk: 0 }) } },
  units: [{ chessId: 'chess_char_6_05_a', row: 9, col: 4, skillIndex: 2 }], enemies: [{ key: 'e', pos: [9, 6] }], ...o });

test('异客 S3: no attack during her Skill_3 clip; the storm at its strike', () => {
  const [clip, strike] = ALLY_ATTACK_CLIPS.char_472_pasngr.s[2];
  assert.deepEqual([clip, strike], [1.2, 0.267]);
  const h = field();
  const u = h.unit('chess_char_6_05_a');
  h.run(0.5);
  h.events.splice(0);
  assert.ok(u.skill.activate('test', { free: true }));
  const t0 = h.b.time;
  assert.equal(castStrike(u), strike);
  const ev = [];
  for (let i = 0; i < 30 * 2; i++) { h.step(); ev.push(...h.events.splice(0).map((e) => ({ t: h.b.time - t0, e }))); }
  const storm = ev.find(({ e }) => e[0] === 'fx' && e[1] === 'storm');
  assert.ok(storm && storm.t >= strike - 1e-6 && storm.t < strike + 2 / 30 + 1e-6, `storm at ${storm?.t}`);   // (the scheduler's tick)
  const swings = ev.filter(({ e }) => (e[0] === 'swing' || e[0] === 'atk') && e[1] === u.id && e[3] !== 'chain');
  assert.ok(swings.length && swings.every(({ t }) => t >= clip - 1e-6), `first attack at ${swings[0]?.t}`);
});

test('the strike does not come if she is knocked out before it', () => {
  const h = field();
  const u = h.unit('chess_char_6_05_a');
  h.run(0.5);
  h.events.splice(0);
  assert.ok(u.skill.activate('test', { free: true }));
  h.step();
  h.b.kill(u);
  h.run(1);
  assert.equal(h.events.filter((e) => e[0] === 'fx' && e[1] === 'storm').length, 0);
});

test('a SKILL-state cast with no strike of its own still holds the attacks for its clip (锡人 S2)', () => {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 200, captureNoisy: true, flags: { allyWindup: true },
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e8, speed: 0, atk: 0 }) } },
    units: [{ chessId: 'chess_char_1_16_a', row: 9, col: 4, skillIndex: 1 }], enemies: [{ key: 'e', pos: [9, 5] }] });
  const u = h.unit('chess_char_1_16_a');
  h.run(0.5);
  assert.equal(u.skill.id, 'skchr_tinman_2');
  assert.ok(u.skill.activate('test', { free: true }));
  const clip = ALLY_ATTACK_CLIPS[u.def.charId]?.s?.[1]?.[0];
  assert.ok(clip > 0);
  assert.ok(u.atkCd >= clip - 1e-6, `attacks wait ${u.atkCd} ≥ ${clip}`);
});
