// [CUSTOM] (owner's report 2026-11-05: some operators looked blurrier — the ones drawn through the impostor atlas) the
// impostor picture's texels land on the device-pixel grid, so it is copied 1:1 instead of resampled
import test from 'node:test';
import assert from 'node:assert/strict';
import { UnitView } from '../../public/js/render/units.js';

const pt = () => ({ x: 0, y: 0, set(x, y) { this.x = x; this.y = y; } });

test('impostor: the picture\'s first texel edge sits on a whole device pixel (also mirrored), shifted under half a pixel', () => {
  for (const r of [1, 1.5, 2]) for (const flip of [1, -1]) {
    const v = Object.create(UnitView.prototype);
    v.root = { position: pt() }; v.body = { position: pt() };
    v.root.position.set(321.37, 188.61); v.body.position.set(0, 0.29);
    v.imp = { sprite: { position: pt() }, ox: 40.13, oy: 97.4, res: r };
    v._snapImpostor(1, flip);
    const d = v.imp.sprite.position;
    const ex = (321.37 + d.x - flip * 40.13) * r, ey = (188.61 + 0.29 + d.y - 97.4) * r;
    assert.ok(Math.abs(ex - Math.round(ex)) < 1e-6 && Math.abs(ey - Math.round(ey)) < 1e-6, `r ${r} flip ${flip}`);
    assert.ok(Math.abs(d.x) * r <= 0.5 + 1e-9 && Math.abs(d.y) * r <= 0.5 + 1e-9, 'under half a device pixel');
  }
});

test('impostor: a picture drawn at another scale (k ≠ 1) is not shifted', () => {
  const v = Object.create(UnitView.prototype);
  v.root = { position: pt() }; v.body = { position: pt() };
  v.imp = { sprite: { position: pt() }, ox: 1, oy: 1, res: 1 };
  v.imp.sprite.position.set(0.3, 0.3);
  v._snapImpostor(1.05, 1);
  assert.deepEqual([v.imp.sprite.position.x, v.imp.sprite.position.y], [0, 0]);
});
