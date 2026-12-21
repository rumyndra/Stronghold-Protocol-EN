// [CUSTOM 2026-12-21] (owner: "shanhaizhong ringleader's sword has a glow, this glow does not shift with his model when his
// height is lowered when walking into "deep water" tile") the bone and body points effects stand on go down with the model
// as it sinks in deep water (units.js _submerge: SUBMERGE.sink × water)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../../public/js/render/projection.js';
import { UnitView, SUBMERGE } from '../../public/js/render/units.js';

const cam = new Camera({ tx: 5, ty: 3.2, tz: 0, tilt: 30, dist: 12, scale: 70, cx: 450, cy: 260 });
function view(water) {
  const v = Object.create(UnitView.prototype);
  Object.assign(v, { x: 5, y: 2, z: 0, hover: 0, lift: 0, modelK: 1, modelKY: 1, visFacing: 1, water, ctx: { cam: () => cam } });
  const feet = cam.project(5, 2, 0);
  v._cam = cam; v._bodyX = feet.x; v._feetY = feet.y; v._pxPerZ = feet.y - cam.project(5, 2, 1).y;
  return v;
}
const bone = { worldX: 20, worldY: -80, getWorldRotationX: () => 0 };

test('a bone point and a body point go down by the sink in deep water, and stay put on dry ground', () => {
  const dry = view(0), wet = view(1), half = view(0.5);
  const b0 = dry._bonePoint(bone, {}), b1 = wet._bonePoint(bone, {}), bh = half._bonePoint(bone, {});
  assert.ok(Math.abs((b0.z - b1.z) - SUBMERGE.sink) < 1e-9, `${b0.z} → ${b1.z}`);
  assert.ok(Math.abs((b0.z - bh.z) - SUBMERGE.sink / 2) < 1e-9);
  assert.equal(b0.x, b1.x);
  const p0 = dry.bodyPoint(1), p1 = wet.bodyPoint(1);
  assert.ok(Math.abs((p0.z - p1.z) - SUBMERGE.sink) < 1e-9);
  const u = Object.create(UnitView.prototype);
  assert.equal(u._sinkZ(), 0, 'a view never in water');
});
