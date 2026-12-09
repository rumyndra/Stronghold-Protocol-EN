// [CUSTOM 2026-12-06] (owner: "find every instance of operators using a separate attack interval for skills and implement,
// remove our makeshift solution") a skill's own mode attacks with its own cooldown (Unit.switchAttackMode); a SKILL-state
// cast cuts the swing being cast but leaves the attack cooldown; an instant SKILL-state cast attacks at once and gives the
// cooldown back; a plain buff skill touches neither (server/sim/skills.js, shared/skillAttackModes.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { SKILL_ATTACK_MODES } from '../../shared/skillAttackModes.js';

function run(chessId, skillIndex) {
  const h = makeBattle({ seed: 5, autoFinish: false, timeLimit: 400, captureNoisy: true, flags: { skillGrid: true, allyWindup: true },
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0 }) } },
    units: [{ chessId, row: 9, col: 4, skillIndex }], enemies: [{ key: 'e', pos: [9, 6] }] });
  return { h, u: h.unit(chessId) };
}
/** Step until `u`'s cooldown has run `left` s from a fresh attack; fill its SP; the swings and skill events after. */
function fillMid(h, u) {
  for (let i = 0; i < 30 * 6 && !(h.b.time > 3 && u.atkCd > 1 && !u.swing); i++) h.step();
  const cd = u.atkCd, t0 = h.b.time;
  u.skill.gainSp(9999, 'init', true);
  const ev = [];
  for (let i = 0; i < 30 * 4; i++) { h.step(); for (const e of h.events.splice(0)) if (e[1] === u.id) ev.push({ t: h.b.time - t0, e }); }
  return { cd, ev };
}

test('the data: 惊蛰 S2 and 莫斯提马 S3 move her to a mode of their own and cast in the SKILL state; 松果 S1 casts in it', () => {
  assert.deepEqual([...SKILL_ATTACK_MODES.skchr_leizi_2], [1, 0, 1]);
  assert.deepEqual([...SKILL_ATTACK_MODES.skchr_mostma_3], [1, 0, 1]);
  assert.deepEqual([...SKILL_ATTACK_MODES.skchr_pinecn_1], [-1, 0, 1]);
});

test('惊蛰 S2: her S2 mode\'s attack is ready — the skill and its first attack at once; the Default cooldown held and given back after', () => {
  const { h, u } = run('chess_char_1_03_a', 1);
  const { cd, ev } = fillMid(h, u);
  const sk = ev.find((x) => x.e[0] === 'skill' && x.e[2] === 1);
  assert.ok(sk && sk.t < 0.25, 'the skill within the 0.2 s check');
  const sw = ev.find((x) => x.e[0] === 'swing' && x.t >= sk.t - 1e-9);
  assert.ok(sw && Math.abs(sw.t - sk.t) < 0.05, `its first attack at once (${sw?.t} vs ${sk.t}; ${cd.toFixed(2)} s were left)`);
  assert.equal(u.attackMode, 1);
  const held = u.atkTimers[0];
  assert.ok(held && Math.abs(held.r - (cd - sk.t)) < 0.05, 'the Default attack\'s cooldown held where it was');
  u.skill.end('test');
  assert.equal(u.attackMode, 0);
  assert.ok(Math.abs(u.atkCd - held.r) < 0.05, 'and given back as it ends');
});

test('松果 S1: the spike goes off at once; the attack cooldown ran on and is given back', () => {
  const { h, u } = run('chess_char_3_10_a', 0);
  const { cd, ev } = fillMid(h, u);
  const sk = ev.find((x) => x.e[0] === 'skill' && x.e[2] === 1);
  const sw = ev.find((x) => x.e[0] === 'swing' && x.t >= sk.t - 1e-9);
  assert.ok(sw && Math.abs(sw.t - sk.t) < 0.05, 'the cast swings at once');
  const end = ev.find((x) => x.e[0] === 'skill' && x.e[2] === 0);
  const next = ev.find((x) => x.e[0] === 'swing' && x.t > end.t + 1e-9);
  assert.ok(next && Math.abs(next.t - Math.max(end.t, cd)) < 0.1, `the next attack when the old cooldown ends (${next?.t} vs ${cd})`);
});
