// [CUSTOM] (owner's request 2026-11-14) 荒芜拉普兰德 S3: her wolves are only her official projectiles (no baked wolf head,
// streak or claw tear of render/drones.js), and the effects she holds fade with her under 隐匿 (units.js fxAlpha,
// ofx player.js following instances; the 隐匿 effect itself keeps its alpha).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { UF } from '../../shared/constants.js';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('app.js: no drones.js look for her wolves, no slash fallback', () => {
  const app = src('../../public/js/render/app.js');
  assert.ok(!app.includes('droneLayer.slash('), 'the claw tear stand-in is gone');
  assert.match(app, /d\.kind === 'dragon'\);\s*\n\s*droneLayer\.update\(rest/, 'only the dragon is left to drones.js');
});

test('player.js fades a following instance by its unit\'s fxAlpha unless keepAlpha', () => {
  const pl = src('../../public/js/render/ofx/player.js');
  assert.match(pl, /if \(!this\.opts\.keepAlpha\) \{\s*\n\s*const a = typeof f\.fxAlpha === 'number' \? f\.fxAlpha : 1;/);
  // (its meshes have their own shader: the fade goes in as the uAlpha uniform, multiplied into the fragment's alpha)
  assert.ok(pl.includes('c.a = clamp(c.a, 0.0, 1.0) * uAlpha;') && pl.includes('b.uniforms.uAlpha = (this.fxAlpha ?? 1) * (this.fade >= 0 ? this.fade / STACK_FADE : 1);'));
  const bt = src('../../public/js/render/ofx/battle.js');
  // ([CUSTOM 2026-11-27] then `hold: true`: held on its unit — test/render/custom-stealth-fx-draw.test.js)
  assert.match(bt, /atFeet: true, keepAlpha: true[,}]/, 'the stealth effect keeps its alpha');
});

let fake, UnitView, STEALTH_ALPHA;
before(async () => {
  fake = installFakePixi();
  ({ UnitView, STEALTH_ALPHA } = await import('../../public/js/render/units.js'));
});
after(() => fake.restore());

test('fxAlpha follows the stealth bit', () => {
  const cam = () => presetCamera('normal', { width: 1280, height: 720 });
  const v = new UnitView(fakeViewCtx(fake.P, { cam }), { id: 1, side: 'ally', kind: 'op', defId: 'char_x', tier: 6, x: 5, y: 5, maxHp: 1000, dir: 'RIGHT' });
  try {
    v.flags = 0;
    assert.equal(v.fxAlpha, 1);
    v.flags = UF.STEALTH;
    assert.equal(v.fxAlpha, STEALTH_ALPHA);
  } finally { v.destroy(); }
});
