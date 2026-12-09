// test/render/custom-swing.test.js — [CUSTOM] a committed operator attack ('swing') plays its whole clip once: from the
// first frame, the strike when the sim strikes, never cut by the target dying / leaving (disengage), never looped.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());
const actor = (id) => { const e = assets.chars[id].spine.front; return new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e); };

test('惊蛰: one swing = the whole Attack clip, strike at the wind-up, then idle; the target falling cuts nothing', () => {
  const a = actor('char_306_leizi');
  a.setBase('idle');
  const wind = 0.766;
  assert.ok(a.swing(wind));
  assert.equal(a.current, 'Attack');
  const dt = 1 / 60;
  let t = 0;
  for (; t < wind; t += dt) { a.disengage(); a.update(dt); }
  a.attack(2.3);                                       // the strike
  let end = 0;
  for (; t < 4; t += dt) { a.disengage(); a.update(dt); if (a.mode === 'attack') end = t; }
  const full = 1.0 / (0.333 / wind);                   // clip length at the swing's speed
  assert.ok(Math.abs(end - full) < 0.05, `the whole clip plays (${end.toFixed(2)} s ≈ ${full.toFixed(2)} s)`);
  assert.equal(a.current, a.roles.idle, 'then idle — no extra cycle');
});

// (0.3.3 merge: upstream's #506 plays one clip per attack — the Attack_Loop of 隐现's normal attacks plays once per shot,
// in time with it; the looping rhythm this test held is gone)
test("隐现: after his skill (swings for Skill_x_Loop) every normal attack plays its Attack_Loop once", () => {
  const a = actor('char_498_inside');
  a.setBase('idle');
  a.setSkillIndex?.(0);
  a.setSkill(true);
  assert.ok(a.swing(0.3), 'the skill clip is swing-driven');
  const dt = 1 / 60;
  for (let t = 0; t < 1.2; t += dt) a.update(dt);
  a.setSkill(false);
  for (let t = 0; t < 1.5; t += dt) a.update(dt);
  for (let k = 0; k < 4; k++) {
    a.attack(1);
    assert.equal(a.current, 'Attack_Loop', 'each attack starts its clip (not driven by swings any more)');
    for (let s = 0; s < 1 - 1e-9; s += dt) a.update(dt);
  }
});
