// test/render/custom-ofx-stream.test.js — [CUSTOM 2026-12-01] (owner: "you can start on 3a and gpu particle simulation")
// render/ofx/stream.js: the official effects' own renderer. The picture must not change:
//   - VS_PART, the vertex shader that makes a particle's quad from its record, must put every corner where
//     player.js _drawParticles put it in JavaScript (view billboards, stretched and freeform-stretched ones, quads in
//     3D: horizontal, vertical, world- and local-aligned, with pivots, mirrored systems, the size limit) — checked here
//     in numbers with the shader's arithmetic written out in JavaScript (vsPart: keep it the shader's twin);
//   - the fragment shader is player.js's own with its uniforms read from one block (fsFrom / packBlock).
// In the browser every effect document was drawn both ways and compared pixel by pixel (scratch tooling).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { camRows, OfxInstance } from '../../public/js/render/ofx/player.js';
import { Camera, MIN_DEPTH } from '../../public/js/render/projection.js';
import { mat4, compose, eulerToQuat, prepareSystem } from '../../public/js/render/ofx/core.js';
import { fsFrom, packBlock, MAT_VEC4, PART_PARAMS, MESH_TEXELS, REC_W, VS_PART, VS_MESH, VS_STREAM, SBatch, OfxStream } from '../../public/js/render/ofx/stream.js';

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
let seed = 4242;
const rnd = (a = 0, b = 1) => { seed = (seed * 1103515245 + 12345) % 2147483648; return a + (b - a) * (seed / 2147483648); };

/** VS_PART for vertex `vid` of the draw: → [x, y, u, v] (the shader's statements, in its order). */
function vsPart(R, pp, cam, view, vid) {
  const CI = [0, 1, 2, 0, 2, 3], SA = [-1, 1, 1, -1], SB = [1, 1, -1, -1];
  const pi = Math.floor(vid / 6), ci = CI[vid - pi * 6];
  const r = (pp[15] + pi * pp[20]) * 4;
  const rec = (k) => [R[r + k * 4], R[r + k * 4 + 1], R[r + k * 4 + 2], R[r + k * 4 + 3]];
  const prj = (p) => {
    const dot = (row) => cam[row * 4] * p[0] + cam[row * 4 + 1] * p[1] + cam[row * 4 + 2] * p[2] + cam[row * 4 + 3];
    const d = Math.max(dot(2), MIN_DEPTH);
    return [view[0] + dot(0) / d, view[1] + dot(1) / d, view[2] / d];
  };
  const R0 = rec(0), R1 = rec(1), R3 = rec(3);
  const C = [R0[0], R0[1], R0[2]], rz = R0[3], sx = R1[0], sy = R1[1];
  // ([CUSTOM 2026-12-31] 省电模式's half rate: carried on along the velocity for pp[23] seconds)
  if (pp[23] > 0) { const w = rec(pp[22]); C[0] += w[0] * pp[23]; C[1] += w[1] * pp[23]; C[2] += w[2] * pp[23]; }
  const kind = pp[0], align = pp[1], maxPx = pp[2], flipSign = pp[3], piv = [pp[4], pp[5]];
  const sa = SA[ci], sb = SB[ci];
  let pos, along = false;
  if (kind < 0.5) {
    const a = prj(C);
    let hw = sx * a[2] / 2, hh = sy * a[2] / 2;
    if (hw * 2 > maxPx) { const f = maxPx / (hw * 2); hw *= f; hh *= f; }
    const c = Math.cos(rz), s = Math.sin(rz);
    const ox = piv[0] * hw * 2 * flipSign, oy = -piv[1] * hh * 2;
    const ctr = [a[0] + ox * c - oy * s, a[1] + ox * s + oy * c];
    pos = [ctr[0] + sa * c * hw + sb * -s * hh, ctr[1] + sa * s * hw + sb * c * hh];
  } else if (kind < 1.5) {
    const w = rec(pp[22]);
    const spd = Math.hypot(w[0], w[1], w[2]);
    const a = prj(C), e = 0.05 / Math.max(spd, 1e-3);
    // (the travel's direction: the difference of the two projections written out — see the shader)
    const row = (k, p, one) => cam[k * 4] * p[0] + cam[k * 4 + 1] * p[1] + cam[k * 4 + 2] * p[2] + (one ? cam[k * 4 + 3] : 0);
    const X = row(0, C, 1), Y = row(1, C, 1), D = Math.max(row(2, C, 1), MIN_DEPTH);
    const dX = row(0, w, 0), dY = row(1, w, 0), dD = row(2, w, 0);
    let d = [dX * D - X * dD, dY * D - Y * dD];
    const dn = Math.hypot(d[0], d[1]);
    const dl = e * dn / (D * Math.max(D + e * dD, MIN_DEPTH));
    if (dl < 1e-5 || dn <= 0) d = [1, 0]; else d = [d[0] / dn, d[1] / dn];
    const lenScale = pp[6], velScale = pp[7];
    if (pp[11] > 0.5) {
      let hw = sx * a[2] / 2, hh = sy * a[2] / 2;
      const big = Math.max(hw, hh) * 2;
      if (big > maxPx && big > 0) { const f = maxPx / big; hw *= f; hh *= f; }
      const k = lenScale + (spd > 0 && sy > 0 ? spd * velScale / sy : 0);
      const c = Math.cos(rz), s = Math.sin(rz);
      const rx = [-d[0] * c + d[1] * s, -d[1] * c - d[0] * s], bx = [d[0] * s + d[1] * c, d[1] * s - d[0] * c];
      const px = piv[0] * flipSign * hw * 2, py = -piv[1] * hh * 2;
      let q = [rx[0] * px + bx[0] * py + rx[0] * hw * sa + bx[0] * hh * sb, rx[1] * px + bx[1] * py + rx[1] * hw * sa + bx[1] * hh * sb];
      const al = (q[0] * d[0] + q[1] * d[1]) * (k - 1);
      q = [q[0] + d[0] * al, q[1] + d[1] * al];
      pos = [a[0] + q[0], a[1] + q[1]];
    } else {
      // ([CUSTOM 2026-12-04] foreshortened by the camera: the screen px of a world unit along the travel)
      const len = (sy * lenScale + spd * velScale) * ((dl < 1e-5 || dn <= 0) ? 0 : dl / 0.05);
      const wd = Math.min(maxPx, sx * a[2]) / 2;
      const sh = piv[1] * sy * a[2], sw = piv[0] * wd * 2;
      const o = [d[0] * sh - d[1] * sw, d[1] * sh + d[0] * sw];
      pos = [a[0] + d[0] * (len / 2 * sa) + o[0] - d[1] * wd * sb, a[1] + d[1] * (len / 2 * sa) + o[1] + d[0] * wd * sb];
      along = true;
    }
  } else {
    const mode = pp[19];
    let qx = sx, qy = sy;
    if (mode < 0.5) {
      const a = prj(C);
      const big = Math.max(sx, sy) * a[2];
      if (big > maxPx && big > 0) { const f = maxPx / big; qx *= f; qy *= f; }
    }
    const cr = [piv[0] * qx + sa * qx / 2, piv[1] * qy - sb * qy / 2];
    const c = Math.cos(rz), s = Math.sin(rz);
    const lx = cr[0] * c - cr[1] * s, ly = cr[0] * s + cr[1] * c;
    let o;
    if (mode > 1.5 && mode < 2.5) o = [lx, 0, ly];
    else if (mode > 2.5 && mode < 3.5) o = [lx, ly, 0];
    else if (align > 1.5 && align < 2.5) {
      const v = [lx, ly, 0], r0 = R1[2], r1 = R1[3];
      if (r0 !== 0 || r1 !== 0) {
        const ty = v[1] * Math.cos(r0), tz = v[1] * Math.sin(r0);
        v[1] = ty; v[2] = tz;
        const tx = v[0] * Math.cos(r1) + v[2] * Math.sin(r1);
        v[2] = -v[0] * Math.sin(r1) + v[2] * Math.cos(r1);
        v[0] = tx;
      }
      o = [0, 1, 2].map((j) => pp[8 + j] * v[0] + pp[12 + j] * v[1] + pp[16 + j] * v[2]);
    } else o = [lx, ly, 0];
    pos = prj([C[0] + o[0], C[1] + o[1], C[2] + o[2]]);
  }
  const uv = along ? [sa < 0 ? R3[2] : R3[0], sb > 0 ? R3[3] : R3[1]] : [sa < 0 ? R3[0] : R3[2], sb > 0 ? R3[1] : R3[3]];
  return [pos[0], pos[1], uv[0], uv[1], rec(2), ci];
}

/**
 * A particle system's draw both ways: the quads _drawParticles writes, and its records through vsPart. (The sizes stay
 * under a tile: [CUSTOM 2026-12-19] a larger quad in 3D is drawn by _drawParticles as a grid of cells, _quadGrid — the
 * owner's report on 异客 S3's border, "that definitely did not look like it lines up".)
 */
function both({ mode, align, world, pivot, freeform, flip, custom, sheet, W, n = 14, maxSize = 0.5, mirror = false, coast = 0 }) {
  const cam = new Camera({ tx: 5, ty: 9.5, tz: 0, tilt: 30, dist: 13, scale: 107, cx: 640, cy: 420, sb: 0.2 });
  const ps = { lengthInSec: 1, moveWithTransform: world ? 1 : 0, scalingMode: 0, InitialModule: {}, UVModule: sheet ? { enabled: 1, tilesX: 4, tilesY: 2, frameOverTime: { m: 1, s: 1, a: [[0, 0, 1, 1], [1, 1, 1, 1]] }, startFrame: 0, cycles: 1 } : null,
    CustomDataModule: custom ? { enabled: 1, mode0: 1, vectorComponentCount0: 4, vector0_0: 0.3, vector0_1: { m: 3, s: 1, n: 0 }, vector0_2: 0.1, vector0_3: 0.7, mode1: 1, vectorComponentCount1: 2, vector1_0: 0.25, vector1_1: 0.5 } : null };
  const prep = prepareSystem(ps);
  const parts = [];
  for (let i = 0; i < n; i++) {
    parts.push({ p: [rnd(-1.5, 1.5), rnd(-1.5, 1.5), rnd(-0.6, 0.6)], sv: i === 0 ? [0, 0, 0] : [rnd(-4, 4), rnd(-4, 4), rnd(-2, 2)], c: [rnd(), rnd(), rnd(), rnd(0.2, 1)],
      sz: [rnd(0.2, 0.7), rnd(0.2, 0.7), 1], r: [align === 2 && i % 2 ? rnd(-3, 3) : 0, align === 2 && i % 3 === 0 ? rnd(-3, 3) : 0, rnd(-3, 3)], age: rnd(0, 0.9), life: 1, rnd: rnd(), rnd2: rnd(), rnd3: rnd(), frame0: 0 });
  }
  const pr = { m_RenderMode: mode, m_RenderAlignment: align, m_MaxParticleSize: maxSize, m_Pivot: pivot || null, m_LengthScale: 1.7, m_VelocityScale: 0.12, m_FreeformStretching: freeform ? 1 : 0, m_Flip: flip ? [0.5, 0.5, 0] : null, m_SortMode: 0 };
  const Wm = W || compose(mat4(), [5, 9.4, -0.3], eulerToQuat(rnd(-1, 1), rnd(-1, 1), rnd(-3, 3)), [mirror ? -1.3 : 1.3, 0.8, 1.1]);
  const st = { em: { prep, parts }, src: { pr }, W: Wm, s: [1.3, 0.8, 1.1], trail: null };
  const me = Object.create(OfxInstance.prototype);
  me.doc = { meshes: {} };
  if (coast) me.player = { coast: true };
  const uniforms = { uMode: [0, custom ? 1 : 0] };
  // the quads in JavaScript
  const cpu = { uniforms, nv: 0, pos: new Float32Array(4096), uv: new Float32Array(4096), col: new Float32Array(8192), c1: new Float32Array(8192), c2: new Float32Array(8192), idx: [], verts(k) { const i = this.nv; this.nv += k; return i; }, tri(a, b, c) { this.idx.push(a, b, c); } };
  me._drawParticles(cam, st, cpu, 900);
  // the records
  const gpu = { gpu: true, uniforms, pp: new Float32Array(PART_PARAMS), recs: new Float32Array(4096), top: 0, pn: 0, part(t) { const o = this.top; this.top += t; this.pn++; return o * 4; } };
  me._drawParticles(cam, st, gpu, 900);
  const rows = new Float64Array(12);
  camRows(cam, rows);
  gpu.pp[15] = 0;
  if (coast) {
    // ([CUSTOM 2026-12-31] the records as written, carried on `coast` seconds by the shader — against the quads of the
    // particles moved that far along their velocity)
    for (const p of parts) for (let j = 0; j < 3; j++) p.p[j] += p.sv[j] * coast;
    const moved = { uniforms, nv: 0, pos: new Float32Array(4096), uv: new Float32Array(4096), col: new Float32Array(8192), c1: new Float32Array(8192), c2: new Float32Array(8192), idx: [], verts(k) { const i = this.nv; this.nv += k; return i; }, tri(a, b, c) { this.idx.push(a, b, c); } };
    me._drawParticles(cam, st, moved, 900);
    gpu.pp[23] = coast;
    return { cam, cpu: moved, gpu, rows, view: [cam.cx, cam.cy, cam._k], custom };
  }
  return { cam, cpu, gpu, rows, view: [cam.cx, cam.cy, cam._k], custom };
}

const CASES = [
  ['view billboard', { mode: 0, align: 0 }],
  ['view billboard, pivot, mirrored system, sheet, flips', { mode: 0, align: 0, pivot: [0.4, -0.7, 0], mirror: true, sheet: true, flip: true }],
  ['view billboard held to the size limit', { mode: 0, align: 0, maxSize: 0.02, pivot: [0.2, 0.3, 0] }],
  ['velocity-aligned billboard (drawn as a view billboard)', { mode: 0, align: 4, world: true }],
  ['stretched', { mode: 1, align: 0 }],
  ['stretched, world space, pivot, custom data', { mode: 1, align: 0, world: true, pivot: [0.3, 1.75, 0], custom: true }],
  ['stretched, held to the size limit', { mode: 1, align: 0, maxSize: 0.01 }],
  ['freeform stretched', { mode: 1, align: 0, freeform: true, pivot: [0.2, -0.4, 0], mirror: true }],
  ['horizontal', { mode: 2, align: 0, pivot: [0.5, 0.25, 0] }],
  ['vertical', { mode: 3, align: 0, mirror: true }],
  ['world-aligned', { mode: 0, align: 1, world: true }],
  ['local-aligned, 3D start rotation, pivot', { mode: 0, align: 2, pivot: [-0.3, 0.6, 0], custom: true }],
  ['local-aligned, mirrored, held to the size limit', { mode: 0, align: 2, mirror: true, maxSize: 0.03 }],
];

for (const [name, o0] of CASES) for (const coast of [0, 0.02]) {
  const o = { ...o0, coast };
  // ([CUSTOM 2026-12-31] and with 省电模式's half rate: the records carry the velocity, the shader carries them on)
  test(`VS_PART puts every corner where _drawParticles did: ${name}${coast ? ', carried on 0.02 s' : ''}`, () => {
    for (let trial = 0; trial < 6; trial++) {
      const { cpu, gpu, rows, view, custom } = both(o);
      assert.ok(cpu.nv > 0 && cpu.nv === gpu.pn * 4, `${cpu.nv} vertices, ${gpu.pn} records`);
      assert.equal(cpu.idx.length, gpu.pn * 6);
      for (let k = 0; k < cpu.idx.length; k++) {
        const v = cpu.idx[k];
        const [x, y, u, w, col, ci] = vsPart(gpu.recs, gpu.pp, rows, view, k);
        assert.equal(v % 4, ci, 'the triangles 0 1 2, 0 2 3');
        const tol = 2e-3 * Math.max(1, Math.abs(cpu.pos[v * 2]), Math.abs(cpu.pos[v * 2 + 1]));
        assert.ok(Math.abs(x - cpu.pos[v * 2]) < tol && Math.abs(y - cpu.pos[v * 2 + 1]) < tol, `corner ${ci} of particle ${Math.floor(k / 6)}: ${x}, ${y} for ${cpu.pos[v * 2]}, ${cpu.pos[v * 2 + 1]}`);
        assert.ok(Math.abs(u - cpu.uv[v * 2]) < 1e-6 && Math.abs(w - cpu.uv[v * 2 + 1]) < 1e-6, `uv of corner ${ci}`);
        for (let j = 0; j < 4; j++) assert.ok(Math.abs(col[j] - cpu.col[v * 4 + j]) < 1e-6);
        if (custom) {
          const r = (gpu.pp[15] + Math.floor(k / 6) * gpu.pp[20] + gpu.pp[21]) * 4;
          for (let j = 0; j < 4; j++) { assert.ok(Math.abs(gpu.recs[r + j] - cpu.c1[v * 4 + j]) < 1e-6); assert.ok(Math.abs(gpu.recs[r + 4 + j] - cpu.c2[v * 4 + j]) < 1e-6); }
        }
      }
    }
  });
}

test('[CUSTOM 2026-12-31] half rate: every record carries the velocity (pp[23] 0); without it a record without one says −1', () => {
  const a = both({ mode: 0, align: 0, coast: 0 }).gpu, b = both({ mode: 0, align: 0, coast: 0.02 }).gpu;
  assert.deepEqual([a.pp[20], a.pp[23]], [4, -1]);
  assert.deepEqual([b.pp[20], b.pp[22]], [5, 4]);
  assert.equal(both({ mode: 1, align: 0 }).gpu.pp[23], 0, 'a stretched one has its velocity either way');
});

test('a record is 4 texels, 6 with custom data, + 1 with the velocity of a stretched one', () => {
  assert.equal(both({ mode: 0, align: 0 }).gpu.pp[20], 4);
  assert.equal(both({ mode: 0, align: 0, custom: true }).gpu.pp[20], 6);
  assert.equal(both({ mode: 1, align: 0 }).gpu.pp[20], 5);
  const g = both({ mode: 1, align: 0, custom: true }).gpu;
  assert.deepEqual([g.pp[20], g.pp[21], g.pp[22]], [7, 4, 6]);
});

test('the fragment shader is player.js\'s own: its statements kept, its float uniforms read from one block', () => {
  const player = src('public/js/render/ofx/player.js');
  const FS = player.slice(player.indexOf('const FS = `') + 12, player.indexOf('}`;', player.indexOf('const FS = `')) + 1);
  const out = fsFrom(FS);
  assert.match(out, /^#version 300 es\n/);
  assert.doesNotMatch(out.slice(out.indexOf('#define uGroundN')), /\buniform\b/, 'no uniform declaration of the old shader is left');
  // every statement of the old main() is in the new one, untouched
  const body = (s) => s.slice(s.indexOf('void main()'));
  assert.equal(body(out), body(FS));
  // every uniform the old shader declared is a sampler of the new one or a name the block defines
  const names = [...FS.matchAll(/\buniform\s+(\w+)\s+(\w+)\s*;/g)].map((m) => [m[1], m[2]]);
  assert.ok(names.length >= 34);
  for (const [type, name] of names) {
    if (type === 'sampler2D') assert.match(out, new RegExp(`uniform sampler2D ${name};`), name);
    else assert.match(out, new RegExp(`#define ${name} u[MIG]\\b`), name);
  }
  assert.match(out, new RegExp(`uniform vec4 uM\\[${MAT_VEC4}\\];`));
});

test('packBlock lays a batch\'s uniforms out as the defines read them', () => {
  const u = { uMainST: [1, 2, 3, 4], uMainSpeed: [5, 6], uDistSpeed: [7, 8], uDistST: [9, 10, 11, 12], uDistInt: [13, 14], uDistOrigin: 15, uRamMask: 16,
    uDissST: [17, 18, 19, 20], uDissSpeed: [21, 22], uMode: [23, 24], uDiss: [25, 26, 27], uDiss2ST: [29, 30, 31, 32], uDiss2: [33, 34, 35],
    uRamST: [37, 38, 39, 40], uMaskST: [41, 42, 43, 44], uWeightST: [45, 46, 47, 48], uHG: [49, 50, 51, 52], uTint: [53, 54, 55, 56], uFlags: [57, 58, 59, 60],
    uK: [61, 62, 63, 64], uKa: [65, 66, 67, 68], uKb: [69, 70, 71, 72], uKt: [73, 74, 75, 76],
    // ([CUSTOM 2026-12-04] the FxUVRotation turns: player.js uvRotations)
    uRotM: [77, 78, 79, 80], uRotD: [81, 82, 83, 84], uRotR: [85, 86, 87, 88], uRotT: [89, 90, 91, 92] };
  const o = packBlock(u, new Float32Array(MAT_VEC4 * 4));
  for (let i = 0; i < MAT_VEC4 * 4; i++) assert.equal(o[i], i === 27 || i === 35 ? 0 : i + 1, `float ${i}`);
  const out = fsFrom('void main() {}');
  const at = (name) => out.match(new RegExp(`#define ${name} uM\\[(\\d+)\\](?:\\.(\\w+))?`));
  const first = { x: 0, xy: 0, xyz: 0, z: 2, w: 3, zw: 2, undefined: 0 };
  for (const [name, v] of Object.entries(u)) {
    const m = at(name);
    assert.ok(m, name);
    assert.equal(Number(m[1]) * 4 + first[m[2]] + 1, Array.isArray(v) ? v[0] : v, name);
  }
});

test('the shaders read records by texel: REC_W a row, a mesh instance MESH_TEXELS', () => {
  assert.match(VS_PART, new RegExp(`texelFetch\\(uRec, ivec2\\(t % ${REC_W}, t / ${REC_W}\\), 0\\)`));
  assert.match(VS_MESH, new RegExp(`gl_InstanceID \\* ${MESH_TEXELS}`));
  assert.equal(MESH_TEXELS * 4, 28, 'the 28 floats of player.js _meshInstance');
  assert.match(VS_STREAM, /gl_Position = vec4\(\(uPT \* vec3\(aVertexPosition, 1\.0\)\)\.xy, 0\.0, 1\.0\);/);
});

test('a stream batch writes into the shared stream: global vertex indices, contiguous ranges, records by texel', () => {
  const stream = Object.create(OfxStream.prototype);
  Object.assign(stream, { capV: 0, nv: 0, ni: 0, pos: null, uv: null, col: null, c1: null, c2: null, idx: new Uint32Array(12), capR: 16, nrec: 0, frame: 7, lib: {},
    deps: { matUniforms: () => ({ _baseTint: [1, 1, 1, 1], _hasMain: true, uMain: {}, uAlpha: 1, uClip: 0, uMode: [0, 0], uK: [0, 0, 0, 0], uHG: [0, 0, 0, 0], uFlags: [0, 1, 0, 0], uDiss2: [0, 0, 0], uDissTex: { baseTexture: 'D' }, uMainST: [1, 1, 0, 0], uMainSpeed: [0, 0], uDistSpeed: [0, 0], uDistST: [1, 1, 0, 0], uDistInt: [0, 0], uDistOrigin: 0, uRamMask: 0, uDissST: [1, 1, 0, 0], uDissSpeed: [0, 0], uDiss: [0, 0, 1], uDiss2ST: [1, 1, 0, 0], uRamST: [1, 1, 0, 0], uMaskST: [1, 1, 0, 0], uWeightST: [1, 1, 0, 0], uTint: [1, 1, 1, 1], uKa: [1, 0, 0, 0], uKb: [0, 0, 0, 0], uKt: [0, 0, 0, 0] }), instancing: () => true },
    P: { BLEND_MODES: {} } });
  stream.rec = new Float32Array(stream._recFloats(16));
  stream.recView = { get data() { return stream.rec; } };
  stream._growV(8);
  const node = { batches: [], sorted: true };
  const key = {};
  const a = new SBatch(stream, { bl: 'alpha' }, node, 2000), b = new SBatch(stream, { bl: 'add' }, node, 1000);
  a.key = b.key = key;
  assert.equal(node.sorted, false);
  a.begin(); const i0 = a.verts(4); a.tri(i0, i0 + 1, i0 + 2); a.tri(i0, i0 + 2, i0 + 3); a.end(1.5);
  b.begin(); const j0 = b.verts(3000); b.tri(j0, j0 + 1, j0 + 2); const p0 = b.part(5) / 4, p1 = b.part(5) / 4; b.end(2.5);
  assert.deepEqual([i0, j0, a.i0, a.vn, b.i0, b.vn], [0, 4, 0, 6, 6, 3]);
  assert.deepEqual([p0, p1, b.p0, b.pn, stream.nrec], [0, 5, 0, 2, 10]);
  assert.ok(stream.capV >= 3004 && stream.pos.length === stream.capV * 2 && a.pos === stream.pos, 'the stream grew; a batch reads its arrays through it');
  assert.deepEqual([a.frame, a.time, b.time], [7, 1.5, 2.5]);
  // one uniform block for a prefab node's plain batches; a clip-animated one packs its own
  assert.equal(a.block, b.block);
  assert.equal(key._blk, a.block);
  b.dyn = true; b.begin(); b.part(4); b.end(3);
  assert.notEqual(b.block, a.block);
  // the units the material's branches read (main always; here the dissolve texture), the rest left as they are
  assert.deepEqual(a.tb.map((t) => (t === null ? 0 : 1)), [1, 0, 1, 0, 0, 0, 0]);
  // a mesh instance: MESH_TEXELS texels
  const m = new SBatch(stream, { bl: 'alpha' }, node, 3000);
  m.begin();
  assert.equal(m.toInstanced({ v: new Array(12).fill(0), i: [0, 1, 2, 0, 2, 3] }), true);
  const o = m.inst();
  assert.equal(o, 14 * 4);
  assert.equal(stream.nrec, 14 + MESH_TEXELS);
  assert.equal(m.instG.data, stream.rec);
  a.destroy();
  assert.equal(node.batches.includes(a), false);
});

test('a material that reads the custom vertex streams gets 0 from a writer with none to give, on both paths', () => {
  // (found comparing the paths picture by picture: the Pixi-mesh path's pooled arrays kept the last effect's values, the
  // shared stream would have kept another effect's of a frame ago)
  const uni = (lib, mat) => ({ uMode: [0, mat.cs ? 1 : 0], uAlpha: 1, uClip: 0, uK: [0, 0, 0, 0], uHG: [0, 0, 0, 0], uFlags: [0, 0, 0, 0], uDiss2: [0, 0, 0], _baseTint: [1, 1, 1, 1], _hasMain: true });
  const stream = Object.create(OfxStream.prototype);
  Object.assign(stream, { capV: 0, nv: 0, ni: 0, pos: null, uv: null, col: null, c1: null, c2: null, idx: new Uint32Array(12), capR: 16, nrec: 0, frame: 1, lib: {}, deps: { matUniforms: uni, instancing: () => true }, P: { BLEND_MODES: {} } });
  stream._growV(64);
  stream.c1.fill(7); stream.c2.fill(9);
  const node = { batches: [], sorted: true };
  const plain = new SBatch(stream, { bl: 'alpha' }, node, 1), custom = new SBatch(stream, { bl: 'alpha', cs: true }, node, 2);
  plain.begin(); const i = plain.verts(4);
  custom.begin(); const j = custom.verts(4);
  assert.deepEqual([...stream.c1.subarray(i * 4, i * 4 + 16)], new Array(16).fill(7), 'a material that does not read them: left alone');
  assert.deepEqual([...stream.c1.subarray(j * 4, j * 4 + 16)], new Array(16).fill(0));
  assert.deepEqual([...stream.c2.subarray(j * 4, j * 4 + 16)], new Array(16).fill(0));
  assert.equal(stream.c1[(j + 4) * 4], 7, 'only its own vertices');
  const player = src('public/js/render/ofx/player.js');
  assert.match(player, /this\.cs = u\.uMode\[1\] > 0\.5;/);
  assert.match(player, /if \(this\.cs\) \{ this\.c1\.fill\(0, i \* 4, \(i \+ n\) \* 4\); this\.c2\.fill\(0, i \* 4, \(i \+ n\) \* 4\); \}/);
});

test('player.js: the stream path is asked for by the battle, records the particles, keeps the Pixi-mesh path', () => {
  const player = src('public/js/render/ofx/player.js'), battle = src('public/js/render/ofx/battle.js');
  // ([CUSTOM 2026-12-02] through remote.js: the worker's player where it can be, else this plain one)
  assert.match(battle, /this\.player = makeOfxPlayer\(P, this\.lib, layers\);/);
  assert.match(src('public/js/render/ofx/remote.js'), /return new OfxPlayer\(P, lib, layers, \{ stream: true \}\);/);
  assert.match(player, /const fast = this\.fast = !!\(player\.stream && OFX_FAST\.enabled\);/);
  // ([CUSTOM 2026-12-07] a ground-clipped flat quad stays on the vertex stream with its board points: clipQ)
  assert.match(player, /if \(b\.gpu && !\(mode === 4 && mesh\) && !clipQ && camRows\(cam, _cam\)\) \{/);
  assert.match(player, /if \(!this\.fast\) return new Batch\(this\.player\.P, this\.player\.lib, mat, parent, sortKey\);/);
  assert.match(player, /if \(s\) s\.begin\(cam, camRows\(cam, _cam\) \? _cam : null\);/);
  // the animated illustrations re-parent the meshes: their player does not ask
  assert.doesNotMatch(src('public/js/render/dynIllust.js'), /stream: true/);
});
