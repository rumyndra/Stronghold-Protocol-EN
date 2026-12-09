// [CUSTOM 2026-11-27] (owner: "barricade should hide part of the operator placed on the tile above, to show depth properly")
// render/occlusion.js: with the 3D board (a canvas under the Pixi units) the raised pieces standing in front of a unit's
// feet hide the part of its body / shadow they cover — a Graphics mask = the drawn rect minus their silhouettes; units
// beside, in front of or on top of a piece are untouched.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { Occluders, maskPieces, subtractConvex, polyArea, tileBoxes, boxHull, convexHull } from '../../public/js/render/occlusion.js';

const area = (pieces) => pieces.reduce((a, p) => a + Math.abs(polyArea(p)), 0);
const prepCam = () => presetCamera('prep', { width: 1600, height: 900 }, { side: 'L' });
const battleCam = () => presetCamera('normal', { width: 844, height: 390 }, { side: 'L' });
const CRATE = Object.freeze({ x0: 4.49, x1: 5.51, y0: 9.49, y1: 10.51, z0: 0, z1: 0.84 });   // a 阻隔工事 on (10, 5)

test('polygon helpers: hull, square minus square, rect minus several hulls', () => {
  assert.equal(Math.abs(polyArea(convexHull([0, 0, 10, 0, 5, 5, 10, 10, 0, 10]))), 100);
  assert.equal(area(subtractConvex([0, 0, 10, 0, 10, 10, 0, 10], [5, 5, 15, 5, 15, 15, 5, 15])), 75);
  assert.equal(area(subtractConvex([0, 0, 10, 0, 10, 10, 0, 10], [20, 20, 30, 20, 30, 30])), 100, 'disjoint: untouched');
  assert.equal(area(subtractConvex([0, 0, 10, 0, 10, 10, 0, 10], [-1, -1, 11, -1, 11, 11, -1, 11])), 0, 'covered: nothing left');
  // two overlapping hulls: the union is taken out once
  const pcs = maskPieces({ x0: 0, y0: 0, x1: 10, y1: 10 }, [[0, 6, 6, 6, 6, 10, 0, 10], [4, 6, 10, 6, 10, 10, 4, 10]]);
  assert.ok(Math.abs(area(pcs) - 60) < 1e-6, `left ${area(pcs)}`);
  for (const p of pcs) assert.ok(p.length >= 6);
});

test('raised tiles merge into one box per run of equal tops along a row', () => {
  const tops = { '10,3': 0.38, '10,4': 0.38, '10,5': 0.84, '11,4': 0.05, '12,0': -0.3 };
  const boxes = tileBoxes((r, c) => tops[`${r},${c}`] ?? 0);
  assert.deepEqual(boxes.map((b) => [b.y0 + 0.5, b.x0 + 0.5, b.x1 - 0.5, b.z1]), [[10, 3, 4, 0.38], [10, 5, 5, 0.84]]);
});

test('a crate hides the feet of the unit on the tile behind it — only that one', () => {
  for (const cam of [prepCam(), battleCam()]) {
    const o = new Occluders();
    o.setStatic([CRATE]);
    const all = { x0: -1e5, y0: -1e5, x1: 1e5, y1: 1e5 };
    assert.equal(o.hullsFor(cam, 5, 11, 0, all).length, 0, 'off while the 3D board is off');
    o.enabled = true;
    assert.equal(o.hullsFor(cam, 5, 11, 0, all).length, 1, 'behind it (the tile above on screen)');
    assert.equal(o.hullsFor(cam, 5, 10.6, 0, all).length, 1, 'an enemy walking right behind it');
    assert.equal(o.hullsFor(cam, 5, 9, 0, all).length, 0, 'in front of it');
    assert.equal(o.hullsFor(cam, 6, 10, 0, all).length, 0, 'beside it on its row');
    assert.equal(o.hullsFor(cam, 5, 11, 0.9, all).length, 0, 'standing higher than its top');
    // the silhouette reaches over the feet of the unit behind it (its top's far edge is drawn above the feet point or
    // within a few px of it), so the lower part of the body is cut
    const f = cam.project(5, 11, 0);
    const h = boxHull(cam, CRATE);
    assert.ok(h.y0 < f.y + f.s * 0.05, `crate top ${h.y0.toFixed(1)} vs feet ${f.y.toFixed(1)}`);
    const rect = { x0: f.x - f.s, x1: f.x + f.s, y0: f.y - f.s * 1.5, y1: f.y + f.s * 0.3 };
    const kept = area(maskPieces(rect, o.hullsFor(cam, 5, 11, 0, rect)));
    const full = (rect.x1 - rect.x0) * (rect.y1 - rect.y0);
    assert.ok(kept < full * 0.97 && kept > full * 0.6, `kept ${(kept / full).toFixed(3)} of the rect`);
    // the cut lies below the crate's top: everything above it stays
    const above = area(maskPieces({ ...rect, y1: h.y0 - 1 }, o.hullsFor(cam, 5, 11, 0, rect)));
    assert.ok(Math.abs(above - (rect.x1 - rect.x0) * (h.y0 - 1 - rect.y0)) < 1e-6);
  }
});

test('a unit on a high-ground strip is not cut by the strip tile in front of it', () => {
  const cam = prepCam();
  const o = new Occluders();
  o.enabled = true;
  o.setStatic(tileBoxes((r, c) => (c === 4 && r >= 10 && r <= 12 ? 0.38 : 0)));
  const all = { x0: -1e5, y0: -1e5, x1: 1e5, y1: 1e5 };
  assert.equal(o.hullsFor(cam, 4, 11, 0.42, all).length, 0, 'on the strip');
  assert.equal(o.hullsFor(cam, 4, 13, 0, all).length, 3, 'on the ground behind it: rows 10–12 stand in front');
  assert.equal(o.hullsFor(cam, 4, 12, 0.42, all).length, 0, 'on its far end');
  // a bench pad drawn higher (0.38) than the pieces stand on it (0.16): the low wall in front (0.3) does not cut them
  const tops = (r, c) => (r === 7 ? 0.38 : r === 6 ? 0.3 : 0) + c * 0;
  o.setStatic(tileBoxes(tops), tops);
  assert.equal(o.hullsFor(cam, 4, 7, 0.16, all).length, 0, 'bench piece');
  o.setStatic(tileBoxes(tops));
  assert.equal(o.hullsFor(cam, 4, 7, 0.16, all).length, 1, '(without the drawn tops the wall would count)');
});

test('dynamic boxes (battle crates) bump the generation only when they change', () => {
  const o = new Occluders();
  const key = {};
  const g0 = o.gen;
  o.setDynamic(key, CRATE);
  assert.equal(o.gen, g0 + 1);
  o.setDynamic(key, { ...CRATE });
  assert.equal(o.gen, g0 + 1, 'same box: no change');
  o.setDynamic(key, null);
  assert.equal(o.gen, g0 + 2);
  assert.equal(o.dyn.size, 0);
});

let fake, UnitView, DeviceView;
before(async () => { fake = installFakePixi(); ({ UnitView, DeviceView } = await import('../../public/js/render/units.js')); });
after(() => fake.restore());

function unitAt(occ, cam, x, y, extra = {}) {
  const ctx = fakeViewCtx(fake.P, { cam: () => cam, occlusion: occ });
  ctx.layers.occMask = new fake.P.Container();
  const v = new UnitView(ctx, { id: 1, side: 'ally', kind: 'operator', defId: 'char_x', x, y, maxHp: 100, ...extra });
  v.sync({ x, y, hp: 100, maxHp: 100, sp: 0, spMax: 0, flags: 0, anim: 0, vx: 0, vy: 0 }, 1);
  for (let i = 0; i < 3; i++) v.update(1 / 60, cam, i / 60);
  return v;
}

test('UnitView: the operator behind a crate gets one mask on its body and shadow; others get none; HUD stays unmasked', () => {
  const cam = prepCam();
  const occ = new Occluders();
  occ.enabled = true;
  occ.setStatic([CRATE]);
  const behind = unitAt(occ, cam, 5, 11);
  assert.ok(behind.root.mask, 'body masked');
  assert.equal(behind.shadow.mask, behind.root.mask, 'shadow cut by the same mask');
  assert.ok(behind._occPieces >= 1);
  assert.equal(behind.hud.mask ?? null, null, 'bars stay whole');
  const front = unitAt(occ, cam, 5, 9);
  assert.equal(front.root.mask ?? null, null);
  const side = unitAt(occ, cam, 7, 11);
  assert.equal(side.root.mask ?? null, null, 'two columns away: nothing crosses it');
  // the 3D board goes away (2D board: rows sort): the mask is dropped
  occ.enabled = false;
  behind.update(1 / 60, cam, 0.1);
  assert.equal(behind.root.mask, null);
  assert.equal(behind.shadow.mask, null);
  // a lifted (dragged) piece is never cut
  occ.enabled = true;
  behind.lift = 0.5;
  behind.update(1 / 60, cam, 0.2);
  assert.equal(behind.root.mask, null);
  for (const v of [behind, front, side]) v.destroy();
  assert.ok(behind._occMask === null);
});

test('DeviceView: a battle crate registers its box while it stands and drops it when destroyed', () => {
  const cam = battleCam();
  const occ = new Occluders();
  const ctx = fakeViewCtx(fake.P, { cam: () => cam, occlusion: occ });
  const d = new DeviceView(ctx, { id: 9, kind: 'device', defId: 'trap_1105_accrate', x: 5, y: 10, maxHp: 100 });
  d.update(1 / 60, cam, 0);
  assert.equal(occ.dyn.size, 1);
  const b = occ.dyn.get(d);
  assert.ok(b.y1 > 10.3 && b.y1 < 10.6 && b.z1 > 0.5, JSON.stringify(b));
  d.destroy();
  assert.equal(occ.dyn.size, 0);
});

// [CUSTOM 2026-11-29] (owner: "there's a bar of yellow at the operators feet of the top operator … flying enemies fly over
// it … Not covered") a box carrying its model's points cuts along the model's own silhouette; a flying unit is never cut
test('a box with its model points takes their silhouette; flying units are not masked', async () => {
  const { boxHull } = await import('../../public/js/render/occlusion.js');
  const cam = { project: (x, y, z, o) => { o.x = x * 100; o.y = -y * 50 - z * 100; o.depth = 10; return o; } };   // (the far side up the screen)
  const box = { x0: 0, x1: 1, y0: 0, y1: 1, z0: 0, z1: 1 };
  const full = boxHull(cam, box);
  // a wedge: full height at the front (y 0), only half at the back (y 1)
  const wedge = { ...box, pts3: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0.5, 1, 1, 0.5]) };
  const h = boxHull(cam, wedge);
  assert.ok(h.y0 >= full.y0 - 1e-9 && h.y1 <= full.y1 + 1e-9, 'never larger than the box');
  // the wedge's lower back cuts away part of the box's silhouette
  const { polyArea } = await import('../../public/js/render/occlusion.js');
  assert.ok(Math.abs(polyArea(h.pts)) < Math.abs(polyArea(full.pts)) - 100, `${polyArea(h.pts)} vs ${polyArea(full.pts)}`);
  const { readFileSync } = await import('node:fs');
  const units = readFileSync(new URL('../../public/js/render/units.js', import.meta.url), 'utf8');
  assert.match(units, /if \(occ && occ\.enabled && !this\.lodIdle && !\(this\.lift > 0\) && !\(this\.hover > 0\.05\) && s > 0\) \{/);
  assert.match(units, /const wb = this\.box\?\.bounds\?\.\(\) \|\| null;/);
});

// [CUSTOM 2026-11-29] (owner: the waiting enemies' bodies "hidden by an invisible something") the upcoming wave (lod 'idle')
// stands off the field behind the stage's edge tiles: never masked
test('the waiting enemies are never masked', () => {
  const src = readFileSync(new URL('../../public/js/render/units.js', import.meta.url), 'utf8');
  assert.match(src, /if \(occ && occ\.enabled && !this\.lodIdle && !\(this\.lift > 0\) && !\(this\.hover > 0\.05\) && s > 0\) \{/);
});
