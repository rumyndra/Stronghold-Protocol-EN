// render/ofx/stream.js — [CUSTOM 2026-12-01] (owner: "you can start on 3a and gpu particle simulation"; the in-game frame
// meter of a 22-unit fight: effects 4.3 ms, 644 draw calls 3.0 ms of a 13 ms frame — one core doing all of it) the
// official effects' own renderer (WebGL 2), in place of one Pixi mesh a renderer node.
//
// What was measured first (a bench fight of 24 operators against ~300 unkillable enemies, 775 effects, ~2,500 effect
// draws a frame): the draws cannot be MERGED — a frame uses 300–460 different materials, the draws must keep their
// order (alpha-blended parts overlap), and the best possible merge of real frames removed 5 % of them. What each draw
// COST could go: every renderer node had its own vertex and index buffer, uploaded every frame (two uploads a node), its
// own vertex array, ~35 uniforms compared one by one and nine texture binds asked for, a Pixi mesh walked and transformed.
//
// Here, a player's effects share
//   one vertex stream     five arrays (position, uv, colour, custom 1, custom 2) and one index array that every node
//                         writes its trails / lines / CPU meshes into, uploaded once a frame;
//   one record texture    RGBA32F: a particle is 4 texels (its place and turn, size, colour, sheet cell; + 2 with
//                         custom data, + 1 with its velocity when stretched), a mesh instance 7 (the 28 floats of the
//                         instanced path), uploaded once a frame. The vertex shader reads a record by gl_VertexID / gl_InstanceID and does what
//                         player.js _drawParticles did in JavaScript for every corner of every particle: the turn, the
//                         pivot, the size limit, the stretch along the velocity, the projection (VS_PART) —
//                         the particles' geometry is the GPU's work now; their motion (limit velocity, noise … depend
//                         on the frame before: 73 % of the live particles of that fight) stays in core.js;
//   one draw list a node  an effect instance is ONE display object (OfxStream.node) drawing its renderer nodes in their
//                         sorting order with plain GL: per draw the material's 19 vec4 in one uniform4fv (skipped when
//                         the draw before used the same block), the textures that differ, three floats of its own
//                         (time, alpha, ground clip), drawElements / drawArrays on a range of the shared buffers.
// The fragment shader is player.js's own, its uniforms renamed onto that block by the preprocessor (fsFrom): the same
// instructions, the same picture. Additive, alpha and multiply share ONE blend state (premultiplied over): an additive
// fragment leaves with alpha 0, which is the additive blend to the bit — colour src + dst, alpha dst.
//
// Without WebGL 2, with 设置「画面预设」 特效快速绘制 off (OFX_FAST), or for a player that did not ask for it (the animated
// illustrations re-parent the meshes), player.js keeps its Batch — one Pixi mesh a node, as before.

import { MIN_DEPTH as CAM_MIN_DEPTH } from '../projection.js';

/** 设置「画面预设」 特效快速绘制 (public/js/graphics.js fxFast; render/app.js applyGpuFeatures): effects started after a change. */
export const OFX_FAST = { enabled: true };

/**
 * [CUSTOM 2026-12-31] The vertex spans [first, end) the index ranges `R` (flat [i0, count, …]) of `idx` reach, merged
 * where they touch or overlap (OfxStream._upload: a ground-clip batch's custom 2). Indices at or past `nv` are ignored.
 */
export function vertexSpans(idx, R, nv) {
  const sp = [];
  for (let r = 0; r + 1 < R.length; r += 2) {
    let lo = Infinity, hi = -1;
    for (let i = R[r], e = R[r] + R[r + 1]; i < e; i++) { const v = idx[i]; if (v < nv) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    if (hi >= lo) sp.push([lo, hi + 1]);
  }
  sp.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const s of sp) {
    const l = out[out.length - 1];
    if (l && s[0] <= l[1]) { if (s[1] > l[1]) l[1] = s[1]; } else out.push([s[0], s[1]]);
  }
  return out;
}

/** Texels a row of the record texture; texels of a mesh instance's record. */
export const REC_W = 1024, MESH_TEXELS = 7;
/** vec4s of a material's uniform block (packBlock), floats of a particle system's own parameters (uP). */
export const MAT_VEC4 = 23, PART_PARAMS = 24;   // ([CUSTOM 2026-12-04] 19 + the four UV turns)
/** Texture units: the material's seven, the board's heights, the records. */
const UNIT_GROUND = 7, UNIT_REC = 8;
const TEX_UNIFORMS = ['uMain', 'uDist', 'uDissTex', 'uDiss2Tex', 'uRam', 'uMask', 'uWeight'];
const REC_TEXTURES = 3;

// ---------------------------------------------------------------- shaders
/**
 * player.js's fragment shader as GLSL ES 3.00 with its float uniforms read from one block: the declarations are
 * replaced, every statement of main() is kept — `uMainST` is `uM[0]` to the compiler, the arithmetic the same.
 */
export function fsFrom(fs) {
  const body = String(fs).replace(/^\s*precision\s+\w+\s+float\s*;/m, '').replace(/\buniform\s+\w+\s+\w+\s*;/g, '');
  return `#version 300 es
precision mediump float;
#define varying in
#define texture2D texture
#define gl_FragColor oC
out vec4 oC;
uniform vec4 uM[${MAT_VEC4}];
uniform vec4 uI;
uniform vec4 uG;
uniform sampler2D uMain; uniform sampler2D uDist; uniform sampler2D uDissTex; uniform sampler2D uDiss2Tex;
uniform sampler2D uRam; uniform sampler2D uMask; uniform sampler2D uWeight; uniform sampler2D uGround;
#define uMainST uM[0]
#define uMainSpeed uM[1].xy
#define uDistSpeed uM[1].zw
#define uDistST uM[2]
#define uDistInt uM[3].xy
#define uDistOrigin uM[3].z
#define uRamMask uM[3].w
#define uDissST uM[4]
#define uDissSpeed uM[5].xy
#define uMode uM[5].zw
#define uDiss uM[6].xyz
#define uDiss2ST uM[7]
#define uDiss2 uM[8].xyz
#define uRamST uM[9]
#define uMaskST uM[10]
#define uWeightST uM[11]
#define uHG uM[12]
#define uTint uM[13]
#define uFlags uM[14]
#define uK uM[15]
#define uKa uM[16]
#define uKb uM[17]
#define uKt uM[18]
#define uRotM uM[19]
#define uRotD uM[20]
#define uRotR uM[21]
#define uRotT uM[22]
#define uTime uI.x
#define uAlpha uI.y
#define uClip uI.z
#define uGroundN uG.xy
${body}`;
}

const ID_ROT = [1, 0, 0, 1];
/** A batch's uniforms (player.js matUniforms, with what draw() animated) as the block the shader reads (fsFrom). */
export function packBlock(u, o) {
  let v = u.uMainST; o[0] = v[0]; o[1] = v[1]; o[2] = v[2]; o[3] = v[3];
  v = u.uMainSpeed; o[4] = v[0]; o[5] = v[1];
  v = u.uDistSpeed; o[6] = v[0]; o[7] = v[1];
  v = u.uDistST; o[8] = v[0]; o[9] = v[1]; o[10] = v[2]; o[11] = v[3];
  v = u.uDistInt; o[12] = v[0]; o[13] = v[1]; o[14] = u.uDistOrigin; o[15] = u.uRamMask;
  v = u.uDissST; o[16] = v[0]; o[17] = v[1]; o[18] = v[2]; o[19] = v[3];
  v = u.uDissSpeed; o[20] = v[0]; o[21] = v[1];
  v = u.uMode; o[22] = v[0]; o[23] = v[1];
  v = u.uDiss; o[24] = v[0]; o[25] = v[1]; o[26] = v[2]; o[27] = 0;
  v = u.uDiss2ST; o[28] = v[0]; o[29] = v[1]; o[30] = v[2]; o[31] = v[3];
  v = u.uDiss2; o[32] = v[0]; o[33] = v[1]; o[34] = v[2]; o[35] = 0;
  v = u.uRamST; o[36] = v[0]; o[37] = v[1]; o[38] = v[2]; o[39] = v[3];
  v = u.uMaskST; o[40] = v[0]; o[41] = v[1]; o[42] = v[2]; o[43] = v[3];
  v = u.uWeightST; o[44] = v[0]; o[45] = v[1]; o[46] = v[2]; o[47] = v[3];
  v = u.uHG; o[48] = v[0]; o[49] = v[1]; o[50] = v[2]; o[51] = v[3];
  v = u.uTint; o[52] = v[0]; o[53] = v[1]; o[54] = v[2]; o[55] = v[3];
  v = u.uFlags; o[56] = v[0]; o[57] = v[1]; o[58] = v[2]; o[59] = v[3];
  v = u.uK; o[60] = v[0]; o[61] = v[1]; o[62] = v[2]; o[63] = v[3];
  v = u.uKa; o[64] = v[0]; o[65] = v[1]; o[66] = v[2]; o[67] = v[3];
  v = u.uKb; o[68] = v[0]; o[69] = v[1]; o[70] = v[2]; o[71] = v[3];
  v = u.uKt; o[72] = v[0]; o[73] = v[1]; o[74] = v[2]; o[75] = v[3];
  // [CUSTOM 2026-12-04] the FxUVRotation turns (player.js uvRotations; the identity when the material has none)
  v = u.uRotM || ID_ROT; o[76] = v[0]; o[77] = v[1]; o[78] = v[2]; o[79] = v[3];
  v = u.uRotD || ID_ROT; o[80] = v[0]; o[81] = v[1]; o[82] = v[2]; o[83] = v[3];
  v = u.uRotR || ID_ROT; o[84] = v[0]; o[85] = v[1]; o[86] = v[2]; o[87] = v[3];
  v = u.uRotT || ID_ROT; o[88] = v[0]; o[89] = v[1]; o[90] = v[2]; o[91] = v[3];
  return o;
}

const VS_OUT = `out vec2 vUV; out vec4 vColor; out vec4 vC1; out vec4 vC2;`;
const REC_FN = `uniform highp sampler2D uRec;
vec4 rec(int t) { return texelFetch(uRec, ivec2(t % ${REC_W}, t / ${REC_W}), 0); }`;

/** The vertex stream: screen points written by player.js (trails, lines, ribbons, the meshes it works out itself). */
export const VS_STREAM = `#version 300 es
precision highp float;
in vec2 aVertexPosition; in vec2 aUV; in vec4 aColor; in vec4 aC1; in vec4 aC2;
uniform mat3 uPT;
${VS_OUT}
void main() {
  gl_Position = vec4((uPT * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV; vColor = aColor; vC1 = aC1; vC2 = aC2;
}`;

/** A mesh instance from its record: player.js VS_INST with the seven instance attributes read from the texture. */
export const VS_MESH = `#version 300 es
precision highp float;
in vec3 aPos3; in vec2 aMUV; in vec4 aMCol;
uniform mat3 uPT;
uniform vec4 uView;
uniform int uBase;
${REC_FN}
${VS_OUT}
void main() {
  int r = uBase + gl_InstanceID * ${MESH_TEXELS};
  vec4 iA0 = rec(r), iA1 = rec(r + 1), iA2 = rec(r + 2), iUV = rec(r + 4);
  vec4 v = vec4(aPos3, 1.0);
  float d = max(dot(iA2, v), ${CAM_MIN_DEPTH.toFixed(4)});
  vec2 s = uView.xy + vec2(dot(iA0, v), dot(iA1, v)) / d;
  // [CUSTOM 2026-12-19] (owner: "that definitely did not look like it lines up" — 异客 S3's border, a 5.8-tile quad laid on the
  // floor, drifted off the floor tiles inside its corners) perspective-correct: the corner's depth d as the clip-space w
  // (xy × d), so the GPU interpolates the texture's UV — and the other varyings — across the quad as the camera sees it;
  // with w 1 the UV ran evenly across each screen triangle and a large flat quad's inner lines slid off the grid
  gl_Position = vec4((uPT * vec3(s, 1.0)).xy * d, 0.0, d);
  vUV = iUV.xy + iUV.zw * aMUV; vColor = rec(r + 3) * aMCol; vC1 = rec(r + 5); vC2 = rec(r + 6);
}`;

/**
 * A particle's quad from its record — player.js _drawParticles, corner by corner (its comments say why each rule is
 * what it is). Record (texels): [0] place xyz (Unity battle frame), turn (radians, the sign already as the rule wants
 * it); [1] size x y, start rotation x y (a Local-aligned quad's 3D turn); [2] colour; [3] u0 v0 u1 v1; then, when the
 * system has them, custom data (2 texels) and the velocity (world; 1 texel). uP: [0] kind (0 view billboard, 1 stretched,
 * 2 a quad in 3D), alignment, the size limit in px, the system's mirror sign; [1] pivot x y, length scale, velocity
 * scale; [2] [3] [4] the system's axes without their scale, with .w: freeform stretching, the first record's texel, the
 * render mode; [5] texels a record, the custom data's texel in it (0: none), the velocity's.
 * uCam: the camera's rows (player.js camRows); uView: cx, cy, k.
 * Corners: 0 bottom-left, 1 bottom-right, 2 top-right, 3 top-left — two triangles 0 1 2, 0 2 3 (_quad).
 */
export const VS_PART = `#version 300 es
precision highp float;
uniform mat3 uPT;
uniform vec4 uView;
uniform vec4 uCam[3];
uniform vec4 uP[${PART_PARAMS / 4}];
${REC_FN}
${VS_OUT}
const int CI[6] = int[6](0, 1, 2, 0, 2, 3);
const float SA[4] = float[4](-1.0, 1.0, 1.0, -1.0);
const float SB[4] = float[4](1.0, 1.0, -1.0, -1.0);
vec3 prj(vec3 p) {
  vec4 v = vec4(p, 1.0);
  float d = max(dot(uCam[2], v), ${CAM_MIN_DEPTH.toFixed(4)});
  return vec3(uView.xy + vec2(dot(uCam[0], v), dot(uCam[1], v)) / d, uView.z / d);
}
void main() {
  int pi = gl_VertexID / 6;
  int ci = CI[gl_VertexID - pi * 6];
  int r = int(uP[3].w) + pi * int(uP[5].x);
  vec4 R0 = rec(r), R1 = rec(r + 1), R3 = rec(r + 3);
  vec3 C = R0.xyz;
  // ([CUSTOM 2026-12-31] 省电模式's half rate — render/animRate.js: on a frame between two of the worker's, the particle
  // carried on along its velocity for uP[5].w seconds; 0 / −1 on the frames simulated)
  if (uP[5].w > 0.0) C += rec(r + int(uP[5].z)).xyz * uP[5].w;
  float rz = R0.w, sx = R1.x, sy = R1.y;
  float kind = uP[0].x, align = uP[0].y, maxPx = uP[0].z, flipSign = uP[0].w;
  vec2 piv = uP[1].xy;
  float sa = SA[ci], sb = SB[ci];
  vec2 pos;
  float pw = 1.0;   // (the corner's depth for a quad in 3D: below)
  bool along = false;
  if (kind < 0.5) {
    vec3 a = prj(C);
    float hw = sx * a.z / 2.0, hh = sy * a.z / 2.0;
    if (hw * 2.0 > maxPx) { float f = maxPx / (hw * 2.0); hw *= f; hh *= f; }
    float c = cos(rz), s = sin(rz);
    float ox = piv.x * hw * 2.0 * flipSign, oy = -piv.y * hh * 2.0;
    vec2 ctr = a.xy + vec2(ox * c - oy * s, ox * s + oy * c);
    pos = ctr + sa * vec2(c * hw, s * hw) + sb * vec2(-s * hh, c * hh);
  } else if (kind < 1.5) {
    vec3 w = rec(r + int(uP[5].z)).xyz;
    float spd = length(w);
    vec3 a = prj(C);
    // the travel's direction on screen. _drawParticles projects the particle and a point 0.05 units along its
    // velocity and takes the difference; in 32-bit floats that difference of two nearly equal screen points is noise
    // for a particle moving towards the camera (a few degrees off: Qiubai's S2 light shafts). The same vector written
    // out, (X + e dX) / (D + e dD) - X / D = e (dX D - X dD) / (D (D + e dD)) with X Y D the point in the camera's rows,
    // has no such cancellation; its length in px decides the fallback as the difference's did
    vec4 P1 = vec4(C, 1.0);
    float X = dot(uCam[0], P1), Y = dot(uCam[1], P1), D = max(dot(uCam[2], P1), ${CAM_MIN_DEPTH.toFixed(4)});
    float dX = dot(uCam[0].xyz, w), dY = dot(uCam[1].xyz, w), dD = dot(uCam[2].xyz, w);
    float e = 0.05 / max(spd, 1e-3);
    vec2 d = vec2(dX * D - X * dD, dY * D - Y * dD);
    float dn = length(d);
    float dl = e * dn / (D * max(D + e * dD, ${CAM_MIN_DEPTH.toFixed(4)}));
    if (dl < 1e-5 || dn <= 0.0) d = vec2(1.0, 0.0); else d /= dn;
    float lenScale = uP[1].z, velScale = uP[1].w;
    if (uP[2].w > 0.5) {
      float hw = sx * a.z / 2.0, hh = sy * a.z / 2.0;
      float big = max(hw, hh) * 2.0;
      if (big > maxPx && big > 0.0) { float f = maxPx / big; hw *= f; hh *= f; }
      float k = lenScale + ((spd > 0.0 && sy > 0.0) ? spd * velScale / sy : 0.0);
      float c = cos(rz), s = sin(rz);
      vec2 rx = vec2(-d.x * c + d.y * s, -d.y * c - d.x * s);
      vec2 bx = vec2(d.x * s + d.y * c, d.y * s - d.x * c);
      float px = piv.x * flipSign * hw * 2.0, py = -piv.y * hh * 2.0;
      vec2 q = rx * px + bx * py + rx * (hw * sa) + bx * (hh * sb);
      q += d * (dot(q, d) * (k - 1.0));
      pos = a.xy + q;
    } else {
      // ([CUSTOM 2026-12-04] the length foreshortened by the camera, as Unity stretches in the world: player.js
      // _drawParticles 'along' — the screen px of a world unit along the travel, dl over the 0.05-unit probe)
      float alongPx = (dl < 1e-5 || dn <= 0.0) ? 0.0 : dl / 0.05;
      float len = (sy * lenScale + spd * velScale) * alongPx;
      float wd = min(maxPx, sx * a.z) / 2.0;
      float sh = piv.y * sy * a.z, sw = piv.x * wd * 2.0;
      vec2 o = vec2(d.x * sh - d.y * sw, d.y * sh + d.x * sw);
      pos = a.xy + d * (len / 2.0 * sa) + o + vec2(-d.y, d.x) * (wd * sb);
      along = true;
    }
  } else {
    float mode = uP[4].w;
    float qx = sx, qy = sy;
    if (mode < 0.5) {
      vec3 a = prj(C);
      float big = max(sx, sy) * a.z;
      if (big > maxPx && big > 0.0) { float f = maxPx / big; qx *= f; qy *= f; }
    }
    vec2 cr = vec2(piv.x * qx + sa * qx / 2.0, piv.y * qy - sb * qy / 2.0);
    float c = cos(rz), s = sin(rz);
    float lx = cr.x * c - cr.y * s, ly = cr.x * s + cr.y * c;
    vec3 o;
    if (mode > 1.5 && mode < 2.5) o = vec3(lx, 0.0, ly);
    else if (mode > 2.5 && mode < 3.5) o = vec3(lx, ly, 0.0);
    else if (align > 1.5 && align < 2.5) {
      vec3 v = vec3(lx, ly, 0.0);
      float r0 = R1.z, r1 = R1.w;
      if (r0 != 0.0 || r1 != 0.0) {
        float ty = v.y * cos(r0), tz = v.y * sin(r0);
        v.y = ty; v.z = tz;
        float tx = v.x * cos(r1) + v.z * sin(r1);
        v.z = -v.x * sin(r1) + v.z * cos(r1);
        v.x = tx;
      }
      o = uP[2].xyz * v.x + uP[3].xyz * v.y + uP[4].xyz * v.z;
    } else o = vec3(lx, ly, 0.0);
    vec3 pc = prj(C + o);
    pos = pc.xy;
    pw = uView.z / pc.z;   // (prj's z is uView.z / depth)
  }
  // [CUSTOM 2026-12-19] a quad in 3D (kind 2) — (owner: "that definitely did not look like it lines up" — 异客 S3's border, a 5.8-tile quad laid on the
  // floor, drifted off the floor tiles inside its corners) perspective-correct: the corner's depth d as the clip-space w
  // (xy × d), so the GPU interpolates the texture's UV — and the other varyings — across the quad as the camera sees it;
  // with w 1 the UV ran evenly across each screen triangle and a large flat quad's inner lines slid off the grid
  gl_Position = vec4((uPT * vec3(pos, 1.0)).xy * pw, 0.0, pw);
  // (_quad: u0 at the left corners, v0 at the bottom ones; a stretched quad runs u along the stretch, u0 at its head)
  vUV = along ? vec2(sa < 0.0 ? R3.z : R3.x, sb > 0.0 ? R3.w : R3.y) : vec2(sa < 0.0 ? R3.x : R3.z, sb > 0.0 ? R3.y : R3.w);
  vColor = rec(r + 2);
  int ct = int(uP[5].y);
  if (ct > 0) { vC1 = rec(r + ct); vC2 = rec(r + ct + 1); } else { vC1 = vec4(0.0); vC2 = vec4(0.0); }
}`;

// ---------------------------------------------------------------- a renderer node's draws
const _ptA = new Float32Array(9);

/**
 * One renderer node of an effect instance: what player.js's Batch is on the Pixi-mesh path — the same writer calls
 * (begin, verts, tri, the pos / uv / col / c1 / c2 arrays, toInstanced, inst, end) — writing into the player's shared
 * stream, plus `part()` for a particle's record. Vertex indices are the stream's own (verts() returns them).
 */
export class SBatch {
  constructor(stream, mat, node, sortKey) {
    const d = stream.deps;
    this.s = stream;
    this.gpu = true;                      // (player.js: its particles go as records — _gpuParticles)
    const u = d.matUniforms(stream.lib, mat);
    this.baseTint = u._baseTint;
    this.ok = u._hasMain || mat.bl === 'add';
    delete u._baseTint; delete u._hasMain;
    u.uCenter = [0, 0];                   // (written by the instanced writers; the stream has the camera's own)
    this.uniforms = u;
    this.cs = u.uMode[1] > 0.5;           // the material reads the custom vertex streams (verts())
    this.skip = mat.bl === 'grab' || (mat.bl === 'opaque' && !u.uMain);
    this.erase = mat.sh === 'Torappu/Particles-L2D/Mask/Erase' && stream.P.BLEND_MODES.ERASE != null;
    this.sortKey = sortKey;
    this.node = node;
    this.tb = null;                       // the base textures of the units the material reads (null: whatever is bound)
    this.block = null;                    // { data: Float32Array, ver } — shared by a prefab node's plain batches
    this.own = null;                      // its own block once a clip animates the material (dyn)
    this.dyn = false;
    this.key = null;                      // the prefab node its plain block is kept on (player.js sets it)
    this.pp = new Float32Array(PART_PARAMS);
    this.instG = undefined; this.instM = null;
    this.frame = -1;
    this.i0 = 0; this.vn = 0; this.nv = 0;
    this.p0 = -1; this.pn = 0; this.m0 = -1; this.mn = 0;
    this.time = 0; this.alpha = 1; this.clip = 0; this.gtex = null; this.gn0 = 1; this.gn1 = 1;
    node.batches.push(this);
    node.sorted = false;
  }

  get pos() { return this.s.pos; }
  get uv() { return this.s.uv; }
  get col() { return this.s.col; }
  get c1() { return this.s.c1; }
  get c2() { return this.s.c2; }
  /** The record array (particles: part(); mesh instances: inst() / instG.data). */
  get recs() { return this.s.rec; }

  begin() {
    const s = this.s;
    this.i0 = s.ni; this.nv = 0; this.vn = 0;
    this.p0 = -1; this.pn = 0; this.m0 = -1; this.mn = 0;
  }

  /** Reserve n vertices of the stream; returns the first one's index (−1 when this node has its 65,000). */
  verts(n) {
    if (this.nv + n > 65000) return -1;
    const s = this.s, i = s.nv;
    if (i + n > s.capV) s._growV(i + n);
    s.nv = i + n; this.nv += n;
    // (a material that reads the custom streams, from a writer with none to give — a mesh, a trail, a line: 0, as Unity
    // reads a missing stream, not what another effect's vertices left at this place in the stream a frame ago)
    if (this.cs) { s.c1.fill(0, i * 4, (i + n) * 4); s.c2.fill(0, i * 4, (i + n) * 4); }
    return i;
  }

  tri(a, b, c) {
    const s = this.s;
    if (s.ni + 3 > s.idx.length) s._growI(s.ni + 3);
    const I = s.idx; I[s.ni++] = a; I[s.ni++] = b; I[s.ni++] = c;
  }

  /** The offset (floats) of a new particle's record of `texels` texels in `recs`. */
  part(texels) {
    const r = this.s._rec(texels);
    if (this.p0 < 0) this.p0 = r;
    this.pn++;
    return r * 4;
  }

  /** As Batch.toInstanced: this node draws instances of `mesh` from now on (false: player.js works its vertices out). */
  toInstanced(mesh) {
    if (this.instG !== undefined) return !!this.instG;
    this.instG = null;
    const nv = mesh && mesh.v ? mesh.v.length / 3 : 0;
    if (!nv || nv > 2000 || !mesh.i || mesh.i.length < 3 || !this.s.deps.instancing()) return false;
    this.instM = mesh;
    this.instG = this.s.recView;
    return true;
  }

  /** The offset (floats) of the next instance's 28 floats in `instG.data`. */
  inst() {
    const r = this.s._rec(MESH_TEXELS);
    if (this.m0 < 0) this.m0 = r;
    this.mn++;
    return r * 4;
  }

  end(time) {
    const s = this.s, u = this.uniforms;
    this.vn = s.ni - this.i0;
    this.time = time; this.alpha = u.uAlpha; this.clip = u.uClip > 0.5 ? 1 : 0;
    if (this.clip) { this.gtex = u.uGround.baseTexture || u.uGround; this.gn0 = u.uGroundN[0]; this.gn1 = u.uGroundN[1]; }
    // (the custom streams this frame's vertices need on the GPU: OfxStream._upload)
    if (this.vn > 0) { if (this.cs) s.useC1 = s.useC2 = true; else if (this.clip) s.c2R.push(this.i0, this.vn); }
    this.frame = s.frame;
    if (this.vn === 0 && this.pn === 0 && this.mn === 0) return;
    if (this.dyn) {
      // a clip animates the material: its own block, packed again each frame it draws
      const b = this.own || (this.own = { data: new Float32Array(MAT_VEC4 * 4), ver: 0 });
      packBlock(u, b.data); b.ver++;
      this.block = b;
    } else if (!this.block) {
      // (one block for every instance's batch of this prefab node: consecutive draws of it skip the uniform call)
      const k = this.key;
      let b = k ? k._blk : null;
      if (!b) { b = { data: packBlock(u, new Float32Array(MAT_VEC4 * 4)), ver: 0 }; if (k) Object.defineProperty(k, '_blk', { value: b, enumerable: false, configurable: true }); }
      this.block = b;
    }
    if (!this.tb) {
      // the units the fragment shader reads with this material's switches (player.js FS: its branches) — a unit it does
      // not read keeps whatever the draw before left there
      const K = u.uK, HG = u.uHG, F = u.uFlags;
      const used = [true, K[0] > 0.5 || HG[2] > 0.5 || F[0] > 0.5, F[1] > 0.5, (K[0] > 1.5 && K[1] > 0.5) || u.uDiss2[2] > 0.5, F[2] > 0.5, F[3] > 0.5, (K[0] > 1.5 && K[2] > 0.5) || HG[0] > 0.5];
      const tb = this.tb = new Array(TEX_UNIFORMS.length);
      for (let i = 0; i < tb.length; i++) { const t = used[i] ? u[TEX_UNIFORMS[i]] : null; tb[i] = t ? t.baseTexture || t : null; }
    }
  }

  destroy() {
    const b = this.node.batches, i = b.indexOf(this);
    if (i >= 0) b.splice(i, 1);
    this.frame = -1;
  }
}

// ---------------------------------------------------------------- the stream
const NODE_CLASS = new WeakMap();   // P → the display object class
function nodeClass(P) {
  let C = NODE_CLASS.get(P);
  if (!C) {
    C = class OfxNode extends P.Container {
      constructor(stream) { super(); this.ofxStream = stream; this.batches = []; this.sorted = true; }
      _render(renderer) { this.ofxStream.drawNode(renderer, this); }
    };
    NODE_CLASS.set(P, C);
  }
  return C;
}

export class OfxStream {
  /** Whether a renderer can take it: WebGL 2 and the library's own blend modes (player.js OfxLibrary._init). */
  static supported(P, lib) {
    const r = lib && lib.renderer, gl = r && r.gl;
    return !!(P && gl && r.context && r.context.webGLVersion === 2 && r.batch && r.shader && r.texture && r.state && r.geometry
      && lib.blend && lib.blend.normal === 41 && typeof gl.createVertexArray === 'function' && P.Program && P.Resource);
  }

  /**
   * @param P PIXI @param lib player.js OfxLibrary
   * @param deps { FS: player.js's fragment shader, matUniforms(lib, mat), instancing(): whether meshes go instanced }
   */
  constructor(P, lib, deps) {
    this.P = P;
    this.lib = lib;
    this.renderer = lib.renderer;
    this.deps = deps;
    this.Node = nodeClass(P);
    // the vertex stream
    this.capV = 0; this.nv = 0; this.ni = 0;
    this.pos = this.uv = this.col = this.c1 = this.c2 = null;
    this.idx = new Uint32Array(6144);
    // [CUSTOM 2026-12-31] (owner: "what tricks can we do to optimize it better, generate less heat and use less battery while maintaining quality and performance" → "1 and 2")
    // what a frame uploads: of the five vertex arrays (64 bytes a vertex) custom 1 and 2 are half, and the fragment shader
    // reads them only for a material with the custom streams (vC1 / vC2: `cs`) or the ground clip (vC2) — the air vents'
    // wind streaks, particle trails rebuilt every frame (~3,600 vertices in a busy bench fight, ~600 KB a frame with the
    // indices), use neither. A frame whose drawn batches need neither (useC1 / useC2, from SBatch.end or the worker's frame)
    // leaves them as they were on the GPU, which nothing reads; their buffers only grow (zeroed) to stay as long as the
    // stream, so no draw reads past their end. A ground-clip batch without the custom streams needs custom 2 on its own
    // vertices only (c2R: its index range, flat [i0, count, …]; the vertices its indices reach go up — ~14 % of that
    // fight's). The indices go as 16-bit when the frame's stream has at most 65,535 vertices (every index below that),
    // else 32-bit. The picture is the same to the bit.
    this.useC1 = true; this.useC2 = true;
    this.c2R = [];
    this.bufLen = [0, 0, 0, 0, 0];
    this.idx16 = new Uint16Array(6144);
    this.idxType = 0; this.idxB = 4;
    this._growV(2048);
    // the records (texels)
    this.capR = 4096; this.nrec = 0;
    this.rec = new Float32Array(this._recFloats(this.capR));
    const self = this;
    this.recView = { get data() { return self.rec; } };
    this.frame = 0;
    this.dirty = false;
    this.cam = new Float32Array(12);
    this.view = new Float32Array(4);
    this.camVer = 0;
    // GL
    this.ctx = -1;
    this.gl = null;
    this.progs = null;
    this.state = P.State.for2d();
    this.state.blendMode = lib.blend.normal;
    this.bound = false;
    this.recDirty = false;
    this.vao = null; this.cur = null; this.blend = -1;
    this.pt = new Float32Array(9); this.ptVer = 0;
    this._m = new P.Matrix();
    this.stats = { draws: 0, blocks: 0, binds: 0, uploads: 0 };
    // the object renderer Pixi's batch system switches to and from. Whatever it calls, what is bound is not taken for
    // ours any more and Pixi's own vertex array is to be bound again: `stop` when another object draws, `flush` at the
    // end of every render() (Pixi does not stop the current renderer there), `start` at the next render()'s beginning
    // while this one is still the current one
    const release = () => this._release();
    this.or = { start: release, stop: release, flush: release, destroy: () => {} };
  }

  /** A display object for an effect instance's renderer nodes (in place of a container of meshes). */
  node() { return new this.Node(this); }

  _recFloats(texels) { return Math.ceil(texels / REC_W) * REC_W * 4; }

  _growV(n) {
    let cap = Math.max(2048, this.capV);
    while (cap < n) cap *= 2;
    if (cap === this.capV) return;
    const mk = (old, k) => { const a = new Float32Array(cap * k); if (old) a.set(old.subarray(0, this.nv * k)); return a; };
    this.pos = mk(this.pos, 2); this.uv = mk(this.uv, 2); this.col = mk(this.col, 4); this.c1 = mk(this.c1, 4); this.c2 = mk(this.c2, 4);
    this.capV = cap;
  }

  _growI(n) {
    let cap = this.idx.length;
    while (cap < n) cap *= 2;
    const a = new Uint32Array(cap);
    a.set(this.idx.subarray(0, this.ni));
    this.idx = a;
  }

  /** A new record of `n` texels → its first texel. */
  _rec(n) {
    const r = this.nrec;
    this.nrec = r + n;
    if (this.nrec > this.capR) {
      let cap = this.capR; while (cap < this.nrec) cap *= 2;
      const a = new Float32Array(this._recFloats(cap));
      a.set(this.rec.subarray(0, r * 4));
      this.rec = a; this.capR = cap;
    }
    return r;
  }

  /** A frame's writes begin (player.js OfxPlayer.update): every batch that draws writes its part again. */
  begin(cam, rows) {
    this.frame++;
    this.nv = 0; this.ni = 0; this.nrec = 0;
    this.useC1 = false; this.useC2 = false; this.c2R.length = 0;
    if (rows) { this.cam.set(rows); this.view[0] = cam.cx; this.view[1] = cam.cy; this.view[2] = cam._k; this.camVer++; }
  }

  end() { this.dirty = true; }

  // ---- GL
  _init(renderer) {
    const P = this.P, gl = renderer.gl;
    this.gl = gl;
    this.ctx = renderer.CONTEXT_UID;
    const fs = fsFrom(this.deps.FS);
    if (!this.shaders) {
      const mk = (vs, name) => new P.Shader(P.Program.from(vs, fs, name), {});
      this.shaders = [mk(VS_STREAM, 'ofx-s'), mk(VS_MESH, 'ofx-sm'), mk(VS_PART, 'ofx-sp')];
    }
    this.progs = [null, null, null];
    // the stream's buffers and vertex array (attribute locations: the linked program's)
    this.bufs = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
    this.bufLen = [0, 0, 0, 0, 0]; this.idxType = 0; this.idxB = 4;   // ([CUSTOM 2026-12-31] new buffers: nothing on them yet)
    this.ibuf = gl.createBuffer();
    this.svao = null;
    this.pvao = gl.createVertexArray();   // (the particles' draws read no vertex attribute)
    this.meshes = new WeakMap();          // mesh → { vao, nIdx }
    // the record textures (taken in turn: a texture drawn from last frame is not written while the GPU still reads it)
    if (!this.recTex) {
      const stream = this;
      class RecResource extends P.Resource {
        constructor() { super(REC_W, 1); this.rows = 0; this.h = 0; }
        upload(r, baseTexture, glTexture) {
          const g = r.gl;
          g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          g.pixelStorei(g.UNPACK_ALIGNMENT, 4);
          const h = stream.rec.length / (REC_W * 4);
          if (glTexture.width !== REC_W || glTexture.height !== h) {
            g.texImage2D(baseTexture.target, 0, g.RGBA32F, REC_W, h, 0, g.RGBA, g.FLOAT, null);
            glTexture.width = REC_W; glTexture.height = h;
          }
          const rows = Math.min(h, this.rows);
          if (rows > 0) g.texSubImage2D(baseTexture.target, 0, 0, 0, REC_W, rows, g.RGBA, g.FLOAT, stream.rec, 0);
          return true;
        }
      }
      this.recTex = [];
      for (let i = 0; i < REC_TEXTURES; i++) {
        const res = new RecResource();
        const base = new P.BaseTexture(res, {
          width: REC_W, height: 1, format: P.FORMATS.RGBA, type: P.TYPES.FLOAT, scaleMode: P.SCALE_MODES.NEAREST,
          mipmap: P.MIPMAP_MODES.OFF, alphaMode: P.ALPHA_MODES.NPM, wrapMode: P.WRAP_MODES.CLAMP,
        });
        this.recTex.push({ base, res });
      }
      this.recCur = 0;
    }
    this.dirty = true;
  }

  /** The program `i` (0 stream, 1 mesh, 2 particles) in use, its uniform locations and what it was last told. */
  _use(i) {
    const renderer = this.renderer, gl = this.gl;
    const glp = renderer.shader.bind(this.shaders[i], true);
    let p = this.progs[i];
    // [CUSTOM 2026-12-02] (found comparing the worker's pictures with the page's: two streams on one renderer) PIXI gives
    // equal sources ONE program, so a second stream on the renderer sets the same uniforms — what this stream remembers
    // of them holds only while it was the last to use the program
    if (p && p.glp === glp && glp._ofxUser !== this) { p.block = null; p.ver = -1; p.t = p.a = p.c = p.g0 = p.g1 = NaN; p.ptVer = -1; p.camVer = -1; }
    glp._ofxUser = this;
    if (!p || p.glp !== glp) {
      const prog = glp.program, L = (n) => gl.getUniformLocation(prog, n);
      p = this.progs[i] = {
        glp, prog, i,
        uM: L('uM'), uI: L('uI'), uG: L('uG'), uPT: L('uPT'), uView: L('uView'), uCam: L('uCam'), uP: L('uP'), uBase: L('uBase'),
        block: null, ver: -1, t: NaN, a: NaN, c: NaN, g0: NaN, g1: NaN, ptVer: -1, camVer: -1,
      };
      for (let k = 0; k < TEX_UNIFORMS.length; k++) { const l = L(TEX_UNIFORMS[k]); if (l) gl.uniform1i(l, k); }
      let l = L('uGround'); if (l) gl.uniform1i(l, UNIT_GROUND);
      l = L('uRec'); if (l) gl.uniform1i(l, UNIT_REC);
      if (i === 0) {
        // the stream's vertex array, made with this program's attribute locations
        const va = this.svao = gl.createVertexArray();
        gl.bindVertexArray(va);
        const names = ['aVertexPosition', 'aUV', 'aColor', 'aC1', 'aC2'], sizes = [2, 2, 4, 4, 4];
        for (let k = 0; k < 5; k++) {
          const loc = gl.getAttribLocation(prog, names[k]);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[k]);
          if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, sizes[k], gl.FLOAT, false, 0, 0); }
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibuf);
        this.vao = va;
        this.dirty = true;
      } else if (i === 1) this.meshes = new WeakMap();
    }
    if (p.ptVer !== this.ptVer) { p.ptVer = this.ptVer; gl.uniformMatrix3fv(p.uPT, false, this.pt); }
    if (i !== 0 && p.camVer !== this.camVer) {
      p.camVer = this.camVer;
      gl.uniform4fv(p.uView, this.view);
      if (i === 2) gl.uniform4fv(p.uCam, this.cam);
    }
    this.cur = p;
    return p;
  }

  /** A mesh's vertices and indices on the GPU, once (VS_MESH's attributes). */
  _mesh(mesh, p) {
    let m = this.meshes.get(mesh);
    if (m) return m;
    const gl = this.gl;
    const V = mesh.v, UV = mesh.uv || [], C = mesh.c || null, nv = V.length / 3;
    const data = new Float32Array(nv * 9);
    for (let k = 0, o = 0; k < nv; k++, o += 9) {
      data[o] = V[k * 3]; data[o + 1] = V[k * 3 + 1]; data[o + 2] = V[k * 3 + 2];
      data[o + 3] = UV.length ? UV[k * 2] : 0; data[o + 4] = UV.length ? UV[k * 2 + 1] : 0;
      data[o + 5] = C ? C[k * 4] : 1; data[o + 6] = C ? C[k * 4 + 1] : 1; data[o + 7] = C ? C[k * 4 + 2] : 1; data[o + 8] = C ? C[k * 4 + 3] : 1;
    }
    const nIdx = mesh.i.length - (mesh.i.length % 3);
    const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const at = (name, size, off) => { const loc = gl.getAttribLocation(p.prog, name); if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 36, off); } };
    at('aPos3', 3, 0); at('aMUV', 2, 12); at('aMCol', 4, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.i.slice ? mesh.i.slice(0, nIdx) : Array.prototype.slice.call(mesh.i, 0, nIdx)), gl.STATIC_DRAW);
    this.vao = vao;
    m = { vao, nIdx };
    this.meshes.set(mesh, m);
    return m;
  }

  /** This frame's vertices, indices and records to the GPU (once, before the frame's first draw). */
  _upload() {
    const gl = this.gl;
    this.dirty = false;
    this.stats.uploads++;
    if (this.ni > 0 && this.svao) {
      const nv = this.nv, A = [this.pos, this.uv, this.col, this.c1, this.c2], K = [2, 2, 4, 4, 4], L = this.bufLen;
      for (let k = 0; k < 5; k++) {
        const bytes = nv * K[k] * 4;
        const need = k < 3 || (k === 3 ? this.useC1 : this.useC2);
        if (need) { gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[k]); gl.bufferData(gl.ARRAY_BUFFER, A[k], gl.STREAM_DRAW, 0, nv * K[k]); L[k] = bytes; continue; }
        if (L[k] < bytes) { const n = Math.max(bytes, L[k] * 2); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[k]); gl.bufferData(gl.ARRAY_BUFFER, n, gl.STREAM_DRAW); L[k] = n; }
        if (k === 4 && this.c2R.length) {
          gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[4]);
          for (const [v0, v1] of vertexSpans(this.idx, this.c2R, nv)) gl.bufferSubData(gl.ARRAY_BUFFER, v0 * 16, this.c2, v0 * 4, (v1 - v0) * 4);
        }
      }
      if (this.vao !== this.svao) { gl.bindVertexArray(this.svao); this.vao = this.svao; }
      if (nv <= 65535) {
        const ni = this.ni, I = this.idx;
        if (this.idx16.length < ni) { let c = this.idx16.length; while (c < ni) c *= 2; this.idx16 = new Uint16Array(c); }
        const J = this.idx16;
        for (let i = 0; i < ni; i++) J[i] = I[i];
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, J, gl.STREAM_DRAW, 0, ni);
        this.idxType = gl.UNSIGNED_SHORT; this.idxB = 2;
      } else {
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.idx, gl.STREAM_DRAW, 0, this.ni);
        this.idxType = gl.UNSIGNED_INT; this.idxB = 4;
      }
      this.upV = true;
    } else this.upV = this.ni === 0;
    if (this.nrec > 0) {
      this.recCur = (this.recCur + 1) % this.recTex.length;
      const t = this.recTex[this.recCur];
      t.res.rows = Math.ceil(this.nrec / REC_W);
      t.base.dirtyId++;
      this.recDirty = true;
    }
  }

  /** Ours again after anything else drew: nothing of what was bound is taken for granted. */
  _bind(renderer) {
    if (this.ctx !== renderer.CONTEXT_UID) this._init(renderer);
    this.bound = true;
    // (a sampler of the program must find a texture on its unit even where this material's branches never read it)
    const BT = renderer.texture.boundTextures;
    for (let i = 0; i <= UNIT_GROUND; i++) if (!BT[i]) renderer.texture.bind(this.lib.white, i);
    this.cur = null;
    this.vao = null;
    renderer.state.set(this.state);
    this.blend = this.state.blendMode;
    // (what its programs were told stays true: nothing else sets their uniforms)
  }

  /** Pixi draws next: the vertex array and the shader are its own to bind again. */
  _release() {
    if (!this.bound) return;
    this.bound = false;
    const r = this.renderer;
    try { r.geometry.unbind(); } catch { /* a renderer being destroyed */ }
  }

  drawNode(renderer, node) {
    const B = node.batches, n = B.length;
    if (!n) return;
    renderer.batch.setObjectRenderer(this.or);
    if (!this.bound) this._bind(renderer);
    const gl = this.gl;
    if (!node.sorted) { node.sorted = true; if (n > 1) B.sort((a, b) => a.sortKey - b.sortKey); }
    // projection × the node's own transform (the layers carry none: one matrix for the whole frame, in practice)
    const m = this._m.copyFrom(node.worldTransform).prepend(renderer.projection.projectionMatrix).toArray(true, _ptA);
    const pt = this.pt;
    if (m[0] !== pt[0] || m[1] !== pt[1] || m[3] !== pt[3] || m[4] !== pt[4] || m[6] !== pt[6] || m[7] !== pt[7]) { pt.set(m); this.ptVer++; }
    let uploaded = !this.dirty;
    const frame = this.frame, st = this.stats, T = renderer.texture.boundTextures;
    for (let k = 0; k < n; k++) {
      const b = B[k];
      if (b.frame !== frame || b.skip) continue;
      // ([CUSTOM 2026-12-05] a worker's batch whose textures the page does not have yet: nothing drawn until it does —
      // remote.js _made)
      if (b.retex && !b.retex()) continue;
      const mesh = b.mn > 0, parts = !mesh && b.pn > 0, verts = !mesh && b.vn > 0;
      if (!mesh && !parts && !verts) continue;
      if (!uploaded) {
        // (the stream program's vertex array must exist before the upload fills its buffers)
        if (!this.svao) this._use(0);
        this._upload(); uploaded = true;
      }
      if (b.erase !== (this.blend !== this.state.blendMode)) {
        this.blend = b.erase ? this.P.BLEND_MODES.ERASE : this.state.blendMode;
        renderer.state.setBlendMode(this.blend);
      }
      // textures (Pixi's own table of what is bound: true across everything else that draws)
      const tb = b.tb;
      for (let i = 0; i < 7; i++) { const t = tb[i]; if (t !== null && T[i] !== t) { renderer.texture.bind(t, i); st.binds++; } }
      if (b.clip && T[UNIT_GROUND] !== b.gtex) renderer.texture.bind(b.gtex, UNIT_GROUND);
      for (let pass = mesh ? 1 : parts ? 2 : 0; pass >= 0; pass = pass === 2 && verts ? 0 : -1) {
        const p = this.cur && this.cur.i === pass ? this.cur : this._use(pass);
        if (p.ptVer !== this.ptVer) { p.ptVer = this.ptVer; gl.uniformMatrix3fv(p.uPT, false, pt); }
        const blk = b.block;
        if (p.block !== blk || p.ver !== blk.ver) { p.block = blk; p.ver = blk.ver; gl.uniform4fv(p.uM, blk.data); st.blocks++; }
        if (p.t !== b.time || p.a !== b.alpha || p.c !== b.clip) { p.t = b.time; p.a = b.alpha; p.c = b.clip; gl.uniform4f(p.uI, b.time, b.alpha, b.clip, 0); }
        if (b.clip && (p.g0 !== b.gn0 || p.g1 !== b.gn1)) { p.g0 = b.gn0; p.g1 = b.gn1; gl.uniform4f(p.uG, b.gn0, b.gn1, 0, 0); }
        if (pass === 0) {
          if (this.vao !== this.svao) { gl.bindVertexArray(this.svao); this.vao = this.svao; }
          gl.drawElements(gl.TRIANGLES, b.vn, this.idxType || gl.UNSIGNED_INT, b.i0 * this.idxB);
        } else {
          const rb = this.recTex[this.recCur].base;
          if (this.recDirty || T[UNIT_REC] !== rb) { this.recDirty = false; renderer.texture.bind(rb, UNIT_REC); }
          if (pass === 2) {
            b.pp[15] = b.p0;
            gl.uniform4fv(p.uP, b.pp);
            if (this.vao !== this.pvao) { gl.bindVertexArray(this.pvao); this.vao = this.pvao; }
            gl.drawArrays(gl.TRIANGLES, 0, b.pn * 6);
          } else {
            const mm = this._mesh(b.instM, p);
            gl.uniform1i(p.uBase, b.m0);
            if (this.vao !== mm.vao) { gl.bindVertexArray(mm.vao); this.vao = mm.vao; }
            gl.drawElementsInstanced(gl.TRIANGLES, mm.nIdx, gl.UNSIGNED_SHORT, 0, b.mn);
          }
        }
        st.draws++;
      }
    }
  }

  destroy() {
    const gl = this.gl;
    if (gl && this.ctx === this.renderer?.CONTEXT_UID) {
      try {
        for (const b of this.bufs || []) gl.deleteBuffer(b);
        if (this.ibuf) gl.deleteBuffer(this.ibuf);
        if (this.svao) gl.deleteVertexArray(this.svao);
        if (this.pvao) gl.deleteVertexArray(this.pvao);
      } catch { /* the context is gone */ }
    }
    for (const t of this.recTex || []) { try { t.base.destroy(); } catch { /* gone */ } }
    this.recTex = null; this.gl = null; this.ctx = -1;
  }
}
