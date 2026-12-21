// [CUSTOM 2026-12-08] (owner: "ulpianus s3 leaves a trail of tiles? check with game") A looping skill cast effect stops
// at its ability's end event, as an attack's does: 乌尔比安 S3's ground strip ulpia_skill_03_range_02 (bindings: cast
// [0, [range_02], 2 ON_CAST_START, 3 ON_CAST_END, 0], ability AOEAttack, clip Skill_3_Begin) runs while he throws the
// anchor and ends with the throw clip. It ran until the skill ended and stayed on his old tiles once he moved to the
// anchor (render/ofx/battle.js OfxBattle._castEnd).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const P = OfxBattle.prototype;
function rig(anim, left) {
  const view = { id: 1, actor: { spine: { state: { tracks: [{ animation: { name: anim, duration: 1 }, trackTime: 1 - left, timeScale: 1, loop: false }] } } } };
  const state = { loops: [] };
  const me = { pending: [], skills: new Map([[1, state]]), _clipLeft: P._clipLeft, _strike: () => 0.4 };
  const g = { stopped: 0, stop() { this.stopped++; } };
  state.loops.push(g);
  const run = (secs) => { for (let t = 0; t < secs; t += 0.05) { const due = []; me.pending = me.pending.filter((p) => { p.t -= 0.05; if (p.t <= 1e-9) { due.push(p); return false; } return true; }); for (const p of due) p.fn(); } };
  return { view, state, me, g, run };
}
const sr = { abilities: [{ name: 'AOEAttack', anim: 'Skill_3_Begin', cast: [[0, ['strip'], 2, 3, 0]] }] };

test('an ON_CAST_END loop stops when its ability\'s clip ends, and leaves the skill\'s loops', () => {
  const { view, state, me, g, run } = rig('Skill_3_Begin', 0.6);
  P._castEnd.call(me, view, state, sr, [0, ['strip'], 2, 3, 0], 'strip', g, 'swing');
  run(0.4);
  assert.equal(g.stopped, 0, 'still running during the throw');
  run(0.5);
  assert.equal(g.stopped, 1, 'stopped as the throw clip ends');
  assert.equal(state.loops.length, 0);
});

test('an ability with no clip of its own, or a clip that never shows, keeps it until the skill ends', () => {
  const a = rig('Skill_3_Begin', 0.6);
  P._castEnd.call(a.me, a.view, a.state, { abilities: [{ name: 'x', cast: [[0, ['strip'], 2, 3, 0]] }] }, [0, ['strip'], 2, 3, 0], 'strip', a.g, 'swing');
  a.run(3);
  assert.equal(a.g.stopped, 0);
  const b = rig('Idle', 0.6);
  P._castEnd.call(b.me, b.view, b.state, sr, [0, ['strip'], 2, 3, 0], 'strip', b.g, 'swing');
  b.run(3);
  assert.equal(b.g.stopped, 0);
});

// [CUSTOM 2026-12-21] (owner: "exusai (non alter) 's gun spray effect keeps playing on death") the clip's end is waited for
// whether or not the skill still runs — was: a newer activation, or the skill having ended (an instant skill: 能天使 S1's
// angle_skill_01_start, cast on the strike [0, [start], 4, 6, 0] of the attack it charges, ends before that strike), gave
// the wait up and the loop was never stopped
test('the skill already over (an instant skill) or a newer activation: it still stops when the clip ends', () => {
  const a = rig('Attack', 0.3);
  a.me.skills.delete(1);
  P._castEnd.call(a.me, a.view, a.state, { abilities: [{ name: 'skchr_angel_1', anim: 'Attack', cast: [[0, ['spray'], 4, 6, 0]] }] }, [0, ['spray'], 4, 6, 0], 'spray', a.g, 'strike');
  a.run(1);
  assert.equal(a.g.stopped, 1);
  const b = rig('Skill_3_Begin', 0.6);
  P._castEnd.call(b.me, b.view, b.state, sr, [0, ['strip'], 2, 3, 0], 'strip', b.g, 'swing');
  b.me.skills.set(1, { loops: [] });
  b.run(2);
  assert.equal(b.g.stopped, 1);
});

test('the skill over and its clip never showing: stopped after the wait; the unit down or gone: at once', () => {
  const a = rig('Idle', 0.6);
  a.me.skills.delete(1);
  P._castEnd.call(a.me, a.view, a.state, sr, [0, ['strip'], 2, 3, 0], 'strip', a.g, 'swing');
  a.run(1.2);
  assert.equal(a.g.stopped, 1);
  const b = rig('Idle', 0.6);
  P._castEnd.call(b.me, b.view, b.state, sr, [0, ['strip'], 2, 3, 0], 'strip', b.g, 'swing');
  b.view.alive = false;
  b.run(0.1);
  assert.equal(b.g.stopped, 1);
});

test('the activation stops its looping casts that the ability stops (not flag 1)', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /if \(g && doc\.prefabs\[n\]\?\.fx\?\.loop && !\(e\[4\] & 1\)\) this\._castEnd\(view, state, sr, e, n, g, phase\);/);
});

test('the real bindings: 乌尔比安 S3\'s strip is a cast-start → cast-end effect of the throw', { skip: !existsSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url)) }, () => {
  const b = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  const ab = b.skills.skchr_ulpia_3.abilities.find((a) => a.cast.some((c) => c[1].includes('ulpia_skill_03_range_02')));
  assert.equal(ab.anim, 'Skill_3_Begin');
  assert.deepEqual(ab.cast.find((c) => c[1].includes('ulpia_skill_03_range_02')).slice(2), [2, 3, 0]);
});
