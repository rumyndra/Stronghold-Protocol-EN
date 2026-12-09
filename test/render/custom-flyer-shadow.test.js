// [CUSTOM] (owner's report 2026-11-03) a flying enemy's shadow stays right under its body as drawn: the lifted body drifts
// sideways under the perspective camera (away from the screen centre), its shadow on the ground did not follow.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { UF } from '../../shared/constants.js';

let fake, UnitView;
before(async () => { fake = installFakePixi(); ({ UnitView } = await import('../../public/js/render/units.js')); });
after(() => fake.restore());
const cam = () => presetCamera('normal', { width: 1280, height: 720 });

test('the shadow of a flyer at the board edges sits under its body on screen', () => {
  for (const [x, y] of [[0, 9], [10, 9], [10, 12], [5, 10]]) {
    const v = new UnitView(fakeViewCtx(fake.P, { cam }), { id: 1, side: 'enemy', kind: 'enemy', defId: 'enemy_x', x, y, maxHp: 100, motion: 'FLY' });
    v.sync({ x, y, hp: 100, maxHp: 100, sp: 0, spMax: 0, flags: UF.FLYING, anim: 0, vx: 0, vy: 0 }, 1);
    for (let i = 0; i < 30; i++) v.update(1 / 60, cam(), i / 60);
    assert.ok(v.hover > 0.1, 'aloft');
    assert.ok(Math.abs(v.shadow.position.x - v.root.position.x) < 0.5, `${x},${y}: shadow ${v.shadow.position.x} body ${v.root.position.x}`);
    assert.ok(v.shadow.position.y > v.root.position.y, 'on the ground below it');
    v.destroy();
  }
});
