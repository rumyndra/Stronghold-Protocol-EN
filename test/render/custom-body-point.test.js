// [CUSTOM] (owner's report 2026-11-05: every 折射 enemy's shimmer sat off its body) an effect at a body point stands
// where that point is drawn on the model: straight up the screen from its feet, not at a world point lifted straight up
// (which drifts sideways under the perspective camera, the more the farther from the screen centre)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../../public/js/render/projection.js';
import { UnitView } from '../../public/js/render/units.js';

test('bodyPoint: lands lift × px-per-unit straight above the drawn feet, also far from the screen centre', () => {
  const cam = new Camera({ tx: 5, ty: 3.2, tz: 0, tilt: 30, dist: 12, scale: 70, cx: 450, cy: 260 });
  for (const x of [0, 5, 10]) {
    const v = Object.create(UnitView.prototype);
    Object.assign(v, { x, y: 1, z: 0, hover: 0, lift: 0 });
    const feet = cam.project(x, 1, 0);
    v._cam = cam; v._bodyX = feet.x; v._feetY = feet.y;
    v._pxPerZ = feet.y - cam.project(x, 1, 1).y;
    const pt = v.bodyPoint(1.5);
    const q = cam.project(pt.x, pt.y, pt.z);
    assert.ok(Math.abs(q.x - feet.x) < 0.05, `x ${x}: drawn over the feet (${q.x} vs ${feet.x})`);
    assert.ok(Math.abs(q.y - (feet.y - 1.5 * v._pxPerZ)) < 0.05, `x ${x}: at the model's height`);
    const straight = cam.project(x, 1, 1.5);
    if (x !== 5) assert.ok(Math.abs(straight.x - feet.x) > 0.5, 'a straight lift would have drifted (precondition)');
  }
  const blank = Object.create(UnitView.prototype);
  assert.equal(blank.bodyPoint(1), null, 'none before the first frame');
});

test('bodyPoint: the height is measured on the model as drawn (px per tile at the feet), not per world height unit', () => {
  // (owner's report 2026-11-05, 2nd: 折射's shimmer sat low on the near rows, where the tilted camera foreshortens height)
  const cam = new Camera({ tx: 5, ty: 3.2, tz: 0, tilt: 30, dist: 12, scale: 70, cx: 450, cy: 260 });
  for (const y of [0, 3, 6]) {
    const v = Object.create(UnitView.prototype);
    Object.assign(v, { x: 5, y, z: 0, hover: 0, lift: 0 });
    const feet = cam.project(5, y, 0);
    v._cam = cam; v._bodyX = feet.x; v._feetY = feet.y; v._modelS = feet.s;
    v._pxPerZ = feet.y - cam.project(5, y, 1).y;
    assert.ok(v._modelS > v._pxPerZ, 'height is foreshortened (precondition)');
    const q = cam.project(...Object.values((({ x, y, z }) => ({ x, y, z }))(v.bodyPoint(1.5))));
    assert.ok(Math.abs(q.y - (feet.y - 1.5 * feet.s)) < 0.05, `row ${y}: 1.5 tiles up the drawn model (${q.y} vs ${feet.y - 1.5 * feet.s})`);
  }
});
