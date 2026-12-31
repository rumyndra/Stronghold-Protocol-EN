// [CUSTOM 2026-11-29] (owner: "moving model rendering to GPU. See if performance/heat improves on phone")
// render/gpuSkin.js: a unit's Spine model drawn by the GPU from its skeleton — the store's texel blocks, a skeleton's
// static vertices, the pose written per frame (bones, slot colours, deform, the >INF-influence vertices), the fall back to
// pixi-spine's own drawing. The vertex shader is replayed here in JS on the same data and held against the runtime's
// formula (VertexAttachment.computeWorldVertices).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SkinStore, buildSkinData, GpuSkin, attachGpuSkin, GPU_SKIN, SKIN_BATCH, STORE_W, INF, skinStore, keyStore, gpuSkinStats, POSE_RATE } from '../../public/js/render/gpuSkin.js';

const VF = 37;

function fakeP() {
  class Matrix { constructor() { this.a = 1; this.b = 0; this.c = 0; this.d = 1; this.tx = 0; this.ty = 0; } }
  class Buffer { constructor(data) { this.data = data; this.dead = false; } destroy() { this.dead = true; } }
  class Geometry { constructor() { this.attrs = []; this.indexBuffer = null; this.dead = false; } addAttribute(id, buf, size, n, type, stride, start) { this.attrs.push({ id, buf, size, stride, start }); return this; } addIndex(b) { this.indexBuffer = b; return this; } destroy() { this.dead = true; } }
  class Resource { constructor(w, h) { this._width = w; this._height = h; } resize(w, h) { this._width = w; this._height = h; } }
  class BaseTexture { constructor(res, o) { this.resource = res; this.o = o; this.dirtyId = 0; this.target = 0x0de1; } }
  class TextureMatrix { constructor(t) { this.t = t; this.isSimple = false; } update() { this.isSimple = !this.t.frame; } multiplyUvs(uvs, out) { const f = this.t.frame; for (let i = 0; i < uvs.length; i += 2) { out[i] = f.x + uvs[i] * f.w; out[i + 1] = f.y + uvs[i + 1] * f.h; } return out; } }
  class Sprite {
    constructor(tex) { this.texture = tex; this.rotation = 0; const self = this; this.px = 0; this.py = 0; this.sx = 1; this.sy = 1;
      this.anchor = { set() {} }; this.position = { set(x, y) { self.px = x; self.py = y; } }; this.scale = { set(x, y) { self.sx = x; self.sy = y; } };
      this.transform = { localTransform: new Matrix(), updateLocalTransform() { const m = this.localTransform, r = self.rotation; m.a = Math.cos(r) * self.sx; m.b = Math.sin(r) * self.sx; m.c = -Math.sin(r) * self.sy; m.d = Math.cos(r) * self.sy; m.tx = self.px; m.ty = self.py; } }; }
    destroy() {}
  }
  class Container {} Container.prototype.updateTransform = function () { this.updated = (this.updated || 0) + 1; };
  return {
    Matrix, Buffer, Geometry, Resource, BaseTexture, TextureMatrix, Sprite, Container,
    State: { for2d: () => ({ blendMode: 0 }) }, Shader: class { constructor(p, u) { this.uniforms = u; this.uniformGroup = {}; } }, Program: { from: () => ({}) },
    Texture: { WHITE: {} }, FORMATS: { RGBA: 1 }, TYPES: { FLOAT: 2 }, SCALE_MODES: { NEAREST: 0 }, MIPMAP_MODES: { OFF: 0 }, ALPHA_MODES: { NPM: 0 }, WRAP_MODES: { CLAMP: 0 },
    DRAW_MODES: { TRIANGLES: 4 }, utils: { premultiplyBlendMode: [[0, 1, 2, 3], [10, 11, 12, 13]] },
  };
}

const tex = (frame = null) => ({ baseTexture: { alphaMode: 1, id: frame ? 'page' : 'page' }, frame, orig: { width: 10, height: 20 }, trim: null, _uvs: { uvsFloat32: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]) }, updateUvs() {} });
const color = (r = 1, g = 1, b = 1, a = 1) => ({ r, g, b, a });

/** 3 bones; slot 0: a region on bone 1; slot 1: an unweighted mesh on bone 2; slot 2: a weighted mesh (2, 1 and INF + 1 influences). */
function skeletonData() {
  const T = tex({ x: 0.5, y: 0.25, w: 0.5, h: 0.5 });
  const region = { name: 'r', type: 0, x: 3, y: 4, rotation: 90, scaleX: 1, scaleY: 1, width: 10, height: 20, color: color(1, 1, 1, 0.5), region: { texture: tex(), originalWidth: 10, originalHeight: 20 } };
  const flat = { name: 'm', type: 2, color: color(), region: { texture: T }, bones: null, vertices: new Float32Array([0, 0, 10, 0, 10, 10]), worldVerticesLength: 6, triangles: [0, 1, 2], regionUVs: new Float32Array([0, 0, 1, 0, 1, 1]) };
  // weighted: vertex 0 → bones 0, 1; vertex 1 → bone 2; vertex 2 → INF + 1 influences (bones 0, 1, 2, 0, 1, …)
  const bones = [2, 0, 1, 1, 2];
  const verts = [1, 2, 0.25, 3, 4, 0.75, 5, 6, 1];
  const many = INF + 1;
  bones.push(many);
  for (let j = 0; j < many; j++) { bones.push(j % 3); verts.push(j + 1, -j, 1 / many); }
  const skinned = { name: 'w', type: 2, color: color(0.5, 1, 1, 1), region: { texture: T }, bones, vertices: new Float32Array(verts), worldVerticesLength: 6, triangles: [0, 1, 2], regionUVs: new Float32Array([0, 0, 1, 0, 1, 1]) };
  const clip = { name: 'c', type: 6, endSlot: null };
  const data = {
    bones: [{}, {}, {}],
    slots: [{ boneData: { index: 1 }, blendMode: 0 }, { boneData: { index: 2 }, blendMode: 1 }, { boneData: { index: 0 }, blendMode: 0 }, { boneData: { index: 0 }, blendMode: 0 }],
    skins: [{ attachments: [{ r: region }, { m: flat }, { w: skinned }, { c: clip }] }],
  };
  return { data, region, flat, skinned, clip };
}

const mat = (a, b, c, d, tx, ty) => ({ a, b, c, d, tx, ty });

function fakeSpine(P, d) {
  const boneM = [mat(1, 0, 0, 1, 5, 6), mat(0, 1, -1, 0, -2, 3), mat(2, 0, 0, 0.5, 1, 1)];
  const slots = [
    { data: { index: 0 }, attachment: d.region, color: color(1, 0.5, 1, 1), deform: [] },
    { data: { index: 1 }, attachment: d.flat, color: color(), deform: [] },
    { data: { index: 2 }, attachment: d.skinned, color: color(), deform: [] },
    { data: { index: 3 }, attachment: d.clip, color: color(), deform: [] },
  ];
  const log = [];
  const skeleton = Object.assign(Object.create({ updateWorldTransform() { log.push('bones'); } }), { bones: boneM.map((m) => ({ matrix: m })), slots, drawOrder: [slots[0], slots[3], slots[2], slots[1]] });
  const proto = { update(dt) { this.state.update(dt); this.state.apply(this.skeleton); this.skeleton.updateWorldTransform(); log.push('slotLoop'); }, destroy() { log.push('destroyed'); } };
  const spine = Object.create(proto);
  Object.assign(spine, { spineData: d.data, skeleton, state: { update() { log.push('state'); }, apply() { log.push('apply'); } }, children: ['a', 'b'], tintRgb: new Float32Array([1, 1, 1]), worldAlpha: 1, transform: { worldTransform: new P.Matrix() }, _bounds: { frames: [], addFrame(t, x0, y0, x1, y1) { this.frames.push([x0, y0, x1, y1]); } } });
  return { spine, log, slots, boneM };
}

/** The vertex shader, in JS: vertex `v` of the skin's static data against the store. */
function shade(skin, v) {
  const d = skin.store.data, m = skin.mesh, p = v * VF;
  const px = (i) => { const k = Math.round(i) * 4; return [d[k], d[k + 1], d[k + 2], d[k + 3]]; };
  const base = skin.block, sbase = base + 2 * m.nb;
  const slot = m.vdata[p + 34], di = m.vdata[p + 35], mode = m.vdata[p + 36];
  const sc = px(sbase + slot * 2), sd = px(sbase + slot * 2 + 1);
  let x = 0, y = 0;
  if (mode > 1.5) { const t = px(sd[1] + Math.floor(di / 2)); return { x: di % 2 ? t[2] : t[0], y: di % 2 ? t[3] : t[1], color: sc }; }
  for (let i = 0; i < 8; i++) {
    const w = m.vdata[p + 16 + i];
    if (w === 0) break;
    let vx = m.vdata[p + i * 2], vy = m.vdata[p + i * 2 + 1];
    if (sd[0] >= 0) {
      const k = di + i;
      let ox, oy;
      if (sd[2] >= 0) {
        // ([CUSTOM 2026-12-01] two keyframes of the key store, blended)
        const kd = keyStore().data, pk = (j) => { const q = Math.round(j) * 4; return [kd[q], kd[q + 1], kd[q + 2], kd[q + 3]]; };
        const t0 = pk(sd[0] + Math.floor(k / 2)), t1 = pk(sd[2] + Math.floor(k / 2));
        const ax = k % 2 ? t0[2] : t0[0], ay = k % 2 ? t0[3] : t0[1], bx = k % 2 ? t1[2] : t1[0], by = k % 2 ? t1[3] : t1[1];
        ox = Math.fround(ax + (bx - ax) * sd[3]); oy = Math.fround(ay + (by - ay) * sd[3]);
      } else {
        const t = px(sd[0] + Math.floor(k / 2));
        ox = k % 2 ? t[2] : t[0]; oy = k % 2 ? t[3] : t[1];
      }
      if (mode > 0.5) { vx = ox; vy = oy; } else { vx += ox; vy += oy; }
    }
    const b = base + m.vdata[p + 24 + i] * 2, m0 = px(b), m1 = px(b + 1);
    x += (m0[0] * vx + m0[1] * vy + m0[2]) * w;
    y += (m1[0] * vx + m1[1] * vy + m1[2]) * w;
  }
  return { x, y, color: sc };
}

/** The runtime's world vertices of a mesh attachment (pixi-spine VertexAttachment.computeWorldVertices). */
function reference(att, slot, boneM) {
  const out = [], df = slot.deform, nv = att.worldVerticesLength / 2;
  if (!att.bones) {
    const m = boneM[slot.boneIndex], vs = df.length ? df : att.vertices;
    for (let v = 0; v < nv; v++) out.push([vs[v * 2] * m.a + vs[v * 2 + 1] * m.c + m.tx, vs[v * 2] * m.b + vs[v * 2 + 1] * m.d + m.ty]);
    return out;
  }
  let bi = 0, fi = 0, di = 0;
  for (let v = 0; v < nv; v++) {
    let n = att.bones[bi++], x = 0, y = 0;
    for (n += bi; bi < n; bi++, fi += 3, di += 2) {
      const m = boneM[att.bones[bi]];
      const vx = att.vertices[fi] + (df.length ? df[di] : 0), vy = att.vertices[fi + 1] + (df.length ? df[di + 1] : 0), w = att.vertices[fi + 2];
      x += (vx * m.a + vy * m.c + m.tx) * w; y += (vx * m.b + vy * m.d + m.ty) * w;
    }
    out.push([x, y]);
  }
  return out;
}

const near = (a, b, eps = 1e-4) => Math.abs(a - b) <= eps;

test('the store: first fit, merged on release, the extent shrinks, the array grows', () => {
  const s = new SkinStore(null, 1);
  const a = s.alloc(100), b = s.alloc(50), c = s.alloc(60);
  assert.deepEqual([a, b, c], [0, 100, 150]);
  assert.equal(s.top, 210);
  s.release(b, 50);
  assert.equal(s.alloc(20), 100, 'the freed block is taken first');
  assert.equal(s.alloc(30), 120);
  s.release(a, 100); s.release(100, 20);
  assert.deepEqual(s.free, [{ off: 0, len: 120 }], 'neighbours merge');
  s.release(c, 60); s.release(120, 30);
  assert.equal(s.top, 0, 'everything released: nothing to upload');
  assert.equal(s.free.length, 0);
  const big = s.alloc(STORE_W * 3 + 5);
  assert.equal(big, 0);
  assert.ok(s.h >= 4 && s.data.length === STORE_W * s.h * 4, 'grown by doubling');
  s.data[7] = 3;
  s.alloc(STORE_W * 8);
  assert.equal(s.data[7], 3, 'the data moves with it');
});

test("a skeleton's static vertices: a region's quad, a mesh on one bone, weights, more than INF influences", () => {
  const P = fakeP(), d = skeletonData();
  const b = buildSkinData(P, d.data);
  assert.equal(b.recs.length, 3, 'the clipping attachment has no record');
  assert.equal(b.nv, 4 + 3 + 3);
  assert.equal(b.nb, 3); assert.equal(b.ns, 4);
  const [r, m, w] = b.recs;
  assert.deepEqual([r.slot, m.slot, w.slot], [0, 1, 2]);
  assert.deepEqual([...r.idx], [0, 1, 2, 0, 2, 3]);
  assert.deepEqual([...m.idx], [4, 5, 6]);
  assert.equal(m.blend, 1);
  // the region: one influence (its slot's bone), the sprite's corners rotated 90° about (3, 4), scale (1, −1)
  assert.equal(b.vdata[24], 1); assert.equal(b.vdata[16], 1); assert.equal(b.vdata[17], 0);
  assert.ok(near(b.vdata[0], 3 - 10) && near(b.vdata[1], 4 - 5), `corner 0 (${b.vdata[0]}, ${b.vdata[1]})`);
  // the unweighted mesh: its vertex as is, `replace` (a deform array replaces it), its uvs through the atlas frame
  const p = 4 * VF + VF;
  assert.deepEqual([b.vdata[p], b.vdata[p + 1], b.vdata[p + 16], b.vdata[p + 24]], [10, 0, 1, 2]);
  assert.deepEqual([b.vdata[p + 32], b.vdata[p + 33]], [1, 0.25]);
  assert.deepEqual([b.vdata[p + 34], b.vdata[p + 35], b.vdata[p + 36]], [1, 1, 1]);
  assert.equal(m.deformLen, 6);
  // the weighted mesh: 2 influences, their deform pairs from 0; the third vertex is worked out on the CPU
  const q = 7 * VF;
  assert.deepEqual([b.vdata[q + 16], b.vdata[q + 17], b.vdata[q + 18]], [0.25, 0.75, 0]);
  assert.deepEqual([b.vdata[q + 24], b.vdata[q + 25]], [0, 1]);
  assert.deepEqual([b.vdata[q + VF + 35], b.vdata[q + VF + 36]], [2, 0], 'vertex 1: its deform pair follows vertex 0’s two');
  assert.deepEqual([b.vdata[q + 2 * VF + 35], b.vdata[q + 2 * VF + 36]], [0, 2], 'vertex 2: direct, pair 0');
  assert.equal(w.direct.length, 1);
  assert.equal(w.deformLen, (2 + 1 + INF + 1) * 2);
  // the block: 2 × bones, 2 × slots, the deform arrays, the direct vertices
  assert.equal(b.slotDeform[0], -1);
  assert.equal(b.slotDeform[1], 2 * 3 + 2 * 4);
  assert.equal(b.slotDeform[2], b.slotDeform[1] + 2);
  assert.equal(b.slotDirect[2], b.slotDeform[2] + Math.ceil(w.deformLen / 4));
  assert.equal(b.texels, b.slotDirect[2] + 1);
});

test('a pose: the shader on the stored data gives the runtime’s vertices — bind pose and deformed', () => {
  const P = fakeP(), d = skeletonData();
  const { spine, log, slots, boneM } = fakeSpine(P, d);
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false;
  const kids = spine.children;
  const skin = attachGpuSkin(P, spine, {});
  assert.ok(skin instanceof GpuSkin);
  spine.update(0.1);
  assert.deepEqual(log, ['state', 'apply', 'bones'], 'the animation and the bones as before, no slot loop');
  assert.equal(skin.on, true);
  assert.equal(spine.children.length, 0, 'no display object is walked or drawn');
  assert.deepEqual(skin.cur.slice(0, skin.curN).map((r) => r.slot), [0, 2, 1], 'the draw order, the clipping attachment left out');
  slots[1].boneIndex = 2;
  const check = (label) => {
    const flat = reference(d.flat, slots[1], boneM), w = reference(d.skinned, slots[2], boneM);
    for (let v = 0; v < 3; v++) { const s = shade(skin, 4 + v); assert.ok(near(s.x, flat[v][0]) && near(s.y, flat[v][1]), `${label} mesh v${v}: ${s.x},${s.y} vs ${flat[v]}`); }
    for (let v = 0; v < 3; v++) { const s = shade(skin, 7 + v); assert.ok(near(s.x, w[v][0], 1e-3) && near(s.y, w[v][1], 1e-3), `${label} weighted v${v}: ${s.x},${s.y} vs ${w[v]}`); }
  };
  check('bind');
  // slot colour × attachment colour
  const c0 = shade(skin, 0).color;
  assert.ok(near(c0[0], 1) && near(c0[1], 0.5) && near(c0[3], 0.5));
  assert.ok(near(shade(skin, 7).color[0], 0.5));
  // deformed: the unweighted mesh's array replaces its vertices, the weighted one's adds per influence
  slots[1].deform = [1, 1, 12, -3, 9, 14];
  slots[2].deform = Array.from({ length: d.skinned.vertices.length / 3 * 2 }, (_, i) => (i % 5) - 2);
  spine.update(0.1);
  assert.equal(skin.on, true);
  check('deformed');
  // back to no deform: the slot's deform start is off again
  slots[1].deform = []; slots[2].deform = [];
  spine.update(0.1);
  check('bind again');
  const v0 = skinStore(P).version;
  spine.update(0);
  assert.ok(skinStore(P).version > v0, 'every pose is a new version of the data');
  skin.destroy();
  assert.equal(spine.children, kids);
});

test('what it cannot draw is pixi-spine’s: masks on, an unknown attachment, a deform of another length, the switch', () => {
  const P = fakeP(), d = skeletonData();
  const { spine, log, slots } = fakeSpine(P, d);
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false;
  let clip = false;
  const kids = spine.children;
  const skin = attachGpuSkin(P, spine, { clipOn: () => clip, hidden: new Set() });
  const before = gpuSkinStats().gpu;
  spine.update(0); assert.equal(skin.on, true); assert.equal(gpuSkinStats().gpu, before + 1);
  // the clipping masks on: the library's own update, its children back
  clip = true; log.length = 0;
  spine.update(0.5);
  assert.deepEqual(log, ['state', 'apply', 'bones', 'slotLoop']);
  assert.equal(skin.on, false); assert.equal(spine.children, kids); assert.equal(gpuSkinStats().gpu, before);
  clip = false; spine.update(0); assert.equal(skin.on, true);
  // an attachment with no record: the pose is applied once, then the library's slot loop alone
  const stranger = { name: 'x', type: 2, color: { r: 1, g: 1, b: 1, a: 1 }, region: { texture: {} } };
  const real = slots[1].attachment;
  slots[1].attachment = stranger; log.length = 0;
  const state = spine.state;
  spine.update(0.5);
  assert.deepEqual(log, ['state', 'apply', 'bones', 'slotLoop'], 'state and bones once, then the slot loop');
  assert.equal(spine.state, state, 'the animation state is put back');
  assert.equal(Object.prototype.hasOwnProperty.call(spine.skeleton, 'updateWorldTransform'), false);
  assert.equal(skin.on, false);
  slots[1].attachment = real; spine.update(0); assert.equal(skin.on, true);
  // a textureless attachment draws nothing either way
  slots[1].attachment = { name: 'n', type: 2, color: { r: 1, g: 1, b: 1, a: 1 }, region: null };
  spine.update(0); assert.equal(skin.on, true); assert.equal(skin.curN, 2);
  slots[1].attachment = real;
  // a deform array of another length
  slots[1].deform = [1, 2, 3, 4]; spine.update(0); assert.equal(skin.on, false);
  slots[1].deform = []; spine.update(0); assert.equal(skin.on, true);
  // the switch, live
  GPU_SKIN.enabled = false; log.length = 0; spine.update(0);
  assert.equal(skin.on, false); assert.ok(log.includes('slotLoop'));
  GPU_SKIN.enabled = true; spine.update(0); assert.equal(skin.on, true);
  // destroyed through the display tree: the children are back for pixi-spine to destroy, the block is released
  const top = skin.store.top;
  spine.destroy({ children: true });
  assert.equal(spine.children, kids);
  assert.ok(log.includes('destroyed'));
  assert.ok(skin.store.top < top);
  assert.equal(Object.prototype.hasOwnProperty.call(spine, 'update'), false);
});

test('the draw: one draw per texture / blend run, hidden slots left out, an index buffer per attachment list', () => {
  const P = fakeP(), d = skeletonData();
  const { spine, slots } = fakeSpine(P, d);
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false;
  const hidden = new Set();
  const skin = attachGpuSkin(P, spine, { hidden, rect: () => [-5, -40, 5, 0] });
  const calls = [];
  const renderer = {
    context: { webGLVersion: 2 }, batch: { flush() { calls.push('flush'); } },
    shader: { bind(sh) { calls.push(['bind', sh.uniforms.uSampler, sh.uniforms.uPm, sh.uniforms.uBase[0], sh.uniforms.uBase[1]]); } },
    state: { set(s) { calls.push(['state', s.blendMode]); } },
    geometry: { bind(g) { calls.push(['geom', g]); }, draw(mode, count, start) { calls.push(['draw', count, start]); } },
  };
  spine._render(renderer);
  assert.deepEqual(calls, [], 'nothing before its first pose');
  spine.update(0);
  spine._render(renderer);
  const draws = calls.filter((c) => c[0] === 'draw');
  // order: region (slot 0, blend 0), weighted mesh (slot 2, blend 0), mesh (slot 1, blend 1) → the first two share a draw
  // only when they share a page: the region is on another texture here → 3 draws
  assert.deepEqual(draws, [['draw', 6, 0], ['draw', 3, 6], ['draw', 3, 9]]);
  assert.deepEqual(calls.filter((c) => c[0] === 'state').map((c) => c[1]), [10, 10, 11], 'premultiplied pages: the blend modes’ premultiplied twins');
  const bind = calls.find((c) => c[0] === 'bind');
  assert.deepEqual([bind[3], bind[4]], [skin.block, skin.block + 6]);
  const e1 = skin.entry;
  assert.deepEqual([...e1.geom.indexBuffer.data], [0, 1, 2, 0, 2, 3, 7, 8, 9, 4, 5, 6]);
  assert.equal(e1.geom.attrs.length, 10);
  // the same list again: the same buffer
  spine.update(0); spine._render(renderer);
  assert.equal(skin.entry, e1);
  // the eyelid fallback hides a slot after the update: the draw leaves it out
  hidden.add(2);
  spine.update(0); calls.length = 0; spine._render(renderer);
  assert.deepEqual(calls.filter((c) => c[0] === 'draw'), [['draw', 6, 0], ['draw', 3, 6]]);
  assert.notEqual(skin.entry, e1);
  hidden.clear();
  // an attachment gone: another list; back: the first buffer again (kept per skeleton data)
  const att = slots[1].attachment; slots[1].attachment = null;
  spine.update(0); spine._render(renderer);
  assert.equal(skin.entry.recs.length, 2);
  slots[1].attachment = att; spine.update(0); spine._render(renderer);
  assert.equal(skin.entry, e1);
  // its bounds while no display object stands for it
  spine._calculateBounds();
  assert.deepEqual(spine._bounds.frames, [[-5, -40, 5, 0]]);
  // WebGL 1: pixi-spine's from then on, this very frame
  renderer.context.webGLVersion = 1; calls.length = 0;
  spine._render(renderer);
  assert.equal(GPU_SKIN.unsupported, true); assert.equal(skin.on, false); assert.deepEqual(calls, []);
  assert.equal(spine.updated, 1);
  GPU_SKIN.unsupported = false;
  skin.destroy();
  skin.destroy();
});

test('wired: the actor’s model, the stats, the live switch', () => {
  const read = (f) => readFileSync(new URL(`../../public/js/${f}`, import.meta.url), 'utf8');
  const spine = read('render/spine.js');
  assert.match(spine, /this\.gpu = attachGpuSkin\(P, this\.spine, \{\n\s+hidden: this\._clipHidden, clipOn: \(\) => this\.clipped && this\.clipOn, rect: \(\) => this\.poseRect\(\),/);
  assert.match(spine, /if \(this\.gpu\) \{ try \{ this\.gpu\.destroy\(\); \} catch \{ \/\* ignore \*\/ \} this\.gpu = null; \}/);
  const app = read('render/app.js');
  assert.match(app, /gpuSkin: gpuSkinStats\(\)/);
  assert.match(app, /gpuSkin\(on\) \{/);
  // ([CUSTOM 2026-12-01] 2b: the CPU readers of Slot.deform ask for the values first; the dev switch)
  assert.match(spine, /g\.worldVertices\(slot, att, out\)[\s\S]{0,40}\n\s+const r = poseRect\(skel, emptyRect\(\), [^\n]*, wv\);/);
  assert.match(spine, /this\.gpu\.cpuDeform\(slot\.data\.index\);\n\s+if \(pn >= 3 && att && box && clipHides\(/);
  assert.match(app, /gpuDeform\(on\) \{\n\s+if \(on !== undefined\) GPU_SKIN\.deform = !!on;/);
  assert.equal(attachGpuSkin(null, {}), null);
  assert.equal(attachGpuSkin({}, { spineData: {}, skeleton: {} }), null, 'a test double without PIXI’s pieces has none');
});


// ---- [CUSTOM 2026-12-01] (owner: "Deform GPU go") step 2b: the deform keyframes blended by the GPU -----------------------

/** The 3.8 runtime's DeformTimeline (pixi-spine: apply ported line by line; linear curves). */
class FakeDeform {
  constructor(slotIndex, attachment, frames, frameVertices) { this.slotIndex = slotIndex; this.attachment = attachment; this.frames = frames; this.frameVertices = frameVertices; this.applied = 0; }
  getCurvePercent(i, p) { return Math.min(1, Math.max(0, p)); }
  apply(skeleton, lastTime, time, events, alpha, blend) {
    this.applied++;
    const slot = skeleton.slots[this.slotIndex];
    const att = slot.attachment;
    if (!att || att.worldVerticesLength === undefined || att.deformAttachment !== this.attachment) return;
    const deform = slot.deform;
    if (deform.length === 0) blend = 0;
    const fv = this.frameVertices, vc = fv[0].length, frames = this.frames;
    if (time < frames[0]) {
      if (blend === 0) { deform.length = 0; return; }
      if (blend === 1) {
        if (alpha === 1) { deform.length = 0; return; }
        deform.length = vc;
        if (!att.bones) for (let i = 0; i < vc; i++) deform[i] = (deform[i] || 0) + (att.vertices[i] - (deform[i] || 0)) * alpha;
        else for (let i = 0; i < vc; i++) deform[i] = (deform[i] || 0) * (1 - alpha);
      }
      return;
    }
    const old = deform.length; deform.length = vc; for (let i = old; i < vc; i++) deform[i] = 0;
    let target;
    if (time >= frames[frames.length - 1]) target = (i) => fv[frames.length - 1][i];
    else {
      let f = 1; while (frames[f] <= time) f++;
      const prev = fv[f - 1], next = fv[f], ft = frames[f];
      const pc = this.getCurvePercent(f - 1, 1 - (time - ft) / (frames[f - 1] - ft));
      target = (i) => prev[i] + (next[i] - prev[i]) * pc;
    }
    if (alpha === 1 && blend !== 3) { for (let i = 0; i < vc; i++) deform[i] = target(i); return; }
    if (blend === 0) { if (!att.bones) for (let i = 0; i < vc; i++) { const su = att.vertices[i]; deform[i] = su + (target(i) - su) * alpha; } else for (let i = 0; i < vc; i++) deform[i] = target(i) * alpha; return; }
    if (blend === 1 || blend === 2) { for (let i = 0; i < vc; i++) deform[i] += (target(i) - deform[i]) * alpha; return; }
    if (!att.bones) for (let i = 0; i < vc; i++) deform[i] += (target(i) - att.vertices[i]) * alpha; else for (let i = 0; i < vc; i++) deform[i] += target(i) * alpha;
  }
}

/** Two models of one skeleton data with deform clips: `g` with a GPU skin, `c` a plain one (the runtime alone). */
function deformPair() {
  const P = fakeP(), d = skeletonData();
  d.flat.deformAttachment = d.flat; d.skinned.deformAttachment = d.skinned; d.clip.deformAttachment = d.clip; d.clip.worldVerticesLength = 6;
  const k0 = [0, 0, 10, 0, 10, 10], k1 = [2, 1, 14, -2, 9, 16];
  const tFlat = new FakeDeform(1, d.flat, [0.5, 1, 2, 3], [new Float32Array(k0), new Float32Array(k1), new Float32Array(k0), new Float32Array(k1)]);
  const wl = d.skinned.vertices.length / 3 * 2;
  const tW = new FakeDeform(2, d.skinned, [0, 1], [new Float32Array(wl).fill(0.5), new Float32Array(wl).fill(2)]);
  const tClip = new FakeDeform(3, d.clip, [0, 1], [new Float32Array(6).fill(1), new Float32Array(6).fill(3)]);
  d.data.animations = [{ timelines: [tFlat, tW, tClip] }];
  const mk = () => {
    const f = fakeSpine(P, d);
    for (const sl of f.slots) sl.bone = { active: true };
    f.slots[1].boneIndex = 2;
    f.skeleton = f.spine.skeleton;
    f.apply = [];   // [timeline, time, alpha, blend] applied by the next state.apply
    f.spine.state.apply = (sk) => { for (const [tl, t, a, b] of f.apply) tl.apply(sk, 0, t, null, a, b, 0); };
    return f;
  };
  const g = mk(), c = mk();
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false; GPU_SKIN.deform = true;
  const skin = attachGpuSkin(P, g.spine, {});
  const both = (list, dt = 0.1) => { g.apply = list; c.apply = list; g.spine.update(dt); c.spine.update(dt); };
  return { P, d, g, c, skin, both, tFlat, tW, tClip, k0, k1 };
}

test('2b keys: every blendable timeline’s keyframes in the key store, equal ones once; a clip polygon’s and a > INF mesh’s stay on the CPU', () => {
  const { skin, tFlat, tW, tClip, k0, k1 } = deformPair();
  const m = skin.mesh;
  const offs = m.keysOf(tFlat);
  assert.ok(offs instanceof Int32Array && offs.length === 4);
  assert.deepEqual([...offs], [0, 2, 0, 2], 'two distinct keyframes of 6 floats (2 texels each), the repeats stored once');
  assert.equal(m.keyTexels, 4);
  assert.equal(m.keysOf(tW), null, 'a mesh with vertices worked out on the CPU keeps its deform there');
  assert.equal(m.keysOf(tClip), null, 'a clipping polygon is no drawn mesh');
  const kd = keyStore().data, b = m.keyBlock * 4;
  assert.deepEqual([...kd.slice(b, b + 6)], k0);
  assert.deepEqual([...kd.slice(b + 8, b + 14)], k1);
  assert.ok(gpuSkinStats().keyTexels >= 4);
  const top = keyStore().top;
  skin.destroy();
  m.destroy();
  assert.ok(keyStore().top <= top - 4 || keyStore().free.length > 0, 'the keys are released with the skeleton’s buffers');
});

test('2b: a deform timeline applied alone is noted, not worked out — the shader blends the two keyframes to the runtime’s vertices', () => {
  const { d, g, c, skin, both, tFlat, tW } = deformPair();
  const cmp = (label) => {
    const ref = reference(d.flat, c.slots[1], c.boneM);
    for (let v = 0; v < 3; v++) { const s = shade(skin, 4 + v); assert.ok(near(s.x, ref[v][0], 1e-3) && near(s.y, ref[v][1], 1e-3), `${label} v${v}: ${s.x},${s.y} vs ${ref[v]}`); }
    const w = reference(d.skinned, c.slots[2], c.boneM);
    for (let v = 0; v < 3; v++) { const s = shade(skin, 7 + v); assert.ok(near(s.x, w[v][0], 1e-3) && near(s.y, w[v][1], 1e-3), `${label} weighted v${v}`); }
  };
  // between two keys (alpha 1, blend first): the length as the runtime's, the values not written
  both([[tFlat, 0.7, 1, 1], [tW, 0.4, 1, 1]]);
  assert.equal(skin.on, true);
  assert.equal(skin.dTl[1], tFlat);
  assert.equal(g.slots[1].deform.length, 6);
  assert.deepEqual(g.slots[1].deform, [0, 0, 0, 0, 0, 0], 'not worked out');
  assert.ok(near(skin.dT[1], 0.4), 'the share between the keys');
  assert.equal(skin.dTl[2], null, 'the > INF mesh: the runtime worked it out');
  assert.deepEqual(g.slots[2].deform, c.slots[2].deform);
  cmp('between keys');
  // after the last key; exactly on a key
  both([[tFlat, 5, 1, 1]]); cmp('after the last key');
  assert.equal(skin.dA[1], skin.dB[1]);
  both([[tFlat, 2, 1, 1]]); cmp('on a key');
  // nothing applied: the noted pose stays
  both([]); assert.equal(skin.dTl[1], tFlat); cmp('kept');
  // before the first key: the bind pose (length 0), blend setup / first — a later track's replace changes nothing
  both([[tFlat, 2.5, 1, 1]]);
  both([[tFlat, 0.2, 1, 2]]); assert.equal(skin.dTl[1], tFlat, 'replace before the first key: untouched'); cmp('replace early');
  both([[tFlat, 0.2, 1, 1]]);
  assert.deepEqual([g.slots[1].deform.length, c.slots[1].deform.length, skin.dTl[1]], [0, 0, null]); cmp('before the first key');
  // the switch off: worked out on the CPU as before
  GPU_SKIN.deform = false;
  both([[tFlat, 1.5, 1, 1]]);
  assert.equal(skin.dTl[1], null); assert.deepEqual(g.slots[1].deform, c.slots[1].deform); cmp('deform off');
  GPU_SKIN.deform = true;
  skin.destroy();
  assert.equal(g.skeleton._gs, undefined);
});

test('2b: whatever reads the array gets the runtime’s values first — a crossfade, an additive track, pixi-spine’s drawing, cpuDeform, an attachment change', () => {
  const { d, g, c, skin, both, tFlat } = deformPair();
  const same = (label) => assert.deepEqual(g.slots[1].deform, c.slots[1].deform, label);
  // a crossfade: noted, then the same slot applied with alpha < 1 in the next frame — and in the same frame
  both([[tFlat, 0.7, 1, 1]]);
  both([[tFlat, 1.4, 0.5, 1]]); same('alpha 0.5 after a noted frame'); assert.equal(skin.dTl[1], null);
  both([[tFlat, 0.8, 1, 1], [tFlat, 2.6, 0.25, 2]]); same('noted and mixed over in one frame'); assert.equal(skin.dTl[1], null);
  // additive on top
  both([[tFlat, 1.2, 1, 1], [tFlat, 2.2, 1, 3]]); same('additive');
  // pixi-spine draws (the switch off): its arrays are complete before its slot loop
  both([[tFlat, 2.4, 1, 1]]); assert.equal(skin.dTl[1], tFlat);
  GPU_SKIN.enabled = false;
  both([]); same('GPU skin off'); assert.equal(skin.on, false);
  GPU_SKIN.enabled = true;
  // cpuDeform: one slot, all slots
  both([[tFlat, 2.7, 1, 1]]); assert.notDeepEqual(g.slots[1].deform, c.slots[1].deform);
  skin.cpuDeform(0); assert.equal(skin.dTl[1], tFlat);
  skin.cpuDeform(1); same('cpuDeform(slot)'); assert.equal(skin.dTl[1], null);
  both([[tFlat, 2.9, 1, 1]]); skin.cpuDeform(); same('cpuDeform()');
  // an attachment change clears the array (the runtime's Slot.setAttachment): the noted keys are void
  both([[tFlat, 1.1, 1, 1]]);
  for (const f of [g, c]) { f.slots[1].deform.length = 0; }
  both([]);
  assert.equal(skin.on, true);
  const ref = reference(d.flat, c.slots[1], c.boneM);
  for (let v = 0; v < 3; v++) { const s = shade(skin, 4 + v); assert.ok(near(s.x, ref[v][0]) && near(s.y, ref[v][1]), `cleared v${v}`); }
  skin.cpuDeform(); assert.equal(g.slots[1].deform.length, 0);
  // a timeline of another attachment, an inactive bone: left alone, as the runtime
  both([[tFlat, 1.1, 1, 1]]);
  for (const f of [g, c]) f.slots[1].bone.active = false;
  const n0 = tFlat.applied;
  both([[tFlat, 2.9, 1, 1]]);
  assert.ok(near(skin.dTime[1], 1.1), 'inactive: the note is not replaced');
  assert.ok(tFlat.applied >= n0);
  skin.destroy();
});

// [CUSTOM 2026-12-01] (owner: "Why does hitboxes fallback to cpu") the pose's box reads a noted deform straight from its
// two keyframes (GpuSkin.worldVertices) — the runtime's world vertices, with no array written and nothing replayed
test('2b: worldVertices gives the runtime’s vertices of a noted deform without working the array out', () => {
  const { d, g, c, skin, both, tFlat } = deformPair();
  for (const f of [g, c]) {
    f.slots[1].bone = Object.assign(f.slots[1].bone, { matrix: f.boneM[2], skeleton: f.skeleton });
    f.slots[2].bone = Object.assign(f.slots[2].bone, { matrix: f.boneM[0], skeleton: f.skeleton });
  }
  d.flat.computeWorldVertices = d.skinned.computeWorldVertices = function (slot, s0, n, out) {
    const ref = reference(this, slot, c.boneM);
    for (let v = 0; v < n / 2; v++) { out[v * 2] = ref[v][0]; out[v * 2 + 1] = ref[v][1]; }
  };
  const out = new Float32Array(6);
  for (const t of [0.7, 1.5, 2, 5]) {
    both([[tFlat, t, 1, 1]]);
    assert.equal(skin.dTl[1], tFlat);
    const before = [...g.slots[1].deform];
    assert.equal(skin.worldVertices(g.slots[1], d.flat, out), 6);
    const ref = reference(d.flat, c.slots[1], c.boneM);
    for (let v = 0; v < 3; v++) assert.ok(near(out[v * 2], ref[v][0], 1e-4) && near(out[v * 2 + 1], ref[v][1], 1e-4), `t ${t} v${v}`);
    assert.deepEqual(g.slots[1].deform, before, 'the array untouched');
    assert.equal(skin.dTl[1], tFlat, 'still noted');
  }
  // not noted (the bind pose): the runtime's own computeWorldVertices
  both([[tFlat, 0.2, 1, 1]]);
  skin.worldVertices(g.slots[1], d.flat, out);
  const ref = reference(d.flat, c.slots[1], c.boneM);
  assert.ok(near(out[0], ref[0][0]) && near(out[5], ref[2][1]));
  skin.destroy();
});

test('2b wiring: the occlusion mask and the hover’s first look use the clip boxes; a tap near the unit measures its pose', () => {
  const read = (f) => readFileSync(new URL(`../../public/js/${f}`, import.meta.url), 'utf8');
  const units = read('render/units.js'), pick = read('render/app/pick.js'), spine = read('render/spine.js');
  assert.match(units, /const db = this\.drawnBox\(true\), lp = db && db\.loose \? \(db\.y1 - db\.y0\) \* 0\.25 : 0;/);
  assert.match(units, /const r = a && this\.spineReady && a\.spine && this\._modelS > 0 && typeof a\.looseRect === 'function' \? a\.looseRect\(\) : null;/);
  assert.match(pick, /const LOOSE_PAD = 0\.25;/);
  assert.match(pick, /body\.box = near \? v\.drawnBox\(\) \|\| null : L;/);
  assert.match(spine, /\n {2}looseRect\(\) \{[\s\S]{0,600}for \(let x = e; x; x = x\.mixingFrom\)/);
});

// [CUSTOM 2026-12-01] (owner: "Can l2d be GPU skinned" — the animated illustrations: 62 of the 85 have clipping
// attachments, most draw in parts with effect layers between) the masks drawn by the skin, the parts as ranges
test('2026-12-01: `clip` draws a clipped run inside its polygon\'s mask, `seps` / `part` draw the skeleton in parts — ranges of the one index buffer', () => {
  const P = fakeP();
  class Graphics {
    constructor() { this.geometry = { graphicsData: [], n: 0, invalidate() { this.n++; } }; this.transform = { worldTransform: { from: null, copyFrom(m) { this.from = m; } }, _worldID: 0 }; this.renderable = true; }
    beginFill() {} endFill() {}
    drawPolygon(p) { this.geometry.graphicsData.push({ shape: p }); }
    destroy() { this.dead = true; }
  }
  P.Graphics = Graphics; P.Polygon = class { constructor(pts) { this.points = pts; } };
  const d = skeletonData();
  d.clip.worldVerticesLength = 6;
  d.clip.computeWorldVertices = (slot, start, n, out) => { for (let i = 0; i < n; i++) out[i] = 10 + i; };
  const { spine, slots } = fakeSpine(P, d);
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false;
  // draw order: slot 0 (region), slot 3 (the clip), slot 2 (weighted mesh), slot 1 (mesh); the clip ends at slot 2
  d.clip.endSlot = slots[2].data;
  const seps = new Set();
  const skin = attachGpuSkin(P, spine, { clip: true, seps });
  const calls = [];
  const renderer = {
    context: { webGLVersion: 2 }, batch: { flush() {} }, shader: { bind() {} }, state: { set() {} },
    geometry: { bind() {}, draw(mode, count, start) { calls.push(['draw', count, start]); } },
    mask: { push(t, g) { calls.push(['push', g.geometry.graphicsData[0].shape.points.slice(), g.transform.worldTransform.from === spine.transform.worldTransform]); }, pop() { calls.push(['pop']); } },
  };
  spine.update(0);
  assert.equal(skin.on, true, 'a clipping attachment no longer hands the pose to pixi-spine');
  assert.deepEqual([skin.clipN, skin.clips[0].a, skin.clips[0].b], [1, 1, 2], 'the clip covers the weighted mesh alone');
  assert.equal(skin.clips[0].g.renderable, false);
  spine._render(renderer);
  assert.deepEqual(calls, [['draw', 6, 0], ['push', [10, 11, 12, 13, 14, 15], true], ['draw', 3, 6], ['pop'], ['draw', 3, 9]]);
  assert.deepEqual([...skin.entry.off], [0, 6, 9, 12]);
  // no end slot in what follows: to the end of the draw order
  d.clip.endSlot = null;
  spine.update(0); calls.length = 0; spine._render(renderer);
  assert.deepEqual(calls.map((c) => c[0]), ['draw', 'push', 'draw', 'draw', 'pop'], 'two draws (two textures / blends) inside one mask');
  // a clip whose end slot is its own never ends either (pixi-spine's rule); one that covers nothing asks for no mask
  d.clip.endSlot = slots[3].data;
  spine.update(0);
  assert.deepEqual([skin.clipN, skin.clips[0].a, skin.clips[0].b], [1, 1, 3]);
  const order = spine.skeleton.drawOrder;
  spine.skeleton.drawOrder = [slots[0], slots[2], slots[1], slots[3]];
  spine.update(0);
  assert.equal(skin.clipN, 0);
  spine.skeleton.drawOrder = order;
  // the parts: one begins at slot 1 (the last drawn) — part 0 is the region and the clipped mesh, part 1 the mesh
  d.clip.endSlot = slots[2].data;
  seps.add(1);
  spine.update(0);
  assert.deepEqual([skin.partN, skin.partAt[0], skin.partAt[1], skin.partAt[2]], [2, 0, 2, 3]);
  skin.part = 0; calls.length = 0; spine._render(renderer);
  assert.deepEqual(calls.map((c) => (c[0] === 'draw' ? c : c[0])), [['draw', 6, 0], 'push', ['draw', 3, 6], 'pop']);
  skin.part = 1; calls.length = 0; spine._render(renderer);
  assert.deepEqual(calls, [['draw', 3, 9]]);
  skin.part = 2; calls.length = 0; spine._render(renderer);
  assert.deepEqual(calls, [], 'no such part');
  skin.part = -1; calls.length = 0; spine._render(renderer);
  assert.equal(calls.filter((c) => c[0] === 'draw').length, 3, 'all of it');
  // a separator first in the draw order begins no second part
  seps.clear(); seps.add(0);
  spine.update(0);
  assert.equal(skin.partN, 1);
  // without `clip` a clipping attachment draws nothing and masks nothing (the battle's models: their masks off)
  const b = fakeSpine(P, d);
  const plain = attachGpuSkin(P, b.spine, {});
  b.spine.update(0); calls.length = 0; b.spine._render(renderer);
  assert.deepEqual([plain.clipN, calls.map((c) => c[0]).join()], [0, 'draw,draw,draw']);
  const g = skin.clips[0].g;
  skin.destroy(); plain.destroy();
  assert.equal(g.dead, true);
});

// ---- [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores") posed in the worker ----

test('2026-12-02: a model made with `remote` is posed here until the worker takes it; then the clock stays here and the worker\'s pose is written into the skeleton', () => {
  const P = fakeP(), d = skeletonData();
  d.flat.deformAttachment = d.flat; d.skinned.deformAttachment = d.skinned;
  const k0 = [0, 0, 10, 0, 10, 10], k1 = [2, 1, 14, -2, 9, 16];
  const tFlat = new FakeDeform(1, d.flat, [0.5, 1, 2, 3], [new Float32Array(k0), new Float32Array(k1), new Float32Array(k0), new Float32Array(k1)]);
  d.data.animations = [{ name: 'Idle', timelines: [tFlat] }];
  d.data.version = '3.8.99';
  const f = fakeSpine(P, d);
  for (const sl of f.slots) sl.bone = { active: true };
  const st = f.spine.state, sk = f.spine.skeleton;
  Object.assign(st, { tracks: [], trackEntryPool: {}, animationsChanged: false, trackEntry: () => ({ _rid: 5 }) });
  sk.setBonesToSetupPose = () => f.log.push('setupBones');
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false; GPU_SKIN.deform = true;
  const calls = [];
  let can = false, snapOk = true, live = true;
  const remote = {
    ready: true, live: () => live,
    dataOf() { calls.push('data'); return {}; },
    adopt(gs) { if (!can || !live) return false; const s = gs._state(); gs.rid = 3; calls.push(['adopt', s]); return true; },
    snap(gs, defer) { ++gs.rSeq; calls.push(['snap', defer]); return snapOk; },
    op(gs, ...a) { calls.push(['op', ...a]); },
    remove(gs) { calls.push('remove'); gs.rid = 0; },
  };
  const skin = attachGpuSkin(P, f.spine, { remote, skel: '/x.skel', after: () => f.log.push('after') });
  assert.equal(skin.rOk, true);
  assert.deepEqual(calls, ['data'], 'the worker is asked for the skeleton when the model is made');
  assert.equal(st.trackEntry()._rid, undefined, 'a track entry the runtime reuses is another entry for the worker');
  // a 3.7 skeleton, a model without its file or without the client: posed here, always
  const d37 = skeletonData(); d37.data.version = '3.7.94';
  assert.equal(attachGpuSkin(P, fakeSpine(P, d37).spine, { remote, skel: '/y.skel' }).rOk, false);

  // posed here until the worker has the skeleton — then handed over after a pose made here, with the skeleton's state
  f.spine.update(0.1);
  assert.deepEqual(f.log, ['state', 'apply', 'bones']);
  assert.equal(skin.remoteOn, 0);
  can = true; f.log.length = 0;
  f.slots[1].deform.push(...k1);
  f.spine.update(0.1);
  assert.deepEqual(f.log, ['state', 'apply', 'bones'], 'this frame is still the page\'s');
  assert.equal(skin.remoteOn, 1);
  const state = calls[calls.length - 1][1];
  assert.deepEqual([[...state.atts], [...state.order], state.skin], [[0, 1, 2, 3], [0, 3, 2, 1], null]);
  assert.deepEqual([...state.colors.slice(0, 4)], [1, 0.5, 1, 1]);
  assert.deepEqual(state.deform.map(([si, v]) => [si, [...v]]), [[1, k1]]);
  assert.equal(state.bones.length, 3 * 7);
  assert.deepEqual([skin.nextSeq(), skin.shown(1), skin.made(1)], [1, false, false]);

  // from now on an update moves the clock here and asks the worker: nothing is applied, no bone posed on the page
  f.log.length = 0; calls.length = 0;
  f.spine.update(0.1);
  assert.deepEqual(f.log, ['state']);
  assert.deepEqual(calls, [['snap', true]]);
  assert.deepEqual([skin.rSeq, skin.made(1), skin.shown(1)], [1, true, false]);

  // the worker's answer (render/poseWorker.js poseModel): bones, slots, the draw order, a noted deform
  const rec = (useq, o = {}) => {
    const i32 = new Int32Array(256), f32 = new Float32Array(i32.buffer);
    let q = 4;
    i32[0] = 3; i32[1] = useq; i32[3] = o.order ? 1 : 0;
    for (let b = 0; b < 3; b++, q += 6) f32.set([1 + b, 0.5, 10 * b, -0.5, 2, 7 + b], q);   // a c tx b d ty
    const atts = o.atts || [0, 1, 2, 3];
    for (let s = 0; s < 4; s++, q += 5) { i32[q] = atts[s]; f32.set([0.25 * (s + 1), 1, 1, 1], q + 1); }
    if (o.order) for (const s of o.order) i32[q++] = s;
    i32[q++] = (o.deform || []).length;
    for (const dfm of o.deform || []) {
      i32[q] = dfm.si; i32[q + 1] = dfm.mode; i32[q + 2] = dfm.len;
      if (dfm.mode === 1) { i32[q + 3] = 0; i32[q + 4] = 0; i32[q + 5] = dfm.fa; i32[q + 6] = dfm.fb; f32[q + 7] = dfm.t; f32[q + 8] = dfm.time; q += 9; }
      else { f32.set(dfm.values, q + 3); q += 3 + dfm.len; }
    }
    i32[q++] = (o.alpha || []).length;
    for (const [rid, v] of o.alpha || []) { i32[q] = rid; f32[q + 1] = v; q += 2; }
    i32[2] = q;
    return [i32, f32, 0];
  };
  f.log.length = 0;
  const from = { _rid: 9, mixingFrom: null };
  st.tracks = [{ _rid: 8, mixingFrom: from }];
  skin._take(...rec(1, { order: [1, 0, 2, 3], atts: [0, 1, -1, 3], deform: [{ si: 1, mode: 1, len: 6, fa: 1, fb: 2, t: 0.25, time: 1.25 }], alpha: [[9, 0.5]] }));
  assert.deepEqual(f.log, ['after'], 'what follows a pose on the page follows it (the actor\'s eyelid pass)');
  const m1 = sk.bones[1].matrix;
  assert.deepEqual([m1.a, m1.c, m1.tx, m1.b, m1.d, m1.ty], [2, 0.5, 10, -0.5, 2, 8], 'a bone point reads the pose here');
  assert.deepEqual(f.slots.map((s) => s.attachment), [d.region, d.flat, null, d.clip]);
  assert.equal(f.slots[1].color.r, 0.5);
  assert.deepEqual(sk.drawOrder, [f.slots[1], f.slots[0], f.slots[2], f.slots[3]]);
  const offs = skin.mesh.keysOf(tFlat);
  assert.deepEqual([skin.dTl[1], skin.dFa[1], skin.dFb[1], skin.dA[1], skin.dB[1], skin.dT[1], f.slots[1].deform.length], [tFlat, 1, 2, offs[1], offs[2], 0.25, 6]);
  assert.equal(from.totalAlpha, 0.5, 'what the clock reads of apply: it ends a crossfade');
  st.tracks = [];
  assert.deepEqual([skin.on, skin.curN, skin.rDone, skin.shown(1)], [true, 2, 1, true], 'shown: into the store, by the GPU');
  const sd = skin.store.data, b0 = skin.block * 4;
  assert.deepEqual([...sd.slice(b0 + 8, b0 + 11), ...sd.slice(b0 + 12, b0 + 15)], [2, 0.5, 10, -0.5, 2, 8]);

  // the next pose: the setup's draw order again, the deform as values (a crossfade), then none at all
  f.spine.update(0.1);
  skin._take(...rec(2, { deform: [{ si: 1, mode: 2, len: 6, values: k1 }] }));
  assert.deepEqual(sk.drawOrder, f.slots);
  assert.deepEqual([skin.dTl[1], [...f.slots[1].deform]], [null, k1]);
  f.spine.update(0.1);
  skin._take(...rec(3));
  assert.deepEqual([skin.dTl[1], f.slots[1].deform.length], [null, 0], 'a slot no longer listed is back in its bind pose');

  // a change made to the skeleton here is mirrored. A slot's attachment (the actor's held weapon): shown at the next
  // update, and put on top of an answer posed before it — until the worker's answers have it
  f.spine.update(0.1);
  f.slots[0].attachment = null;
  calls.length = 0;
  skin.op('att', 0, null);
  assert.deepEqual(calls, [['op', 'att', 0, null]]);
  skin._take(...rec(4));
  assert.deepEqual([f.slots[0].attachment, skin.rDone, skin.curN], [null, 4, 2], 'the answer of a snapshot made before the change: taken, the slot as set here');
  f.spine.update(0.1);
  skin._take(...rec(5, { atts: [-1, 1, 2, 3] }));
  assert.deepEqual([skin.rDone, skin.rAtt.length], [5, 0], 'the worker has it now');
  // a skin, the setup pose calls: an answer posed before is dropped whole; the change shows at the next update
  f.slots[2].attachment = null;
  skin.op('skin', null);
  skin._take(...rec(5, { atts: [-1, 1, 2, 3] }));
  assert.deepEqual([f.slots[2].attachment, skin.curN], [null, 2]);
  f.spine.update(0.1);
  assert.equal(skin.curN, 1, 'shown from the skeleton as changed, before the worker\'s answer');
  skin._take(...rec(6, { atts: [-1, 1, -1, 3] }));
  assert.equal(skin.rDone, 6);

  // the switch off (the client is not live): posed here again, from the setup bones — and handed over again when it is on
  live = false; f.log.length = 0; calls.length = 0;
  f.spine.update(0.1);
  assert.deepEqual(f.log, ['setupBones', 'state', 'apply', 'bones']);
  assert.deepEqual([skin.remoteOn, calls.includes('remove'), st.animationsChanged], [0, true, true]);
  live = true;
  f.spine.update(0.1);
  assert.deepEqual([skin.remoteOn, skin.rDone, skin.rSeq], [1, 6, 6], 'the snapshot numbers go on');
  // a clip the worker cannot pose (not the skeleton data's own): here again for good; the clock has moved already
  snapOk = false; f.log.length = 0;
  f.spine.update(0.1);
  assert.deepEqual(f.log, ['state', 'setupBones', 'state', 'apply', 'bones']);
  assert.deepEqual([skin.remoteOn, skin.rOk], [0, false]);
  skin.rOk = true; snapOk = true;
  f.spine.update(0.1);
  assert.equal(skin.remoteOn, 1);
  // the worker given up inside an update (the client's watch, in its snap): that very update is posed here
  const snap0 = remote.snap;
  remote.snap = (gs) => { gs._unadopt(false); return true; };
  f.log.length = 0;
  f.spine.update(0.1);
  assert.deepEqual(f.log, ['state', 'setupBones', 'state', 'apply', 'bones']);
  assert.deepEqual([skin.remoteOn, skin.rOk, skin.here], [1, true, true], 'posed here — and (this stand-in client still takes models) handed over again after it');
  remote.snap = snap0;
  calls.length = 0;
  skin.destroy();
  assert.deepEqual(calls, ['remove']);
  skin.mesh?.destroy?.();
});

// [CUSTOM 2026-12-31] (owner: "the upcoming enemies preview has many units that are mostly identical, any way to save
// there" → "Both") a run of consecutive models with the same index buffer and one texture page / blend draws as one
// instanced draw, the instances in render order (their world matrices, tints, texel bases from the instance texture); a
// model alone in its run, another renderer between, or a mask flush ends the run — the draws as before.
test('SkinBatch: a run of the same one-page model is one instanced draw; alone, or broken by another renderer: as before', () => {
  const P = fakeP(), d = skeletonData();
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false; SKIN_BATCH.enabled = true;
  const hidden = new Set([1, 2]);   // the region alone: one texture page, one blend
  const mk = (x) => { const f = fakeSpine(P, d); f.spine.transform.worldTransform.tx = x; const sk = attachGpuSkin(P, f.spine, { hidden }); f.spine.update(0); return { ...f, sk }; };
  const A = mk(10), B = mk(20), C = mk(30);
  const calls = [];
  const empty = { start() {}, stop() {}, flush() {} };
  const renderer = {
    context: { webGLVersion: 2 },
    batch: {
      cur: empty,
      setObjectRenderer(r) { if (this.cur === r) return; this.cur.stop(); this.cur = r; r.start(); },
      flush() { this.setObjectRenderer(empty); },
    },
    shader: { bind(sh) { calls.push(['bind', sh.uniforms.uInstTex ? 'inst' : 'plain', sh.uniforms.translationMatrix ? sh.uniforms.translationMatrix.tx : null]); } },
    state: { set() {} },
    geometry: { bind(g) { calls.push(['geom', g.instanced === true]); }, draw(mode, count, start, n) { calls.push(['draw', count, start, n ?? 1]); } },
  };
  A.spine._render(renderer); B.spine._render(renderer); C.spine._render(renderer);
  assert.deepEqual(calls, [], 'collected, not drawn yet');
  renderer.batch.flush();
  assert.deepEqual(calls.filter((c) => c[0] === 'draw'), [['draw', 6, 0, 3]], 'one draw, three instances');
  assert.equal(calls.find((c) => c[0] === 'bind')[1], 'inst');
  // a run broken by another renderer (a sprite batch between): A alone, then B, C as one
  calls.length = 0;
  const other = { start() {}, stop() { calls.push(['other']); }, flush() {} };
  A.spine._render(renderer); renderer.batch.setObjectRenderer(other); B.spine._render(renderer); C.spine._render(renderer); renderer.batch.flush();
  assert.deepEqual(calls.filter((c) => c[0] !== 'geom').map((c) => (c[0] === 'bind' ? c[1] : c[0] === 'draw' ? `draw×${c[3]}` : c[0])), ['plain', 'draw×1', 'other', 'inst', 'draw×2']);
  const plain = calls.find((c) => c[0] === 'bind' && c[1] === 'plain');
  assert.equal(plain[2], 10, 'the lone model with its own matrix');
  // off: every model draws at once, as before
  SKIN_BATCH.enabled = false; calls.length = 0;
  A.spine._render(renderer); B.spine._render(renderer);
  assert.deepEqual(calls.filter((c) => c[0] === 'draw'), [['draw', 6, 0, 1], ['draw', 6, 0, 1]]);
  SKIN_BATCH.enabled = true;
  for (const m of [A, B, C]) m.sk.destroy();
});

// [CUSTOM 2026-12-31] (owner: "liskarm with outfit, whenever there is lightning effect during her idle, her character
// flickers on and off") a model drawn at once (two texture pages / blends: her outfit's lightning) after a collected one:
// the collected one is drawn first, then this one with ITS OWN matrix and texel block — the batcher's flush came after
// this model had set the shared uniforms, and the collected model's draw overwrote them
test('SkinBatch: a model drawn at once after a collected one keeps its own uniforms', () => {
  const P = fakeP(), d = skeletonData();
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false; SKIN_BATCH.enabled = true;
  const one = (x, hidden) => { const f = fakeSpine(P, d); f.spine.transform.worldTransform.tx = x; const sk = attachGpuSkin(P, f.spine, hidden ? { hidden } : {}); f.spine.update(0); return { ...f, sk }; };
  const A = one(10, new Set([1, 2])), D = one(40, null);
  const calls = [];
  const empty = { start() {}, stop() {}, flush() {} };
  const renderer = {
    context: { webGLVersion: 2 },
    batch: { cur: empty, setObjectRenderer(r) { if (this.cur === r) return; this.cur.stop(); this.cur = r; r.start(); }, flush() { this.setObjectRenderer(empty); } },
    shader: { bind(sh) { const u = sh.uniforms; calls.push([u.translationMatrix.tx, u.uBase[0]]); } },
    state: { set() {} },
    geometry: { bind() {}, draw() {} },
  };
  A.spine._render(renderer);
  assert.equal(calls.length, 0, 'A collected');
  D.spine._render(renderer);
  assert.ok(D.sk.entry.segs.length > 1, 'D is drawn at once');
  assert.deepEqual(calls[0], [10, A.sk.block], 'A drawn first, with its own matrix and block');
  assert.ok(calls.length > 1);
  for (const c of calls.slice(1)) assert.deepEqual(c, [40, D.sk.block], 'every draw of D with its own matrix and block');
  A.sk.destroy(); D.sk.destroy();
});

test('the instanced shader is the plain one with the per-model uniforms read per instance', () => {
  const src = readFileSync(new URL('../../public/js/render/gpuSkin.js', import.meta.url), 'utf8');
  assert.match(src, /mat3 translationMatrix = mat3\(i0\.x, i0\.y, 0\.0, i0\.z, i0\.w, 0\.0, i1\.x, i1\.y, 1\.0\);/);
  // ([CUSTOM 2026-12-31] 4 texels an instance: the pose before and how far from it — POSE_RATE)
  assert.match(src, /int ik = \(int\(uInst \+ 0\.5\) \+ gl_InstanceID\) \* 4;/);
  assert.match(src, /vec2 uPrev = i3\.xy;\n  float uMix = i3\.z;/);
});

// [CUSTOM 2026-12-31] (owner: "the upcoming enemies preview has many units that are mostly identical, any way to save
// there" → "Both") models of one share group in the same animation state show the first member's pose: a follower's
// update moves only its clock, its draw uses the leader's texel block; a state that differs → posed itself at the draw.
test('share: the follower draws the leader\'s pose while their states match, and poses itself when they part', () => {
  const P = fakeP(), d = skeletonData();
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false; SKIN_BATCH.enabled = false;
  const mk = () => {
    const f = fakeSpine(P, d);
    const anim = { name: 'Idle' };
    const tr = { animation: anim, trackTime: 0, loop: true, timeScale: 1, alpha: 1, mixingFrom: null, animationStart: 0, animationEnd: 1, trackEnd: Infinity, delay: 0, additive: false, mixBlend: 2 };
    f.spine.state = { tracks: [tr], timeScale: 1, update(dt) { tr.trackTime += dt; f.log.push('state'); }, apply() { f.log.push('apply'); } };
    f.spine.state.tr = tr; f.spine.state.anim = anim;
    f.skel = f.spine.skeleton; f.skel.skin = null;
    return f;
  };
  const A = mk(), B = mk();
  B.spine.state.tr.animation = A.spine.state.anim;   // (the same skeleton data: the same Animation objects)
  const a = attachGpuSkin(P, A.spine, {}), b = attachGpuSkin(P, B.spine, {});
  a.share('pen:x'); b.share('pen:x');
  A.spine.update(0); B.spine.update(0);   // (the first update poses each: a follower needs a pose of its own first)
  B.log.length = 0;
  A.spine.update(0.1); B.spine.update(0.1);
  assert.equal(b.following, a);
  assert.deepEqual(B.log, ['state'], 'the follower: its clock only — no apply, no bones');
  const binds = [];
  const renderer = { context: { webGLVersion: 2 }, batch: { flush() {} }, shader: { bind(sh) { binds.push(sh.uniforms.uBase[0]); } }, state: { set() {} }, geometry: { bind() {}, draw() {} } };
  B.spine._render(renderer);
  assert.equal(binds[0], a.block, 'drawn from the leader\'s block');
  // the states part (another time): posed itself at the draw, from its own block
  B.spine.state.tr.trackTime += 0.05;
  binds.length = 0; B.log.length = 0;
  B.spine._render(renderer);
  assert.ok(B.log.includes('apply') && B.log.includes('bones'), 'posed at once');
  assert.equal(binds[0], b.block);
  assert.equal(b.following, null);
  // a hand-set skin or attachment on one of them only: no sharing
  B.spine.state.tr.trackTime = A.spine.state.tr.trackTime;
  B.spine.update(0); b.op(1, 0, null);
  A.spine.update(0); B.spine.update(0);
  binds.length = 0; B.spine._render(renderer);
  assert.equal(binds[0], b.block);
  SKIN_BATCH.enabled = true;
  a.destroy(); b.destroy();
});

// [CUSTOM 2026-12-31] (owner: "Yes all of these go into the power saving suite") 省电模式's half rate: a worker's pose
// (blendNext, its clock time pT) goes into the other texel block, the last one stays; the draw blends them by the model's
// clock (uPrev, uMix); an attachment the last pose did not show gets the new pose's slot texels in the old block too
test('half rate: the last two poses kept and blended by the clock; a slot shown anew takes its new texels in both', () => {
  const P = fakeP(), d = skeletonData();
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false; SKIN_BATCH.enabled = false;
  const f = fakeSpine(P, d);
  const sk = attachGpuSkin(P, f.spine, {});
  f.spine.update(0);
  assert.equal(sk.mixOn, false, 'a pose made here: not blended');
  const vOf = (slot) => { const m = sk.mesh; for (let v = 0; v < m.vdata.length / VF; v++) if (m.vdata[v * VF + 34] === slot) return v; return -1; };
  const v0 = vOf(0);
  const before = shade(sk, v0);
  const A = sk.block;
  // the worker's next pose: bone 1 moved, slot 0 hidden
  f.boneM[1].tx += 10;
  f.slots[0].attachment = null;
  sk.blendNext = true; sk.pT = 0.1;
  sk._show();
  sk.blendNext = false;
  assert.equal(sk.mixOn, true);
  assert.equal(sk.block2, A, 'the old pose kept');
  assert.notEqual(sk.block, A);
  // the third: slot 0 shown again — its texels in the old block are the new pose's
  f.slots[0].attachment = d.region;
  f.boneM[1].tx += 10;
  sk.blendNext = true; sk.pT = 0.2;
  sk._show();
  sk.blendNext = false;
  const D = sk.store.data, so = (b) => (b + 2 * sk.mesh.nb) * 4;
  assert.deepEqual(Array.from(D.subarray(so(sk.block2), so(sk.block2) + 8)), Array.from(D.subarray(so(sk.block), so(sk.block) + 8)), 'slot 0: the same texels in both');
  const now = shade(sk, v0);
  const blk = sk.block; sk.block = sk.block2; const prev = shade(sk, v0); sk.block = blk;
  assert.ok(Math.abs(now.x - before.x) > 1e-3 || Math.abs(now.y - before.y) > 1e-3, 'the newest pose moved');
  assert.ok(Math.abs(prev.x - now.x) > 1e-3 || Math.abs(prev.y - now.y) > 1e-3, 'the one before is another pose (its bones)');
  // the clock: from the pose before (at 0.1) to the newest (0.2), a pose step behind
  sk.clk = 0.2; assert.equal(sk.mixNow(), 0);
  sk.clk = 0.25; assert.ok(Math.abs(sk.mixNow() - 0.5) < 1e-9);
  sk.clk = 0.4; assert.equal(sk.mixNow(), 1);
  // the draw tells the shader
  sk.clk = 0.25;
  const seen = [];
  const renderer = { context: { webGLVersion: 2 }, batch: { flush() {}, setObjectRenderer() {} }, shader: { bind(sh) { seen.push([sh.uniforms.uPrev[0], sh.uniforms.uMix, sh.uniforms.uBase[0]]); } }, state: { set() {} }, geometry: { bind() {}, draw() {} } };
  f.spine._render(renderer);
  assert.ok(seen.length > 0);
  for (const [p0, mix, b0] of seen) { assert.equal(p0, sk.block2); assert.ok(Math.abs(mix - 0.5) < 1e-9); assert.equal(b0, sk.block); }
  // a pose made here again: unblended, the newest alone
  sk._show();
  assert.equal(sk.mixOn, false);
  assert.equal(sk.mixNow(), 1);
  SKIN_BATCH.enabled = true;
  sk.destroy();
});

// [CUSTOM 2026-12-31] (found measuring the preview in the prep camera) the preview's figures out of focus update every
// other frame, half on one frame and half on the next: each beat follows its own first member — a figure a frame apart
// from the group's first one poses itself (no page posing of every figure of the other beat)
test('share: figures updated on another frame follow the first member of their own beat', () => {
  const P = fakeP(), d = skeletonData();
  GPU_SKIN.enabled = true; GPU_SKIN.unsupported = false; SKIN_BATCH.enabled = false;
  const anim = { name: 'Idle' };
  const mk = () => {
    const f = fakeSpine(P, d);
    const tr = { animation: anim, trackTime: 0, loop: true, timeScale: 1, alpha: 1, mixingFrom: null, animationStart: 0, animationEnd: 1, trackEnd: Infinity, delay: 0, additive: false, mixBlend: 2 };
    f.spine.state = { tracks: [tr], timeScale: 1, update(dt) { tr.trackTime += dt; f.log.push('state'); }, apply() { f.log.push('apply'); } };
    f.skel = f.spine.skeleton; f.skel.skin = null;
    const sk = attachGpuSkin(P, f.spine, {});
    sk.share('pen:beats');
    return { ...f, sk, tr };
  };
  const A = mk(), B = mk(), C = mk(), D = mk();
  const frame = (list, dt) => { POSE_RATE.seq++; for (const m of list) m.spine.update(dt); };
  frame([A, B, C, D], 0);                 // (each posed once: a follower needs a pose of its own first)
  frame([A, C], 0.1);                     // beat 1: A and C
  frame([B, D], 0.05);                    // beat 2: B and D, a half step behind
  frame([A, C], 0.1);
  frame([B, D], 0.1);
  assert.equal(C.sk.following, A.sk, 'C follows A');
  assert.equal(B.sk.following, null, 'B leads its beat');
  assert.equal(D.sk.following, B.sk, 'D follows B, not A');
  assert.equal(C.tr.trackTime, A.tr.trackTime);
  assert.equal(D.tr.trackTime, B.tr.trackTime);
  assert.notEqual(B.tr.trackTime, A.tr.trackTime);
  // a lone figure of a beat: posed itself, its clock moved once
  const t0 = B.tr.trackTime;
  frame([B], 0.1);
  assert.ok(Math.abs(B.tr.trackTime - t0 - 0.1) < 1e-12, 'the clock moved once');
  SKIN_BATCH.enabled = true;
  for (const m of [A, B, C, D]) m.sk.destroy();
});
