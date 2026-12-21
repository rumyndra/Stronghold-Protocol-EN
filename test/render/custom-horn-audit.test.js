// [CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything. animations sounds battle logic etc. ensure correct
// ness.") 号角 against her charpack and skills prefab: a ranged attack plays her mode's shooting clip (RangedAttack:
// Attack_B, S3 Skill_3_B_Loop, facing down S3(D)'s Skill_Down_3_Loop), a blocked one the melee clip (Attack_A /
// Skill_3_A_Loop); S3 facing down is mode S3(D) (horn_s_3[switch_mode]) resting on Skill_Down_3_Idle; the 过载 effect
// (bindings `over`: horn_s_3[overload_start]'s horn_skill_03_buff_02_02, started at ON_OVERLOAD) waits for the overload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const read = (p) => { try { return JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8')); } catch { return null; } };
const bind = read('../../public/assets/ofx/_bindings.json');
const skip = !bind?.chars?.char_4039_horn ? 'official bindings not extracted' : false;

function rig() {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { enabled: true, bind, proj: {}, skills: new Map(), modeNow: new Map(), pending: [] });
  const v = (dir, skill) => ({ id: 3, dir, info: { side: 'ally', kind: 'op', spine: 'char_4039_horn', skillIndex: skill - 1 } });
  o._skillNum = (view) => view.info.skillIndex + 1;
  return { o, v };
}

test('号角: ranged attacks play the shooting clip, blocked ones the melee clip — normal, S3, S3 facing down', { skip }, () => {
  const { o, v } = rig();
  const right = v('RIGHT', 3), down = v('DOWN', 3);
  assert.equal(o.meleeAnim(right), 'Attack_A');
  assert.equal(o.shotAnim(right), 'Attack_B');
  o.skills.set(3, { num: 3, loops: [] });
  assert.equal(o.shotAnim(right), 'Skill_3_B_Loop');
  assert.equal(o.meleeAnim(right), 'Skill_3_A_Loop');
  assert.equal(o.shotAnim(down), 'Skill_Down_3_Loop', 'S3(D) facing down');
  assert.equal(o.modeIdle(down), 'Skill_Down_3_Idle');
  assert.equal(o.modeIdle(right), 'Skill_3_Idle');
});

test('号角 S3: the 过载 effect is in the bindings `over`, not played with the skill', { skip: !bind?.skills?.skchr_horn_3?.over ? 'bindings without `over` (re-run tools/ofx/bindings.py --over)' : false }, () => {
  assert.deepEqual(bind.skills.skchr_horn_3.over, ['horn_skill_03_buff_02_02']);
  assert.deepEqual(bind.skills.skchr_horn_2.over, ['horn_skill_02_buff_02']);
  const { o, v } = rig();
  const view = v('RIGHT', 3);
  const played = [];
  o._doc = () => ({ key: 'horn', prefabs: {} });
  o.playFx = (at, d, name) => { played.push(name); return { stop() {}, insts: [] }; };
  o.skills.set(3, { num: 3, loops: [], over: bind.skills.skchr_horn_3.over, view });
  assert.equal(o.overload(view), true);
  assert.deepEqual(played, ['horn_skill_03_buff_02_02']);
  assert.equal(o.overload(view), false, 'once');
});
