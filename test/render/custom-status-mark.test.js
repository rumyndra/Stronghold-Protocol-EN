// [CUSTOM] (owner's report 2026-11-02, with the official screenshot) an abnormal state's head mark from effects/buff.ab
// (寒冷's snowflake) stands where our status icon sat — over the HP bar — at the game's own size, and our icon for that
// state is not drawn beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';
import { UnitView } from '../../public/js/render/units.js';
import { UF } from '../../shared/constants.js';

test('a head mark (location HEAD) of a status is placed at the status-icon slot, unscaled, following the unit', () => {
  const o = Object.create(OfxBattle.prototype);
  o._flip = () => false; o._before = () => 0; o._face = () => 1; o._rec = () => null;
  let lift = 1.9;
  const view = { x: 3, y: 4, z: 0, alive: true, statusIconLift: () => lift };
  const doc = { prefabs: { buff_cold: { fx: { loc: 4, hold: 1, loop: 1 } } } };
  const g = o._placeFx(view, doc, 'buff_cold', { icon: true });
  assert.equal(g.follow, view);
  assert.equal(g.scale, 1);
  assert.equal(g.z, 1.9);
  lift = 2.1;
  assert.equal(g.lift(), 2.1, 'follows the icon slot as the camera changes');
  const pt = { x: 3.2, y: 4, z: 2 };
  const v2 = { ...view, statusIconPoint: () => pt };
  const g2 = o._placeFx(v2, doc, 'buff_cold', { icon: true });
  assert.deepEqual([g2.x, g2.y, g2.z], [3.2, 4, 2], 'at the point drawn at the slot');
  assert.equal(g2.at(), pt);
  const plain = o._placeFx(view, doc, 'buff_cold', {});
  assert.notEqual(plain.scale, 1, 'other head effects keep the model-size factor');
  assert.equal(typeof plain.lift, 'number');
});

test('the status row leaves out the states whose official mark is drawn', () => {
  const v = { flags: UF.COLD, statuses: new Set(['silence', 'fragile']), ofxIcons: new Set(['cold', 'silence']) };
  assert.deepEqual([...UnitView.prototype._iconKeys.call(v)], ['fragile']);
  v.ofxIcons.clear();
  assert.deepEqual([...UnitView.prototype._iconKeys.call(v)].sort(), ['cold', 'fragile', 'silence']);
});

test('the icon slot height: feet to icon row in screen px over px per height unit', () => {
  const v = { _pxPerZ: 50, _feetY: 400, _iconY: 300 };
  assert.equal(UnitView.prototype.statusIconLift.call(v), 2);
  assert.ok(Number.isNaN(UnitView.prototype.statusIconLift.call({})));
});

test('the slot point: solved so the camera draws it on the icon slot (no sideways perspective drift)', async () => {
  const { Camera } = await import('../../public/js/render/projection.js');
  const cam = new Camera({ tx: 5, ty: 3.2, tz: 0, tilt: 30, dist: 12, scale: 70, cx: 450, cy: 260 });
  cam.viewH = 520;
  for (const [ux, uy] of [[0.5, 0.5], [9.5, 5.5], [5, 3]]) {
    const feet = cam.project(ux, uy, 0);
    const v = { x: ux, y: uy, z: 0, hover: 0, lift: 0, _pxPerZ: 60, _feetY: feet.y, _iconY: feet.y - 90 };
    v.statusIconLift = UnitView.prototype.statusIconLift;
    UnitView.prototype._solveIconPoint.call(v, cam, feet.x);
    const q = cam.project(v._iconPt.x, v._iconPt.y, v._iconPt.z);
    assert.ok(Math.abs(q.x - feet.x) < 0.5 && Math.abs(q.y - (feet.y - 90)) < 0.5, `${ux},${uy}: ${q.x - feet.x}, ${q.y - feet.y + 90}`);
  }
});
