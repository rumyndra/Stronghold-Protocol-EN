// test/render/custom-ofx-instanced.test.js — [CUSTOM 2026-11-29] (owner: "my target is 144, or 120fps at least"; the Chrome
// trace of a busy fight: one core 100 % busy, 27 % of it turning and projecting every vertex of every mesh particle in
// JavaScript) render/ofx/player.js draws a mesh-mode particle system — and a plain static mesh — INSTANCED: the mesh's
// vertices on the GPU once, 28 floats an instance, the vertex shader VS_INST doing the per-vertex sum.
// The picture must not change: the instance rows must give, for every vertex, the screen point the per-vertex path
// (_meshParticle: rotation and size, pivot, the system's unscaled axes, the particle's place, Camera.project) gives.
// Checked here in numbers; in the browser every effect document with meshes (498 of the install's) was drawn both ways,
// both facings, and compared pixel by pixel (scratch tooling).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { camRows, OfxInstance } from '../../public/js/render/ofx/player.js';
import { Camera, MIN_DEPTH } from '../../public/js/render/projection.js';
import { mat4, compose, eulerToQuat, xformDir, DEG } from '../../public/js/render/ofx/core.js';

let seed = 99;
const rnd = (a = -1, b = 1) => { seed = (seed * 1103515245 + 12345) % 2147483648; return a + (b - a) * (seed / 2147483648); };

/** VS_INST for one vertex: the screen point from an instance's three rows. */
const shade = (I, o, v, cam) => {
  const dot = (r) => I[o + r * 4] * v[0] + I[o + r * 4 + 1] * v[1] + I[o + r * 4 + 2] * v[2] + I[o + r * 4 + 3];
  const d = Math.max(dot(2), MIN_DEPTH);
  return [cam.cx + dot(0) / d, cam.cy + dot(1) / d];
};

test('camRows: the camera as three rows over a Unity-frame point gives Camera.project(x, y, −z), side-by turn and near clamp included', () => {
  for (const o of [{ tilt: 30, dist: 13, scale: 107 }, { tilt: 30, dist: 10.9, scale: 181, sb: 1 }, { tilt: 45, dist: 6, scale: 64, sb: 0.4, sbDir: -1 }]) {
    const cam = new Camera({ tx: 5, ty: 9.5, tz: 0, cx: 1022, cy: 660, ...o });
    const A = new Float64Array(12);
    assert.equal(camRows(cam, A), true);
    for (let n = 0; n < 200; n++) {
      const p = [rnd(-4, 14), rnd(0, 18), rnd(-6, 6)];
      const want = cam.project(p[0], p[1], -p[2]);
      const got = shade(A, 0, p, cam);
      assert.ok(Math.abs(got[0] - want.x) < 1e-6 * Math.max(1, Math.abs(want.x)) && Math.abs(got[1] - want.y) < 1e-6 * Math.max(1, Math.abs(want.y)), `point ${p}`);
    }
  }
  assert.equal(camRows({ project() {} }, new Float64Array(12)), false, 'anything that is not that camera keeps the per-vertex path');
  assert.equal(camRows(null, new Float64Array(12)), false);
});

test('a mesh particle as an instance lands every vertex where _meshParticle put it (local and world systems, pivot, uneven scale)', () => {
  const cam = new Camera({ tx: 5, ty: 9.5, tz: 0, tilt: 30, dist: 13, scale: 107, cx: 900, cy: 600, sb: 0.3 });
  const A = new Float64Array(12);
  camRows(cam, A);
  const verts = Array.from({ length: 40 }, () => [rnd(-1, 1), rnd(-1, 1), rnd(-0.4, 0.4)]);
  for (let trial = 0; trial < 60; trial++) {
    const local = trial % 3 !== 0;
    // the system's world matrix: turned, scaled unevenly (her flow01: 0.6 × 1.29), sometimes mirrored
    const W = compose(mat4(), [rnd(2, 8), rnd(6, 12), rnd(-1, 1)], eulerToQuat(rnd(-3, 3), rnd(-3, 3), rnd(-3, 3)), [rnd(0.4, 1.6) * (trial % 4 === 1 ? -1 : 1), rnd(0.4, 1.6), rnd(0.4, 1.6)]);
    const p = { r: [rnd(-180, 180), rnd(-180, 180), rnd(-180, 180)] };
    const size = [rnd(0.3, 2), rnd(0.3, 2), rnd(0.3, 2)], ss = rnd(0.5, 1.5), piv = trial % 2 ? [rnd(-1, 1), rnd(-1, 1), rnd(-6, 6)] : null;
    const pos = [rnd(2, 8), rnd(6, 12), rnd(-1, 1)];
    // the instance, by the code under test (its scratch camera rows are the module's: set through a real draw's helper)
    const me = {};
    const b = { instG: { data: new Float32Array(28) }, inst: () => 0 };
    // (camRows fills the module's own scratch when called by _drawParticles; here: through the exported function's twin)
    OfxInstance.prototype._instFrame.call(me, W, local);
    OfxInstance.prototype._testCam.call(me, cam);
    OfxInstance.prototype._meshInstance.call(me, b, pos, p, size, ss, [1, 1, 1, 1], 0, 0, 1, 1, false, piv);
    // the per-vertex path, as _meshParticle writes it
    const q = eulerToQuat(p.r[0] / DEG, p.r[1] / DEG, -p.r[2] / DEG);
    const R = compose(mat4(), [0, 0, 0], q, [size[0] * ss, size[1] * ss, size[2] * ss]);
    const px = piv ? piv[0] * size[0] * ss : 0, py = piv ? piv[1] * size[1] * ss : 0, pz = piv ? piv[2] * size[2] * ss : 0;
    for (const v of verts) {
      const t = xformDir(R, v[0], v[1], v[2], [0, 0, 0]);
      t[0] += px; t[1] += py; t[2] += pz;
      if (local) {
        const ix = 1 / Math.hypot(W[0], W[1], W[2]), iy = 1 / Math.hypot(W[4], W[5], W[6]), iz = 1 / Math.hypot(W[8], W[9], W[10]);
        xformDir(W, t[0] * ix, t[1] * iy, t[2] * iz, t);
      }
      const want = cam.project(pos[0] + t[0], pos[1] + t[1], -(pos[2] + t[2]));
      const got = shade(b.instG.data, 0, v, cam);
      // (the instance rows are 32-bit floats, as on the GPU: well under a hundredth of a pixel)
      assert.ok(Math.abs(got[0] - want.x) < 0.02 && Math.abs(got[1] - want.y) < 0.02, `trial ${trial}: ${got} vs ${want.x}, ${want.y}`);
    }
  }
});

test('the instanced path in the source: one shared vertex buffer a mesh, 28 floats an instance, the planned uniform sync', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  assert.match(src, /const MESH_VERT = 9, INST = 28;/);
  assert.match(src, /float d = max\(dot\(iA2, v\), \$\{CAM_MIN_DEPTH\.toFixed\(4\)\}\);/);
  assert.match(src, /vUV = iUV\.xy \+ iUV\.zw \* aMUV; vColor = iCol \* aMCol; vC1 = iC1; vC2 = iC2;/);
  assert.match(src, /const inst = mode === 4 && mesh && !st\.trail && !st\.ptrail && !st\.ribbon && camRows\(cam, _cam\) \? b\.toInstanced\(mesh\) : false;/);
  assert.match(src, /lib\.instancing === false \|\| lib\.renderer\?\.geometry\?\.hasInstance === false\) return false;/);
  assert.match(src, /this\.shader\.uniformGroup\._spFast = true;[\s\S]*this\.shader\.uniformGroup\._spFast = true;/);
  const sync = readFileSync(new URL('../../public/js/render/app/pixiNoEval.js', import.meta.url), 'utf8');
  assert.match(sync, /if \(group\._spFast === true\) syncUniformsPlanned\(group, glProgram, this\.shader\.program\.uniformData, this\.renderer\);/);
});

test('the planned uniform sync makes the same GL calls as the upstream sync, first and later frames', async () => {
  const { syncUniforms, syncUniformsPlanned } = await import('../../public/js/render/app/pixiNoEval.js');
  const T = (type, size = 1, isArray = false) => ({ type, size, isArray });
  const programData = { uTime: T('float'), uOn: T('bool'), uMain: T('sampler2D'), uMask: T('sampler2D'), translationMatrix: T('mat3'), uMode: T('vec2'), uTint: T('vec4'), uDiss: T('vec3'), uArr: T('float', 3, true), uPt: T('vec2'), uRect: T('vec4') };
  const make = () => {
    const calls = [];
    const gl = new Proxy({}, { get: (_, name) => (...a) => { calls.push([name, ...a.map((x) => (x && x.length != null && typeof x !== 'string' ? Array.from(x) : x))]); } });
    const ud = {}; let loc = 0;
    for (const k of Object.keys(programData)) ud[k] = { location: `L${loc++}`, value: programData[k].type === 'float' && !programData[k].isArray ? 0 : programData[k].type.startsWith('vec') ? new Float32Array(4) : 0 };
    const renderer = { gl, texture: { bind: (t, n) => calls.push(['bindTexture', t.id, n]) }, shader: { syncUniformGroup: (g) => calls.push(['group', g.id]) } };
    return { calls, ud, renderer };
  };
  const uniforms = () => ({ uTime: 0, uOn: true, uMain: { id: 'a' }, uMask: { id: 'b' }, uMode: [1, 0], uTint: new Float32Array([1, 0.5, 0.25, 1]), uDiss: [0.1, 0.2, 0.3], uArr: new Float32Array([1, 2, 3]), uPt: { x: 3, y: 4 }, uRect: { x: 1, y: 2, width: 3, height: 4 },
    translationMatrix: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), globals: { group: true, id: 'globals' }, notInProgram: 5 });
  const a = make(), b = make();
  const ga = { uniforms: uniforms() }, gb = { uniforms: uniforms() };
  const glProgB = { uniformData: b.ud };
  const frame = () => {
    syncUniforms(ga, programData, a.ud, ga.uniforms, a.renderer);
    syncUniformsPlanned(gb, glProgB, programData, b.renderer);
  };
  frame();
  assert.deepEqual(b.calls, a.calls, 'first sync');
  assert.ok(a.calls.length >= 12);
  for (const g of [ga, gb]) { g.uniforms.uTime = 1.5; g.uniforms.uTint[3] = 0.4; g.uniforms.uMode = [1, 1]; g.uniforms.uMain = { id: 'c' }; g.uniforms.uPt = { x: 3, y: 9 }; }
  a.calls.length = 0; b.calls.length = 0;
  frame();
  assert.deepEqual(b.calls, a.calls, 'a later sync: only what changed, the same way');
  // a new GL program (a restored context): the plan is rebuilt for it
  const c = make();
  syncUniformsPlanned(gb, { uniformData: c.ud }, programData, c.renderer);
  assert.ok(c.calls.some((x) => x[0] === 'uniform1f'), 'everything is sent again to the new program');
});
