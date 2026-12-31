// render/gpuSkin.js — [CUSTOM 2026-11-29] (owner: "moving model rendering to GPU. See if performance/heat improves on
// phone") a unit's Spine model drawn by the GPU from its skeleton: no display object per slot, no vertex worked out or
// uploaded per frame.
//
// pixi-spine keeps a container per slot with a sprite or a mesh in it, and each frame, for every model: computes every mesh
// vertex on the CPU (the bones' matrices × the weights × the animated deform offsets — VertexAttachment
// .computeWorldVertices), walks ~50 display objects (transforms, tints), and PIXI's batcher copies every vertex into a
// buffer it uploads. On the owner's phone that was a third of the frame's script plus ~50 buffer uploads a frame.
//
// Here, per skeleton data (SkinMesh, shared by every model built from it): one static vertex buffer with every drawable
// attachment of every skin — per vertex up to INF bone influences (the bone's index, the weight, the vertex's place in
// that bone's space: exactly what the runtime's computeWorldVertices reads), its texture coordinates as PIXI would have
// drawn them (the atlas frame, trim and rotation applied: a mesh through PIXI's TextureMatrix, a region as a sprite's
// quad), its slot, and where its deform offsets sit. Per model and frame (GpuSkin.update, in place of pixi-spine's
// Spine.update): the animation state is applied and the bones posed as before (AnimationState.apply,
// Skeleton.updateWorldTransform — the runtime's own code), then the pose is written into the model's block of one float
// texture shared by every model (SkinStore): 2 texels per bone (its world matrix), 2 per slot (its colour × the
// attachment's; where its deform data starts), the slots' deform arrays as the runtime left them (Slot.deform — nearly
// every mesh of this roster is deformed by its clips), and the few vertices with more than INF influences worked out on the
// CPU (`direct`). The vertex shader does the rest: Σ weight × bone × (vertex + deform). The texture goes to the GPU in one
// upload per frame, into one of STORE_TEXTURES textures in turn (a frame never rewrites a texture the GPU may still read:
// app.js rotateBatchPools has the story).
//
// The draw order and the attachments in force pick the index buffer: one per distinct (attachments, order) list a
// skeleton has shown, kept per skeleton data (SkinMesh.lists) — a clip that swaps an eye or reorders an arm uploads
// nothing after its first run.
//
// What it does not draw falls back, per frame, to pixi-spine's own slot loop and display objects (the model looks the
// same either way): a skeleton whose clipping masks are on (stencil — SpineActor.clipOn; with the masks off the clipping
// attachment draws nothing, as in spine.js setClipping), an attachment this module has no record of, a deform array of
// an unexpected length, WebGL 1. The switch: GPU_SKIN.enabled — [CUSTOM 2026-11-30] (owner: "Add the 2 togglables for effect and units") set from 设置「画面预设」
// GPU蒙皮 (public/js/graphics.js gpuSkin; render/app.js applyGpuFeatures), live; render/app.js raw.gpuSkin(on) flips it for
// the page (was localStorage `sp:gpuskin`).
//
// [CUSTOM 2026-12-01] (owner: "Deform GPU go" — step 2b of the plan) the deform on the GPU too. A clip deforms a mesh by
// keyframes — per key a whole array of vertex offsets (DeformTimeline.frameVertices) — and the runtime blends two of
// them per frame and slot on the CPU (prev + (next − prev) × percent, for every float), after which the pose above
// copied the result into the store: the biggest per-model cost left. Now every clip's keyframes of a skeleton data are
// uploaded once (SkinMesh keys: one static float texture for all skeletons — the key store —, equal keyframes stored
// once: a tenth of the raw data on this roster), and a deform timeline applied in the plain case — alone on its value
// (alpha 1, not additive) — only notes which two keyframes and how far between them (deformApply → GpuSkin._defer);
// the slot's texels carry those three numbers and the vertex shader blends. Slot.deform keeps its LENGTH exactly as the
// runtime would leave it (0 = bind pose: an attachment change clears it, and the runtime's own rules read it) but not
// its values. Whatever needs the values — a crossfade (the timeline applied with alpha < 1 reads the array), an
// additive track, pixi-spine's own drawing on a fall back, the pose's box (SpineActor.poseRect), the eyelid fallback —
// gets them first: the noted application is replayed by the runtime's own code (_flush), so the array is exactly what
// it would have been. Not blended here (the timeline applies as before): a deform of a path, a clipping polygon or a
// bounding box, of a mesh with vertices of more than INF influences, the 4.x runtimes' timelines. The switch:
// GPU_SKIN.deform (render/app.js raw.gpuDeform(on), a dev hook: off = the keyframes blended on the CPU as before).

//
// [CUSTOM 2026-12-01] (owner: "Can l2d be GPU skinned" — the animated illustrations, render/dynScene.js; 62 of the 85
// have clipping attachments, most draw in several parts with effect layers between) two things a model can ask for:
//   - `clip: true` — the clipping attachments' masks drawn here: the run of attachments a clip covers (from its slot to
//     its end slot in draw order — pixi-spine's own rule, SpineBase.update's draw-order pass: a new clip ends the one
//     before, a clip whose end slot is its own never ends) is drawn inside PIXI's stencil mask of the clip's polygon
//     (posed by the runtime's computeWorldVertices, a few vertices), as pixi-spine drew its clipping container;
//   - `seps` (a Set of slot indexes) — the skeleton in parts (Unity's SkeletonRenderSeparator): a part begins at each of
//     those slots in draw order; `part` (−1: all) picks the part the next draw is for.
// Both draw ranges of the one index buffer (an entry's `off`: where each attachment's indexes start).

import { PERF } from './perfStats.js';   // [CUSTOM 2026-12-01] the frame meter's counters
import { POSE_WORKER } from './poseRemote.js';   // [CUSTOM 2026-12-02] the units' posing worker
import { R_ORDER, OP_ATT, indexData, skinDesc, noteApplied } from './poseShared.js';
import { POSE_RATE, poseTick, askNow } from './animRate.js';   // [CUSTOM 2026-12-31] 省电模式's half rate

export const GPU_SKIN = { enabled: true, unsupported: false, deform: true };
// [CUSTOM 2026-12-31] runs of the same model drawn as one instanced draw (SkinBatch); off: every model its own draws
export const SKIN_BATCH = { enabled: true };
// [CUSTOM 2026-12-31] models of one share group in the same animation state show one pose (GpuSkin.share); off: each its own
export const SKIN_SHARE = { enabled: true };

// [CUSTOM 2026-12-31] (owner: "Yes all of these go into the power saving suite") POSE_RATE (render/animRate.js): under
// 省电模式 a model posed by the worker asks for a pose only on the frames POSE_RATE.now picks (at most every other frame,
// at most 60 a second); it keeps its last two poses (two texel blocks) and the vertex shader blends them by the model's
// clock, a pose step behind (the newest pose is shown fully when the next one arrives).
export { POSE_RATE, poseTick };

export const STORE_W = 256;          // the data texture's width in texels (the shader's `& 255`, `>> 8`)
export const STORE_TEXTURES = 3;     // textures the store uploads to in turn
export const INF = 8;                // bone influences per vertex in the vertex format
const VF = 37;                       // floats per vertex: 8 × (x, y) · 8 weights · 8 bone indices · u, v · slot, deform index, mode
const STRIDE = VF * 4;
const LIST_CAP = 48;                 // index buffers kept per skeleton data
const MESH_IDLE_MS = 20000;          // a skeleton's buffers are freed this long after its last model went
const ATT_REGION = 0, ATT_MESH = 2, ATT_CLIP = 6;
const MODE_ADD = 0, MODE_REPLACE = 1, MODE_DIRECT = 2;
const BLEND_SETUP = 0, BLEND_FIRST = 1, BLEND_ADD = 3;   // (the runtime's MixBlend)
const nowMs = () => (globalThis.performance ? globalThis.performance.now() : Date.now());

const VS = `#version 300 es
precision highp float;
precision highp int;
in vec4 aP0;
in vec4 aP1;
in vec4 aP2;
in vec4 aP3;
in vec4 aW0;
in vec4 aW1;
in vec4 aB0;
in vec4 aB1;
in vec2 aUV;
in vec3 aMeta;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform highp sampler2D uData;
uniform highp sampler2D uKeys;
uniform vec4 uTint;
uniform vec2 uBase;
uniform vec2 uPrev;
uniform float uMix;
uniform float uPm;
out vec2 vUV;
out vec4 vColor;
vec4 px(float i) {
  int k = int(i + 0.5);
  return texelFetch(uData, ivec2(k & 255, k >> 8), 0);
}
vec4 pk(float i) {
  int k = int(i + 0.5);
  return texelFetch(uKeys, ivec2(k & 255, k >> 8), 0);
}
vec2 skinAt(vec2 base, out vec4 sc) {
  float si = base.y + aMeta.x * 2.0;
  sc = px(si);
  vec4 sd = px(si + 1.0);
  vec2 pos = vec2(0.0);
  if (aMeta.z > 1.5) {
    float k = aMeta.y;
    vec4 d = px(sd.y + floor(k * 0.5));
    pos = mod(k, 2.0) < 0.5 ? d.xy : d.zw;
  } else {
    vec2 lp[8] = vec2[8](aP0.xy, aP0.zw, aP1.xy, aP1.zw, aP2.xy, aP2.zw, aP3.xy, aP3.zw);
    float w[8] = float[8](aW0.x, aW0.y, aW0.z, aW0.w, aW1.x, aW1.y, aW1.z, aW1.w);
    float bi[8] = float[8](aB0.x, aB0.y, aB0.z, aB0.w, aB1.x, aB1.y, aB1.z, aB1.w);
    for (int i = 0; i < 8; i++) {
      if (w[i] == 0.0) break;
      vec2 v = lp[i];
      if (sd.x >= 0.0) {
        float k = aMeta.y + float(i);
        float h = floor(k * 0.5);
        bool even = mod(k, 2.0) < 0.5;
        vec2 o;
        if (sd.z >= 0.0) {
          vec4 d0 = pk(sd.x + h);
          vec4 d1 = pk(sd.z + h);
          vec2 o0 = even ? d0.xy : d0.zw;
          vec2 o1 = even ? d1.xy : d1.zw;
          o = o0 + (o1 - o0) * sd.w;
        } else {
          vec4 d = px(sd.x + h);
          o = even ? d.xy : d.zw;
        }
        v = aMeta.z > 0.5 ? o : v + o;
      }
      float b = base.x + bi[i] * 2.0;
      vec3 m0 = px(b).xyz;
      vec3 m1 = px(b + 1.0).xyz;
      vec3 v3 = vec3(v, 1.0);
      pos += vec2(dot(m0, v3), dot(m1, v3)) * w[i];
    }
  }
  return pos;
}
void main() {
  vec4 sc;
  vec2 pos = skinAt(uBase, sc);
  // ([CUSTOM 2026-12-31] the pose before it, blended in: POSE_RATE)
  if (uMix < 0.9999) { vec4 sc0; vec2 p0 = skinAt(uPrev, sc0); pos = mix(p0, pos, uMix); sc = mix(sc0, sc, uMix); }
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(pos, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  vec4 c = sc * uTint;
  if (uPm > 0.5) c.rgb *= c.a;
  vColor = c;
}`;

// [CUSTOM 2026-12-31] (owner: "the upcoming enemies preview has many units that are mostly identical, any way to save there" → "Both")
// the same vertex shader for a run of models drawn as one instanced draw (SkinBatch): what a model's uniforms carried —
// its world matrix, tint and texel bases — is read per instance from the instance texture (4 texels an instance:
// a b c d · tx ty base0 base1 · tint · prev0 prev1 mix 0), the run starting at uInst. Everything else is the shader above, unchanged.
const VS_I = VS
  .replace('uniform mat3 translationMatrix;\n', 'uniform highp sampler2D uInstTex;\nuniform float uInst;\n')
  .replace('uniform vec4 uTint;\nuniform vec2 uBase;\nuniform vec2 uPrev;\nuniform float uMix;\n', '')
  .replace('void main() {\n', `void main() {
  int ik = (int(uInst + 0.5) + gl_InstanceID) * 4;
  vec4 i0 = texelFetch(uInstTex, ivec2(ik & 255, ik >> 8), 0);
  vec4 i1 = texelFetch(uInstTex, ivec2((ik + 1) & 255, (ik + 1) >> 8), 0);
  vec4 uTint = texelFetch(uInstTex, ivec2((ik + 2) & 255, (ik + 2) >> 8), 0);
  vec4 i3 = texelFetch(uInstTex, ivec2((ik + 3) & 255, (ik + 3) >> 8), 0);
  vec2 uBase = i1.zw;
  vec2 uPrev = i3.xy;
  float uMix = i3.z;
  mat3 translationMatrix = mat3(i0.x, i0.y, 0.0, i0.z, i0.w, 0.0, i1.x, i1.y, 1.0);
`);

const FS = `#version 300 es
precision mediump float;
in vec2 vUV;
in vec4 vColor;
uniform sampler2D uSampler;
uniform float uBias;
out vec4 outColor;
void main() {
  outColor = texture(uSampler, vUV, uBias) * vColor;
}`;

// ---- the data texture ---------------------------------------------------------------------------------------------

/**
 * Texel blocks in one growing float array (first fit, neighbours merged on release) and the textures it is uploaded
 * to. `P` may be absent (tests: the allocator alone).
 */
export class SkinStore {
  constructor(P = null, rows = 64, textures = STORE_TEXTURES) {
    this.P = P;
    this.h = rows;
    this.data = new Float32Array(STORE_W * this.h * 4);
    this.top = 0;          // texels in use from 0 (the upload's extent)
    this.free = [];        // released blocks below `top`: { off, len }, by off
    this.version = 1;      // bumped by every write
    this.tex = [];
    this.cur = 0;
    this.uploads = 0;
    if (P) for (let i = 0; i < textures; i++) this.tex.push(this._texture());
  }

  _texture() {
    const P = this.P, store = this;
    class SkinDataResource extends P.Resource {
      constructor() { super(STORE_W, store.h); this.rows = 1; }
      upload(renderer, baseTexture, glTexture) {
        const gl = renderer.gl;
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        const h = store.h;
        if (glTexture.width !== STORE_W || glTexture.height !== h) {
          gl.texImage2D(baseTexture.target, 0, gl.RGBA32F, STORE_W, h, 0, gl.RGBA, gl.FLOAT, null);
          glTexture.width = STORE_W; glTexture.height = h;
        }
        const rows = Math.min(h, Math.max(1, this.rows));
        gl.texSubImage2D(baseTexture.target, 0, 0, 0, STORE_W, rows, gl.RGBA, gl.FLOAT, store.data, 0);
        store.uploads++;
        return true;
      }
    }
    const res = new SkinDataResource();
    const base = new P.BaseTexture(res, {
      width: STORE_W, height: this.h, format: P.FORMATS.RGBA, type: P.TYPES.FLOAT, scaleMode: P.SCALE_MODES.NEAREST,
      mipmap: P.MIPMAP_MODES.OFF, alphaMode: P.ALPHA_MODES.NPM, wrapMode: P.WRAP_MODES.CLAMP,
    });
    return { base, res, version: 0 };
  }

  /** A block of `n` texels → its first texel. */
  alloc(n) {
    n = Math.max(1, n | 0);
    const F = this.free;
    for (let i = 0; i < F.length; i++) {
      const b = F[i];
      if (b.len < n) continue;
      const off = b.off;
      if (b.len === n) F.splice(i, 1); else { b.off += n; b.len -= n; }
      return off;
    }
    const off = this.top;
    this.top += n;
    if (this.top > STORE_W * this.h) this._grow(this.top);
    return off;
  }

  release(off, n) {
    n = Math.max(1, n | 0);
    const F = this.free;
    let i = 0;
    while (i < F.length && F[i].off < off) i++;
    F.splice(i, 0, { off, len: n });
    if (i + 1 < F.length && F[i].off + F[i].len === F[i + 1].off) { F[i].len += F[i + 1].len; F.splice(i + 1, 1); }
    if (i > 0 && F[i - 1].off + F[i - 1].len === F[i].off) { F[i - 1].len += F[i].len; F.splice(i, 1); }
    const last = F[F.length - 1];
    if (last && last.off + last.len === this.top) { this.top = last.off; F.pop(); }
  }

  _grow(need) {
    let h = this.h;
    while (STORE_W * h < need) h *= 2;
    const data = new Float32Array(STORE_W * h * 4);
    data.set(this.data);
    this.data = data;
    this.h = h;
    for (const t of this.tex) { t.version = 0; try { t.res.resize(STORE_W, h); } catch { /* the upload reallocates */ } }
  }

  /** The texture holding the current data (uploaded on its next bind when a write came since). */
  texture() {
    let t = this.tex[this.cur];
    if (t.version !== this.version) {
      this.cur = (this.cur + 1) % this.tex.length;
      t = this.tex[this.cur];
      t.version = this.version;
      t.res.rows = Math.ceil(this.top / STORE_W);
      t.base.dirtyId++;   // (the data only: BaseTexture.update() would set the filters and wraps again each frame)
    }
    return t.base;
  }
}

let store = null;
/** The one store of the page (made with the first model). */
export function skinStore(P) {
  if (!store && P) store = new SkinStore(P);
  return store;
}

let keys = null;
/**
 * [CUSTOM 2026-12-01] The key store: every skeleton data's deform keyframes (SkinMesh._buildKeys), written once per
 * skeleton — uploaded only when a skeleton's keys are added (two textures in turn, as the store's).
 */
export function keyStore(P) {
  if (!keys && P) keys = new SkinStore(P, 16, 2);
  return keys;
}

// ---- a skeleton's static geometry ---------------------------------------------------------------------------------

/** A weighted vertex's influences from the runtime's arrays: `bones` [n, b0 … bn-1, …], `verts` [x, y, w] per influence. */
function meshVertices(att) {
  const out = [];
  const nv = att.worldVerticesLength >> 1;
  if (!att.bones) {
    for (let v = 0; v < nv; v++) out.push({ n: 1, b: -1, vi: v * 2, di: v, bstart: -1 });
    return out;
  }
  const bones = att.bones;
  let bi = 0, fi = 0, di = 0;
  for (let v = 0; v < nv; v++) {
    const n = bones[bi];
    out.push({ n, b: bi + 1, vi: fi, di, bstart: bi });
    bi += n + 1; fi += n * 3; di += n;
  }
  return out;
}

/**
 * Every drawable attachment of `data` as one vertex array (see the header). Pure but for `P.TextureMatrix` / `P.Sprite`
 * (the texture coordinates and a region's quad, as PIXI makes them). → { vdata, nv, recs, texels, slotOff … } or null
 * when the skeleton has nothing to draw.
 */
export function buildSkinData(P, data) {
  const slots = data.slots || [];
  const ns = slots.length, nb = (data.bones || []).length;
  const recs = [];
  const verts = [];        // per vertex: [rec, …]
  let nv = 0;
  const deformMax = new Array(ns).fill(0), directMax = new Array(ns).fill(0);
  const seen = new Set();
  for (const skin of data.skins || []) {
    const list = skin.attachments || [];
    for (let si = 0; si < list.length; si++) {
      const map = list[si];
      if (!map || si >= ns) continue;
      for (const name of Object.keys(map)) {
        const att = map[name];
        if (!att || seen.has(att) || (att.type !== ATT_REGION && att.type !== ATT_MESH)) continue;
        const tex = att.region && att.region.texture;
        if (!tex || !tex.baseTexture) continue;
        seen.add(att);
        const bone = slots[si].boneData ? slots[si].boneData.index : 0;
        const rec = { id: recs.length, att, slot: si, v0: nv, nv: 0, idx: null, tex: tex.baseTexture, blend: slots[si].blendMode | 0, deformLen: 0, direct: null, weighted: false, bone };
        if (att.type === ATT_MESH) {
          if (!att.triangles || !att.regionUVs || !att.vertices) continue;
          const vs = meshVertices(att);
          rec.nv = vs.length;
          rec.weighted = !!att.bones;
          rec.deformLen = att.bones ? (att.vertices.length / 3) * 2 : att.vertices.length;
          let uvs = att.regionUVs;
          try {
            const tm = new P.TextureMatrix(tex);
            tm.update(true);
            if (!tm.isSimple) uvs = tm.multiplyUvs(att.regionUVs, new Float32Array(att.regionUVs.length));
          } catch { uvs = att.regionUVs; }
          let nd = 0;
          for (let v = 0; v < vs.length; v++) {
            const e = vs[v];
            const o = { rec, u: uvs[v * 2], v: uvs[v * 2 + 1], mode: MODE_ADD, di: e.di, inf: [] };
            if (!att.bones) {
              o.mode = MODE_REPLACE;
              o.inf.push([bone, 1, att.vertices[e.vi], att.vertices[e.vi + 1]]);
            } else if (e.n > INF) {
              o.mode = MODE_DIRECT;
              o.di = nd++;
              (rec.direct || (rec.direct = [])).push({ bstart: e.bstart, vi: e.vi, di: e.di });
            } else {
              for (let j = 0; j < e.n; j++) o.inf.push([att.bones[e.b + j], att.vertices[e.vi + j * 3 + 2], att.vertices[e.vi + j * 3], att.vertices[e.vi + j * 3 + 1]]);
            }
            verts.push(o);
          }
          const tri = att.triangles;
          rec.idx = new Uint32Array(tri.length);
          for (let k = 0; k < tri.length; k++) rec.idx[k] = tri[k] + nv;
          deformMax[si] = Math.max(deformMax[si], rec.deformLen);
          directMax[si] = Math.max(directMax[si], nd * 2);
        } else {
          const q = regionQuad(P, att, tex);
          if (!q) continue;
          rec.nv = 4;
          for (let v = 0; v < 4; v++) verts.push({ rec, u: q.uv[v * 2], v: q.uv[v * 2 + 1], mode: MODE_ADD, di: 0, inf: [[bone, 1, q.xy[v * 2], q.xy[v * 2 + 1]]] });
          rec.idx = new Uint32Array([nv, nv + 1, nv + 2, nv, nv + 2, nv + 3]);
        }
        nv += rec.nv;
        recs.push(rec);
      }
    }
  }
  if (!nv) return null;
  const vdata = new Float32Array(nv * VF);
  for (let i = 0; i < nv; i++) {
    const o = verts[i], p = i * VF;
    for (let j = 0; j < o.inf.length && j < INF; j++) {
      const f = o.inf[j];
      vdata[p + j * 2] = f[2]; vdata[p + j * 2 + 1] = f[3];
      vdata[p + 16 + j] = f[1];
      vdata[p + 24 + j] = f[0];
    }
    // (a weight of exactly 0 ends the shader's loop: an influence the art left at 0 adds nothing either way — but the ones
    // after it must still count, so it takes the smallest weight a float holds)
    for (let j = 0; j < o.inf.length; j++) if (vdata[p + 16 + j] === 0) vdata[p + 16 + j] = 1e-30;
    vdata[p + 32] = o.u; vdata[p + 33] = o.v;
    vdata[p + 34] = o.rec.slot; vdata[p + 35] = o.di; vdata[p + 36] = o.mode;
  }
  // the block: [2 × bones][2 × slots][deform, per slot][direct, per slot]
  const slotDeform = new Int32Array(ns), slotDirect = new Int32Array(ns);
  let off = 2 * nb + 2 * ns;
  for (let i = 0; i < ns; i++) { slotDeform[i] = deformMax[i] ? off : -1; off += Math.ceil(deformMax[i] / 4); }
  for (let i = 0; i < ns; i++) { slotDirect[i] = directMax[i] ? off : -1; off += Math.ceil(directMax[i] / 4); }
  return { vdata, nv, recs, nb, ns, texels: off, slotDeform, slotDirect };
}

/** A region attachment's four corners in its bone's space and their texture coordinates, as pixi-spine's sprite has them. */
function regionQuad(P, att, tex) {
  try {
    const region = att.region;
    const s = new P.Sprite(tex);
    s.anchor.set(0.5);
    s.rotation = att.rotation * (Math.PI / 180);
    s.position.set(att.x, att.y);
    if (region.size) s.scale.set(region.size.width / region.originalWidth, -region.size.height / region.originalHeight);
    else s.scale.set((att.scaleX * att.width) / region.originalWidth, (-att.scaleY * att.height) / region.originalHeight);
    s.transform.updateLocalTransform();
    const m = s.transform.localTransform;
    const orig = tex.orig, trim = tex.trim;
    let w0, w1, h0, h1;
    if (trim) { w1 = trim.x - 0.5 * orig.width; w0 = w1 + trim.width; h1 = trim.y - 0.5 * orig.height; h0 = h1 + trim.height; }
    else { w1 = -0.5 * orig.width; w0 = w1 + orig.width; h1 = -0.5 * orig.height; h0 = h1 + orig.height; }
    const xy = new Float32Array([
      m.a * w1 + m.c * h1 + m.tx, m.d * h1 + m.b * w1 + m.ty,
      m.a * w0 + m.c * h1 + m.tx, m.d * h1 + m.b * w0 + m.ty,
      m.a * w0 + m.c * h0 + m.tx, m.d * h0 + m.b * w0 + m.ty,
      m.a * w1 + m.c * h0 + m.tx, m.d * h0 + m.b * w1 + m.ty,
    ]);
    if (!tex._uvs) tex.updateUvs();
    const uv = Float32Array.from(tex._uvs.uvsFloat32);
    try { s.destroy(); } catch { /* gone */ }
    return { xy, uv };
  } catch { return null; }
}

const idleMeshes = new Set();
let meshCount = 0;

/** The GPU side of a skeleton data's geometry: its vertex buffer and its index buffers by attachment list. */
class SkinMesh {
  constructor(P, data, built) {
    this.P = P;
    this.data = data;
    Object.assign(this, built);
    this.vbuf = new P.Buffer(this.vdata, true, false);
    this.lists = new Map();
    this.users = 0;
    this.idleAt = 0;
    this.dead = false;
    this.stamp = 0;
    this.keyBlock = -1;      // [CUSTOM 2026-12-01] its deform keyframes' first texel in the key store (_buildKeys)
    this.keyTexels = 0;
    this.keysBuilt = false;
    for (const r of this.recs) { r.mesh = this; r.att._gs = r; }
    meshCount++;
  }

  /**
   * [CUSTOM 2026-12-01] Where the keyframes of deform timeline `tl` sit in the key store: an Int32Array, per key its
   * first texel from `keyBlock` — or null when the GPU does not blend this timeline (see the header).
   */
  keysOf(tl) {
    if (!this.keysBuilt) this._buildKeys();
    const k = tl._gk;
    return k && k.mesh === this ? k.offs : null;
  }

  /** Every blendable deform timeline's keyframes into the key store, equal keyframes once. */
  _buildKeys() {
    this.keysBuilt = true;
    const bySlot = new Map();
    for (const r of this.recs) { if (!bySlot.has(r.slot)) bySlot.set(r.slot, []); bySlot.get(r.slot).push(r); }
    const seen = new Map();   // hash → [{ f, off }]
    const parts = [];         // [Float32Array, texel offset]
    let texels = 0;
    for (const an of this.data.animations || []) {
      for (const tl of an.timelines || []) {
        const fv = tl.frameVertices;
        if (!Array.isArray(fv) || !fv.length || !Number.isInteger(tl.slotIndex) || !tl.attachment || !tl.frames || typeof tl.getCurvePercent !== 'function') continue;
        tl._gk = { mesh: this, offs: null };
        const vc = fv[0] ? fv[0].length : 0;
        // every drawable attachment of the slot that deforms with this timeline's: a record, of this length, no
        // vertex worked out on the CPU (those read the array)
        let n = 0, ok = vc > 0;
        for (const r of bySlot.get(tl.slotIndex) || []) {
          if (!deformsWith(r.att, tl.attachment)) continue;
          n++;
          if (r.direct || r.deformLen !== vc) ok = false;
        }
        if (!ok || !n) continue;
        const offs = new Int32Array(fv.length);
        for (let f = 0; f < fv.length; f++) {
          const src = fv[f];
          if (!src || src.length !== vc) { ok = false; break; }
          const a = src instanceof Float32Array ? src : Float32Array.from(src);
          const bits = new Int32Array(a.buffer, a.byteOffset, vc);
          let h = vc;
          for (let i = 0; i < vc; i++) h = (Math.imul(h, 31) + bits[i]) | 0;
          let hit = -1;
          const cands = seen.get(h);
          if (cands) {
            for (const c of cands) {
              if (c.bits.length !== vc) continue;
              let same = true;
              for (let i = 0; same && i < vc; i++) same = c.bits[i] === bits[i];
              if (same) { hit = c.off; break; }
            }
          }
          if (hit < 0) {
            hit = texels;
            texels += Math.ceil(vc / 4);
            parts.push([a, hit]);
            if (cands) cands.push({ bits, off: hit }); else seen.set(h, [{ bits, off: hit }]);
          }
          offs[f] = hit;
        }
        if (ok) tl._gk.offs = offs;
      }
    }
    if (!texels) return;
    const ks = keyStore(this.P);
    this.keyBlock = ks.alloc(texels);
    this.keyTexels = texels;
    const d = ks.data, base = this.keyBlock * 4;   // (after alloc: it may have grown the array)
    for (const [a, off] of parts) d.set(a, base + off * 4);
    ks.version++;
  }

  /** The index buffer (and its draws) of the attachment list `recs[0 … n)`. */
  list(recs, n) {
    let h = n | 0;
    for (let i = 0; i < n; i++) h = (Math.imul(h, 31) + recs[i].id + 1) | 0;
    let e = this.lists.get(h);
    if (e) {
      let same = e.recs.length === n;
      for (let i = 0; same && i < n; i++) same = e.recs[i] === recs[i];
      if (same) { e.stamp = ++this.stamp; return e; }
      this._drop(e);
    }
    e = this._build(h, recs, n);
    this.lists.set(h, e);
    if (this.lists.size > LIST_CAP) {
      let old = null;
      for (const x of this.lists.values()) if (x !== e && (!old || x.stamp < old.stamp)) old = x;
      if (old) this._drop(old);
    }
    return e;
  }

  _build(key, recs, n) {
    const P = this.P;
    let total = 0;
    for (let i = 0; i < n; i++) total += recs[i].idx.length;
    // (`off`: each attachment's first index in the buffer, and the end — draws of a range of them: GpuSkin._range)
    const e = { key, recs: recs.slice(0, n), segs: [], geom: null, stamp: ++this.stamp, dead: false, off: new Uint32Array(n + 1) };
    if (!total) return e;
    const idx = this.nv > 65535 ? new Uint32Array(total) : new Uint16Array(total);
    let o = 0, seg = null;
    for (let i = 0; i < n; i++) {
      const r = recs[i];
      if (!seg || seg.tex !== r.tex || seg.blend !== r.blend) { seg = { tex: r.tex, blend: r.blend, start: o, count: 0 }; e.segs.push(seg); }
      idx.set(r.idx, o);
      e.off[i] = o;
      o += r.idx.length;
      seg.count += r.idx.length;
    }
    e.off[n] = o;
    const F = P.TYPES.FLOAT, b = this.vbuf;
    e.geom = new P.Geometry()
      .addAttribute('aP0', b, 4, false, F, STRIDE, 0).addAttribute('aP1', b, 4, false, F, STRIDE, 16)
      .addAttribute('aP2', b, 4, false, F, STRIDE, 32).addAttribute('aP3', b, 4, false, F, STRIDE, 48)
      .addAttribute('aW0', b, 4, false, F, STRIDE, 64).addAttribute('aW1', b, 4, false, F, STRIDE, 80)
      .addAttribute('aB0', b, 4, false, F, STRIDE, 96).addAttribute('aB1', b, 4, false, F, STRIDE, 112)
      .addAttribute('aUV', b, 2, false, F, STRIDE, 128).addAttribute('aMeta', b, 3, false, F, STRIDE, 136)
      .addIndex(new P.Buffer(idx, true, true));
    return e;
  }

  _drop(e) {
    e.dead = true;
    this.lists.delete(e.key);
    const ib = e.geom && e.geom.indexBuffer;
    try { e.geom?.destroy(); } catch { /* gone */ }
    try { ib?.destroy(); } catch { /* gone */ }
    e.geom = null;
  }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    meshCount--;
    idleMeshes.delete(this);
    for (const e of [...this.lists.values()]) this._drop(e);
    for (const r of this.recs) if (r.att._gs === r) r.att._gs = null;
    if (this.data._gsMesh === this) this.data._gsMesh = null;
    if (this.keyBlock >= 0 && keys) { keys.release(this.keyBlock, this.keyTexels); this.keyBlock = -1; }
    try { this.vbuf.destroy(); } catch { /* gone */ }
  }
}

function sweepMeshes(now) {
  for (const m of [...idleMeshes]) if (m.users <= 0 && now - m.idleAt > MESH_IDLE_MS) m.destroy();
}

function meshOf(P, data) {
  let m = data._gsMesh;
  if (m && !m.dead) return m;
  if (data._gsNone) return null;
  const built = buildSkinData(P, data);
  if (!built) { data._gsNone = true; return null; }
  m = new SkinMesh(P, data, built);
  data._gsMesh = m;
  return m;
}

// ---- the deform timelines ------------------------------------------------------------------------------------------

/** Does attachment `att` deform with a timeline made for `src` (3.8: its deformAttachment; 3.7: applyDeform)? */
function deformsWith(att, src) {
  if (!att) return false;
  if (typeof att.applyDeform === 'function') return !!att.applyDeform(src);
  return att.deformAttachment === src;
}

/** The runtime's Animation.binarySearch(values, target) with step 1: the first key after `target`. */
function keyAfter(values, target) {
  let low = 0, high = values.length - 2;
  if (high === 0) return 1;
  let current = high >>> 1;
  for (;;) {
    if (values[current + 1] <= target) low = current + 1; else high = current;
    if (low === high) return low + 1;
    current = (low + high) >>> 1;
  }
}

/**
 * [CUSTOM 2026-12-01] DeformTimeline.apply of the 3.7 / 3.8 runtimes (their prototypes, patched once: patchDeform), for
 * a skeleton with a GpuSkin: in the plain case while that skin poses (alpha 1, not additive) the application is only
 * noted (GpuSkin._defer); every other one runs the runtime's code as before, after what was noted for its slot has been
 * worked out (it may read the array).
 */
function deformApply(skeleton, lastTime, time, events, alpha, blend, direction) {
  const gs = skeleton._gs;
  if (gs && gs.dTl) {
    const si = this.slotIndex;
    if (gs.defer && alpha === 1 && blend !== BLEND_ADD && gs._defer(this, skeleton.slots[si], si, time, blend)) return undefined;
    if (gs.dTl[si]) gs._flush(si);
  }
  return this._gsApply(skeleton, lastTime, time, events, alpha, blend, direction);
}

/** Patch the deform timeline classes `data`'s clips use (a class is recognised by its keyframe arrays). */
export function patchDeform(data) {
  if (data._gsPatched) return;
  data._gsPatched = true;
  for (const an of data.animations || []) {
    for (const tl of an.timelines || []) {
      if (!Array.isArray(tl.frameVertices) || !Number.isInteger(tl.slotIndex)) continue;
      const proto = Object.getPrototypeOf(tl);
      if (!proto || Object.prototype.hasOwnProperty.call(proto, '_gsApply') || typeof proto.apply !== 'function') continue;
      proto._gsApply = proto.apply;
      proto.apply = deformApply;
    }
  }
}

// ---- a model ------------------------------------------------------------------------------------------------------

let shader = null, state = null, linkedOn = -1;
function shared(P) {
  if (!shader) {
    shader = new P.Shader(P.Program.from(VS, FS, 'sp-gpu-skin'), {
      translationMatrix: new P.Matrix(), uSampler: P.Texture.WHITE, uData: P.Texture.WHITE,
      uKeys: P.Texture.WHITE, uTint: new Float32Array([1, 1, 1, 1]), uBase: new Float32Array([0, 0]), uPm: 1, uBias: 0,
      uPrev: new Float32Array([0, 0]), uMix: 1,
    });
    shader.uniformGroup._spFast = true;   // (render/app/pixiNoEval.js: the planned uniform sync)
    state = P.State.for2d();
  }
  return shader;
}

const shareGroups = new Map();   // ([CUSTOM 2026-12-31] share key → members, the first one leading)
/** The two models' animation states give the same pose (GpuSkin.share). */
function sameState(a, b) {
  const sa = a.spine, sb = b.spine;
  if (sa.spineData !== sb.spineData || sa.skeleton.skin !== sb.skeleton.skin || a.ops !== b.ops) return false;
  const A = sa.state, B = sb.state;
  if (A.timeScale !== B.timeScale) return false;
  const ta = A.tracks, tb = B.tracks, n = Math.max(ta.length, tb.length);
  for (let i = 0; i < n; i++) {
    const x = ta[i] || null, y = tb[i] || null;
    if (!x || !y) { if (x !== y) return false; continue; }
    if (x.animation !== y.animation || x.trackTime !== y.trackTime || x.loop !== y.loop || x.timeScale !== y.timeScale
      || x.alpha !== y.alpha || x.mixingFrom || y.mixingFrom || x.animationStart !== y.animationStart
      || x.animationEnd !== y.animationEnd || x.trackEnd !== y.trackEnd || x.delay !== y.delay
      || x.additive !== y.additive || x.mixBlend !== y.mixBlend) return false;
  }
  return true;
}
let shaderI = null, instStore = null, oneM = null;
/** The instanced variant (VS_I) and its instance texture (a SkinStore used as a plain float texture, 8 in turn). */
function sharedI(P) {
  if (!shaderI) {
    shaderI = new P.Shader(P.Program.from(VS_I, FS, 'sp-gpu-skin-i'), {
      uSampler: P.Texture.WHITE, uData: P.Texture.WHITE, uKeys: P.Texture.WHITE, uInstTex: P.Texture.WHITE, uInst: 0, uPm: 1, uBias: 0,
    });
    shaderI.uniformGroup._spFast = true;
    instStore = new SkinStore(P, 4, 8);
  }
  return shaderI;
}

/**
 * [CUSTOM 2026-12-31] (owner: "the upcoming enemies preview has many units that are mostly identical, any way to save there" → "Both")
 * Draws of models collected in render order and issued when PIXI's batcher moves on (its ObjectRenderer contract:
 * stop / flush at the next other renderer, a mask, a filter, the frame's end). A run of consecutive models with the
 * same index buffer and one texture page and blend — the copies of one enemy in the preview pen, a crowd of one kind
 * — goes as one instanced draw: the instances in their order, and a draw's triangles are blended in order, so the
 * pixels are those of the separate draws. A model alone in its run draws as before (the plain shader and uniforms).
 * The pen's 30 Slugs and 10 Bombtails: ~47 draw calls a frame → a handful.
 */
class SkinBatch {
  constructor(renderer) { this.renderer = renderer; this.items = []; this.n = 0; }
  start() {}
  stop() { this.flush(); }
  destroy() { this.items.length = 0; this.n = 0; }
  render() {}
  add(it) { this.items[this.n++] = it; }
  flush() {
    const n = this.n;
    if (!n) return;
    this.n = 0;
    const L = this.items, r = this.renderer;
    let i = 0;
    while (i < n) {
      const a = L[i];
      let j = i + 1;
      while (j < n) {
        const b = L[j];
        if (b.e !== a.e || b.data !== a.data || b.keys !== a.keys || b.bias !== a.bias) break;
        j++;
      }
      if (j - i === 1) drawOne(r, a);
      else drawMany(r, L, i, j);
      i = j;
    }
    for (let k = 0; k < n; k++) L[k] = null;
  }
}
const skinBatches = new WeakMap();
function skinBatch(renderer) {
  let b = skinBatches.get(renderer);
  if (!b) { b = new SkinBatch(renderer); skinBatches.set(renderer, b); }
  return b;
}

/** One model's draw as GpuSkin.draw issued it before (its one segment). */
function drawOne(renderer, it) {
  const P = it.P, sh = shared(P), u = sh.uniforms, e = it.e, s = e.segs[0];
  const m = oneM || (oneM = new P.Matrix());   // (its own matrix: the uniform may still hold a model's worldTransform)
  u.translationMatrix = m;
  m.a = it.m[0]; m.b = it.m[1]; m.c = it.m[2]; m.d = it.m[3]; m.tx = it.m[4]; m.ty = it.m[5];
  u.uData = it.data;
  if (it.keys) u.uKeys = it.keys;
  u.uTint[0] = it.t[0]; u.uTint[1] = it.t[1]; u.uTint[2] = it.t[2]; u.uTint[3] = it.t[3];
  u.uBase[0] = it.b0; u.uBase[1] = it.b1;
  u.uPrev[0] = it.p0; u.uPrev[1] = it.p1; u.uMix = it.f;
  u.uBias = it.bias;
  const pmTable = P.utils.premultiplyBlendMode;
  const pm = s.tex.alphaMode > 0 ? 1 : 0;
  u.uSampler = s.tex;
  u.uPm = pm;
  state.blendMode = pmTable ? pmTable[pm][s.blend] : s.blend;
  renderer.shader.bind(sh);
  renderer.state.set(state);
  renderer.geometry.bind(e.geom, sh);
  renderer.geometry.draw(P.DRAW_MODES.TRIANGLES, s.count, s.start);
  counts.draws = (counts.draws || 0) + 1;
}

/** The run L[i … j) as one instanced draw. */
function drawMany(renderer, L, i, j) {
  const a = L[i], P = a.P, sh = sharedI(P), u = sh.uniforms, e = a.e, s = e.segs[0];
  const st = instStore, cnt = j - i;
  const need = cnt * 4;
  if (need > STORE_W * st.h) st._grow(need);
  const d = st.data;
  for (let k = 0; k < cnt; k++) {
    const it = L[i + k], o = k * 16, m = it.m, t = it.t;
    d[o] = m[0]; d[o + 1] = m[1]; d[o + 2] = m[2]; d[o + 3] = m[3];
    d[o + 4] = m[4]; d[o + 5] = m[5]; d[o + 6] = it.b0; d[o + 7] = it.b1;
    d[o + 8] = t[0]; d[o + 9] = t[1]; d[o + 10] = t[2]; d[o + 11] = t[3];
    d[o + 12] = it.p0; d[o + 13] = it.p1; d[o + 14] = it.f; d[o + 15] = 0;
  }
  st.top = need;
  st.version++;
  u.uInstTex = st.texture();
  u.uInst = 0;
  u.uData = a.data;
  if (a.keys) u.uKeys = a.keys;
  u.uBias = a.bias;
  const pmTable = P.utils.premultiplyBlendMode;
  const pm = s.tex.alphaMode > 0 ? 1 : 0;
  u.uSampler = s.tex;
  u.uPm = pm;
  state.blendMode = pmTable ? pmTable[pm][s.blend] : s.blend;
  e.geom.instanced = true;   // (PIXI then draws it with drawElementsInstanced; one instance is the plain draw)
  renderer.shader.bind(sh);
  renderer.state.set(state);
  renderer.geometry.bind(e.geom, sh);
  renderer.geometry.draw(P.DRAW_MODES.TRIANGLES, s.count, s.start, cnt);
  counts.draws = (counts.draws || 0) + 1;
  counts.instanced = (counts.instanced || 0) + cnt;
}

const NO_STATE = { update() {}, apply() {} };
const NOOP = () => {};
const counts = { models: 0, gpu: 0, cpu: 0 };

export class GpuSkin {
  /**
   * @param {any} P PIXI
   * @param {any} spine a PIXI.spine.Spine (autoUpdate off)
   * @param {{ hidden?: Set<number>|null, clipOn?: () => boolean, rect?: () => number[]|null, clip?: boolean, seps?: Set<number>|null }} o `hidden`: slot indexes
   *   not to draw (SpineActor's eyelid fallback), read at each draw; `clipOn`: the skeleton's clipping masks are in force
   *   (drawn by pixi-spine then); `rect`: the pose's box in skeleton space [x0, y0, x1, y1] (the model's bounds while
   *   the GPU draws it: it has no display object to measure); [CUSTOM 2026-12-01] `clip`: the clipping attachments'
   *   masks are drawn here (stencil); `seps`: slot indexes a part begins at (see the header)
   */
  constructor(P, spine, o = {}) {
    this.P = P;
    this.spine = spine;
    this.hidden = o.hidden || null;
    // [CUSTOM 2026-12-02] (owner: the illustrations "slightly blurrier than the base image") the mipmap level bias of
    // its texture reads: < 0 leans to the sharper level (render/dynScene.js: the illustrations, whose pages are
    // mipmapped — render/dynPma.js); 0 for the battle models
    this.bias = Number.isFinite(o.bias) ? o.bias : 0;
    this.clipOn = o.clipOn || null;
    this.rect = o.rect || null;
    // [CUSTOM 2026-12-02] the posing worker (see "posed in the worker" below): its client (render/poseRemote.js) or null
    this.o = o;
    this.rem = o.remote || null;
    this.remoteOn = 0;          // the worker poses this model (1)
    this.rMoved = false;
    this.here = true;           // the last update's pose was made here (the hand-over's own frame still is)
    this.rOk = false;           // … and may (a 3.8 skeleton with a mesh here, a known file)
    this.rid = 0; this.rData = null;
    this.rSeq = 0;              // snapshots made
    this.rDone = 0;             // the snapshot whose pose the skeleton shows
    this.rOpSeq = 0;            // the first snapshot made after the last change to the skeleton here (op)
    this.rAtt = [];             // attachments set here that the worker's answers do not have yet: { si, att, seq }
    this.rRepose = false;
    this.rChanged = false;
    this.rIds = { n: 0 };       // (track entries are numbered per model)
    this.rSnap = null; this.rSnapN = 0;
    this.rOrd = false;          // the draw order is not the setup's
    this.rDef = []; this._rDef2 = []; this.rDefN = 0; this.rGen = 0; this.rStamp = null;   // (the slots deformed in the last pose taken)
    this.rTa = this.rTt = this.rTl = this.rOf = null;   // (per slot: the deform timeline of the last pose taken, by number and itself)
    // [CUSTOM 2026-12-01] clips: { a, b, slot, att, g } — attachments [a, b) of the pose inside the mask of `att`'s
    // polygon (`g`: its Graphics, kept per place in the list); parts: partAt[k] … partAt[k + 1] of the pose
    this.clip = !!o.clip;
    this.clips = []; this.clipN = 0;
    this.seps = o.seps || null;
    this.partAt = [0, 0]; this.partN = 1;
    this.part = -1;
    this.store = skinStore(P);
    this.mesh = meshOf(P, spine.spineData);
    this.block = -1;
    this.on = false;            // the GPU draws the pose
    this.kids = spine.children;
    this.none = [];
    this.cur = [];              // the attachment records of the last pose, in draw order
    this.curN = 0;
    this.entry = null;          // their index buffer (resolved at the draw: `hidden` is the actor's, set after update)
    this.dirty = true;
    this.broken = false;
    this.shareKey = null;       // ([CUSTOM 2026-12-31] share(): its group; `following`: the member whose pose it shows)
    this.following = null;
    this.updAt = -1;            // ([CUSTOM 2026-12-31] POSE_RATE.seq of its last update: _follow)
    this.askSeq = -9; this.askT = -1;   // ([CUSTOM 2026-12-31] its last request to the worker: animRate.js askNow)
    this.ops = 0;               // (op() calls: a skin or attachment set here — members differ when these do)
    // ([CUSTOM 2026-12-31] POSE_RATE: the model's clock; the block of the pose before (block2) and the clock times of
    // the two poses; whether the draw blends them; the attachment the last pose showed in each slot)
    this.clk = 0;
    this.block2 = -1;
    this.tPrev = 0; this.tCur = 0;
    this.mixOn = false;
    this.blendNext = false; this.pT = 0;
    this.prevRecs = []; this.prevN = -1;
    this.rClk = new Float64Array(8);
    // [CUSTOM 2026-12-01] the deform noted per slot instead of worked out (deformApply): its timeline (null: the array
    // holds the values), the two keyframes' texels from the mesh's key block, how far between, and the clip time (_flush)
    this.defer = false;         // noting is on: only while this skin applies the animation state (update)
    this.dTl = null;
    if (this.mesh && spine.skeleton) {
      const ns = this.mesh.ns;
      this.dTl = new Array(ns).fill(null);
      this.dA = new Int32Array(ns); this.dB = new Int32Array(ns);
      this.dT = new Float32Array(ns); this.dTime = new Float64Array(ns);
      this.dFa = new Int32Array(ns); this.dFb = new Int32Array(ns);   // (the two keyframes' indexes: worldVertices)
      this.sk = spine.skeleton;
      this.sk._gs = this;
      try { patchDeform(spine.spineData); } catch { this.dTl = null; }
    }
    const sp0 = Object.getPrototypeOf(spine);
    this.orig = sp0.update;
    if (this.mesh) {
      this.mesh.users++;
      idleMeshes.delete(this.mesh);
      this.block = this.store.alloc(this.mesh.texels);
    }
    if (this.rem && this.dTl && this.mesh && o.skel && /^3\.8/.test(String(spine.spineData.version || ''))
      && spine.state && typeof spine.state.trackEntry === 'function' && spine.state.trackEntryPool) {
      this.rOk = true;
      this.rStamp = new Int32Array(this.mesh.ns);
      this.rTa = new Int32Array(this.mesh.ns).fill(-1); this.rTt = new Int32Array(this.mesh.ns);
      this.rTl = new Array(this.mesh.ns).fill(null); this.rOf = new Array(this.mesh.ns).fill(null);
      // (the runtime reuses its track entries: one made anew is another entry for the worker)
      const st = spine.state, make = st.trackEntry;
      st.trackEntry = function trackEntryNumbered(...a) { const e = make.apply(this, a); e._rid = undefined; return e; };
      try { this.rem.dataOf(this); } catch { /* the worker cannot have it: posed here */ }
    }
    counts.models++;
    spine.update = (dt) => this.update(dt);
    spine._render = (renderer) => this.draw(renderer);
    spine._calculateBounds = () => this._bounds();
    // (destroyed through its parent, not its actor: its own children go with it)
    spine.destroy = (opts) => { this.destroy(); return sp0.destroy.call(spine, opts); };
    sweepMeshes(nowMs());
  }

  update(dt) {
    // [CUSTOM 2026-12-01] the frame meter's posing share (render/perfStats.js): only while it is on
    if (PERF.on) { const t0 = performance.now(); try { return this._update(dt); } finally { PERF.pose += performance.now() - t0; PERF.poses++; } }
    return this._update(dt);
  }

  _update(dt) {
    const sp = this.spine;
    this.clk += dt > 0 ? dt : 0;
    this.here = true;   // (this update's pose is made here — false: asked of the worker)
    this.updAt = POSE_RATE.seq;
    if (this.shareKey && SKIN_SHARE.enabled) {
      const r = this._follow(dt);
      if (r === true) return undefined;
      if (r === 1) dt = 0;   // (its clock has moved already: no member to follow)
    }
    this.following = null;
    if (this.remoteOn) {
      this.rMoved = false;
      if (this.rem.live() && this._updateRemote(dt)) { this.here = false; return undefined; }
      // posed here again: the switch is off, the worker was given up (inside this very update: its watch), or it cannot
      // pose what plays now — a clip that is not the skeleton data's own: that model stays here. The clock has moved
      // already when the snapshot was tried.
      if (this.remoteOn) { if (this.rMoved) this.rOk = false; this._unadopt(true); }
      if (this.rMoved) dt = 0;
    }
    if (this.broken || !this.mesh || !GPU_SKIN.enabled || GPU_SKIN.unsupported || (this.clipOn && this.clipOn())) {
      this.cpuDeform();   // (pixi-spine draws from the arrays: what was only noted is worked out first)
      this._mode(false);
      const r = this.orig.call(sp, dt);
      if (this.rOk) this._adopt();
      return r;
    }
    const sk = sp.skeleton;
    sp.state.update(dt);
    this.defer = GPU_SKIN.deform && !!this.dTl && sk === this.sk;
    try { sp.state.apply(sk); } finally { this.defer = false; }
    if (!sp.skeleton) return undefined;
    sk.updateWorldTransform();
    this._show();
    if (this.rOk) this._adopt();
    return undefined;
  }

  // ---- one pose for a group ([CUSTOM 2026-12-31] (owner: "the upcoming enemies preview has many units that are mostly identical, any way to save there" → "Both")) ----
  //
  // The upcoming wave's figures (render/app.js setPenList → units.js) are made together and play the same idle from
  // the same moment: every copy of an enemy shows the same pose each frame. A model given a share key follows the
  // group's first member: its update only moves its animation clock on (AnimationState.update — what the actor reads
  // stays true), the worker no longer poses it, and its draw shows the first member's pose (its texel block and index
  // buffer) while their animation states are the same — every track's animation, time, loop, speed, alpha, ends and no
  // crossfade, the same skin, the same number of skins / attachments set by hand (op), no hidden slots or clips. The
  // moment they differ (a model loaded later, a tap's clip) it poses itself at once, as before. Same state, same skeleton
  // data: the same pose — the same pixels.

  /** Join share group `key` (null: leave it). */
  share(key) {
    if (this.shareKey === key) return;
    if (this.shareKey) { const g = shareGroups.get(this.shareKey); if (g) { const i = g.indexOf(this); if (i >= 0) g.splice(i, 1); if (!g.length) shareGroups.delete(this.shareKey); } }
    this.shareKey = key || null;
    this.following = null;
    if (!key) return;
    let g = shareGroups.get(key);
    if (!g) shareGroups.set(key, (g = []));
    g.push(this);
  }

  /**
   * This update: follow a member of the group? Only the clock moves on here, then the member followed is one that has
   * updated this frame already, poses itself (follows none) and has the same animation state now. → true: following;
   * 1: the clock has moved, no member to follow (the caller poses it, the clock not moved again); false: nothing done.
   * ([CUSTOM 2026-12-31] (found measuring the preview in the prep camera: 20 of 40 figures posed on the page) it followed
   * the group's first member only; the preview's figures out of focus are drawn every other frame, half of them on one
   * frame and half on the next — the half a frame apart never matched it, left the worker and were posed on the page
   * every frame. Each beat now follows its own first member.)
   */
  _follow(dt) {
    const g = shareGroups.get(this.shareKey);
    if (!g || g.length < 2 || !this.on || this.broken || this.seps || this.clipN || (this.hidden && this.hidden.size)) return false;
    if (this.clipOn && this.clipOn()) return false;
    this.spine.state.update(dt);
    const seq = this.updAt;
    for (let i = 0; i < g.length; i++) {
      const L = g[i];
      if (L === this || L.following || L.updAt !== seq || !L.on || L.broken || !L.spine || L.mesh !== this.mesh) continue;
      if (L.clipN || (L.hidden && L.hidden.size) || !sameState(this, L)) continue;
      if (this.remoteOn) this._unadopt(true);
      this.following = L;
      return true;
    }
    return 1;
  }

  /** Posed here, now (a follower whose state left its group's at the draw): what _update does after the clock. */
  _poseLocal() {
    const sp = this.spine, sk = sp && sp.skeleton;
    if (!sk) return;
    this.defer = GPU_SKIN.deform && !!this.dTl && sk === this.sk;
    try { sp.state.apply(sk); } finally { this.defer = false; }
    sk.updateWorldTransform();
    this._show();
  }

  /** The skeleton's pose as it is now to the screen: into the store for the GPU, or pixi-spine's own slot loop. */
  _show() {
    const sk = this.spine.skeleton;
    let ok = false;
    if (!(this.broken || !this.mesh || !GPU_SKIN.enabled || GPU_SKIN.unsupported || (this.clipOn && this.clipOn()))) {
      try { ok = this._pose(sk); } catch (e) { this.broken = true; try { console.warn('[gpu skin] off for a model', e); } catch { /* quiet */ } }
    }
    if (ok) this._mode(true);
    else { this.cpuDeform(); this._mode(false); this._slotLoop(); }
  }

  // ---- posed in the worker ([CUSTOM 2026-12-02], owner: "the plan is for battle effects, posing, move to separate cores") ----
  //
  // render/poseWorker.js has the story. A model made with `remote` (render/poseRemote.js's client; `skel`: its file)
  // is posed here until the worker has its skeleton data, then handed over with its skeleton's state (_adopt, after a
  // pose made here: nothing ever shows unposed). From then on an update advances the animation clock here
  // (AnimationState.update — all the battle code reads of it stays true), notes what apply would have (noteApplied) and
  // queues the track entries for the worker; the worker's pose arrives between frames and is written into THIS
  // skeleton (_take): the bones' world matrices, the slots' attachments, colours and deforms, the draw order — so a
  // bone point, the pose's box, the eyelid fallback and pixi-spine's own drawing (masks on, GPU skinning off) read it
  // as before, one frame late — and shown (_show). A change made to the skeleton here (a skin, a slot's attachment:
  // SpineActor's held weapon, a form's skin) is mirrored (op) and an answer older than it is dropped.

  /** Hand the model over, if the worker can take it now. */
  _adopt() {
    const R = this.rem;
    if (this.remoteOn || !R || POSE_WORKER.broken || !POSE_WORKER.enabled || !R.ready) return;
    if (!R.adopt(this)) return;
    this.remoteOn = 1;
    this.rDone = this.rOpSeq = this.rSeq;   // (the skeleton shows a pose made here, of now; the numbers go on)
    this.rAtt.length = 0;
    this.rChanged = true;
    this.rRepose = false;
  }

  /** Posed here again (`tell`: the worker is told). The bones start from their setup values: only the worker had theirs. */
  _unadopt(tell) {
    if (!this.remoteOn) return;
    this.remoteOn = 0;
    if (tell && this.rem) this.rem.remove(this); else { this.rid = 0; this.rData = null; }
    const sp = this.spine, sk = sp && sp.skeleton;
    try {
      if (sk) sk.setBonesToSetupPose();
      if (sp && sp.state) sp.state.animationsChanged = true;   // (apply's timeline modes were never worked out here)
    } catch { /* the model is going */ }
  }

  /** The skeleton's state for its twin in the worker (poseWorker.js addModel). */
  _state() {
    const sk = this.spine.skeleton, data = this.spine.spineData;
    indexData(data);
    this.cpuDeform();
    const nb = sk.bones.length, ns = sk.slots.length;
    const bones = new Float64Array(nb * 7);
    for (let i = 0, o = 0; i < nb; i++, o += 7) {
      const b = sk.bones[i];
      bones[o] = b.x; bones[o + 1] = b.y; bones[o + 2] = b.rotation; bones[o + 3] = b.scaleX; bones[o + 4] = b.scaleY; bones[o + 5] = b.shearX; bones[o + 6] = b.shearY;
    }
    const take = (list, keys) => { const out = []; for (const c of list || []) for (const k of keys) out.push(c[k]); return out; };
    const atts = new Int32Array(ns), colors = new Float32Array(ns * 4), order = new Int32Array(ns), deform = [];
    for (let i = 0; i < ns; i++) {
      const slot = sk.slots[i], a = slot.attachment, c = slot.color;
      if (a && a._pid === undefined) return null;   // (an attachment of no skin: the worker could not name it)
      atts[i] = a ? a._pid : -1;
      colors[i * 4] = c.r; colors[i * 4 + 1] = c.g; colors[i * 4 + 2] = c.b; colors[i * 4 + 3] = c.a;
      order[i] = sk.drawOrder[i].data.index;
      const df = slot.deform;
      if (df && df.length) deform.push([i, Float32Array.from(df)]);
    }
    return {
      skin: skinDesc(data, sk.skin), bones, atts, colors, order, deform,
      ik: take(sk.ikConstraints, ['mix', 'softness', 'bendDirection', 'compress', 'stretch']),
      tc: take(sk.transformConstraints, ['rotateMix', 'translateMix', 'scaleMix', 'shearMix']),
      pc: take(sk.pathConstraints, ['position', 'spacing', 'rotateMix', 'translateMix']),
    };
  }

  /** An update of a handed-over model: the clock here, the pose asked of the worker. → false: not the worker's to pose. */
  _updateRemote(dt) {
    const sp = this.spine, st = sp.state;
    const gpu = !(this.broken || !GPU_SKIN.enabled || GPU_SKIN.unsupported || (this.clipOn && this.clipOn()));
    // a change made to the skeleton here, or to how it is drawn (its masks, the GPU switch): shown at once
    if (this.rRepose || gpu !== this.on) { this.rRepose = false; this._show(); }
    else if (!this.on) this._slotLoop();   // (pixi-spine's drawing: its tint and alpha per update)
    st.update(dt);
    noteApplied(st);
    this.rMoved = true;   // (the clock has moved: _update)
    // ([CUSTOM 2026-12-31] POSE_RATE: a frame that does not ask keeps the pose shown — the draw blends on by the clock;
    // the worker counts the clips' events from its own last pose, so none is lost)
    if (this.on && gpu && !askNow(this)) return !!this.remoteOn;
    const ok = this.rem.snap(this, gpu && GPU_SKIN.deform);
    if (ok) { this.rClk[this.rSeq & 7] = this.clk; this.askSeq = POSE_RATE.seq; this.askT = POSE_RATE.t; }
    return ok && !!this.remoteOn;
  }

  /**
   * A change to the skeleton made on the page (after the change itself): OP_SKIN (the skin now set), OP_SLOTS /
   * OP_BONES / OP_SETUP (the setup pose calls), OP_ATT (slot index, its attachment now). Mirrored in the worker when
   * the model is the worker's; nothing to do otherwise.
   */
  op(kind, a, b) {
    this.ops++;
    if (!this.remoteOn) return;
    this.rem.op(this, kind, a, b);
    // an answer posed before the change: dropped — but for one slot's attachment, which is put on top of it (_take): a
    // change made after every update (the actor hides a held weapon so) must not hold every answer back
    if (kind === OP_ATT) this.rAtt.push({ si: a, att: b || null, seq: this.rSeq + 1 });
    else this.rOpSeq = this.rSeq + 1;
    this.rRepose = true;
  }

  /** The number of the next snapshot (0: posed here) — `shown(n)`: has the pose of that snapshot or of a later one arrived? */
  nextSeq() { return this.remoteOn ? this.rSeq + 1 : 0; }
  shown(n) { return !n || !this.remoteOn || this.rDone >= n; }
  /** Was snapshot `n` made yet? */
  made(n) { return !n || !this.remoteOn || this.rSeq >= n; }

  /** The worker's pose of a snapshot (poseWorker.js poseModel: the record at `o`), written into the skeleton and shown. */
  _take(i32, f32, o) {
    const useq = i32[o + 1];
    if (useq < this.rOpSeq) return;   // (posed before a change made here: the next one has it)
    const sp = this.spine, sk = sp.skeleton, data = sp.spineData;
    const bones = sk.bones, slots = sk.slots, nb = bones.length, ns = slots.length;
    const atts = indexData(data);
    let q = o + 4;
    for (let i = 0; i < nb; i++, q += 6) {
      const m = bones[i].matrix;
      m.a = f32[q]; m.c = f32[q + 1]; m.tx = f32[q + 2]; m.b = f32[q + 3]; m.d = f32[q + 4]; m.ty = f32[q + 5];
    }
    for (let i = 0; i < ns; i++, q += 5) {
      const slot = slots[i], a = i32[q], c = slot.color;
      if (a !== -2) slot.attachment = a < 0 ? null : atts[a] || null;
      c.r = f32[q + 1]; c.g = f32[q + 2]; c.b = f32[q + 3]; c.a = f32[q + 4];
    }
    const order = sk.drawOrder;
    if (i32[o + 3] & R_ORDER) { for (let i = 0; i < ns; i++) order[i] = slots[i32[q + i]]; q += ns; this.rOrd = true; }
    else if (this.rOrd) { for (let i = 0; i < ns; i++) order[i] = slots[i]; this.rOrd = false; }
    // the deforms: every deformed slot is listed; one listed the last time and not now is back in its bind pose
    const dTl = this.dTl, stamp = this.rStamp, gen = ++this.rGen, was = this.rDef, wasN = this.rDefN;
    const nd = i32[q++];
    let k = 0;
    const now = this._rDef2;
    for (let j = 0; j < nd; j++) {
      const si = i32[q], mode = i32[q + 1], len = i32[q + 2];
      const df = slots[si].deform;
      if (mode === 1) {
        // (the timeline by its clip and place — mostly the one this slot had the last time)
        const ta = i32[q + 3], tt = i32[q + 4];
        let tl = this.rTl[si], offs = this.rOf[si];
        if (this.rTa[si] !== ta || this.rTt[si] !== tt || !tl) {
          tl = data.animations[ta].timelines[tt];
          offs = this.mesh.keysOf(tl);
          if (!offs) throw new Error('a deform timeline the GPU does not blend');
          this.rTa[si] = ta; this.rTt[si] = tt; this.rTl[si] = tl; this.rOf[si] = offs;
        }
        if (df.length !== len) { const old = df.length; df.length = len; for (let x = old; x < len; x++) df[x] = 0; }
        const fa = i32[q + 5], fb = i32[q + 6];
        this.dFa[si] = fa; this.dFb[si] = fb; this.dA[si] = offs[fa]; this.dB[si] = offs[fb];
        this.dT[si] = f32[q + 7]; this.dTime[si] = f32[q + 8];
        dTl[si] = tl;
        q += 9;
      } else {
        q += 3;
        df.length = len;
        for (let x = 0; x < len; x++) df[x] = f32[q + x];
        dTl[si] = null;
        q += len;
      }
      stamp[si] = gen;
      now[k++] = si;
    }
    for (let j = 0; j < wasN; j++) { const si = was[j]; if (stamp[si] !== gen) { slots[si].deform.length = 0; dTl[si] = null; } }
    this.rDef = now; this.rDefN = k; this._rDef2 = was;
    // attachments set here after this pose's snapshot: on top of it, as Slot.setAttachment leaves the slot
    if (this.rAtt.length) {
      let keep = 0;
      for (const p of this.rAtt) {
        if (p.seq <= useq) continue;
        const slot = slots[p.si];
        if (slot.attachment !== p.att) { slot.attachment = p.att; slot.deform.length = 0; dTl[p.si] = null; }
        this.rAtt[keep++] = p;
      }
      this.rAtt.length = keep;
    }
    // what AnimationState.update reads of apply: a crossfading entry's total alpha (it ends the crossfade)
    const nt = i32[q++];
    if (nt) {
      const tracks = sp.state.tracks;
      for (let j = 0; j < nt; j++, q += 2) {
        const rid = i32[q];
        for (let t = 0; t < tracks.length; t++) for (let e = tracks[t] && tracks[t].mixingFrom; e; e = e.mixingFrom) if (e._rid === rid) e.totalAlpha = f32[q + 1];
      }
    }
    this.rDone = useq;
    this.pT = this.rClk[useq & 7];
    this.blendNext = POSE_RATE.half;
    try { this._show(); } finally { this.blendNext = false; }
    if (this.o.after) this.o.after();
  }

  /**
   * [CUSTOM 2026-12-01] A deform timeline applied alone on its value (deformApply: alpha 1, not additive) — the
   * runtime's DeformTimeline.apply up to the blend itself: the array's length as it leaves it, the two keyframes and the
   * share noted for the pose. → false: not blended here (the runtime's code runs).
   */
  _defer(tl, slot, si, time, blend) {
    if (!slot) return false;
    if (slot.bone && slot.bone.active === false) return true;                 // (3.8: an inactive bone's slot is left alone)
    const att = typeof slot.getAttachment === 'function' ? slot.getAttachment() : slot.attachment;
    if (!att || att.worldVerticesLength === undefined || !deformsWith(att, tl.attachment)) return true;   // (not this timeline's: left alone)
    // ([CUSTOM 2026-12-02] `true`: the posing worker's twin skeleton — the page told it the GPU blends this timeline,
    // and it notes the two keyframes' numbers only; the page looks their texels up: _take)
    const offs = this.mesh.keysOf(tl);
    if (!offs) return false;
    const real = offs !== true;
    const df = slot.deform !== undefined ? slot.deform : slot.attachmentVertices;
    if (!Array.isArray(df)) return false;
    if (df.length === 0) blend = BLEND_SETUP;
    const frames = tl.frames, nf = frames.length;
    if (time < frames[0]) {
      // before the first key: the bind pose (setup, or first at alpha 1); a later track's 'replace' changes nothing
      if (blend === BLEND_SETUP || blend === BLEND_FIRST) { df.length = 0; this.dTl[si] = null; }
      return true;
    }
    const vc = tl.frameVertices[0].length;
    if (df.length !== vc) { const old = df.length; df.length = vc; for (let i = old; i < vc; i++) df[i] = 0; }
    if (time >= frames[nf - 1]) { if (real) this.dA[si] = this.dB[si] = offs[nf - 1]; this.dFa[si] = this.dFb[si] = nf - 1; this.dT[si] = 0; }
    else {
      const f = keyAfter(frames, time), ft = frames[f];
      if (real) { this.dA[si] = offs[f - 1]; this.dB[si] = offs[f]; }
      this.dFa[si] = f - 1; this.dFb[si] = f;
      this.dT[si] = tl.getCurvePercent(f - 1, 1 - (time - ft) / (frames[f - 1] - ft));
    }
    this.dTl[si] = tl;
    this.dTime[si] = time;
    return true;
  }

  /** The noted deform of slot `si` worked out into its array by the runtime's own code (alpha 1: the blend mode does not matter). */
  _flush(si) {
    const tl = this.dTl[si];
    this.dTl[si] = null;
    const sk = this.sk, slot = sk && sk.slots[si];
    if (!tl || !slot) return;
    const df = slot.deform !== undefined ? slot.deform : slot.attachmentVertices;
    if (!df || df.length === 0) return;   // (cleared since — an attachment change: the bind pose)
    tl._gsApply(sk, 0, this.dTime[si], null, 1, BLEND_SETUP, 0);
  }

  /**
   * [CUSTOM 2026-12-01] (owner: "Why does hitboxes fallback to cpu") the world vertices of mesh `att` in `slot` into
   * `out` — the runtime's VertexAttachment.computeWorldVertices, its deform read straight from the two noted keyframes
   * when this slot's deform was only noted (no array written, nothing replayed: the pose's box, SpineActor.poseRect).
   * → the number of floats written.
   */
  worldVertices(slot, att, out) {
    const n = att.worldVerticesLength | 0;
    const si = slot && slot.data ? slot.data.index : -1;
    const tl = this.dTl && si >= 0 ? this.dTl[si] : null;
    const df = slot.deform !== undefined ? slot.deform : slot.attachmentVertices;
    if (!tl || !df || df.length === 0) { att.computeWorldVertices(slot, 0, n, out, 0, 2); return n; }
    const fa = tl.frameVertices[this.dFa[si]], fb = tl.frameVertices[this.dFb[si]], t = this.dT[si];
    const same = fa === fb;
    const off = (k) => (same ? fa[k] : fa[k] + (fb[k] - fa[k]) * t);
    const bones = att.bones, vs = att.vertices;
    if (!bones) {
      const m = slot.bone.matrix;
      for (let k = 0; k < n; k += 2) {
        const x = off(k), y = off(k + 1);
        out[k] = x * m.a + y * m.c + m.tx; out[k + 1] = x * m.b + y * m.d + m.ty;
      }
      return n;
    }
    const sb = (slot.bone.skeleton || this.sk).bones;
    for (let w = 0, v = 0, b = 0, f = 0; w < n; w += 2) {
      let x = 0, y = 0, cnt = bones[v++];
      for (cnt += v; v < cnt; v++, b += 3, f += 2) {
        const m = sb[bones[v]].matrix, vx = vs[b] + off(f), vy = vs[b + 1] + off(f + 1), wt = vs[b + 2];
        x += (vx * m.a + vy * m.c + m.tx) * wt; y += (vx * m.b + vy * m.d + m.ty) * wt;
      }
      out[w] = x; out[w + 1] = y;
    }
    return n;
  }

  /**
   * [CUSTOM 2026-12-01] The deform arrays as the runtime would have them — of slot `si`, or of every slot: for whatever
   * reads Slot.deform on the CPU (pixi-spine's drawing, the pose's box, the eyelid fallback).
   */
  cpuDeform(si) {
    const d = this.dTl;
    if (!d) return;
    if (si !== undefined) { if (d[si]) this._flush(si); return; }
    for (let i = 0; i < d.length; i++) if (d[i]) this._flush(i);
  }

  /** pixi-spine's own slot loop on the pose already applied (its update with the animation state and the bones left alone). */
  _slotLoop() {
    const sp = this.spine, st = sp.state, sk = sp.skeleton;
    const own = Object.prototype.hasOwnProperty.call(sk, 'updateWorldTransform'), prev = sk.updateWorldTransform;
    sp.state = NO_STATE;
    sk.updateWorldTransform = NOOP;
    try { this.orig.call(sp, 0); } finally { sp.state = st; if (own) sk.updateWorldTransform = prev; else delete sk.updateWorldTransform; }
  }

  _mode(on) {
    if (on === this.on) return;
    this.on = on;
    const sp = this.spine;
    if (on) { this.kids = sp.children; sp.children = this.none; counts.gpu++; }
    else { sp.children = this.kids; counts.gpu--; }
  }

  /** Write the pose into the store and note its attachment list. → false when this pose is pixi-spine's to draw. */
  _pose(sk) {
    const mesh = this.mesh, st = this.store;
    const order = sk.drawOrder, cur = this.cur;
    let n = 0;
    // [CUSTOM 2026-12-01] the parts and the clips of this pose (see the header)
    const seps = this.seps, partAt = this.partAt, clipOn = this.clip, clips = this.clips;
    let pn = 1, cn = 0, ca = null, cs = null, c0 = 0, selfEnd = false;
    partAt[0] = 0;
    for (let i = 0; i < order.length; i++) {
      const slot = order[i], att = slot.attachment;
      if (seps && i > 0 && seps.has(slot.data.index)) partAt[pn++] = n;
      if (att) {
        const t = att.type;
        if (t === ATT_CLIP) {
          // (with its masks off a clipping attachment draws nothing)
          if (clipOn) {
            if (ca) cn = this._clipRange(cn, c0, n, cs, ca);
            ca = att; cs = slot; c0 = n; selfEnd = att.endSlot === slot.data;
            continue;
          }
        } else if (t === ATT_REGION || t === ATT_MESH) {
          const rec = att._gs;
          if (!rec) { if (att.region && att.region.texture) return false; }   // (no texture: pixi-spine draws nothing either)
          else {
            if (rec.mesh !== mesh || rec.slot !== slot.data.index) return false;
            cur[n++] = rec;
          }
        }
      }
      if (ca && !selfEnd && ca.endSlot === slot.data) { cn = this._clipRange(cn, c0, n, cs, ca); ca = null; }
    }
    if (ca) cn = this._clipRange(cn, c0, n, cs, ca);
    this.clipN = cn;
    this.partN = pn; partAt[pn] = n;
    this.curN = n;
    // ([CUSTOM 2026-12-31] POSE_RATE: a worker's pose goes into the other block — the last one stays, blended from; an
    // attachment the last pose did not show in its slot is given the new pose's slot texels in the old block too (below:
    // its colour and deform the new ones, its bones blended); clipped runs (the masks' polygons are the new pose's) and
    // poses made here replace the pose shown, unblended)
    const blend = this.blendNext && this.on && this.prevN >= 0 && !cn;
    if (blend && this.block2 < 0) this.block2 = st.alloc(mesh.texels);
    const base = blend ? this.block2 : this.block;
    const d = st.data;
    const bones = sk.bones;
    const dTl = this.dTl, kb = mesh.keyBlock;
    let o = base * 4;
    for (let i = 0; i < mesh.nb; i++, o += 8) {
      const m = bones[i].matrix;
      d[o] = m.a; d[o + 1] = m.c; d[o + 2] = m.tx;
      d[o + 4] = m.b; d[o + 5] = m.d; d[o + 6] = m.ty;
    }
    const sbase = (base + 2 * mesh.nb) * 4;
    for (let i = 0; i < n; i++) {
      const rec = cur[i], slot = sk.slots[rec.slot];
      const c = slot.color, ac = rec.att.color;
      o = sbase + rec.slot * 8;
      d[o] = c.r * ac.r; d[o + 1] = c.g * ac.g; d[o + 2] = c.b * ac.b; d[o + 3] = c.a * ac.a;
      let db = -1, db2 = -1, dt = 0;
      if (rec.deformLen) {
        const df = slot.deform !== undefined ? slot.deform : slot.attachmentVertices;
        const len = df ? df.length : 0;
        if (len) {
          if (len !== rec.deformLen) return false;
          if (dTl && dTl[rec.slot] && kb >= 0) {
            // [CUSTOM 2026-12-01] noted, not worked out: the two keyframes in the key store and the share between them
            db = kb + this.dA[rec.slot]; db2 = kb + this.dB[rec.slot]; dt = this.dT[rec.slot];
          } else {
            db = base + mesh.slotDeform[rec.slot];
            // (a plain loop: TypedArray.set from the runtime's JS array took 10× as long)
            for (let k = 0, q = db * 4; k < len; k++) d[q + k] = df[k];
          }
        }
        if (rec.direct) this._direct(rec, slot, bones, len ? df : null, d, (base + mesh.slotDirect[rec.slot]) * 4);
      }
      d[o + 4] = db;
      d[o + 5] = rec.direct ? base + mesh.slotDirect[rec.slot] : 0;
      d[o + 6] = db2;
      d[o + 7] = dt;
    }
    if (blend) {
      const old = (this.block + 2 * mesh.nb) * 4, by = this.prevRecs;
      for (let i = 0; i < n; i++) {
        const rec = cur[i];
        if (by[rec.slot] === rec) continue;
        const q = rec.slot * 8;
        for (let k = 0; k < 8; k++) d[old + q + k] = d[sbase + q + k];
      }
      this.block2 = this.block; this.block = base;
      this.tPrev = this.tCur; this.tCur = this.pT;
      this.mixOn = this.tCur > this.tPrev;
    } else {
      this.mixOn = false;
      this.tPrev = this.tCur = this.blendNext ? this.pT : this.clk;
    }
    // (the attachment shown in each slot: by slot index — a draw-order change keeps every slot's own texels)
    const pr = this.prevRecs;
    pr.length = mesh.ns;
    pr.fill(null);
    for (let i = 0; i < n; i++) pr[cur[i].slot] = cur[i];
    this.prevN = n;
    st.version++;
    this.dirty = true;
    return true;
  }

  /** [CUSTOM 2026-12-31] How far the draw is from the pose before to the newest (POSE_RATE): 1 = the newest alone. */
  mixNow() {
    if (!this.mixOn || this.block2 < 0) return 1;
    const f = (this.clk - this.tCur) / (this.tCur - this.tPrev);
    return f >= 1 ? 1 : f > 0 ? f : 0;
  }

  /** The vertices with more than INF influences, as the runtime works them out (VertexAttachment.computeWorldVertices). */
  _direct(rec, slot, bones, df, d, o) {
    const att = rec.att, bn = att.bones, vs = att.vertices;
    for (let k = 0; k < rec.direct.length; k++) {
      const e = rec.direct[k];
      const n = bn[e.bstart];
      let x = 0, y = 0;
      for (let j = 0; j < n; j++) {
        const m = bones[bn[e.bstart + 1 + j]].matrix;
        let vx = vs[e.vi + j * 3], vy = vs[e.vi + j * 3 + 1];
        const w = vs[e.vi + j * 3 + 2];
        if (df) { vx += df[(e.di + j) * 2]; vy += df[(e.di + j) * 2 + 1]; }
        x += (vx * m.a + vy * m.c + m.tx) * w;
        y += (vx * m.b + vy * m.d + m.ty) * w;
      }
      d[o + k * 2] = x; d[o + k * 2 + 1] = y;
    }
  }

  /**
   * [CUSTOM 2026-12-01] Note the clip of attachments [a, b) by `att` in `slot` (none: nothing to mask) and pose its
   * polygon, as pixi-spine's updateGraphics does (the runtime's computeWorldVertices into the Graphics' own points).
   */
  _clipRange(cn, a, b, slot, att) {
    if (b <= a) return cn;
    let c = this.clips[cn];
    if (!c) {
      const P = this.P;
      const g = new P.Graphics();
      g.beginFill(0xffffff, 1); g.drawPolygon(new P.Polygon([])); g.endFill();
      g.renderable = false;
      c = this.clips[cn] = { a: 0, b: 0, slot: null, att: null, g };
    }
    c.a = a; c.b = b; c.slot = slot; c.att = att;
    const geom = c.g.geometry, pts = geom.graphicsData[0].shape.points, len = att.worldVerticesLength;
    pts.length = len;
    att.computeWorldVertices(slot, 0, len, pts, 0, 2);
    geom.invalidate();
    return cn + 1;
  }

  /** Draw attachments [a, b) of the entry's index buffer (its draws, cut to the range). */
  _range(renderer, e, sh, a, b) {
    const P = this.P, u = sh.uniforms, pmTable = P.utils.premultiplyBlendMode;
    const i0 = e.off[a], i1 = e.off[b];
    let k = 0;
    for (let i = 0; i < e.segs.length; i++) {
      const s = e.segs[i];
      const s0 = s.start > i0 ? s.start : i0, s1 = s.start + s.count < i1 ? s.start + s.count : i1;
      if (s1 <= s0) continue;
      const pm = s.tex.alphaMode > 0 ? 1 : 0;
      u.uSampler = s.tex;
      u.uPm = pm;
      state.blendMode = pmTable ? pmTable[pm][s.blend] : s.blend;
      renderer.shader.bind(sh);
      renderer.state.set(state);
      renderer.geometry.bind(e.geom, sh);
      renderer.geometry.draw(P.DRAW_MODES.TRIANGLES, s1 - s0, s0);
      k++;
    }
    counts.draws = (counts.draws || 0) + k;
  }

  _resolve() {
    const hidden = this.hidden;
    let recs = this.cur, n = this.curN;
    if (hidden && hidden.size) {
      const out = this._vis || (this._vis = []);
      let k = 0;
      for (let i = 0; i < n; i++) if (!hidden.has(recs[i].slot)) out[k++] = recs[i];
      recs = out; n = k;
    }
    this.entry = this.mesh.list(recs, n);
    this.dirty = false;
  }

  draw(renderer) {
    if (!this.on) return;
    // ([CUSTOM 2026-12-31] a follower shows its group's first member's pose while their states are the same; else posed now)
    let src = this;
    if (this.following) {
      const L = this.following;
      if (L.spine && L.on && !L.broken && L.mesh === this.mesh && sameState(this, L) && !(L.hidden && L.hidden.size) && !L.clipN) src = L;
      else { this.following = null; try { this._poseLocal(); } catch (e) { this.broken = true; } if (!this.on) return; }
    }
    const P = this.P, sp = this.spine;
    // WebGL 1 has no float texel fetch: pixi-spine draws this model from now on (and this very frame)
    if (renderer.context && renderer.context.webGLVersion !== 2) { this._giveUp(); return; }
    if (src.dirty || !src.entry || src.entry.dead) src._resolve();
    const e = src.entry;
    if (!e.geom || !e.segs.length) return;
    const sh = shared(P), u = sh.uniforms, mesh = this.mesh;
    const pmTable = P.utils.premultiplyBlendMode;
    // a driver that will not link the shader (checked once per GL context): pixi-spine's drawing instead of nothing
    if (linkedOn !== renderer.CONTEXT_UID && renderer.gl && sh.program && sh.program.glPrograms) {
      let ok = false;
      try {
        u.uSampler = e.segs[0].tex;
        renderer.batch.flush();
        renderer.shader.bind(sh);
        const glp = sh.program.glPrograms[renderer.CONTEXT_UID];
        ok = !!glp && !!renderer.gl.getProgramParameter(glp.program, renderer.gl.LINK_STATUS);
      } catch { ok = false; }
      if (!ok) { try { console.warn('[gpu skin] shader not linked: models drawn by pixi-spine'); } catch { /* quiet */ } this._giveUp(); return; }
      linkedOn = renderer.CONTEXT_UID;
    }
    // [CUSTOM 2026-12-01] the part asked for, its clipped runs inside their masks (the ranges are of the whole pose:
    // not with slots hidden from it — a model has one or the other)
    const ranged = (this.clipN > 0 || (this.seps && this.part >= 0)) && !(this.hidden && this.hidden.size) && e.off;
    // [CUSTOM 2026-12-31] (owner: "liskarm with outfit, whenever there is lightning effect during her idle, her character
    // flickers on and off") the batcher is flushed BEFORE the shared uniforms are set: a model drawn at once (two texture
    // pages or blends — her outfit's lightning, a part, a clip) flushed it after, and the models collected before it
    // (SkinBatch, drawOne) were drawn through the same uniforms — this model then drew with the last of their matrices,
    // texel blocks and tints. One page and blend, no parts or clips: collected (SkinBatch, the batcher stays).
    const batched = !ranged && e.segs.length === 1 && SKIN_BATCH.enabled;
    if (!batched) renderer.batch.flush();
    u.translationMatrix = sp.transform.worldTransform;
    u.uData = this.store.texture();
    if (mesh.keyBlock >= 0 && keys) u.uKeys = keys.texture();
    const t = sp.tintRgb;
    u.uTint[0] = t ? t[0] : 1; u.uTint[1] = t ? t[1] : 1; u.uTint[2] = t ? t[2] : 1; u.uTint[3] = sp.worldAlpha;
    u.uBase[0] = src.block; u.uBase[1] = src.block + 2 * mesh.nb;
    // ([CUSTOM 2026-12-31] POSE_RATE: the pose before, and how far from it — by the clock of the model posed)
    const f = src.mixNow();
    if (f < 1) { u.uPrev[0] = src.block2; u.uPrev[1] = src.block2 + 2 * mesh.nb; } else { u.uPrev[0] = u.uBase[0]; u.uPrev[1] = u.uBase[1]; }
    u.uMix = f;
    u.uBias = this.bias;
    // ([CUSTOM 2026-12-31] one texture page and blend, no parts or clips: collected — SkinBatch draws a run of the
    // same index buffer as one instanced draw)
    if (batched) {
      const B = skinBatch(renderer), wt = sp.transform.worldTransform;
      renderer.batch.setObjectRenderer(B);
      B.add({
        P, e, data: u.uData, keys: mesh.keyBlock >= 0 && keys ? u.uKeys : null, bias: this.bias,
        m: [wt.a, wt.b, wt.c, wt.d, wt.tx, wt.ty], t: [u.uTint[0], u.uTint[1], u.uTint[2], u.uTint[3]],
        b0: u.uBase[0], b1: u.uBase[1], p0: u.uPrev[0], p1: u.uPrev[1], f,
      });
      return;
    }
    if (!ranged) {
      for (let i = 0; i < e.segs.length; i++) {
        const s = e.segs[i];
        const pm = s.tex.alphaMode > 0 ? 1 : 0;
        u.uSampler = s.tex;
        u.uPm = pm;
        state.blendMode = pmTable ? pmTable[pm][s.blend] : s.blend;
        renderer.shader.bind(sh);
        renderer.state.set(state);
        renderer.geometry.bind(e.geom, sh);
        renderer.geometry.draw(P.DRAW_MODES.TRIANGLES, s.count, s.start);
      }
      counts.draws = (counts.draws || 0) + e.segs.length;
      return;
    }
    let a = 0, b = e.recs.length;
    if (this.seps && this.part >= 0) {
      if (this.part >= this.partN) return;
      a = this.partAt[this.part]; b = this.partAt[this.part + 1];
    }
    let at = a;
    for (let k = 0; k < this.clipN; k++) {
      const c = this.clips[k];
      const c0 = c.a > a ? c.a : a, c1 = c.b < b ? c.b : b;
      if (c1 <= c0) continue;
      if (c0 > at) this._range(renderer, e, sh, at, c0);
      const g = c.g;
      g.transform.worldTransform.copyFrom(sp.transform.worldTransform);
      g.transform._worldID++;
      renderer.mask.push(sp, g);
      this._range(renderer, e, sh, c0, c1);
      renderer.batch.flush();
      renderer.mask.pop(sp);
      at = c1;
    }
    if (b > at) this._range(renderer, e, sh, at, b);
  }

  /** This GL context cannot draw it: off for every model, and this one drawn by pixi-spine in the frame under way. */
  _giveUp() {
    GPU_SKIN.unsupported = true;
    this.cpuDeform();
    this._mode(false);
    this._slotLoop();
    this.P.Container.prototype.updateTransform.call(this.spine);
  }

  /** Container._calculateBounds: the pose's box while the GPU draws it (no child to measure). */
  _bounds() {
    if (!this.on || !this.rect) return;
    let r = null;
    try { r = this.rect(); } catch { r = null; }
    if (r) this.spine._bounds.addFrame(this.spine.transform, r[0], r[1], r[2], r[3]);
  }

  destroy() {
    const sp = this.spine;
    if (!sp) return;
    this.share(null);
    if (this.remoteOn) { this.remoteOn = 0; try { this.rem.remove(this); } catch { /* the worker is gone */ } }
    this.rOk = false;
    try { this.cpuDeform(); } catch { /* the model is going */ }
    if (this.sk && this.sk._gs === this) delete this.sk._gs;
    this.dTl = null; this.sk = null;
    this._mode(false);
    counts.models--;
    delete sp.update; delete sp._render; delete sp._calculateBounds; delete sp.destroy;
    for (const c of this.clips) { try { c.g.destroy(); } catch { /* gone */ } }
    this.clips = []; this.clipN = 0;
    if (this.mesh) {
      if (this.block >= 0) this.store.release(this.block, this.mesh.texels);
      if (this.block2 >= 0) this.store.release(this.block2, this.mesh.texels);
      this.block = -1; this.block2 = -1;
      if (--this.mesh.users <= 0) { this.mesh.users = 0; this.mesh.idleAt = nowMs(); idleMeshes.add(this.mesh); }
    }
    this.spine = null; this.entry = null; this.mesh = null;
  }
}

/** A GpuSkin for `spine`, or null when it cannot have one here (no PIXI pieces: a test double). Never throws. */
export function attachGpuSkin(P, spine, o) {
  try {
    if (!P || !spine || !spine.spineData || !spine.skeleton || !P.Geometry || !P.Resource || !P.TextureMatrix || !P.State) return null;
    if (typeof Object.getPrototypeOf(spine).update !== 'function') return null;
    return new GpuSkin(P, spine, o);
  } catch (e) {
    try { console.warn('[gpu skin] not attached', e); } catch { /* quiet */ }
    return null;
  }
}

/** Counters for stats(): models with a skin, how many the GPU draws now, the store's size and uploads. */
export function gpuSkinStats() {
  const s = store;
  return {
    on: GPU_SKIN.enabled && !GPU_SKIN.unsupported, models: counts.models, gpu: counts.gpu, meshes: meshCount,
    texels: s ? s.top : 0, rows: s ? s.h : 0, uploads: s ? s.uploads : 0, draws: counts.draws || 0,
    deform: GPU_SKIN.deform, keyTexels: keys ? keys.top : 0, keyUploads: keys ? keys.uploads : 0,
  };
}
