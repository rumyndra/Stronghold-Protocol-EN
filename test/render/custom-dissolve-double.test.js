// [CUSTOM] (owner's report 2026-11-14: "Catherine's attacks swing animation has a lingering streak with no animation")
// 凯瑟琳's cathy_attack_01_start: its clip slides the slashes' second dissolve texture (_DissolveTex_02_ST offset x,
// 0.2 → 0 → 0.8) to wipe them in and out — a binding the player could not name, and a texture its shader did not read.
// Now the binding resolves and "Dissolve … Double" cuts the alpha by its second dissolve texture too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matAttr, ovPlan } from '../../public/js/render/ofx/player.js';

test('her clip bindings resolve to the Double shader\'s second dissolve texture and tint', () => {
  assert.equal(matAttr('#789199234'), 'material._DissolveTex_02_ST.z');
  assert.equal(matAttr('#252328322'), 'material._DissolveTex_02_ST.x');
  assert.equal(matAttr('#1090582214'), 'material._TintColor.r');
});

test('the shader reads the second dissolve texture; the clip drives its offset', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  assert.match(src, /uniform sampler2D uDiss2Tex; uniform vec4 uDiss2ST; uniform vec3 uDiss2;/);
  assert.match(src, /float d2 = tex\(uDiss2Tex, vUV \* uDiss2ST\.xy \+ uDiss2ST\.zw\)\.r;/);
  // ([CUSTOM 2026-12-01] what an animated property sets is planned once — ovPlan — and applied from the plan: draw())
  assert.match(src, /else if \(prop === '_DissolveTex_02_ST'\) arr\(u\.uDiss2ST, xyzw\);/);
  const u = { uDiss2ST: [1, 1, 0, 0], uK: [0, 0, 0, 0] };
  const plan = ovPlan({ '_DissolveTex_02_ST.z': 0.4, '_DissolveTex_02_ST.w': -0.2 }, u, {});
  assert.deepEqual(plan.map((e) => [e.c, e.a === u.uDiss2ST, e.i]), [[3, true, 2], [3, true, 3]]);
  assert.match(src, /const diss2 = \/\\\/Dissolve\\\/Dissolve\.\* Double\/\.test\(sh\) \? tx\('_DissolveTex_02'\) : null;/);
});
