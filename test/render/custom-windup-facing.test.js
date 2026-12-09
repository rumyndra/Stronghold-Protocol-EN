// [CUSTOM] (owner's report 2026-11-14: 投石机 bounty's wind-up faced away from its target, then it turned to throw) an
// attack's wind-up faces the target as its clip starts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';

let fake, UnitView;
before(async () => { fake = installFakePixi(); ({ UnitView } = await import('../../public/js/render/units.js')); });
after(() => fake.restore());

test('an enemy faces its target at the wind-up', () => {
  const cam = () => presetCamera('normal', { width: 1280, height: 720 });
  const e = new UnitView(fakeViewCtx(fake.P, { cam }), { id: 9, side: 'enemy', kind: 'enemy', defId: 'enemy_x', x: 5, y: 5, maxHp: 1000 });
  try {
    e.visFacing = -1;
    e.faceWindUp({ x: 8, y: 5, isEnemy: false });
    assert.equal(e.visFacing, 1, 'turned right to the target before the strike');
  } finally { e.destroy(); }
});

test('the look-ahead and the swing call it', () => {
  const w = readFileSync(new URL('../../public/js/render/app/windup.js', import.meta.url), 'utf8');
  assert.ok(w.includes('v.faceWindUp?.(views.get(e[2]));'));
  const u = readFileSync(new URL('../../public/js/render/units.js', import.meta.url), 'utf8');
  assert.ok(u.includes('else if (target && this.isEnemy) this.faceWindUp(target);'));
});

// [CUSTOM] (owner's report 2026-11-20: 假想敌：铳) the last steps of its walk, still arriving as velocity after the swing
// started, no longer turn a swinging enemy back
test('a swinging enemy keeps the wind-up facing against a late walk velocity', () => {
  const u = readFileSync(new URL('../../public/js/render/units.js', import.meta.url), 'utf8');
  assert.ok(u.includes("const swinging = this.isEnemy && this.actor?.mode === 'attack';"));
  assert.ok(u.includes('if ((this.isEnemy || this.turns) && !swinging && !this.slide?.keepFacing && Math.abs(s.vx) > 0.08)'));
});
