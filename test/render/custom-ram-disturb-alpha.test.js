// [CUSTOM 2026-12-08] (owner: "Lappland alter s3 wolf go into enemy unit, aura looks too faint") The battle family's
// Torappu/Particles/Ram/Disturb(CustomData) doubles its alpha like its colour: both of its compiled programs in
// [uc]shaders.ab (tools/ofx/shdump.py) end `dp2 r0.y, colour.wwww, _Opacity.xxxx` / `mul_sat o0.w, dissolve, r0.y` —
// 2 × alpha × _Opacity. Its alpha was halved (on an assumption), so 荒芜拉普兰德 S3's ring under an enemy her wolf sits on
// (whitw2_skill_03_mark_02: material s3_mark03, vertex alpha 0.2941, _MainColor alpha 0.859) drew at half its strength.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matUniforms, ovPlan } from '../../public/js/render/ofx/player.js';

const lib = { white: { w: 1 }, texture: () => ({ tex: null }) };
const mat = (sh, extra = {}) => ({ n: 'm', sh, bl: 'alpha', tex: {}, f: { _Opacity: 1, ...extra }, c: { _MainColor: [1, 1, 1, 0.859] }, kw: [] });

test('the battle Ram/Disturb(CustomData): colour and alpha both × 2', () => {
  const u = matUniforms(lib, mat('Torappu/Particles/Ram/Disturb(CustomData)'));
  assert.deepEqual(u.uTint.map((x) => +x.toFixed(4)), [2, 2, 2, 1.718]);
  const half = matUniforms(lib, mat('Torappu/Particles/Ram/Disturb(CustomData)', { _Opacity: 0.5 }));
  assert.equal(+half.uTint[3].toFixed(4), 0.859, '× _Opacity');
  // the same as the animated illustrations' one
  const l2d = matUniforms(lib, mat('Torappu/Particles-L2D/Ram/Disturb(CustomData)'));
  assert.deepEqual(l2d.uTint, u.uTint);
});

test('its animated colour: the alpha doubled too', () => {
  const m = mat('Torappu/Particles/Ram/Disturb(CustomData)');
  const plan = ovPlan({ '_MainColor.a': 0.5 }, matUniforms(lib, m), { dbl: true });
  assert.equal(plan.length, 1);
  assert.equal(plan[0].m, 2);
});
