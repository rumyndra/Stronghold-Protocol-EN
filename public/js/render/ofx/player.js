// render/ofx/player.js — [CUSTOM] plays the official battle effect prefabs (render/ofx/core.js simulates them) through
// the battle camera with Pixi meshes and one shared shader that covers the game's particle shaders (main texture with
// tiling / scrolling, distortion, dissolve, colour ramp, mask; additive / alpha / multiply).
//
//   const lib = new OfxLibrary(P, renderer)              loads /assets/ofx/<key>.json and its textures on demand
//   const player = new OfxPlayer(P, lib, { char, ground }) Pixi containers for upright and ground effects
//   const h = player.play(key, prefab, { x, y, z, follow, frame, flip, dir, loop })   → handle (null until loaded)
//   player.update(dt, cam)                                 simulate + draw (cam = render/projection.js Camera)
//   h.stop() / h.kill() / h.move(x, y, z)
//
// Frames: 'char' (default) — the prefab's local axes are the camera-facing frame an operator's effects use in the game
// (x right, y up the screen, z into it), mirrored when `flip`; 'map' — the battle map frame (x = col, y = row, z =
// −height), rotated by `rot` (radians about the vertical axis: an operator's facing); 'dir' — x along the 3D direction
// `dir` (a projectile's flight), y as close to screen-up as possible.

import { MIN_DEPTH as CAM_MIN_DEPTH } from '../projection.js';
import {
  DEG, mat4, compose, mul, xformPoint, xformDir, det3, eulerToQuat, sampleTrack, prepareSystem, Emitter, particleLook,
  sheetFrame, customData, evalKeys, evalCurve, evalGradient,
} from './core.js';
// [CUSTOM 2026-12-01] the effects' own renderer (WebGL 2): one shared vertex stream and record texture a player, a
// particle's quad worked out by the vertex shader — render/ofx/stream.js says what was measured and why
import { OfxStream, SBatch, OFX_FAST } from './stream.js';
export { OFX_FAST };

const BASE = '/assets/ofx/';
/**
 * [CUSTOM 2026-11-26] (owner: "why was it set to ask the server each time if it could use it or not" — "yes") the effects'
 * content hashes (server/http/static.js /data/ofx-hashes.json, fetched once a page): a document or texture with one loads
 * from /assets/~<hash>/ofx/… — the server answers it `immutable`, so the browser uses its copy without asking until the
 * bytes change (the hash, and so the URL, changes with them). Without one (an older server, a file the index has not
 * hashed yet) it loads from its plain URL, revalidated as before.
 */
let HASHES = null;          // { docs: { key: hash }, tex: { name: hash } } once loaded
let hashesPromise = null;
export function loadOfxHashes(fetchFn = globalThis.fetch) {
  if (!hashesPromise) {
    hashesPromise = (async () => {
      try {
        const r = typeof fetchFn === 'function' ? await fetchFn('/data/ofx-hashes.json') : null;
        const j = r && r.ok ? await r.json() : null;
        HASHES = { docs: (j && typeof j.docs === 'object' && j.docs) || {}, tex: (j && typeof j.tex === 'object' && j.tex) || {} };
      } catch { HASHES = { docs: {}, tex: {} }; }
      return HASHES;
    })();
  }
  return hashesPromise;
}
/** The URL of an effect file: content-hashed when its hash is known (only for the default folder). */
export function ofxUrl(base, kind, name, ext) {
  const h = base === BASE && HASHES ? HASHES[kind]?.[name] : null;
  const sub = kind === 'tex' ? 'tex/' : '';
  return h && /^[0-9a-f]{16}$/.test(h) ? `/assets/~${h}/ofx/${sub}${name}${ext}` : `${base}${sub}${name}${ext}`;
}
const TILT = 30 * DEG;
const _qe = [0, 0, 0, 1];   // [CUSTOM 2026-12-01] an Euler track's quaternion (scratch)
const _qy = [0, 0, 0, 1];   // [CUSTOM] rotation_y scratch quaternion                 // battle camera pitch (render/projection.js OFFICIAL.pitch)
const MAX_LIFE = Infinity; // s: [CUSTOM 2026-12-05] (owner: "remove all fixed limits from the game that are listed in settings") no hard stop for a one-shot
// instance (was 12): it plays its own length
// [CUSTOM] (owner's request 2026-11-19: less heat in crowded fast fights, with no cutting anyone notices) the stack rule:
// once STACK_PEAK effects are playing, a one-shot prefab started on a spot that already shows STACK_MAX live copies of
// itself (the same unit followed, or within STACK_R tiles) fades the oldest copy out over STACK_FADE s. Each attack still
// shows its own effect when it lands; what goes is the tail of an old copy under newer ones — additive copies on one spot
// look alike past the third, and each one is its full area of overdraw — the cost a phone heats up on (a headless bench of
// 2026-11-19: 120 attacks/s on three targets went from 298 live effects and 61 ms a frame to 78 and 18 ms, the frames
// side by side alike). Loops (skills, zones, status) never count.
// [CUSTOM] (owner's request 2026-11-22: no effect cutting on a PC) the rule runs only on the 精简 tier (OfxPlayer
// `stackRule`, set by render/app.js from 设置「官方特效」: 'auto' is 精简 on a touch device, 完整 on a desktop — vfx/tier.js)
export const STACK_PEAK = 40;
export const STACK_MAX = 3;
const STACK_R = 0.3;
export const STACK_FADE = 0.12;

// ---------------------------------------------------------------- crc32 (Unity animation binding paths)
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(str) {
  const b = new TextEncoder().encode(str);
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// ---------------------------------------------------------------- shader
const VS = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
attribute vec4 aC1;
attribute vec4 aC2;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
varying vec2 vUV;
varying vec4 vColor;
varying vec4 vC1;
varying vec4 vC2;
void main() {
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV; vColor = aColor; vC1 = aC1; vC2 = aC2;
}`;

// [CUSTOM 2026-11-29] (owner: 120 fps at least on a full, busy board; the Chrome trace of 荒芜拉普兰德's outfit S3 — one
// core 100 % busy, 27 % of it in _meshParticle: every vertex of every mesh particle (her wolves 973 vertices, slashes
// 225, coins 90 each) turned, placed and projected in JavaScript and uploaded, every frame) a mesh-mode particle system
// is drawn INSTANCED: the mesh's vertices go to the GPU once (per mesh, shared), a particle sends 28 floats (its
// model-to-view matrix with the camera folded in, colour, sheet cell, custom data), and this shader does per vertex what
// _meshParticle did — the same sum, in the same order: M·v, the perspective divide (the camera's MIN_DEPTH clamp), the
// stage transform.
//   iA0 / iA1: rows giving k·(view right) and −k·(view up) of the vertex; iA2: its depth; uCenter: the camera's cx, cy.
const VS_INST = `
precision highp float;
attribute vec3 aPos3;
attribute vec2 aMUV;
attribute vec4 aMCol;
attribute vec4 iA0;
attribute vec4 iA1;
attribute vec4 iA2;
attribute vec4 iCol;
attribute vec4 iUV;
attribute vec4 iC1;
attribute vec4 iC2;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform vec2 uCenter;
varying vec2 vUV;
varying vec4 vColor;
varying vec4 vC1;
varying vec4 vC2;
void main() {
  vec4 v = vec4(aPos3, 1.0);
  float d = max(dot(iA2, v), ${CAM_MIN_DEPTH.toFixed(4)});
  vec2 s = uCenter + vec2(dot(iA0, v), dot(iA1, v)) / d;
  // [CUSTOM 2026-12-19] (owner: "that definitely did not look like it lines up" — 异客 S3's border, a 5.8-tile quad laid on the
  // floor, drifted off the floor tiles inside its corners) perspective-correct: the corner's depth d as the clip-space w
  // (xy × d), so the GPU interpolates the texture's UV — and the other varyings — across the quad as the camera sees it;
  // with w 1 the UV ran evenly across each screen triangle and a large flat quad's inner lines slid off the grid
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(s, 1.0)).xy * d, 0.0, d);
  vUV = iUV.xy + iUV.zw * aMUV; vColor = iCol * aMCol; vC1 = iC1; vC2 = iC2;
}`;
/** Floats a mesh vertex (position 3, uv 2, colour 4) and an instance (three rows 12, colour 4, uv 4, custom 8). */
const MESH_VERT = 9, INST = 28;
/** Instanced geometries kept for reuse, per mesh. */
const INST_POOL_MAX = 24;

/** [CUSTOM] the ground-height texture: board tiles covered (cols, rows), steps a tile of height, refresh (s). */
export const GROUND_N = [32, 32];
const GROUND_K = 50;   // (FS #define GROUND_K: the same)
const GROUND_REFRESH = 1;
/** [CUSTOM] A tile height as the ground texture stores it (r: high byte, g: low byte; FS decodes (r·255 + g·255/256) / K − 1). */
export const groundCode = (h) => Math.max(0, Math.min(65535, Math.round((h + 1) * GROUND_K * 256)));

const FS = `
precision mediump float;
#define GROUND_K 50.0
varying vec2 vUV;
varying vec4 vColor;
varying vec4 vC1;
varying vec4 vC2;
uniform sampler2D uMain; uniform vec4 uMainST; uniform vec2 uMainSpeed;
uniform sampler2D uDist; uniform vec4 uDistST; uniform vec2 uDistSpeed; uniform vec2 uDistInt; uniform float uDistOrigin;
uniform sampler2D uDissTex; uniform vec4 uDissST; uniform vec2 uDissSpeed; uniform vec3 uDiss;   // amount, border, custom
uniform sampler2D uDiss2Tex; uniform vec4 uDiss2ST; uniform vec3 uDiss2;   // [CUSTOM] "Dissolve … Double"'s 2nd: amount, border, on
uniform sampler2D uRam; uniform vec4 uRamST; uniform float uRamMask;   // uRamMask: the ramp texture is a mask on its own UV
uniform sampler2D uMask; uniform vec4 uMaskST;
uniform sampler2D uWeight; uniform vec4 uWeightST;
// [CUSTOM 2026-12-04] (owner: the 浊心斯卡蒂 outfit's S3 floor showed a hard rim) Torappu.Fx.FxUVRotation's turns
// (HG_UV_ROTATION: _Rotation0–3, 2 × 2 each — x' = u·r.x + v·r.z, y' = u·r.y + v·r.w — about the tiled UV's centre, before
// its scroll): the main, dissolve, third (ramp / weight) and disturb textures' (matUniforms: m.uvr); the identity elsewhere
uniform vec4 uRotM; uniform vec4 uRotD; uniform vec4 uRotR; uniform vec4 uRotT;
uniform vec4 uHG;       // x: the game's Disturb(CustomData) math, y: its disturb moves the dissolve UV too, z: has a disturb texture,
                        // w: the main / dissolve UVs wrap (frac — the game's Dissolve … UVTween, whatever the texture's wrap mode)
uniform vec4 uTint;
uniform vec4 uFlags;     // x distort, y dissolve, z ramp, w mask
// [CUSTOM 2026-11-28] the animated illustrations' own shaders (Torappu/Particles-L2D/…, read from the compiled D3D11
// programs in the install's shader bundle): uK.x 1 = Disturb2, 2 = Disturb Anchor (AlphaBlend / Add); .y: Anchor's second
// disturb texture is on; .z: its weight texture is on (_WEIGHT_ON); .w > 0: Mask/Erase, its _Strength.
// uKa / uKb — Disturb2: _Noise1Param / _Noise2Param; Anchor: (_AnchorU, _AnchorU_02, _AnchorV, _AnchorV_02) /
// (_IntensityU, _IntensityU_02, _IntensityV, _IntensityV_02). uKt: Anchor's _UVTween.
uniform vec4 uK; uniform vec4 uKa; uniform vec4 uKb; uniform vec4 uKt;
uniform vec2 uMode;      // x: 0 alpha, 1 add, 2 multiply; y: custom vertex streams
uniform float uTime;
uniform float uAlpha;    // [CUSTOM] (owner's report 2026-11-14) the instance's own fade: its unit's stealth (fxAlpha)
uniform float uClip;     // [CUSTOM] a ground mesh's part under the board is not drawn (vC2.xyz: its board point, col / row / height)
uniform sampler2D uGround; uniform vec2 uGroundN;   // [CUSTOM] the board's tile heights (OfxPlayer.groundTexture), cols × rows
vec4 tex(sampler2D s, vec2 uv) { return texture2D(s, vec2(uv.x, 1.0 - uv.y)); }
vec2 wr(vec2 uv) { return uHG.w > 0.5 ? fract(uv) : uv; }
float rne(float x) { float r = floor(x + 0.5); if (r - x == 0.5 && mod(r, 2.0) > 0.5) r -= 1.0; return r; }   // (D3D round_ne)
vec2 rt(vec4 r, vec2 p) { vec2 q = p - 0.5; return vec2(q.x * r.x + q.y * r.z, q.x * r.y + q.y * r.w) + 0.5; }
void main() {
  vec2 off = vec2(0.0);
  vec2 dissOff = vec2(0.0);
  bool cs = uMode.y > 0.5;
  if (uClip > 0.5 && !cs) {
    // [CUSTOM] (owner's report 2026-11-17: Gnosis S2's range frame was cut by a slanted line where it crossed a raised tile)
    // the ground under each pixel, from the tile it lies on — a test per vertex, interpolated across the frame's long
    // border quads, cut them along a diagonal between a raised tile's corner and a low one's
    // [CUSTOM 2026-12-19] (owner: "never cut, stay flat … always visible over the tile") the ground level, not the tile's
    // top: what lies under the floor (深靛's fence foot, 0.16 below it) is still hidden, but a raised tile, a planter or a
    // wall no longer cuts an effect laid on the ground (铃兰 S3's range ring, 安洁莉娜's outfit S3 andi, 异客 S3's border)
    float g = 0.0;
    if (vC2.z - g < -0.01) discard;   // (1/100 tile)
  }
  if (uK.x > 1.5) {
    // [CUSTOM 2026-11-28] Torappu/Particles-L2D/Disturb/Disturb Anchor (…) as compiled: the raw UV is pushed by
    // (disturb.r − anchor) × intensity for each of its two disturb textures (the first scrolls by _UVTween.zw, both
    // faded by the weight texture's rg under _WEIGHT_ON) BEFORE the main tiling, the main texture scrolls by
    // _UVTween.xy, and the dissolve texture is read at the pushed UV
    float d1 = tex(uDist, vUV * uDistST.xy + uDistST.zw + fract(uKt.zw * uTime)).r;
    vec2 o1 = vec2(d1 - uKa.x, d1 - uKa.z);
    vec2 o2 = vec2(0.0);
    if (uK.y > 0.5) { float d2 = tex(uDiss2Tex, vUV * uDiss2ST.xy + uDiss2ST.zw).r; o2 = vec2(d2 - uKa.y, d2 - uKa.w); }
    if (uK.z > 0.5) { vec2 w = tex(uWeight, vUV * uWeightST.xy + uWeightST.zw).rg; o1 *= w; o2 *= w; }
    vec2 o = o1 * uKb.xz + o2 * uKb.yw;
    off = o * uMainST.xy + fract(uKt.xy * uTime);
    dissOff = o * uDissST.xy;
  } else if (uK.x > 0.5) {
    // [CUSTOM 2026-11-28] Torappu/Particles-L2D/Disturb/Disturb2 (…) as compiled: the main UV (after its tiling) is
    // pushed by 0.1 × (noise1.r × _Noise1Param.zw + noise2.g × _Noise2Param.zw), each noise read from _DisturTex at
    // main UV × param.x, scrolled along U by param.y × _Time.x (= t / 20)
    vec2 muv = vUV * uMainST.xy + uMainST.zw;
    float t20 = uTime / 20.0;
    float n1 = tex(uDist, muv * uKa.x + vec2(fract(uKa.y * t20), 0.0)).r;
    float n2 = tex(uDist, muv * uKb.x + vec2(fract(uKb.y * t20), 0.0)).g;
    off = 0.1 * (n1 * uKa.zw + n2 * uKb.zw);
  } else if (uHG.x > 0.5) {
    // Torappu/Particles/Disturb/Disturb(CustomData), as compiled in the game (ucshaders.ab, D3D11): the main UV is
    // pushed by (intensity + custom2.y) × disturb.r × weight.rg — one-sided, faded by the weight texture — and the
    // dissolve UV by the same only with _DisturbInfluenceDissolveUV; custom2.zw scroll the disturb texture
    float dr = uHG.z > 0.5 ? tex(uDist, rt(uRotT, vUV * uDistST.xy + uDistST.zw) + uDistSpeed * uTime + (cs ? vC2.zw : vec2(0.0))).r : 0.0;
    vec2 w = tex(uWeight, rt(uRotR, vUV * uWeightST.xy + uWeightST.zw)).rg;   // (slot 3: the ramp's or the weight's)
    off = (uDistInt + (cs ? vC2.y : 0.0)) * dr * w;
    // [CUSTOM 2026-11-28] (uHG.y is _DisturbInfluenceDissolveUV itself — 0 / 1 in the battle's materials; uKa.x the main
    // UV's own share of the push, _DisturbInfluenceMainUV: 1 but in some of the animated illustrations' materials)
    dissOff = off * uHG.y;
    off *= uKa.x;
    if (cs) dissOff += vC1.zw;   // custom1.zw: the dissolve texture's offset
  } else if (uFlags.x > 0.5) {
    vec4 d = tex(uDist, rt(uRotT, vUV * uDistST.xy + uDistST.zw) + uDistSpeed * uTime);
    // [CUSTOM] Torappu/Particles/Disturb/Disturb Origin as compiled ([uc]shaders.ab): the main UV pushed one way by
    // disturb.r × (_IntensityU, _IntensityV) before the main tiling (so scaled by it)
    off = uDistOrigin > 0.5 ? d.r * uDistInt * uMainST.xy : (d.rg - 0.5) * uDistInt;
  }
  vec2 cuv = uMode.y > 0.5 ? vC1.xy : vec2(0.0);
  vec4 c = tex(uMain, wr(rt(uRotM, vUV * uMainST.xy + uMainST.zw) + uMainSpeed * uTime + off + cuv));
  float mainR = c.r;
  if (uFlags.z > 0.5 && uRamMask > 0.5) {
    // [CUSTOM] (user report 2026-10-24) every Torappu …/Ram/* shader as compiled in the game ([uc]shaders.ab, D3D11:
    // Ram/Add, Ram/AlphaBlend, Ram/Disturb(CustomData)): its _RamTex is no colour ramp read by the main texture's value
    // but a second texture on its own UV (_RamTex_ST), multiplied in on all four channels — Sankta Miksaparato S3's ring under
    // him was a solid white blob through the ramp lookup
    c *= tex(uRam, rt(uRotR, vUV * uRamST.xy + uRamST.zw));
  } else if (uFlags.z > 0.5) {
    // [CUSTOM] the ramp is read along its diagonal at the main texture's value, through its own tiling / offset: the
    // game's ramps run either way (color_64, Yu's fire wall: red edges → white core top to bottom; color_66 left to
    // right) and some are flipped (tiling −1); the middle row alone gave a top-to-bottom ramp one flat colour
    float rv = clamp(c.r, 0.01, 0.99);
    vec4 r = tex(uRam, vec2(rv, rv) * uRamST.xy + uRamST.zw);   // (the texture's own wrap mode, as in Unity)
    c = vec4(r.rgb, c.a * c.r * r.a);
  }
  if (uK.x > 0.5 && uK.x < 1.5) {
    // [CUSTOM 2026-11-28] Disturb2: texture × _MainColor, clamped; of the vertex colour only its alpha counts; the
    // additive one's colour is × the texture's alpha as well (its alpha so counts twice in the blend)
    if (uMode.x > 0.5) c.rgb *= c.a;
    c = clamp(c * vec4(uTint.rgb, uTint.a * vColor.a), 0.0, 1.0);
  } else c *= vColor * uTint;
  if (uFlags.y > 0.5) {
    float amt = uDiss.x + (uMode.y > 0.5 ? vC2.x * uDiss.z : 0.0);
    if (uHG.x > 0.5 || uK.x > 1.5) {
      // the game's edge: linear over the border width, (d − amount) / border
      float d = tex(uDissTex, rt(uRotD, vUV * uDissST.xy + uDissST.zw) + uDissSpeed * uTime + dissOff).r;
      float bw = max(uDiss.y, 0.0001);
      // [CUSTOM 2026-12-10] (owner: "there is a fog looking thing that surrounds her and swirls that ours doesn't have")
      // the programs round amount + 0.5 with round_ne (to the nearest even: 0.5 → 0), so a material at amount 0 adds a
      // whole border width and is not dissolved at all; floor(amount + 1) here added none, and every amount-0 material
      // came out × its dissolve texture — Civilight's Condolence S3 smoke ring (border 1) at about half its strength
      c.a *= clamp((d - amt + bw * (1.0 - rne(amt + 0.5))) / bw, 0.0, 1.0);
    } else {
    float d = tex(uDissTex, wr(rt(uRotD, vUV * uDissST.xy + uDissST.zw) + uDissSpeed * uTime + off)).r;
    c.a *= smoothstep(amt, amt + max(uDiss.y, 0.001), d + 0.0001) * step(0.0001, d - amt + 0.001);
    }
  }
  if (uDiss2.z > 0.5) {
    // [CUSTOM] (owner's report 2026-11-14: Catherine's slash stayed up, unmoving) "Dissolve AB / Add Double": the second
    // dissolve texture cuts the alpha the same way — its clips slide it (_DissolveTex_02_ST offset) to wipe the slash in
    // and out. [ASSUMED] the two dissolves multiply (the compiled shader not read); the edge as the first one's
    float d2 = tex(uDiss2Tex, vUV * uDiss2ST.xy + uDiss2ST.zw).r;
    c.a *= smoothstep(uDiss2.x, uDiss2.x + max(uDiss2.y, 0.001), d2 + 0.0001) * step(0.0001, d2 - uDiss2.x + 0.001);
  }
  if (uFlags.w > 0.5) {
    vec4 m = tex(uMask, vUV * uMaskST.xy + uMaskST.zw);
    c.a *= m.r * m.a;
  }
  // [CUSTOM 2026-11-28] Torappu/Particles-L2D/Mask/Erase as compiled: no colour, alpha (1 − texture.r) × _Strength — what
  // is under it is cut by that much (the batch's ERASE blend)
  if (uK.w > 0.0) c = vec4(0.0, 0.0, 0.0, (1.0 - mainR) * uK.w);
  c.a = clamp(c.a, 0.0, 1.0) * uAlpha;
  if (uMode.x > 1.5) {          // multiply → darken
    float l = dot(c.rgb, vec3(0.333));
    gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - l) * c.a);
  } else if (uMode.x > 0.5) {   // additive
    gl_FragColor = vec4(c.rgb * c.a, 0.0);
  } else {
    // [CUSTOM] (owner's report 2026-11-02: the sleep bubbles were solid white discs) the game draws into an 8-bit target,
    // which clamps a shader's colour to 1 before blending: Torappu/Particles/AlphaBlend's 2 × texture × colour (white
    // water_06, rgb 2) blends as white at its own alpha. Premultiplied here, the unclamped 2 × alpha overshot to white.
    gl_FragColor = vec4(min(c.rgb, vec3(1.0)) * c.a, c.a);
  }
}`;

// ---------------------------------------------------------------- library
/**
 * [CUSTOM] (user report: the first skill / effect of every round was missing) the loaded effect documents and textures,
 * shared by every library of one Pixi namespace and base — a battle's renderer (and its OfxLibrary) is made anew each
 * round, and a fresh cache started each round cold: the first plays came before their files and were dropped.
 */
const SHARED = new WeakMap();   // P → Map(base → { docs, tex })
function sharedCache(P, base) {
  let byBase = P && typeof P === 'object' ? SHARED.get(P) : null;
  if (!byBase) { byBase = new Map(); if (P && typeof P === 'object') SHARED.set(P, byBase); }
  let c = byBase.get(base);
  if (!c) { c = { docs: new Map(), tex: new Map(), lod: null }; byBase.set(base, c); }
  return c;
}

/**
 * [CUSTOM 2026-12-07] (owner: "can you make a low quality setting" — "Sorry not low, lite") 设置「精简特效」 (public/js/graphics.js
 * liteFx): what an effect drops on the light setting — the game's own low-detail version where it has one (its
 * FxLODSetting, tools/ofx/fxlod.py → _lod.json: the parts switched off, the systems' emission × their share; the client
 * applies it when the device's grading turns HIGH_LEVEL_EFFECT off, Effect.OnAllocate → ApplyLowDetail), else ours:
 * the continuous sprays of LITE_BUSY or more live particles at LITE_SHARE of their rate — not their bursts (a ring of
 * lances, a fan of blades: shapes made of a count), nor a trail's or ribbon's particles, nor a sub-emitter's (its parent
 * decides), nor a mesh particle (often one solid shape). → { lod } (the game's) | { own: true } | null
 */
export const LITE_BUSY = 20;
export const LITE_SHARE = 0.5;
export function liteOf(lib, name, pf) {
  const lod = lib && lib.lod && name ? lib.lod[String(name).toLowerCase()] : null;
  if (lod && ((lod.h && lod.h.length) || (lod.p && lod.p.length))) return { lod };
  return pf ? { own: true } : null;
}

/** The most a curve reaches (a constant, a curve's top key × its multiplier, the larger of two). */
function curveTop(c) {
  if (c == null) return 0;
  if (typeof c === 'number') return c;
  const top = (k) => (Array.isArray(k) && k.length ? Math.max(...k.map((x) => (Array.isArray(x) ? x[1] : x?.v ?? 0))) : 1);
  switch (c.m) {
    case 1: return top(c.a) * (c.s ?? 1);
    case 2: return Math.max(top(c.a), top(c.b)) * (c.s ?? 1);
    case 3: return Math.max(c.n ?? 0, c.s ?? 0);
    default: return c.s ?? 0;
  }
}

/** Our own light share of a system (liteOf `own`): LITE_SHARE for a continuous spray of LITE_BUSY+ live particles, else 1. */
export function ownLiteShare(n) {
  const ps = n && n.ps, pr = n && n.pr;
  if (!ps || !n._prep) return 1;
  if (ps.TrailModule && ps.TrailModule.enabled) return 1;
  if (pr && (pr.m_RenderMode === 4 || pr.m_RenderMode === 5)) return 1;
  const em = ps.EmissionModule || {};
  if (em.enabled === 0) return 1;
  const busy = curveTop(em.rateOverTime) * curveTop((ps.InitialModule || {}).startLifetime);
  return busy >= LITE_BUSY ? LITE_SHARE : 1;
}

/**
 * [CUSTOM 2026-12-19] (owner: "that definitely did not look like it lines up" — 异客 S3's border) The cells a side a quad in 3D is
 * drawn in (Instance._quadGrid): one up to a tile a side, then one per half tile, at most 12 — so a large flat
 * quad's texture follows the camera's perspective. `wc`: its four world corners (12 floats).
 */
export function triCells(MW, a, b, c) {
  const d = (p, q) => Math.hypot(MW[p * 3] - MW[q * 3], MW[p * 3 + 1] - MW[q * 3 + 1], MW[p * 3 + 2] - MW[q * 3 + 2]);
  const L = Math.max(d(a, b), d(b, c), d(c, a));
  return L > 1 ? Math.min(8, Math.ceil(L / 0.5)) : 1;
}
/** (the same for a quad in 3D: `wc` its four world corners, 12 floats) */
export function quadCells(wc) {
  const d = (a, b) => Math.hypot(wc[a] - wc[b], wc[a + 1] - wc[b + 1], wc[a + 2] - wc[b + 2]);
  const L = Math.max(d(0, 3), d(3, 6), d(6, 9), d(9, 0));
  return L > 1 ? Math.min(12, Math.ceil(L / 0.5)) : 1;
}

/**
 * [CUSTOM 2026-11-28] A Freeform-Stretching particle's quad on screen (Unity's m_FreeformStretching with Rotate With
 * Stretch, render/ofx/player.js _drawParticles): a billboard of half sizes hw × hh (px) at (cx, cy), its image's right
 * axis pointing back along the travel direction (dx, dy) — the texture's left edge leads — turned by `rz` (radians,
 * clockwise for positive, as every billboard), the pivot (in sizes: +x right, +y up) moving it, then scaled by `k` along
 * the travel about the particle. → `out`: bottom-left, bottom-right, top-right, top-left (the billboards' corner order).
 */
export function freeformQuad(cx, cy, dx, dy, hw, hh, rz, k, pivX, pivY, out) {
  const c = Math.cos(rz), s = Math.sin(rz);
  const rx = -dx * c + dy * s, ry = -dy * c - dx * s;      // the image's right axis, turned
  const bx = dx * s + dy * c, by = dy * s - dx * c;        // its down axis, turned
  const px = pivX * hw * 2, py = -pivY * hh * 2;
  const ox = rx * px + bx * py, oy = ry * px + by * py;
  const SA = [-1, 1, 1, -1], SB = [1, 1, -1, -1];
  for (let i = 0; i < 4; i++) {
    let x = ox + rx * hw * SA[i] + bx * hh * SB[i], y = oy + ry * hw * SA[i] + by * hh * SB[i];
    const along = (x * dx + y * dy) * (k - 1);
    x += along * dx; y += along * dy;
    out[i].x = cx + x; out[i].y = cy + y;
  }
  return out;
}

/**
 * [CUSTOM 2026-11-30] (owner: "Add the 2 togglables for effect and units") 设置「画面预设」 特效实例化 (public/js/graphics.js
 * fxInstancing; render/app.js applyGpuFeatures): mesh particles and plain meshes drawn instanced. A batch picks its way on
 * its first draw and keeps it (Batch.toInstanced), so a change reaches the effects that start after it.
 */
export const OFX_INST = { enabled: true };

/**
 * [CUSTOM 2026-11-28] (owner: "her s3 effect isn't correctly placed") an outfit's effect in place of the operator's: where
 * the operator's prefab root sits at its origin and the outfit's was saved off it, the outfit's root is put at the
 * operator's (battle.js has the story). A copy; the document's prefab is untouched.
 * ([CUSTOM 2026-12-02] here, not in battle.js: the effects' worker — fxWorker.js — builds an outfit's document too.)
 */
export function placedLike(pf, basePf) {
  const r = pf?.nodes?.[0], b = basePf?.nodes?.[0];
  if (!r || !b || !(r.p < 0) || !Array.isArray(r.t) || !Array.isArray(b.t)) return pf || null;
  const off = (t) => t.some((v) => Math.abs(v) > 1e-6);
  if (!off(r.t) || off(b.t)) return pf;
  return { ...pf, nodes: [{ ...r, t: b.t.slice() }, ...pf.nodes.slice(1)] };
}

/**
 * [CUSTOM 2026-12-02] The effect document of a model in an outfit (battle.js _skinDoc, its building moved here as it
 * was): the operator's document `base` with each effect the outfit swaps (`map`: name → the outfit's, a prefab of the
 * operator's swapped-effects document `sd`) pointing at the outfit's prefab, under the key `ck`; `base` itself when the
 * install has no `sd` or none of the outfit's effects.
 */
export function skinDocOf(base, sd, map, ck) {
  let n = 0;
  const prefabs = { ...base.prefabs };
  if (sd) {
    for (const [from, to] of Object.entries(map)) {
      const pf = placedLike(typeof to === 'string' ? sd.prefabs?.[to.toLowerCase()] : null, base.prefabs?.[from.toLowerCase()]);
      if (!pf) continue;
      prefabs[from.toLowerCase()] = pf;
      prefabs[to.toLowerCase()] = pf;
      n++;
    }
  }
  return n ? { ...base, key: ck, prefabs, mats: { ...base.mats, ...sd.mats }, meshes: { ...base.meshes, ...sd.meshes }, clips: { ...base.clips, ...sd.clips } } : base;
}

export class OfxLibrary {
  constructor(P, renderer, base = BASE) {
    this.P = P;
    this.renderer = renderer;
    // [CUSTOM 2026-11-29] mesh particles and plain meshes drawn instanced (Batch.toInstanced). `instancing` false: this
    // library's per-vertex path (the comparison harness); [CUSTOM 2026-11-30] the player's switch is OFX_INST (设置「画面预设」
    // 特效实例化, every library at once) — was localStorage 'sp:ofxinst' read here
    this.instancing = true;
    this.base = base;
    const shared = sharedCache(P, base);
    this.docs = shared.docs;    // key → doc | Promise | null
    this.tex = shared.tex;      // name → { tex, ready, promise }
    this.white = null;
    this.program = null;
    this.blend = null;
    // [CUSTOM] each texture's own wrap mode (tools/ofx/texwrap.py: Unity m_WrapU / V; the ones not Repeat): a clamped
    // texture scrolled off its quad shows nothing past its edge (blaze2 S3's falling streak); drawn with Repeat it wraps
    // round and stays — opaque, lingering after its animation has moved it away
    this.wrap = null;
    // [CUSTOM 2026-12-07] (owner: "Sorry not low, lite") 设置「精简特效」: the game's low-detail versions (liteOf), fetched once a base and shared
    this._shared = shared;
    if (typeof fetch === 'function' && shared.lod === null) {
      shared.lod = fetch(this.base + '_lod.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((j) => {
        shared.lod = j && typeof j === 'object' ? j : {};
        return shared.lod;
      });
    }
    if (typeof fetch === 'function') {
      fetch(this.base + '_wrap.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((j) => {
        this.wrap = j && typeof j === 'object' ? j : {};
        // [CUSTOM 2026-12-10] (owner: "there is no blue circle ring") _wrap.json keeps the game's texture names
        // (cello_sale#12_mask_01) while the exported files and the documents' materials spell '#' as '_'
        // (cello_sale_12_mask_01), so those textures never found their mode and drew with Repeat — Civilight's
        // Condolence S3 range ring wrapped its mask's opaque edge round into a thin bright circle at the rim
        for (const k of Object.keys(this.wrap)) {
          if (k.includes('#')) { const s = k.replace(/#/g, '_'); if (!(s in this.wrap)) this.wrap[s] = this.wrap[k]; }
        }
        for (const [name, e] of this.tex) this._wrapOf(name, e);
      });
    }
  }

  /** The game's low-detail versions (_lod.json) once loaded, else null. */
  get lod() { const l = this._shared && this._shared.lod; return l && !(l instanceof Promise) ? l : null; }

  _wrapOf(name, e) {
    // [CUSTOM 2026-12-19] (owner: "wings of the sankta: death effect has weird square effects") a second picture of one
    // game name is exported as `<name>_<digest>` (export.py, build.py's clash renaming): without an entry of its own it
    // takes its game name's mode
    const w = this.wrap && (this.wrap[name] ?? (/_[0-9a-f]{8}$/.test(name) ? this.wrap[name.slice(0, -9)] : undefined));
    const bt = e && e.tex && e.tex.baseTexture;
    if (!w || !bt || w[0] !== w[1]) return;   // (a texture clamped on one axis only keeps Repeat)
    const W = this.P.WRAP_MODES || {};
    const mode = w[0] === 1 || w[0] === 3 ? (W.CLAMP ?? 33071) : w[0] === 2 ? (W.MIRRORED_REPEAT ?? 33648) : null;
    if (mode != null && bt.wrapMode !== mode) { bt.wrapMode = mode; bt.update?.(); }
  }

  _init() {
    if (this.program) return;
    const P = this.P;
    this.program = P.Program.from(VS, FS, 'ofx');
    this.programInst = P.Program.from(VS_INST, FS, 'ofx-inst');   // [CUSTOM 2026-11-29] mesh particles, instanced
    this.white = P.Texture.WHITE;
    // custom blend modes: additive that leaves the canvas alpha alone (the board shows through the transparent Pixi
    // canvas), premultiplied normal
    const gl = this.renderer?.gl;
    const modes = this.renderer?.state?.blendModes;
    if (gl && modes) {
      const ADD = 40, NORM = 41;
      modes[ADD] = [gl.ONE, gl.ONE, gl.ZERO, gl.ONE];
      modes[NORM] = [gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA];
      this.blend = { add: ADD, normal: NORM };
    } else this.blend = { add: P.BLEND_MODES.ADD, normal: P.BLEND_MODES.NORMAL };
  }

  /** Effect document of an operator (`key` = its charId's last part, e.g. 'aroma'); null when it has none. */
  load(key) {
    if (!key) return Promise.resolve(null);
    const cur = this.docs.get(key);
    if (cur !== undefined) return cur instanceof Promise ? cur : Promise.resolve(cur);
    let failed = false;
    // ([CUSTOM 2026-11-26] a content-hashed URL is kept by the browser as it is; a plain one is revalidated — assets/ is
    // cached a day, effect files get updated) ([CUSTOM 2026-11-30] (owner: "Do 1" — files the phone has are used without waiting on the server) the server's cache policy decides (server/http/files.js SWR_ASSET_CACHE / SWR_LIST_CACHE): a plain one is used at once and checked
    // behind it — was `cache: 'no-cache'`, every effect's first play waiting on the server's answer)
    const pr = (this.base === BASE ? loadOfxHashes() : Promise.resolve(null)).then(() => fetch(ofxUrl(this.base, 'docs', key, '.json')))
     .then((r) => (r.ok ? r.json() : null)).catch(() => { failed = true; return null; }).then((doc) => {
      if (doc) prepareDoc(doc);
      // (an operator without effects — a 404 — stays known as such; a failed request is tried again later: the cache
      // is shared by every round)
      if (failed) this.docs.delete(key); else this.docs.set(key, doc);
      return doc;
    });
    this.docs.set(key, pr);
    return pr;
  }

  doc(key) { const d = this.docs.get(key); return d && !(d instanceof Promise) ? d : null; }

  /**
   * [CUSTOM 2026-12-17] (owner: "Pith strategy gives an operator, this operator always plays a standin effect on his first
   * attack … subsequent attacks are properly loaded") whether the effects' content-hash index (/data/ofx-hashes.json, every
   * document the install's effects were built into) lists document `key`: true / false; undefined until the index is in,
   * for another folder than the default one, or an index without documents (an older server) — then only a fetch tells.
   */
  listed(key) {
    if (this.base !== BASE || !HASHES || !HASHES.docs || !Object.keys(HASHES.docs).length) return undefined;
    return Object.hasOwn(HASHES.docs, key);
  }

  /** [CUSTOM 2026-12-17] Resolves once listed() can answer (the index fetched, or not this library's to have one). */
  listReady() { return this.base === BASE ? loadOfxHashes() : Promise.resolve(null); }

  texture(name) {
    let e = this.tex.get(name);
    if (e) return e;
    const P = this.P;
    e = { tex: null, ready: false };
    this.tex.set(name, e);
    try {
      const bt = P.BaseTexture.from(ofxUrl(this.base, 'tex', name, '.webp'), {   // ([CUSTOM 2026-11-26] content-hashed when known)
        alphaMode: P.ALPHA_MODES?.NPM ?? 0, wrapMode: P.WRAP_MODES?.REPEAT ?? 10497, mipmap: P.MIPMAP_MODES?.OFF ?? 0,
      });
      e.tex = new P.Texture(bt);
      this._wrapOf(name, e);
      if (bt.valid) e.ready = true;
      else {
        e.promise = new Promise((res) => {
          bt.once('loaded', () => { e.ready = true; res(); });
          bt.once('error', () => { e.ready = true; e.tex = null; res(); });
        });
      }
    } catch { e.ready = true; e.tex = null; }
    return e;
  }

  /** Load a prefab's textures; resolves when all are ready. */
  prepare(key, prefab) {
    return this.load(key).then((doc) => {
      const pf = doc?.prefabs?.[prefab];
      if (!pf) return false;
      const waits = [];
      for (const name of pf._tex) { const e = this.texture(name); if (!e.ready && e.promise) waits.push(e.promise); }
      return Promise.all(waits).then(() => true);
    });
  }

  ready(key, prefab) {
    const doc = this.doc(key);
    const pf = doc?.prefabs?.[prefab];
    if (!pf) return false;
    for (const name of pf._tex) { const e = this.tex.get(name); if (!e || !e.ready) return false; }
    return true;
  }
}

// Animated material properties: a clip binds them by (crc32(name) & 0x0FFFFFFF) | (component << 28) — components 0…3 =
// x y z w of a vector (a texture's _ST: tiling x y, offset z w), 4…7 = r g b a of a colour, 0 = a float.
const MAT_PROPS = ['_TintColor', '_MainColor', '_Color', '_MainTex_ST', '_DissolveTex_ST', '_DisturbTex_ST', '_DisturTex_ST',
  '_DissolveTex_01_ST', '_DissolveTex_02_ST', '_Amount_02', '_BorderWidth_01', '_BorderWidth_02',
  '_MaskTex_ST', '_Opacity', '_Alpha', '_Amount', '_Amount_01', '_DissolveIntensity', '_BorderWidth', '_IntensityU',
  '_IntensityV', '_RimPower', '_Cutoff', '_DissolveThreshold', '_UVTween', '_Bloom', '_Edgecolor', '_GlowColor', '_RimCol',
  '_MainUSpeed', '_MainVSpeed'];
let MAT_HASH = null;
export function matAttr(attr) {
  if (typeof attr !== 'string' || attr[0] !== '#') return attr;
  if (!MAT_HASH) { MAT_HASH = new Map(); for (const n of MAT_PROPS) MAT_HASH.set(crc32(n) & 0x0FFFFFFF, n); }
  const h = Number(attr.slice(1)) >>> 0;
  const name = MAT_HASH.get(h & 0x0FFFFFFF);
  if (!name) return attr;
  const c = h >>> 28;
  const comp = c >= 4 ? 'rgba'[c - 4] : (/_ST$|Color$|Col$/.test(name) ? 'xyzw'[c] : '');
  return 'material.' + name + (comp ? '.' + comp : '');
}

/** One-time derived data on a loaded doc: per prefab the texture list, prepared systems, binding hashes. */
function prepareDoc(doc) {
  for (const c of Object.values(doc.clips || {})) {
    if (!c) continue;
    // ([CUSTOM 2026-12-19] (owner: "skadi's sharks are swimming extremely far away from her") a SkinnedMeshRenderer's
    // too: 斯卡蒂 S3's shark (skadi_skill_03_buff Plane001) takes its tint from the clip and fades out 2.2 s into each
    // 7 s loop, after its leap — unread, it stayed, untinted, where the leap ends 2.6 tiles from her until the loop
    // came round)
    for (const tr of c.tracks) if (tr.kind === 'f' && (tr.type === 'MeshRenderer' || tr.type === 'SkinnedMeshRenderer' || tr.type === 'ParticleSystemRenderer' || tr.type === 'TrailRenderer' || tr.type === 'LineRenderer')) tr.attr = matAttr(tr.attr);
  }
  for (const [name, pf] of Object.entries(doc.prefabs || {})) {
    const tex = new Set();
    const nodes = pf.nodes;
    const paths = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      paths[i] = n.p < 0 ? '' : (paths[n.p] ? paths[n.p] + '/' : '') + n.n;
      const mats = [...(n.pr?.mats || []), ...(n.mr?.mats || []), ...(n.tr?.mats || []), ...(n.lr?.mats || [])];
      for (const mk of mats) { const m = mk && doc.mats[mk]; if (m) for (const t of Object.values(m.tex)) tex.add(t.t); }
      if (n.ps) n._prep = prepareSystem(n.ps);
    }
    // animation binding hashes: path relative to each animator node
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n.an) continue;
      const base = paths[i];
      const map = new Map();
      for (let j = 0; j < nodes.length; j++) {
        if (j !== i && !(paths[j].startsWith(base ? base + '/' : '') && (base === '' ? j !== i : true))) continue;
        let rel;
        if (j === i) rel = '';
        else if (base === '') rel = paths[j];
        else if (paths[j].startsWith(base + '/')) rel = paths[j].slice(base.length + 1);
        else continue;
        const h = crc32(rel);
        if (!map.has(h)) map.set(h, j);
      }
      n._bind = map;
    }
    pf._tex = [...tex];
    pf._dur = estimateDuration(doc, pf);
    restDepth(doc, pf);
  }
}

// [CUSTOM] (user report 2026-10-24: 瑕光 S3's wings and horses covered her) Unity draws the transparent renderers of
// one sorting order back to front by camera distance, and an operator's body draws at order 0: an order-0 part placed
// behind the operator (prefab z — into the screen in the camera-facing frame — beyond REST_BEHIND) draws behind her, as
// the order < 0 parts do. Each renderer's depth is taken in the prefab's rest pose, the root's own transform left out
// (the spawner sets it); a mesh by the middle of its bounds, a particle system by its own position.
export const REST_BEHIND = 0.05;
/** Whether a renderer (node `n`, sorting order `so`) draws behind the operator it sorts with. */
// [CUSTOM] (owner's report 2026-11-03: 雷蛇 S1's shield drew behind her) a mesh that wraps the operator — its rest bounds
// reach in front of her as well as behind (common_ignite_defense's dome: z −0.46 … 0.61, centre 0.08) — is a shell
// around her, drawn over her as the game draws it (its parts behind her are the ones the game gives a negative order:
// 余's bubble back); only a part wholly behind her (瑕光's wings) draws behind
export function drawsBehind(n, so, charFrame) { return so < 0 || (so === 0 && charFrame && n._rz > REST_BEHIND && !(n._rlo < -REST_BEHIND)); }
export function restDepth(doc, pf) {
  const W = [];
  const nodes = pf.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const L = mat4();
    if (n.p >= 0) compose(L, n.t, n.q, n.s);
    W[i] = n.p < 0 ? L : mul(mat4(), W[n.p], L);
    const m = n.mr && n.mf ? doc.meshes[n.mf] : null;
    if (m && m.v && m.v.length) {
      const w = W[i];
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < m.v.length; k += 3) {
        const z = w[2] * m.v[k] + w[6] * m.v[k + 1] + w[10] * m.v[k + 2] + w[14];
        if (z < lo) lo = z; if (z > hi) hi = z;
      }
      n._rz = (lo + hi) / 2;
      n._rlo = lo;
    } else { n._rz = W[i][14]; n._rlo = W[i][14]; }
  }
}

function estimateDuration(doc, pf) {
  let d = 0.2;
  for (const n of pf.nodes) {
    if (n.ps) {
      const im = n.ps.InitialModule || {};
      const life = typeof im.startLifetime === 'number' ? im.startLifetime : (im.startLifetime?.s ?? 1);
      const delay = typeof n.ps.startDelay === 'number' ? n.ps.startDelay : (n.ps.startDelay?.s ?? 0);
      d = Math.max(d, delay + (n.ps.lengthInSec || 0) + life);
    }
    if (n.an) for (const ck of n.an) { const c = doc.clips[ck]; if (c) d = Math.max(d, c.len || 0); }
    if (n.tr) d = Math.max(d, (n.tr.m_Time || 0.5) + 0.5);
  }
  return Math.min(d, MAX_LIFE);
}

// ---------------------------------------------------------------- material → uniforms
const DOUBLE_TINT = /^(Legacy Shaders\/Particles\/(Additive|Alpha Blended$|Alpha Blended \(|Multiply)|Torappu\/)/;

/** [CUSTOM] Disturb Anchor's factor on all four channels: 1 + _MainColorACtrl × (_MainColor.a − 1) (matUniforms). */
function anchorFade(f, col) {
  const ctrl = Number.isFinite(f?._MainColorACtrl) ? f._MainColorACtrl : 0;
  return 1 + ctrl * ((col?.[3] ?? 1) - 1);
}

/**
 * [CUSTOM 2026-12-04] (owner: the 浊心斯卡蒂 outfit's S3 floor showed a hard rim) the node's Torappu.Fx.FxUVRotation as
 * its material carries it (tools/ofx/uvrot.py: `uvr` [deg × 4] — 0 = that texture not turned, on a material copy of
 * its own): the turn matrix of each texture — tex1–4 = _Rotation0–3, the main / dissolve / third (ramp or weight) /
 * disturb UV of the shaders that read them (UV_ROT_SHADERS; Ram/Disturb(CustomData)'s HG_UV_ROTATION program: cb
 * $Globals[2–5] onto o1.xy, o1.zw, o3.xy, o3.zw). [ASSUMED] counter-clockwise: [cos, sin, −sin, cos] (180° either way).
 */
// [CUSTOM 2026-12-04] (owner: "If you found a rule that didn't read before, apply to all") every shader of the install
// whose programs read _Rotation0–3 (the client's shader bundles, 2026-12-04: their HG_UV_ROTATION vertex programs'
// ST row → turn row pairs and the parameter blobs' names) — slot 1 _MainTex, 2 _DissolveTex, 3 _RamTex or _WeightTex,
// 4 _DisturbTex in all of them (…CustomData-RT turns no main texture). On any other shader FxUVRotation turns nothing:
// the game has no program to turn it with
export const UV_ROT_SHADERS = new Set(['Torappu/Particles/Ram/Disturb(CustomData)', 'Torappu/Particles/Disturb/Disturb(CustomData)',
  'Torappu/Particles/ZDistort/Disturb(CustomData)', 'Torappu/Particles-L2D/Ram/Disturb(CustomData)',
  'Torappu/Particles-L2D/Disturb/Disturb(CustomData)', 'Torappu/Particles-L2D/Ram/VertexDisturb(CustomData)',
  'Torappu/Particles/Disturb/Disturb(CustomData-RT)']);
export function uvRotations(m) {
  const id = [1, 0, 0, 1];
  const mat = (deg) => {
    if (!deg) return id;
    const r = (deg * Math.PI) / 180, c = Math.round(Math.cos(r) * 1e6) / 1e6 || 0, s = Math.round(Math.sin(r) * 1e6) / 1e6 || 0;
    return [c, s, -s || 0, c];
  };
  // (only the shaders whose programs turn: UV_ROT_SHADERS)
  const a = Array.isArray(m && m.uvr) && UV_ROT_SHADERS.has(m.sh) ? m.uvr : null;
  if (a && /CustomData-RT\)$/.test(m.sh)) return { uRotM: id, uRotD: mat(a[1]), uRotR: mat(a[2]), uRotT: mat(a[3]) };
  return { uRotM: mat(a && a[0]), uRotD: mat(a && a[1]), uRotR: mat(a && a[2]), uRotT: mat(a && a[3]) };
}

export function matUniforms(lib, m) {
  const tx = (k) => m.tex[k] ? lib.texture(m.tex[k].t).tex : null;
  const st = (k) => { const t = m.tex[k]; return t ? [t.s[0], t.s[1], t.o[0], t.o[1]] : [1, 1, 0, 0]; };
  const f = m.f || {}, c = m.c || {};
  const sh = m.sh || '';
  const tint = (c._TintColor || c._MainColor || c._Color || [1, 1, 1, 1]).slice();
  // [CUSTOM 2026-11-28] the animated illustrations' shader family (Torappu/Particles-L2D/…). Most are the battle
  // family's programs under another name (compared program by program in the install's shader bundle: Additive,
  // AlphaBlend, Dissolve AB / Add (+ Double, UVTween, VertexColor Major), Mask, Ram, Rim); its own ones:
  //   Disturb2 (…)            texture × _MainColor (not doubled), two scrolling noise reads push the UV (FS uK.x 1)
  //   Disturb Anchor (…)      see the fragment shader (uK.x 2); _ToggleUseDissolve / _ToggleUseDisturb2 switch its parts
  //   Disturb (AlphaBlend|Add) the battle family's Disturb Origin, to the instruction
  //   Disturb(CustomData)     the battle one's math (the main UV's push × one more factor — not modelled)
  //   Mask/Erase              (1 − texture.r) × _Strength cut out of what is under it
  const l2d = sh.startsWith('Torappu/Particles-L2D/');
  const d2 = l2d && /\/Disturb\/Disturb2 \(/.test(sh);
  const anchorL = l2d && /\/Disturb\/Disturb Anchor \(/.test(sh);
  const erase = sh === 'Torappu/Particles-L2D/Mask/Erase';
  if (DOUBLE_TINT.test(sh) && !/\/Rim\//.test(sh) && !d2 && (c._TintColor || c._MainColor)) for (let i = 0; i < 4; i++) tint[i] *= 2;
  if (/Premultiply/.test(sh)) tint[0] = tint[1] = tint[2] = tint[3] = 1;
  if (f._Opacity != null) tint[3] *= f._Opacity;
  if (f._Alpha != null && /Common/.test(sh)) tint[3] *= f._Alpha;
  const main = tx('_MainTex');
  const dist = tx('_DisturbTex') || tx('_DisturTex');
  const diss = tx('_DissolveTex') || tx('_DissolveTex_01');
  // [CUSTOM] (2026-11-14) "Dissolve … Double": its second dissolve texture (see the fragment shader)
  const diss2 = /\/Dissolve\/Dissolve.* Double/.test(sh) ? tx('_DissolveTex_02') : null;
  const ram = tx('_RamTex');
  const mask = tx('_MaskTex');
  const useDiss = anchorL ? !!diss && f._ToggleUseDissolve > 0 : d2 || erase ? false
    : !!diss && (f._UseDissolveTex == null || f._UseDissolveTex > 0) && !/Cutout/.test(sh);
  const distInt = [f._IntensityU ?? f._DisturbIntensity ?? 0, f._IntensityV ?? f._DisturbIntensity ?? 0];
  const mode = m.bl === 'add' ? 1 : m.bl === 'mul' ? 2 : 0;
  const amount = f._Amount ?? f._DissolveIntensity ?? f._Amount_01 ?? f._DissolveThreshold ?? 0;
  // _UVTween (UV offset per second, × _Time.y, wrapped — the compiled shaders, [uc]shaders.ab): .xy scroll the main
  // texture in "Dissolve … UVTween" and "Disturb Anchor"; .zw the dissolve texture in the former, the disturb texture in
  // the latter (深靛's S2 range flows along itself instead of standing still)
  const tw = /Dissolve.* UVTween$|\/Disturb Anchor$/.test(sh) && Array.isArray(c._UVTween) ? c._UVTween : null;
  const twM = tw ? [tw[0] || 0, tw[1] || 0] : [0, 0], twS = tw ? [tw[2] || 0, tw[3] || 0] : [0, 0];
  const anchor = /\/Disturb Anchor$/.test(sh);
  // [CUSTOM] the game's compiled …/Ram/* shaders: _RamTex a mask on its own UV (see the fragment shader); the
  // Disturb(CustomData) ones take Disturb(CustomData)'s UV / dissolve math and double the colour and the alpha
  // (rgb × 2, alpha × 2 × _Opacity — below)
  const ramMask = /\/Ram\//.test(sh);
  // [CUSTOM] (user report 2026-10-24) Torappu/Particles/Disturb/Disturb Origin as compiled: out = 2 × main × _MainColor ×
  // vertex colour × _MainColor.a on all four channels — its alpha counts twice more than the other Torappu shaders' (瑕光
  // S2's wings, _MainColor alpha 0.53 / 0.43, were 3.5–5× too bright)
  const distOrigin = /\/Disturb\/Disturb Origin$/.test(sh) || l2d && /\/Disturb\/Disturb \((AlphaBlend|Add)\)$/.test(sh);
  if (distOrigin && c._MainColor) { const ca = c._MainColor[3] ?? 1; for (let i = 0; i < 4; i++) tint[i] *= ca; }
  // [CUSTOM] (user report 2026-10-31: 仇白 S3's white streaks on her were far too strong) Torappu/Particles/Disturb/Disturb
  // Anchor as compiled ([uc]shaders.ab, D3D11 fragment): 2 × main × _MainColor × vertex colour, then all four channels ×
  // (1 + _MainColorACtrl × (_MainColor.a − 1)) — with _MainColorACtrl 1 her streaks' alpha 0.604 counts twice
  if ((anchor || anchorL) && c._MainColor) { const k = anchorFade(f, c._MainColor); for (let i = 0; i < 4; i++) tint[i] *= k; }
  const dist2 = anchorL ? tx('_DisturTex_02') : null;
  const vec4 = (v) => (Array.isArray(v) ? [v[0] || 0, v[1] || 0, v[2] || 0, v[3] || 0] : [0, 0, 0, 0]);
  const ramDist = /\/Ram\/Disturb\(CustomData\)$/.test(sh);
  // [CUSTOM 2026-11-28] Ram/Disturb(CustomData)'s compiled program ends `dp2 a, colour.ww, _Opacity.xx` — 2 × alpha ×
  // _Opacity, the alpha doubled like the colour (a backdrop with the family's neutral tint 0.5 / 0.5 is opaque: 佩佩
  // 精英二's wall was half see-through). [CUSTOM 2026-12-08] (owner: "Lappland alter s3 wolf go into enemy unit, aura
  // looks too faint") the battle family's Torappu/Particles/Ram/Disturb(CustomData) as well — both of its programs in
  // [uc]shaders.ab end the same (tools/ofx/shdump.py): its alpha was halved here on an assumption (her S3 ring
  // whitw2_skill_03_mark_02 at half its strength), and is doubled as the game's.
  return {
    uMain: main || lib.white, uMainST: st('_MainTex'), uMainSpeed: [(f._MainUSpeed || 0) + twM[0], (f._MainVSpeed || 0) + twM[1]],
    uDist: dist || lib.white, uDistST: m.tex._DisturbTex ? st('_DisturbTex') : st('_DisturTex'),
    uDistSpeed: [(f._DisturbUSpeed || 0) + (anchor ? twS[0] : 0), (f._DisturbVSpeed || 0) + (anchor ? twS[1] : 0)], uDistInt: dist ? distInt : [0, 0],
    uDissTex: diss || lib.white,
    // (the L2D Anchor's second disturb texture rides in the second dissolve texture's slot: eight samplers is what a
    // WebGL 1 device is sure to have)
    uDiss2Tex: dist2 || diss2 || lib.white, uDiss2ST: anchorL ? st('_DisturTex_02') : st('_DissolveTex_02'), uDiss2: [f._Amount_02 ?? 0, f._BorderWidth_02 ?? 0.1, diss2 ? 1 : 0],
    uK: [d2 ? 1 : anchorL ? 2 : 0, anchorL && dist2 && f._ToggleUseDisturb2 > 0 ? 1 : 0, anchorL && m.tex._WeightTex && (m.kw || []).includes('_WEIGHT_ON') ? 1 : 0, erase ? f._Strength ?? 1 : 0],
    uKa: d2 ? vec4(c._Noise1Param) : anchorL ? [f._AnchorU ?? 0.5, f._AnchorU_02 ?? 0.5, f._AnchorV ?? 0.5, f._AnchorV_02 ?? 0.5]
      : [l2d ? f._DisturbInfluenceMainUV ?? f._DisturbScale ?? 1 : 1, 0, 0, 0],
    uKb: d2 ? vec4(c._Noise2Param) : anchorL ? [f._IntensityU || 0, f._IntensityU_02 || 0, f._IntensityV || 0, f._IntensityV_02 || 0] : [0, 0, 0, 0],
    uKt: anchorL ? vec4(c._UVTween) : [0, 0, 0, 0],
    uDiss: [amount, f._BorderWidth ?? f._BorderWidth_01 ?? 0.05, 1], uDissST: m.tex._DissolveTex ? st('_DissolveTex') : st('_DissolveTex_01'),
    uDissSpeed: [(f._DissolveUSpeed || 0) + (anchor ? 0 : twS[0]), (f._DissolveVSpeed || 0) + (anchor ? 0 : twS[1])],
    uRam: ram || lib.white, uRamST: st('_RamTex'), uMask: mask || lib.white, uMaskST: st('_MaskTex'),
    uWeight: tx('_WeightTex') || lib.white, uWeightST: st('_WeightTex'),
    uRamMask: ramMask ? 1 : 0, uDistOrigin: distOrigin ? 1 : 0,
    uHG: [sh === 'Torappu/Particles/Disturb/Disturb(CustomData)' || sh === 'Torappu/Particles-L2D/Disturb/Disturb(CustomData)' || ramDist ? 1 : 0, l2d ? Math.max(0, f._DisturbInfluenceDissolveUV || 0) : f._DisturbInfluenceDissolveUV > 0 ? 1 : 0, dist ? 1 : 0, tw && !anchor ? 1 : 0],
    ...uvRotations(m), uTint: tint, uFlags: [dist && (distInt[0] || distInt[1]) ? 1 : 0, useDiss ? 1 : 0, ram ? 1 : 0, mask ? 1 : 0],
    // (custom vertex streams: the shader's _HGCUSTOMVERTEXSTREAM_ON variant — its keyword / _HGCustomVertexStream toggle;
    // [CUSTOM] (user report 2026-10-25: 荒芜拉普兰德's S3 slash showed whole, then vanished) a …(CustomData) shader with the
    // toggle off reads no stream: its dissolve is the material's alone — read as on, her slash meshes, which have no
    // stream, took a stray custom value for their dissolve and never wiped)
    uMode: [mode, (m.kw || []).includes('_HGCUSTOMVERTEXSTREAM_ON') || f._HGCustomVertexStream > 0 || (f._HGCustomVertexStream == null && /CustomData/.test(sh)) ? 1 : 0], uTime: 0,
    uClip: 0, uAlpha: 1, uGround: lib.white, uGroundN: [1, 1],
    _baseTint: tint.slice(), _hasMain: !!main,
  };
}

// ---------------------------------------------------------------- draw batch (one Pixi mesh)
/** [CUSTOM 2026-11-28] Floats a vertex in a batch's interleaved upload buffer (Batch._grow). */
const VERT = 16;
/** [CUSTOM 2026-11-28] Finished batches' geometries kept for reuse (Batch), and the largest one kept (vertices). */
const BATCH_POOL_MAX = 192, BATCH_POOL_CAP = 1024;
const so0 = (pr) => pr?.m_SortingOrder ?? 0;

class Batch {
  constructor(P, lib, mat, container, sortKey) {
    this.P = P;
    this.cap = 0;
    this.pos = null; this.uv = null; this.col = null; this.c1 = null; this.c2 = null; this.idx = null;
    this.nv = 0; this.ni = 0;
    const u = matUniforms(lib, mat);
    this.baseTint = u._baseTint;
    this.ok = u._hasMain || mat.bl === 'add';
    delete u._baseTint; delete u._hasMain;
    this.uniforms = u;
    this.cs = u.uMode[1] > 0.5;   // ([CUSTOM 2026-12-01] the material reads the custom vertex streams — verts())
    // [CUSTOM 2026-11-28] (owner: a busy fight bound by the CPU — every attack's effect made new GPU buffers, ~45 a frame)
    // a finished effect's geometry (its GPU buffers and arrays) is kept in a pool and reused by the next effect's batch;
    // the pool holds one reference to it, so destroying a mesh never frees it (Batch.destroy)
    this.lib = lib;
    const pool = lib._batchPool || (lib._batchPool = []);
    const g = pool.pop();
    if (g) {
      Object.assign(this, g);   // geom, bufs, pos, uv, col, c1, c2, idx, inter, cap (its GPU buffers already that large)
      this.fullNext = false;
    } else {
      this.geom = new P.Geometry();
      this._grow(64);
      this.geom.refCount++;   // the pool's reference
    }
    this.shader = new P.Shader(lib.program, u);
    // ([CUSTOM 2026-11-29] its uniform keys are fixed from here: the planned sync of render/app/pixiNoEval.js)
    this.shader.uniformGroup._spFast = true;
    this.mesh = new P.Mesh(this.geom, this.shader);
    this.mesh.eventMode = 'none';
    this.mesh.blendMode = mat.bl === 'add' ? lib.blend.add : lib.blend.normal;
    // [CUSTOM 2026-11-28] an animated illustration's eraser (Torappu/Particles-L2D/Mask/Erase: it cuts what was drawn
    // under it — the picture's ragged lower edge): destination × (1 − its alpha)
    if (mat.sh === 'Torappu/Particles-L2D/Mask/Erase' && P.BLEND_MODES.ERASE != null) this.mesh.blendMode = P.BLEND_MODES.ERASE;
    this.mesh.state.blendMode = this.mesh.blendMode;
    this.mesh.zIndex = sortKey;
    this.skip = mat.bl === 'grab' || mat.bl === 'opaque' && !u.uMain;
    container.addChild(this.mesh);
  }

  _grow(nVerts) {
    const P = this.P;
    let cap = Math.max(64, this.cap);
    while (cap < nVerts) cap *= 2;
    if (cap === this.cap) return;
    const pos = new Float32Array(cap * 2), uv = new Float32Array(cap * 2), col = new Float32Array(cap * 4);
    const c1 = new Float32Array(cap * 4), c2 = new Float32Array(cap * 4), idx = new Uint16Array(Math.min(65535, cap) * 3);
    if (this.pos) { pos.set(this.pos); uv.set(this.uv); col.set(this.col); c1.set(this.c1); c2.set(this.c2); idx.set(this.idx.subarray(0, Math.min(this.idx.length, idx.length))); }
    this.pos = pos; this.uv = uv; this.col = col; this.c1 = c1; this.c2 = c2; this.idx = idx;
    this.cap = cap;
    // [CUSTOM 2026-11-28] (owner: a busy fight bound by the CPU, thousands of small uploads a second) the five vertex
    // streams are packed into ONE interleaved buffer at upload (VERT floats a vertex: position 2, uv 2, colour 4, custom 4,
    // custom 4) — two uploads a batch a frame (vertices, indices) instead of six. The writers keep their own arrays.
    this.inter = new Float32Array(cap * VERT);
    // (the next upload sends the whole capacity once, so the GPU buffer is allocated at that size: later frames, with
    // fewer or more vertices up to it, update it in place instead of re-allocating it every time the count grows)
    this.fullNext = true;
    const g = this.geom;
    if (!this.bufs) {
      this.bufs = { vert: new P.Buffer(this.inter, false, false), idx: new P.Buffer(idx, false, true) };
      const F = P.TYPES.FLOAT, B = VERT * 4;
      g.addAttribute('aVertexPosition', this.bufs.vert, 2, false, F, B, 0).addAttribute('aUV', this.bufs.vert, 2, false, F, B, 8)
        .addAttribute('aColor', this.bufs.vert, 4, false, F, B, 16).addAttribute('aC1', this.bufs.vert, 4, false, F, B, 32)
        .addAttribute('aC2', this.bufs.vert, 4, false, F, B, 48).addIndex(this.bufs.idx);
    } else {
      this.bufs.vert.data = this.inter; this.bufs.idx.data = idx;
    }
  }

  begin() { this.nv = 0; this.ni = 0; this.ninst = 0; }

  /**
   * [CUSTOM 2026-11-29] Draw this batch as instances of one mesh from now on (a mesh-mode particle system: VS_INST).
   * The mesh's vertex and index buffers are made once per mesh and shared (lib._instMesh); the instanced geometry —
   * those plus this batch's own instance buffer — comes from the mesh's pool when a finished effect left one.
   * False when the renderer cannot instance or the mesh cannot be drawn that way (the caller keeps _meshParticle).
   */
  toInstanced(mesh) {
    if (this.instG !== undefined) return !!this.instG;
    this.instG = null;
    const P = this.P, lib = this.lib;
    const nv = mesh && mesh.v ? mesh.v.length / 3 : 0;
    // (lib.instancing === false: the per-vertex path — the comparison harness, a kill switch)
    if (!nv || nv > 2000 || !mesh.i || mesh.i.length < 3 || !lib.programInst || lib.instancing === false || !OFX_INST.enabled || lib.renderer?.geometry?.hasInstance === false) return false;
    const cache = lib._instMesh || (lib._instMesh = new WeakMap());
    let m = cache.get(mesh);
    if (!m) {
      const V = mesh.v, UV = mesh.uv || [], C = mesh.c || null;
      const data = new Float32Array(nv * MESH_VERT);
      for (let k = 0, o = 0; k < nv; k++, o += MESH_VERT) {
        data[o] = V[k * 3]; data[o + 1] = V[k * 3 + 1]; data[o + 2] = V[k * 3 + 2];
        data[o + 3] = UV.length ? UV[k * 2] : 0; data[o + 4] = UV.length ? UV[k * 2 + 1] : 0;
        data[o + 5] = C ? C[k * 4] : 1; data[o + 6] = C ? C[k * 4 + 1] : 1; data[o + 7] = C ? C[k * 4 + 2] : 1; data[o + 8] = C ? C[k * 4 + 3] : 1;
      }
      const nIdx = mesh.i.length - (mesh.i.length % 3);
      m = { vbuf: new P.Buffer(data, true, false), ibuf: new P.Buffer(new Uint16Array(mesh.i.slice ? mesh.i.slice(0, nIdx) : Array.prototype.slice.call(mesh.i, 0, nIdx)), true, true), nIdx, pool: [] };
      cache.set(mesh, m);
    }
    let g = m.pool.pop();
    if (!g) {
      const data = new Float32Array(16 * INST);
      const ibuf = new P.Buffer(data, false, false);
      const geom = new P.Geometry();
      const F = P.TYPES.FLOAT, VB = MESH_VERT * 4, IB = INST * 4;
      geom.addAttribute('aPos3', m.vbuf, 3, false, F, VB, 0).addAttribute('aMUV', m.vbuf, 2, false, F, VB, 12).addAttribute('aMCol', m.vbuf, 4, false, F, VB, 20)
        .addAttribute('iA0', ibuf, 4, false, F, IB, 0, true).addAttribute('iA1', ibuf, 4, false, F, IB, 16, true).addAttribute('iA2', ibuf, 4, false, F, IB, 32, true)
        .addAttribute('iCol', ibuf, 4, false, F, IB, 48, true).addAttribute('iUV', ibuf, 4, false, F, IB, 64, true)
        .addAttribute('iC1', ibuf, 4, false, F, IB, 80, true).addAttribute('iC2', ibuf, 4, false, F, IB, 96, true)
        .addIndex(m.ibuf);
      geom.refCount++;   // the pool's reference (as the plain geometry's: Batch.destroy)
      g = { geom, ibuf, data, cap: 16, full: true };
    }
    this.instG = g; this.instM = m;
    this.uniforms.uCenter = new Float32Array(2);
    this.shader = new P.Shader(lib.programInst, this.uniforms);
    this.shader.uniformGroup._spFast = true;
    this.mesh.shader = this.shader;
    this.mesh.geometry = g.geom;
    return true;
  }

  /** The offset of the next instance's INST floats in `instG.data` (grown as needed). */
  inst() {
    const g = this.instG;
    if (this.ninst >= g.cap) {
      let cap = g.cap; while (cap <= this.ninst) cap *= 2;
      const data = new Float32Array(cap * INST);
      data.set(g.data);
      g.data = data; g.cap = cap; g.ibuf.data = data; g.full = true;
    }
    return (this.ninst++) * INST;
  }

  /** Reserve n vertices; returns the first index (or −1 when the batch is full). */
  verts(n) {
    if (this.nv + n > 65000) return -1;
    if (this.nv + n > this.cap || (this.ni + n * 3) > this.idx.length) this._grow(Math.max(this.nv + n, Math.ceil((this.ni + n * 3) / 3) + 4));
    const i = this.nv; this.nv += n;
    // [CUSTOM 2026-12-01] (found comparing the two drawing paths picture by picture: 死芒's summon's light streaks came
    // out differently the second time the effect played) a material that reads the custom vertex streams, drawn by a
    // writer that has none to give (a mesh, a trail, a ribbon, a line — Unity reads a missing stream as 0), read
    // whatever the vertices' last user left there: the arrays come from a pool since 2026-11-28. Zero until written
    if (this.cs) { this.c1.fill(0, i * 4, (i + n) * 4); this.c2.fill(0, i * 4, (i + n) * 4); }
    return i;
  }

  tri(a, b, c) {
    if (this.ni + 3 > this.idx.length) this._grow(Math.ceil((this.ni + 3) / 3) + 64);
    const I = this.idx; I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c;
  }

  end(time) {
    if (this.instG) {
      // [CUSTOM 2026-11-29] instanced: the instances written this frame (one upload), the mesh's indices
      const g = this.instG, n = this.ninst;
      if (n > 0) { if (g.full) { g.full = false; g.ibuf.update(g.data); } else g.ibuf.update(g.data.subarray(0, n * INST)); }
      g.geom.instanceCount = Math.max(1, n);
      this.mesh.size = this.instM.nIdx;
      this.mesh.visible = n > 0 && !this.skip;
      this.uniforms.uTime = time;
      return;
    }
    const b = this.bufs;
    // [CUSTOM] (owner's request 2026-11-05: lower power) upload only the vertices and indices written this frame — Pixi
    // sends a buffer's whole `data` each update, which was the full capacity (it only grows) for every effect node every
    // frame; an empty batch is not drawn and uploads nothing
    if (this.ni > 0) {
      const nv = this.nv, I = this.inter, pos = this.pos, uv = this.uv, col = this.col, c1 = this.c1, c2 = this.c2;
      for (let v = 0, o = 0; v < nv; v++, o += VERT) {
        const a = v * 2, q = v * 4;
        I[o] = pos[a]; I[o + 1] = pos[a + 1]; I[o + 2] = uv[a]; I[o + 3] = uv[a + 1];
        I[o + 4] = col[q]; I[o + 5] = col[q + 1]; I[o + 6] = col[q + 2]; I[o + 7] = col[q + 3];
        I[o + 8] = c1[q]; I[o + 9] = c1[q + 1]; I[o + 10] = c1[q + 2]; I[o + 11] = c1[q + 3];
        I[o + 12] = c2[q]; I[o + 13] = c2[q + 1]; I[o + 14] = c2[q + 2]; I[o + 15] = c2[q + 3];
      }
      if (this.fullNext) { this.fullNext = false; b.vert.update(I); b.idx.update(this.idx); } else { b.vert.update(I.subarray(0, nv * VERT)); b.idx.update(this.idx.subarray(0, this.ni)); }
    }
    this.mesh.size = this.ni;
    this.mesh.visible = this.ni > 0 && !this.skip;
    this.uniforms.uTime = time;
  }

  destroy() {
    this.mesh.destroy({ children: true });   // (the pool's reference keeps the geometry)
    if (this.instG) {
      const g = this.instG, m = this.instM;
      if (m.pool.length < INST_POOL_MAX && g.cap <= 256) { g.ibuf.data = g.data; m.pool.push(g); } else g.geom.destroy();
      this.instG = null;
    }
    const pool = this.lib._batchPool || (this.lib._batchPool = []);
    if (pool.length < BATCH_POOL_MAX && this.cap <= BATCH_POOL_CAP) {
      const { geom, bufs, pos, uv, col, c1, c2, idx, inter, cap } = this;
      bufs.vert.data = inter; bufs.idx.data = idx;
      pool.push({ geom, bufs, pos, uv, col, c1, c2, idx, inter, cap });
    } else this.geom.destroy();
    this.geom = null;
  }
}

// ---------------------------------------------------------------- instance
/** [CUSTOM 2026-12-19] Vertex k of a skinned mesh in the world: Σ weight × (bone matrix × vertex) over its four bones. */
export function skinPoint(M, mesh, k, x, y, z, out) {
  const bi = mesh.bi, bw = mesh.bw;
  let ox = 0, oy = 0, oz = 0;
  for (let j = 0; j < 4; j++) {
    const w = bw[k * 4 + j];
    if (!w) continue;
    const m = M[bi[k * 4 + j]];
    if (!m) continue;
    ox += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
    oy += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
    oz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
  }
  out[0] = ox; out[1] = oy; out[2] = oz;
  return out;
}
const _v = [0, 0, 0], _v2 = [0, 0, 0], _c = [0, 0, 0, 0], _c2 = [0, 0, 0, 0], _s = [0, 0, 0], _cd = new Float32Array(8), _row = [0, 0, 0, 0];
const _pa = { x: 0, y: 0, s: 1 }, _pb = { x: 0, y: 0, s: 1 }, _pc = { x: 0, y: 0, s: 1 };

/** Unity frame → board point → screen. */
function proj(cam, x, y, z, out) { return cam.project(x, y, -z, out); }

// [CUSTOM 2026-11-29] an animated material property's key ('_MainColor.r') split once, and a material's shader-name
// tests made once (Instance.draw)
const _ovKeys = new Map();
function ovKey(k) {
  let e = _ovKeys.get(k);
  if (!e) {
    const dot = k.lastIndexOf('.');
    const prop = dot > 0 ? k.slice(0, dot) : k, comp = dot > 0 ? k.slice(dot + 1) : '';
    e = { prop, comp, rgba: 'rgba'.indexOf(comp), xyzw: 'xyzw'.indexOf(comp) };
    _ovKeys.set(k, e);
  }
  return e;
}
/**
 * [CUSTOM 2026-12-01] What a batch's animated material properties set (Instance.draw): per property of `ov`, in its
 * order — c 1: the tint's channel `i` × `m` (the Torappu shaders double the colour — DOUBLE_TINT, not a Rim, not
 * Disturb2, not `_Color`: matUniforms); c 2: the tint's alpha as the
 * material's × the value (_Opacity, _Alpha); c 3: the uniform array `a`'s component `i`. A property nothing reads has
 * no entry.
 */
export function ovPlan(ov, u, sf) {
  const plan = [];
  for (const k in ov) {
    const kk = ovKey(k), prop = kk.prop, comp = kk.comp, xyzw = 'xyzw'.indexOf(comp);
    const arr = (a, i) => { if (i >= 0) plan.push({ k, c: 3, a, i, m: 1 }); };
    if (prop === '_TintColor' || prop === '_MainColor' || prop === '_Color') {
      const ci = kk.rgba;
      if (ci >= 0) plan.push({ k, c: 1, a: null, i: ci, m: sf.dbl && prop !== '_Color' ? 2 : 1 });
    } else if (prop === '_Opacity') plan.push({ k, c: 2, a: null, i: 3, m: 1 });
    else if (prop === '_Amount' || prop === '_DissolveIntensity' || prop === '_Amount_01') arr(u.uDiss, 0);
    else if (prop === '_MainTex_ST') arr(u.uMainST, xyzw);
    else if (prop === '_DissolveTex_ST' || prop === '_DissolveTex_01_ST') arr(u.uDissST, xyzw);
    else if (prop === '_DissolveTex_02_ST') arr(u.uDiss2ST, xyzw);
    else if (prop === '_Amount_02') arr(u.uDiss2, 0);
    else if (prop === '_BorderWidth_02') arr(u.uDiss2, 1);
    else if (prop === '_BorderWidth_01') arr(u.uDiss, 1);
    else if (prop === '_DisturbTex_ST' || prop === '_DisturTex_ST') arr(u.uDistST, xyzw);
    else if (prop === '_MaskTex_ST') arr(u.uMaskST, xyzw);
    else if (prop === '_BorderWidth') arr(u.uDiss, 1);
    else if (prop === '_Alpha') plan.push({ k, c: 2, a: null, i: 3, m: 1 });
    // [CUSTOM 2026-11-28] (an animated illustration's Disturb2 layers: their noise parameters are keyed)
    else if ((prop === '_Noise1Param' || prop === '_Noise2Param') && u.uK[0] === 1) arr(prop === '_Noise1Param' ? u.uKa : u.uKb, Math.max('rgba'.indexOf(comp), xyzw));
  }
  return plan;
}

function shFlags(mat) {
  let f = mat._shf;
  if (!f) {
    const sh = mat.sh || '';
    f = {
      dbl: DOUBLE_TINT.test(mat.sh) && !/\/Rim\//.test(mat.sh) && !/\/Disturb\/Disturb2 \(/.test(mat.sh),
      origin: /\/Disturb\/Disturb Origin$/.test(sh),
      l2dDist: /^Torappu\/Particles-L2D\/Disturb\/Disturb \((AlphaBlend|Add)\)$/.test(sh),
      anchor: /\/Disturb\/Disturb Anchor( \(|$)/.test(sh),
    };
    Object.defineProperty(mat, '_shf', { value: f, enumerable: false });
  }
  return f;
}

// [CUSTOM 2026-11-29] scratch of the instanced mesh particles (_instFrame / _meshInstance)
const _qw = new Float64Array(12);   // [CUSTOM 2026-12-07] a clipped quad's corners on the board (_drawParticles)
const _cam = new Float64Array(12), _wd = new Float64Array(9), _lm = new Float64Array(9), _sz = [0, 0, 0], _zero = [0, 0, 0];
/**
 * [CUSTOM 2026-11-29] The camera as three rows over a Unity-frame point (x, y, z, 1) — `proj` above is
 * cam.project(x, y, −z): row 0 = k · (view right), row 1 = −k · (view up), row 2 = depth; the screen point is
 * (cx, cy) + (row 0, row 1) / max(row 2, MIN_DEPTH) (render/projection.js Camera.project). False for anything that is
 * not that camera (a test double with only project()): the caller keeps the per-vertex path.
 */
export function camRows(cam, out) {
  const r = cam && cam._r, u = cam && cam._u, f = cam && cam._f, k = cam && cam._k;
  if (!r || !u || !f || !(k > 0) || !Number.isFinite(cam._px + cam._py + cam._pz + cam.cx + cam.cy)) return false;
  const px = cam._px, py = cam._py, pz = cam._pz;
  out[0] = k * r[0]; out[1] = k * r[1]; out[2] = -k * r[2]; out[3] = -k * (px * r[0] + py * r[1] + pz * r[2]);
  out[4] = -k * u[0]; out[5] = -k * u[1]; out[6] = k * u[2]; out[7] = k * (px * u[0] + py * u[1] + pz * u[2]);
  out[8] = f[0]; out[9] = f[1]; out[10] = -f[2]; out[11] = -(px * f[0] + py * f[1] + pz * f[2]);
  return true;
}

/**
 * [CUSTOM 2026-11-27] (owner: "minimalist has a yellow beam, it looks very low quality even on best settings. is
 * antialiasing not applied or maybe the effect is low quality?") The U coordinate of a trail / ribbon point in texture
 * mode Tile (Unity LineTextureMode / ParticleSystemTrailTextureMode 1): the texture repeats once per world unit (× the
 * material's tiling) — here the distance along the strip from its head, for each point. Tile used to be drawn as
 * RepeatPerSegment (u = the point's index): 至简's attack / skill bolt (malist_attack_trail / malist_skill_trail: a
 * ribbon through particles emitted 20 per tile, its 128 px lightning shangdian_07) squeezed the whole lightning into
 * each 0.05-tile segment — 20 repeats a tile, minified ~25× with no mipmaps, it showed as a dotted, aliased yellow
 * streak at any setting (antialiasing smooths the strip's edges, not the texture on it).
 * @param {number[][]} ws  world points [x, y, z] in strip order
 * @param {boolean} headLast  the head (the emitter's end, U 0) is the last point (else the first)
 */
export function trailTileU(ws, headLast) {
  const n = ws.length, out = new Float32Array(n);
  if (headLast) for (let k = n - 2; k >= 0; k--) out[k] = out[k + 1] + Math.hypot(ws[k][0] - ws[k + 1][0], ws[k][1] - ws[k + 1][1], ws[k][2] - ws[k + 1][2]);
  else for (let k = 1; k < n; k++) out[k] = out[k - 1] + Math.hypot(ws[k][0] - ws[k - 1][0], ws[k][1] - ws[k - 1][1], ws[k][2] - ws[k - 1][2]);
  return out;
}

class Instance {
  constructor(player, doc, pf, opts, lite = null) {
    this.player = player;
    this.doc = doc;
    this.pf = pf;
    this.opts = opts;
    this.t = 0;
    this.life = opts.loop ? Infinity : Math.min(MAX_LIFE, (opts.duration ?? pf._dur) + 0.05);
    this.stopping = false;
    this.dead = false;
    this.anchor = [opts.x || 0, opts.y || 0, -(opts.z || 0)];
    this.at0 = [opts.x || 0, opts.y || 0];   // (where it was started: the stack rule's spot)
    this.fade = -1;                          // (the stack rule: s left of its fade-out; −1 none)
    // [CUSTOM] (user report 2026-10-23: 空弦's S3 arrows all curved alike) the game's ProjectileEffect turns each
    // projectile effect by a random angle up to _randomAngle about its main direction (the flight: tools/ofx/fxmeta.py
    // `ra`): its off-axis parts — the arrow's sideways swerve — point a different way every shot (flipped, foreshortened)
    this.spin = pf.fx?.ra > 0 ? (Math.random() * pf.fx.ra * Math.PI) / 180 : 0;
    this.follow = opts.follow || null;
    // [CUSTOM 2026-12-01] every field an instance can come to hold, set here in one order: update() and draw() read them
    // from ~1,000 instances a frame, and instances that grew their fields in different orders (a follower's `_mz`, a
    // faded one's `fxAlpha` …) were as many object layouts to the engine — every read a dictionary lookup
    this.released = false; this.holdTrail = false; this.fxAlpha = undefined;
    this._mz = null; this._wasAct = null; this._animLen = null; this._q4 = null; this._pq = null; this._pm = null; this._facing = null;
    this._rootDirty = true; this._xfDirty = true; this._ry = 0;
    this._upd = null; this._loopEms = null; this._drawn = null;
    // [CUSTOM 2026-12-01] on the stream path (stream.js) the instance is one display object drawing its renderer nodes
    // itself; else a container of one Pixi mesh a node
    const fast = this.fast = !!(player.stream && OFX_FAST.enabled);
    this.container = fast ? player.stream.node() : new player.P.Container();
    this.container.sortableChildren = true;
    // map-frame effects lie on the ground; the others sort with the units when a depth is given (opts.depth(): a
    // units-layer zIndex — render/units.js unitDepthKey), else they draw above the units
    // (`stand`: a map-frame effect with parts standing up off the ground — 余 S3's fire wall — sorts with the units too)
    const layer = opts.frame === 'map' && !(opts.stand && opts.depth != null && player.units) ? player.ground
      : (opts.depth != null && player.units ? player.units : player.char);
    layer.addChild(this.container);
    // [CUSTOM] (user report 2026-10-17: 余's S3 shield bubble hid her body) the parts the game sorts behind the
    // characters — renderers with a negative sorting order (余's bubble back -3, her flames -1, the wall's ground glow
    // -20 … -40), the characters' own being 0 — draw just behind the unit the effect sorts with
    this.back = null;
    if (layer === player.units) {
      this.back = fast ? player.stream.node() : new player.P.Container();
      this.back.sortableChildren = true;
      layer.addChild(this.back);
    }
    this._depth();
    this.root = mat4();
    this._buildRoot();
    const nodes = pf.nodes;
    // opts.dropRoot: the prefab root's own position is the spawner's to set (a projectile is placed at the bullet): it is
    // dropped; its rotation and scale stay. opts.dropRootZ: only its height (map frame z) — a ground spawn sets that
    // (萨卡兹枯朽战士's death cloud root sits at z 10: ten tiles under the ground, drawn far from it — user report 2026-10-23)
    // [CUSTOM] (owner's report 2026-11-05: 至简's attack showed no projectile) a prefab saved with its ROOT switched off
    // (23 of them: 至简's malist_attack_trail / malist_attack_start, 维吉尔's, 多萝西's bombs …) is switched on when the game
    // plays it (the effect is activated as it spawns; none animates its root's m_IsActive) — only nodes under the root
    // keep their saved off
    this.nodes = nodes.map((n) => ({
      // [CUSTOM] (owner's decision 2026-11-22) opts.planar: every node's depth (char frame z: towards / away from the camera)
      // dropped, the effect drawn in its owner's model plane — a prefab built in front of the model (the elite shimmer,
      // 0.43 tiles towards the camera) otherwise drifts outwards from the screen centre under the perspective camera
      src: n, t: n.p < 0 && opts.dropRoot ? [0, 0, 0] : n.p < 0 && opts.dropRootZ ? [n.t[0], n.t[1], 0] : opts.planar ? [n.t[0], n.t[1], 0] : n.t.slice(), q: n.q.slice(), s: n.s.slice(), on: n.p < 0 || !n.off, act: false, W: mat4(), L: mat4(),
      em: null, batch: null, matOv: null, trail: null,
      // ([CUSTOM 2026-12-01] one layout for every node state — see the instance's fields above)
      mat: null, ptrail: null, ribbon: null, isSub: false, off: false, wmOv: null, _lc: null, _wd: false, _ovp: null,
      // [CUSTOM] (user report 2026-10-25: 荒芜拉普兰德's S3 slash showed whole, then vanished) a MeshRenderer switched off in
      // the prefab (m_Enabled 0: her lap_s3slash01, the white arc the others turn with) draws nothing until an animation
      // turns it on
      enabled: !(n.mr && (n.mr.on === false || n.mr.on === 0)),
    }));
    // [CUSTOM] (user report 2026-10-25: 赤刃明霄陈 S3's dragon head flew 90° off its course) an aimed effect (ANY_DIR — a
    // projectile's, an effect turned to its target: frame 'dir') has its `rotation_z` child turned to the aim in the game,
    // its rest rotation replaced — the prefab's own quarter turn (chen3_skill_03_trail_01, ifrit_attack_01_start, whose
    // flame shot up the screen) is not kept; the aim is the root's here, so the child stands unturned
    // (opts.aimed: a ground effect aimed so — ANY_DIR at GROUND_CENTER: 野鬃's S2 thrust, wildmn_skill_02_start)
    if (opts.frame === 'dir' || opts.aimed) for (const st of this.nodes) if (st.src.n === 'rotation_z') { st.q[0] = 0; st.q[1] = 0; st.q[2] = 0; st.q[3] = 1; }
    const seed = (opts.seed ?? Math.floor(Math.random() * 1e9)) | 0;
    // emitters
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n._prep) {
        const mesh = n.ps.ShapeModule?.mesh ? doc.meshes[n.ps.ShapeModule.mesh] : null;
        this.nodes[i].em = new Emitter(n._prep, seed + i * 7919, mesh);
      }
    }
    // [CUSTOM 2026-12-07] (owner: "Sorry not low, lite") 设置「精简特效」 (liteOf): the game's low-detail version — its parts switched off for good (an
    // animation's m_IsActive key does not bring them back), its systems at their share of the emission — or our thinning
    // of the busy sprays (ownLiteShare; the sub-emitters below are left whole)
    if (lite && lite.lod) {
      for (const [i, name] of lite.lod.h || []) if (nodes[i] && nodes[i].n === name) this.nodes[i].off = true;
      for (const [i, name, pct] of lite.lod.p || []) {
        const em = nodes[i] && nodes[i].n === name ? this.nodes[i].em : null;
        if (em && pct >= 0) { em.lod = pct; em.burstLod = pct; }
      }
    } else if (lite && lite.own) {
      for (let i = 0; i < nodes.length; i++) if (this.nodes[i].em) this.nodes[i].em.lod = ownLiteShare(nodes[i]);
    }
    // sub emitters
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n.sub || !this.nodes[i].em) continue;
      this.nodes[i].em.subs = n.sub.filter((s) => this.nodes[s.e]?.em && (s.type === 0 || s.type === 1)).map((s) => {
        const child = this.nodes[s.e];
        child.isSub = true;
        child.em.stopped = true;
        if (lite && lite.own) child.em.lod = 1;
        return { emitter: child.em, type: s.type, pending: [], deaths: [], W: child.W, count: 1 };
      });
    }
    // renderers
    let order = 0;
    const charFrame = !opts.frame || opts.frame === 'char';
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], st = this.nodes[i];
      const pr = n.pr && n.pr.m_Enabled !== 0 ? n.pr : null;
      const matKey = pr ? pr.mats?.[0] : n.mr ? n.mr.mats?.[0] : n.tr ? n.tr.mats?.[0] : n.lr ? n.lr.mats?.[0] : null;
      const mat = matKey ? doc.mats[matKey] : null;
      if (!mat || mat.bl === 'grab') continue;
      // [CUSTOM] (user report 2026-10-17) render mode None with a ribbon Trails module (夕's 化境 sword trail): the particles
      // are not drawn, the ribbon joining them is — with the renderer's second (trail) material
      if (pr && st.em && pr.m_RenderMode === 5) {
        const tm = n.ps.TrailModule;
        const tmat = tm && tm.enabled && (tm.mode === 1 || tm.mode === 0) ? doc.mats[pr.mats?.[1]] || doc.mats[pr.mats?.[0]] : null;
        if (!tmat || tmat.bl === 'grab') continue;
        const tb = drawsBehind(n, so0(pr), charFrame);
        st.batch = this._batch(tmat, tb && this.back ? this.back : this.container, so0(pr) * 1000 + order++, n);
        st.mat = tmat;
        // [CUSTOM] (user report 2026-10-17) mode 0 (Particles): a trail behind every particle (圣聆初雪 S3's spiral arms —
        // not drawn until then); mode 1 (Ribbon): one strip through them
        if (tm.mode === 0) st.ptrail = tm; else st.ribbon = tm;
        continue;
      }
      if (!pr && !n.mr && !n.tr && !n.lr) continue;
      if (n.mr && !n.mf) continue;
      const so = (pr?.m_SortingOrder ?? n.mr?.so ?? n.tr?.m_SortingOrder ?? 0);
      const behind = drawsBehind(n, so, charFrame);
      st.batch = this._batch(mat, behind && this.back ? this.back : this.container, so * 1000 + order++, n);
      st.mat = mat;
      // [CUSTOM] the official UV-scroll script (tools/ofx/uvscroll.py `uvs`: main x, y; second map name, x, y — texture
      // offset per second): 空弦's S3 streaks and flames run along themselves instead of standing still
      if (n.uvs) {
        const u = st.batch.uniforms;
        u.uMainSpeed = [u.uMainSpeed[0] + (n.uvs[0] || 0), u.uMainSpeed[1] + (n.uvs[1] || 0)];
        const m2 = n.uvs[2];
        if (m2) {
          const v = [n.uvs[3] || 0, n.uvs[4] || 0];
          if (/Dissolve/i.test(m2)) u.uDissSpeed = [u.uDissSpeed[0] + v[0], u.uDissSpeed[1] + v[1]];
          else if (/Distur/i.test(m2)) u.uDistSpeed = [u.uDistSpeed[0] + v[0], u.uDistSpeed[1] + v[1]];
        }
      }
      if (n.tr) st.trail = { pts: [], emitting: n.tr.m_Emitting !== 0 };
    }
    // [CUSTOM 2026-12-01] (owner: the effects' CPU time; the profile of a 1,160-effect crowd: more of it walking every
    // node of every effect three times a frame than simulating particles) the nodes update() and draw() have work
    // for, in node order: those with a particle system or a trail; the looping systems; those with a renderer
    this._upd = []; this._loopEms = []; this._drawn = [];
    for (let i = 0; i < nodes.length; i++) {
      const st = this.nodes[i];
      if (st.em || st.trail || st.ptrail) this._upd.push(i);
      if (st.em && st.em.prep.loop) this._loopEms.push(st.em);
      if (st.batch) this._drawn.push(i);
    }
    // animators
    this.anims = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n.an || !n.an.length || opts.noAnims) continue;   // noAnims: the prefab's animator is another state's (a gather loop)
      const clip = doc.clips[n.an[0]];
      if (!clip) continue;
      const binds = [];
      for (const tr of clip.tracks) {
        const j = n._bind.get(tr.path >>> 0);
        if (j == null) continue;
        // (mk: an animated material property's name, cut from the track's attribute once)
        binds.push({ tr, node: j, mk: tr.kind !== 'pos' && tr.kind !== 'scl' && tr.kind !== 'rot' && tr.kind !== 'eul' && typeof tr.attr === 'string' && tr.attr.startsWith('material.') ? tr.attr.slice(9) : null });
      }
      this.anims.push({ node: i, clip, binds, end: n.an[1] ? doc.clips[n.an[1]] : null });
    }
    this._xfDirty = true;
    this._applyAnims(0);
    this._updateWorld();
    // (a caller may set a node's position / rotation right after play() — battle.js laneWind, dynIllust.js: the first
    // update works every matrix out again; later, touch() says so)
    this._xfDirty = true;
    if (opts.sustain) for (const st of this.nodes) if (st.em) st.em.sustain = true;
    for (const st of this.nodes) if (st.em && st.act && st.em.prep.prewarm) st.em.prewarm(st.W);
  }

  /** A renderer node's batch: the stream's (stream.js SBatch, `key`: the prefab node its uniform block is kept on) or a Pixi mesh. */
  _batch(mat, parent, sortKey, key) {
    if (!this.fast) return new Batch(this.player.P, this.player.lib, mat, parent, sortKey);
    const b = new SBatch(this.player.stream, mat, parent, sortKey);
    b.key = key;
    return b;
  }

  _buildRoot() {
    this._rootDirty = true;   // ([CUSTOM 2026-12-01] _updateWorld: every node's world matrix is worked out again)
    const o = this.opts, a = this.anchor;
    const fl = o.flip ? -1 : 1, sc = o.scale ?? 1;
    if (o.frame === 'map') {
      const q = [0, 0, Math.sin((o.rot || 0) / 2), Math.cos((o.rot || 0) / 2)];
      compose(this.root, a, q, [sc * fl, sc, sc]);
    } else if (o.frame === 'dir' && o.dir) {
      // [CUSTOM] turned in the screen plane only (the direction's angle on screen; the frame stays camera-facing), as a
      // projectile turns in the game: a flat piece drawn facing the camera stays so however steep the shot (跃跃's
      // boomerang wheel stays round when the enemy is close); before, x followed the 3D direction and such pieces tilted
      const [ix, iy, iz] = o.dir;
      const cu = Math.cos(TILT), su = Math.sin(TILT);
      const sr = ix, su2 = iy * cu - iz * su;   // the direction on screen: along camera right (1,0,0) / camera up (0,c,−s)
      const al = Math.hypot(sr, su2) || 1, ca = sr / al, sa = su2 / al;
      const dx = ca, dy = sa * cu, dz = -sa * su;              // x: right turned by the screen angle
      const ux = -sa, uy = ca * cu, uz = -ca * su;             // y: up turned the same
      const zx = 0, zy = su, zz = cu;                          // z: the camera's forward
      const m = this.root;
      if (o.dirAxis === 'y') {
        // [CUSTOM] a prefab built pointing up (its +y = the shot: 空弦's S3 burst): +y along dir, +x away from screen-up
        m[0] = -ux * sc; m[1] = -uy * sc; m[2] = -uz * sc; m[3] = 0;
        m[4] = dx * sc; m[5] = dy * sc; m[6] = dz * sc; m[7] = 0;
      } else if (this.spin) {
        // turned about the flight axis (x) by the effect's random angle: y and z swap into each other
        const cs = Math.cos(this.spin), sn = Math.sin(this.spin);
        m[0] = dx * sc; m[1] = dy * sc; m[2] = dz * sc; m[3] = 0;
        m[4] = (ux * cs + zx * sn) * sc; m[5] = (uy * cs + zy * sn) * sc; m[6] = (uz * cs + zz * sn) * sc; m[7] = 0;
        m[8] = (zx * cs - ux * sn) * sc; m[9] = (zy * cs - uy * sn) * sc; m[10] = (zz * cs - uz * sn) * sc; m[11] = 0;
        m[12] = a[0]; m[13] = a[1]; m[14] = a[2]; m[15] = 1;
        return;
      } else {
        m[0] = dx * sc; m[1] = dy * sc; m[2] = dz * sc; m[3] = 0;
        m[4] = ux * sc; m[5] = uy * sc; m[6] = uz * sc; m[7] = 0;
      }
      m[8] = zx * sc; m[9] = zy * sc; m[10] = zz * sc; m[11] = 0;
      m[12] = a[0]; m[13] = a[1]; m[14] = a[2]; m[15] = 1;
    } else {
      // camera-facing operator frame: rotate −tilt about x; `roll` (radians, counter-clockwise on screen from the facing
      // side, render/units.js muzzlePoint rot) turns it in the screen plane — mirrored with the model
      const h = -TILT / 2, sx = Math.sin(h), cx = Math.cos(h);
      const r = (o.roll || 0) * fl / 2, sz = Math.sin(r), cz = Math.cos(r);
      compose(this.root, a, [sx * cz, -sx * sz, cx * sz, cx * cz], [sc * fl, sc, sc]);
    }
  }

  _depth() {
    const d = this.opts.depth;
    if (d == null) return;
    const v = typeof d === 'function' ? d() : d;
    if (Number.isFinite(v)) {
      this.container.zIndex = v;
      if (this.back) this.back.zIndex = v - 0.02;   // (in front of: unit + 0.01 → behind: unit − 0.01)
    }
  }

  move(x, y, z) { this.anchor[0] = x; this.anchor[1] = y; this.anchor[2] = -z; this._buildRoot(); }
  /** [CUSTOM 2026-12-01] A caller changed a node's `t` / `q` / `s` / `on` itself: the matrices are worked out again (_updateWorld). */
  touch() { this._xfDirty = true; }
  setDir(dir) { this.opts.dir = dir; this._buildRoot(); }

  stop() {
    if (this.stopping) return;
    this.stopping = true;
    for (const st of this.nodes) { if (st.em) st.em.stop(); if (st.trail) st.trail.emitting = false; }
    // the game's finish (tools/ofx/fxmeta.py `fin` / `off`, from the effect's root script): the parts it switches off
    // the moment it finishes go at once with everything under them (_inactiveOnFinish — 深靛's projectile glow, a 5 s
    // particle that otherwise sat on the enemy), the rest plays on for _delayToFinish, then the effect is recycled
    // (深靛's held energies end as they are fired); effects without that script fade out over ≤ 1.5 s as before
    const fx = this.pf.fx;
    if (fx && Array.isArray(fx.off) && fx.off.length) {
      const nodes = this.pf.nodes, off = new Set();
      for (let i = 0; i < nodes.length; i++) {
        const pi = nodes[i].p;
        if (fx.off.includes(nodes[i].n) || (pi >= 0 && off.has(pi))) off.add(i);
      }
      for (const i of off) {
        const st = this.nodes[i];
        if (!st) continue;
        st.off = true;   // (an animation's m_IsActive key does not bring it back)
        this._xfDirty = true;   // ([CUSTOM 2026-12-01] _updateWorld: the active flags again)
        if (st.em) st.em.parts.length = 0;
        if (st.trail) st.trail.pts.length = 0;
      }
    }
    const fin = fx && Number.isFinite(fx.fin) ? Math.max(0, fx.fin) : 1.5;
    this.life = Math.min(this.life, this.t + fin);
  }

  kill() { this.dead = true; }

  /** [CUSTOM] A projectile's effect cleared on arrival (official _clearMainEffectWhenReached): emission stops, its meshes
   *  and lines go at once, its trails fade where they were drawn and its particles live out — for the effect's own
   *  _delayToFinish (else ≤ 1.5 s), its _inactiveOnFinish parts gone at once (stop()). */
  release() { this.released = true; this.stop(); }

  _applyAnims(time) {
    for (const an of this.anims) {
      const clip = an.clip;
      let t = time;
      // [CUSTOM] (user report 2026-10-16) a clip that does not loop plays once and holds its last frame, also in a looping
      // effect (王's S3 aura fades in once: replayed every 0.5 s it blinked)
      if (clip.len > 0) t = clip.loop ? time % clip.len : Math.min(time, clip.len);
      for (const b of an.binds) {
        const st = this.nodes[b.node];
        const tr = b.tr;
        sampleTrack(tr, t, _row);
        // ([CUSTOM 2026-12-01] `_xfDirty`: a position, rotation, scale or active flag is not what it was — _updateWorld
        // has matrices to work out; a clip holding its last frame, or keying materials only, leaves them as they are)
        switch (tr.kind) {
          case 'pos': { const v = st.t; if (v[0] !== _row[0] || v[1] !== _row[1] || v[2] !== _row[2]) { v[0] = _row[0]; v[1] = _row[1]; v[2] = _row[2]; this._xfDirty = true; } break; }
          case 'scl': { const v = st.s; if (v[0] !== _row[0] || v[1] !== _row[1] || v[2] !== _row[2]) { v[0] = _row[0]; v[1] = _row[1]; v[2] = _row[2]; this._xfDirty = true; } break; }
          case 'rot': {
            const l = Math.hypot(_row[0], _row[1], _row[2], _row[3]) || 1, v = st.q;
            const x = _row[0] / l, y = _row[1] / l, z = _row[2] / l, w = _row[3] / l;
            if (v[0] !== x || v[1] !== y || v[2] !== z || v[3] !== w) { v[0] = x; v[1] = y; v[2] = z; v[3] = w; this._xfDirty = true; }
            break;
          }
          case 'eul': {
            const e = eulerToQuat(_row[0], _row[1], _row[2], _qe), v = st.q;
            if (v[0] !== e[0] || v[1] !== e[1] || v[2] !== e[2] || v[3] !== e[3]) { v[0] = e[0]; v[1] = e[1]; v[2] = e[2]; v[3] = e[3]; this._xfDirty = true; }
            break;
          }
          default: {
            const a = tr.attr;
            if (a === 'm_IsActive') { const on = _row[0] > 0.5; if (st.on !== on) { st.on = on; this._xfDirty = true; } }
            else if (a === 'm_Enabled') st.enabled = _row[0] > 0.5;
            else if (b.mk !== null) {
              const mo = st.matOv || (st.matOv = {});
              if (mo[b.mk] === undefined) st._ovp = null;   // (a property not animated until now: draw() plans again)
              mo[b.mk] = _row[0];
            }
            // [CUSTOM] (owner's report 2026-11-15: 德克萨斯 S2's falling sword left its orange trail hanging ~0.5 s) a Trail /
            // Line renderer's animated width (m_Parameters.widthMultiplier — texas_skill_01_hit's clip narrows the `lizi`
            // trail to 0 by 0.4 s, before its 1 s trail time runs out)
            else if (a === 'm_Parameters.widthMultiplier') st.wmOv = _row[0];
            else if (st.em && a.startsWith('InitialModule.startColor.maxColor.')) {
              const ov = st.em.ovr || (st.em.ovr = {});
              const sc = ov.startColor || (ov.startColor = (Array.isArray(st.src.ps.InitialModule.startColor) ? st.src.ps.InitialModule.startColor.slice() : [1, 1, 1, 1]));
              sc['rgba'.indexOf(a.slice(-1))] = _row[0];
            } else if (st.em && a === 'InitialModule.startSize.scalar') (st.em.ovr || (st.em.ovr = {})).startSize = _row[0];
            else if (st.em && a === 'EmissionModule.rateOverTime.scalar') (st.em.ovr || (st.em.ovr = {})).rate = _row[0];
            else if (st.em && a === 'InitialModule.startLifetime.scalar') (st.em.ovr || (st.em.ovr = {})).startLifetime = _row[0];
            else if (st.em && a === 'InitialModule.startSpeed.scalar') (st.em.ovr || (st.em.ovr = {})).startSpeed = _row[0];
          }
        }
      }
    }
  }

  _updateWorld() {
    const nodes = this.nodes;
    // [CUSTOM] official FOUR_DIRECTION effects turn their `rotation_y` child about its y axis to the owner's facing
    // (opts.rotY radians: −π/2 facing up — into the screen, +π/2 facing down); left / right stay mirrored by `flip`
    const ry = this.opts.rotY || 0;
    // [CUSTOM 2026-12-01] (owner: the effects' CPU time) a node's local matrix is composed again only when its position,
    // rotation or scale is not what it was composed from (a clip moved it, a caller set it — compared by value), its
    // world matrix only when that or its parent's changed (the root's: _buildRoot — an effect that follows a unit moves
    // every frame, a hit effect never). The same matrices; every node of every effect was composed and multiplied
    // every frame, most of them to the result they already held.
    // An effect nothing moved — no clip changed a node (_applyAnims: _xfDirty), nobody moved or turned it (_buildRoot) —
    // has nothing to do here: its matrices and active flags stand.
    if (ry !== this._ry) { this._ry = ry; this._xfDirty = true; }
    const xf = this._xfDirty, rootDirty = this._rootDirty !== false;
    if (!xf && !rootDirty) return;
    this._xfDirty = false;
    this._rootDirty = false;
    for (let i = 0; i < nodes.length; i++) {
      const st = nodes[i], p = st.src.p;
      const t = st.t, q = st.q, s = st.s;
      let c = st._lc, dl = false;
      if (!c) { c = st._lc = new Float64Array(11); dl = true; }
      else if (xf) dl = c[0] !== t[0] || c[1] !== t[1] || c[2] !== t[2] || c[3] !== q[0] || c[4] !== q[1] || c[5] !== q[2] || c[6] !== q[3]
        || c[7] !== s[0] || c[8] !== s[1] || c[9] !== s[2] || c[10] !== ry;
      if (dl) {
        c[0] = t[0]; c[1] = t[1]; c[2] = t[2]; c[3] = q[0]; c[4] = q[1]; c[5] = q[2]; c[6] = q[3]; c[7] = s[0]; c[8] = s[1]; c[9] = s[2]; c[10] = ry;
        if (ry && st.src.n === 'rotation_y') {
          const h = ry / 2, ys = Math.sin(h), yc = Math.cos(h);
          _qy[0] = q[0] * yc - q[2] * ys; _qy[1] = q[1] * yc + q[3] * ys; _qy[2] = q[2] * yc + q[0] * ys; _qy[3] = q[3] * yc - q[1] * ys;
          compose(st.L, t, _qy, s);
        } else compose(st.L, t, q, s);
      }
      if (p < 0) { st._wd = dl || rootDirty; if (st._wd) mul(st.W, this.root, st.L); st.act = st.on && !st.off; }
      else { const pn = nodes[p]; st._wd = dl || pn._wd; if (st._wd) mul(st.W, pn.W, st.L); st.act = st.on && !st.off && pn.act; }
    }
  }

  update(dt) {
    dt = this._follow(dt);
    // a one-shot play of a prefab with looping systems: each runs one cycle (≤ 2.5 s), then stops emitting
    if (!this.opts.loop && !this.stopping) {
      const L = this._loopEms;
      for (let k = 0; k < L.length; k++) { const em = L[k]; if (!em.stopped && em.t >= em.delay + Math.min(em.prep.dur, 2.5)) em.stop(); }
    }
    this._sim(dt);
  }

  /**
   * [CUSTOM 2026-12-02] update()'s first part, as it was: the frame's own dt (opts.speed) and where the effect is —
   * what it reads of the unit it follows (its place, a bone or muzzle point, its facing, its alpha, whether it is still
   * there). Its own method because, with the effects simulated in a worker (remote.js), this part runs on the page — the
   * unit views live there — for the page's stand-in of the instance (remote.js Front), which sends on what it changed.
   * → the frame's dt.
   */
  _follow(dt) {
    // opts.speed: the effect's playback speed (an effect that follows its owner's clip speed — PlaybackSpeedFollower)
    if (this.opts.speed > 0) dt *= this.opts.speed;
    // [CUSTOM] opts.settle (game s): a one-shot effect spawned at a bone when its clip starts follows that bone only
    // until the clip's first poses are on screen, then stays where it was put (ofx battle.js _placeFx)
    if (this.follow && this.opts.settle != null) {
      if (this.opts.settle <= 0) { this.follow = null; this.opts.boneRoll = false; } else this.opts.settle -= dt;
    }
    if (this.follow) {
      const f = this.follow;
      // (followDown: a running skill's loop stays with its unit while it is down — 突袭's retreat-and-redeploy — and ends
      // with the skill or the view)
      if (f.destroyed && !this.opts.keepOnDeath) this.stop();
      else if (f.alive === false && !this.opts.keepOnDeath && !this.opts.followDown) this.stop();
      const mz = this._mz || (this._mz = { x: 0, y: 0, z: 0 });
      const m = typeof this.opts.bone === 'function' ? this.opts.bone(mz)
          : this.opts.muzzle && f.muzzlePoint ? f.muzzlePoint(mz, this.opts.muzzle === 'weapon') : null;
      const lift = typeof this.opts.lift === 'function' ? this.opts.lift() : this.opts.lift ?? 0;
      // (ground: under it; a function: a lift that changes — the status-icon slot)
      // ([CUSTOM 2026-12-19] `groundLevel` (render/ofx/battle.js ground spawns): the ground level, z 0, never the unit's tile
      // height — under it, or a flyer's hover)
      const z = this.opts.groundLevel ? (this.opts.ground ? 0 : (f.hover || 0) + lift)
        : this.opts.ground ? (f.z || 0) : (f.z || 0) + (f.hover || 0) + lift;
      if (m && this.opts.boneRoll && Number.isFinite(m.rot)) {
        this.opts.roll = m.rot + (this.opts.rollOffset || 0);
        // [CUSTOM] (user report 2026-10-15) mirrored with the model as it is now: an operator that turns to her target
        // (空弦) mid-skill carried her weapon effects on the old side
        this.opts.flip = (f._flipNow || f.visFacing || f.facing || 1) < 0;
      }   // [CUSTOM] turns with the weapon bone
      else if (this.opts.faceFollow) this.opts.flip = (f._flipNow || f.visFacing || f.facing || 1) < 0;   // [CUSTOM] official face follower
      const at = !m && typeof this.opts.at === 'function' ? this.opts.at() : null;   // [CUSTOM] a point it is kept at (the status-icon slot)
      if (m) this.move(m.x, m.y, m.z);
      else if (at) this.move(at.x, at.y, at.z);
      else if (Number.isFinite(f.x)) this.move(f.x + (this.opts.ground ? 0 : f.hoverX || 0) + (this.opts.dx || 0), f.y + (this.opts.ground ? 0 : f.hoverY || 0) + (this.opts.dy || 0), z);
      // [CUSTOM] (owner's report 2026-11-14) an effect its unit holds fades with the unit under 隐匿 (units.js fxAlpha);
      // not the 隐匿 effect itself (opts.keepAlpha: ofx battle.js stealthFx)
      if (!this.opts.keepAlpha) {
        const a = typeof f.fxAlpha === 'number' ? f.fxAlpha : 1;
        // (its meshes draw with their own shader: Pixi's container alpha does not reach them — uAlpha in draw())
        this.fxAlpha = a;
      }
    }
    return dt;
  }

  /** (update()'s second part, as it was: the clips, the node matrices, the particle systems and trails, the end) */
  _sim(dt) {
    if (this.fade >= 0) { this.fade -= dt; if (this.fade <= 0) { this.dead = true; return; } }
    this.t += dt;
    this._depth();
    this._applyAnims(this.t);
    // (one array per instance, reused every frame; [CUSTOM 2026-12-01] the active flags can only change when a clip or
    // stop() changed a node — _xfDirty: without that they are what they were, and nothing is copied)
    const nodes = this.nodes, mayAct = this._xfDirty || (this.opts.rotY || 0) !== this._ry;
    const wasAct = this._wasAct || (this._wasAct = []);
    if (mayAct) for (let i = 0; i < nodes.length; i++) wasAct[i] = nodes[i].act;
    this._updateWorld();
    let alive = false;
    const U = this._upd;
    for (let k = 0; k < U.length; k++) {
      const i = U[k], st = nodes[i];
      if (!mayAct) wasAct[i] = st.act;
      if (st.em) {
        if (st.act && !wasAct[i] && this.t > dt && !st.isSub) {   // (re)activated by an animation: restart the system
          st.em.t = 0; st.em.emitAcc = 0; st.em.burstOwed = null; st.em.bursts.forEach((b) => { b.done = 0; b.loop = undefined; });
          if (!this.stopping) st.em.stopped = false;
        }
        // [CUSTOM] (user report 2026-10-24) switched off by an animation's m_IsActive key (itself or a parent): as in
        // Unity, its particles go with it — 深巡 S2's dart `bullet`, a 5 s particle her clip switches off at 0.47 s, sat
        // at the end of its path for 5 s more
        if (!st.act && wasAct[i] && !st.isSub && !st.off) st.em.parts.length = 0;
        if (st.act || st.isSub) st.em.step(dt, st.W);
        else if (st.em.parts.length) st.em.step(dt, st.W);
        if (!st.em.done) alive = true;
        if (st.act && st.em.playing && !st.isSub && !st.em.stopped && st.src.ps.looping && this.opts.loop) alive = true;
      }
      if (st.trail) { this._trailStep(st, dt); if (st.trail.pts.length > 1) alive = true; }   // a fading trail still shows
      if (st.ptrail) this._ptrailStep(st);
    }
    if (this.anims.length) {
      if (this._animLen == null) this._animLen = Math.max(...this.anims.map((a) => a.clip.len || 0));   // (fixed per instance)
      if (this.t < this._animLen) alive = true;
    }
    if (this.opts.loop && !this.stopping) alive = true;
    if (this.t >= this.life || (!alive && this.t > 0.1)) this.dead = true;
  }

  _trailStep(st, dt) {
    const tr = st.src.tr, T = Math.max(0.02, tr.m_Time || 0.5);
    const pts = st.trail.pts;
    // [CUSTOM] (owner's request 2026-11-02) after the battle (player.holdTrails) 赤刃明霄陈's dragon keeps the length it had:
    // its body stays where it was instead of catching up to its head — [CUSTOM 2026-11-23] (owner: "i am aware of the static
    // streak bug on end screens and i want that gone from everything … chen's dragon stays frozen") that one only (ofx
    // battle.js drones: `holdTrail`); every other trail goes on following its effect and fading as it does in the battle
    if (this.player.holdTrails && this.holdTrail) return;
    for (const p of pts) p.age += dt;
    while (pts.length && pts[0].age > T) pts.shift();
    if (st.trail.emitting && st.act) {
      const x = st.W[12], y = st.W[13], z = st.W[14];
      const last = pts[pts.length - 1];
      const md = tr.m_MinVertexDistance ?? 0.1;
      // a new point once the head is minVertexDistance from the last one placed; the placed points stay where they
      // were (the head itself is always drawn: _drawTrail). [CUSTOM] (user report 2026-10-17) the last point used to be
      // dragged along with the head while it moved less than that a frame: at 1× speed or slower 空弦's S3 arrow — a
      // trail renderer and nothing else — never grew a streak and showed as a blob
      // [CUSTOM 2026-12-19] (owner: "skadi non alter: has weird red streaks during s3 attack swings" — "it being straight
      // and out under her like that is obviously wrong") the distance is from the last point PLACED, whether or not it
      // has expired since (Unity's): a trail that stands still is left with no points. An empty list used to place a
      // new one at once, so a still head always kept a fresh point — her S3 shark's red trail, invisible while the shark
      // rests at the end of its path, kept one there, and when the loop moved the shark back (and the trail showed
      // again) it was joined to that point by a straight red streak under her
      const lp = st.trail.lp || last;
      if (!lp || Math.hypot(x - lp.x, y - lp.y, z - lp.z) >= md) { const p = { x, y, z, age: 0 }; pts.push(p); st.trail.lp = p; }
    }
  }

  draw(cam) {
    const vh = cam.viewH || cam.height || 800;
    const D = this._drawn;
    for (let k = 0; k < D.length; k++) {
      const i = D[k], st = this.nodes[i];
      const b = st.batch;
      if (!b) continue;
      b.begin();
      b.uniforms.uAlpha = (this.fxAlpha ?? 1) * (this.fade >= 0 ? this.fade / STACK_FADE : 1);
      const n = st.src;
      // animated material properties
      const ov = st.matOv;
      const tint = b.uniforms.uTint, bt = b.baseTint;
      tint[0] = bt[0]; tint[1] = bt[1]; tint[2] = bt[2]; tint[3] = bt[3];
      if (ov) {
        // ([CUSTOM 2026-11-29] the keys' split and the shader-name tests are remembered — ovKey / shFlags: they ran, as
        // string work and four regular expressions, for every animated property of every node, every frame)
        const sf = shFlags(st.mat);
        b.dyn = true;   // ([CUSTOM 2026-12-01] stream.js: an animated material packs its own uniform block each frame)
        // ([CUSTOM 2026-12-01] what each animated property sets is found once (ovPlan — the rules that were tested here
        // as a chain of string comparisons for every property of every animated node, every frame) and applied from the
        // plan, in the properties' own order; a property animated for the first time plans again (_applyAnims))
        const plan = st._ovp || (st._ovp = ovPlan(ov, b.uniforms, sf));
        for (let j = 0; j < plan.length; j++) {
          const e = plan[j], v = ov[e.k];
          if (e.c === 1) tint[e.i] = v * e.m;
          else if (e.c === 2) tint[3] = bt[3] * v;
          else e.a[e.i] = v;
        }
        // Disturb Origin: 2 × _MainColor × _MainColor.a on all four (matUniforms) — an animated colour keeps that
        // (瑕光 S2's wings fade by their _MainColor.a)
        // [CUSTOM] (owner's report 2026-11-14: 歌蕾蒂娅 S3's whirlpool a thick white ring, not see-through) once an animated
        // colour reached the material's own value (her fade-in's last key) it was left at the loop's plain 2 × colour —
        // the extra × alpha dropped, 1.7× too strong: the formula holds whenever the colour is animated
        const animCol = ov['_MainColor.r'] != null || ov['_MainColor.g'] != null || ov['_MainColor.b'] != null || ov['_MainColor.a'] != null;
        if (animCol && sf.origin) {
          const c = (st.mat.c && st.mat.c._MainColor) || [1, 1, 1, 1];
          const col = [0, 1, 2, 3].map((i) => ov['_MainColor.' + 'rgba'[i]] ?? c[i] ?? 1);
          for (let i = 0; i < 4; i++) tint[i] = 2 * col[i] * col[3];
        }
        // [CUSTOM 2026-11-28] (the animated illustrations' Disturb (AlphaBlend / Add): the same program — matUniforms)
        if (animCol && sf.l2dDist) {
          const c = (st.mat.c && st.mat.c._MainColor) || [1, 1, 1, 1];
          const col = [0, 1, 2, 3].map((i) => ov['_MainColor.' + 'rgba'[i]] ?? c[i] ?? 1);
          for (let i = 0; i < 4; i++) tint[i] = 2 * col[i] * col[3];
        }
        // Disturb Anchor: 2 × _MainColor × (1 + _MainColorACtrl × (_MainColor.a − 1)) on all four, the animated colour too
        if (animCol && sf.anchor) {
          const c = (st.mat.c && st.mat.c._MainColor) || [1, 1, 1, 1];
          const col = [0, 1, 2, 3].map((i) => ov['_MainColor.' + 'rgba'[i]] ?? c[i] ?? 1);
          const k = anchorFade(st.mat.f, col); for (let i = 0; i < 4; i++) tint[i] = 2 * col[i] * k;
        }
      }
      if (st.ptrail) this._drawPTrails(cam, st, b);
      else if (st.ribbon) { if (st.em.parts.length > 1) this._drawRibbon(cam, st, b); }
      else if (st.act && st.enabled !== false) {
        if (n.pr && st.em) this._drawParticles(cam, st, b, vh);
        else if (n.mr && n.mf) { if (!this.released) this._drawMesh(cam, st, b); }
        else if (n.lr) { if (!this.released) this._drawLine(cam, st, b); }
      }
      if (st.trail) this._drawTrail(cam, st, b);
      else if (!st.ribbon && n.pr && st.em && !st.act && st.em.parts.length) this._drawParticles(cam, st, b, vh);
      b.end(this.t);
    }
  }

  _drawParticles(cam, st, b, vh) {
    const em = st.em, prep = em.prep, pr = st.src.pr;
    const parts = em.parts;
    if (!parts.length) return;
    const mode = pr.m_RenderMode ?? 0;
    const align = pr.m_RenderAlignment ?? 0;
    const W = st.W;
    const flipSign = det3(W) < 0 ? -1 : 1;
    const useCustom = b.uniforms.uMode[1] > 0.5;
    const uv = prep.uv && prep.uv.enabled !== 0 ? prep.uv : null;
    const tx = uv ? (uv.tilesX || 1) : 1, ty = uv ? (uv.tilesY || 1) : 1;
    const maxPx = (pr.m_MaxParticleSize ?? 0.5) * vh;
    const mesh = mode === 4 ? (this.doc.meshes[pr.meshes?.[0]] || null) : null;
    // [CUSTOM 2026-11-28] Mesh mode with no mesh assigned in the prefab (the exporter's `nomesh`): nothing to draw
    if (mode === 4 && !mesh && pr.nomesh) return;
    // world scale of the system (hierarchy scaling)
    const wsx = Math.hypot(W[0], W[1], W[2]), wsy = Math.hypot(W[4], W[5], W[6]);
    // Unity ScalingMode: Hierarchy (0) — the world scale; Local (1) — the system's OWN transform scale, its parents'
    // ignored; Shape (2) — none on the particles. [CUSTOM] (user report 2026-10-17: 圣聆初雪 S3's wind spirals, mesh
    // particles under a 0.38 / 0.45 scale in Local mode, were drawn 2.6× too big — Local ignored every scale)
    const own = st.s ? (Math.abs(st.s[0]) + Math.abs(st.s[1])) / 2 : 1;
    const sizeScale = prep.scaling === 0 ? (wsx + wsy) / 2 : prep.scaling === 1 ? own : 1;
    const wInv = 1 / (((wsx + wsy) / 2) || 1);   // W's directions without its scale (the particle sizes carry theirs)
    const order = pr.m_SortMode === 3 ? -1 : 1;
    const n = parts.length;
    // [CUSTOM 2026-12-01] on the stream path a particle is a record and its quad the vertex shader's work (stream.js
    // VS_PART — this function's rules, corner by corner): what stays here is the particle's look and its place
    // [CUSTOM 2026-12-07] (owner: "passenger s3 border looks off grid" — "okay") a flat quad of a map-frame effect whose
    // material depth-tests (ZTest LEqual: 异客 S3's pasngr_skill_03_range `biankuang` border, laid at the target's ground)
    // is hidden where it runs under a raised tile, as the game's depth test hides it — as the map-frame meshes already
    // were (_meshClips): drawn here with each corner's board point (vC2) instead of on the stream's particle path. Over
    // the planters and the operator row beside the road its lines showed on their tops, off the tiles' edges.
    // [CUSTOM 2026-12-08] (owner: "Civilight eterna 's s3, the orbiting birds, are flickering sometimes … when it flew past
    // the blue box … the tiles with height") not a stretched particle (mode 1): only the 3D-quad branch below writes the
    // corners' board points, so a stretched Local-aligned system with a depth-testing material — 魔王's epoque#50 S3
    // birds (wuya01 `flower`: freeform, alignment Local, ZTest LEqual) — drew with the ground test on and stale corners
    // in vC2, and the birds were cut away wherever those stale points fell under a raised tile, a box or a model
    const clipQ = mode !== 4 && mode !== 1 && (mode === 2 || mode === 3 || align === 1 || align === 2) && !!st.mat && this._meshClips(st, b);
    if (mode !== 4) {
      b.uniforms.uClip = clipQ ? 1 : 0;
      if (clipQ) { const gt = this.player.groundTexture(); if (gt) { b.uniforms.uGround = gt.tex; b.uniforms.uGroundN = gt.n; } else b.uniforms.uClip = 0; }
    }
    if (b.gpu && !(mode === 4 && mesh) && !clipQ && camRows(cam, _cam)) {
      const kind = mode === 1 ? 1 : (mode === 2 || mode === 3 || align === 1 || align === 2) ? 2 : 0;
      const negZ = kind === 2 && mode === 0 && align === 2;   // (a Local-aligned billboard's turn: see below)
      const piv = pr.m_Pivot, pp = b.pp;
      pp[0] = kind; pp[1] = align; pp[2] = maxPx; pp[3] = flipSign;
      pp[4] = piv ? piv[0] || 0 : 0; pp[5] = piv ? piv[1] || 0 : 0; pp[6] = pr.m_LengthScale ?? 2; pp[7] = pr.m_VelocityScale ?? 0;
      pp[8] = W[0] * wInv; pp[9] = W[1] * wInv; pp[10] = W[2] * wInv; pp[11] = pr.m_FreeformStretching ? 1 : 0;
      pp[12] = W[4] * wInv; pp[13] = W[5] * wInv; pp[14] = W[6] * wInv; pp[15] = 0;
      pp[16] = W[8] * wInv; pp[17] = W[9] * wInv; pp[18] = W[10] * wInv; pp[19] = mode;
      // (a record: 4 texels; then the custom data's 2 and the velocity's 1 where the system has them — [CUSTOM 2026-12-31]
      // every particle's under 省电模式's half rate (player.coast, render/animRate.js): pp[23] the seconds the vertex shader
      // carries the particle on along it, 0 here, set by the page on the frames between (remote.js _coast); −1: none)
      const vel = kind === 1 || this.player?.coast === true;
      const texels = 4 + (useCustom ? 2 : 0) + (vel ? 1 : 0), vo = useCustom ? 24 : 16;
      pp[20] = texels; pp[21] = useCustom ? 4 : 0; pp[22] = vo / 4; pp[23] = vel ? 0 : -1;
      const world = prep.world, flip = pr.m_Flip;
      for (let k = 0; k < n; k++) {
        const p = parts[order > 0 ? k : n - 1 - k];
        const lt = particleLook(prep, p, _c, _s);
        if (_c[3] <= 0.003) continue;
        if (world) { _v[0] = p.p[0]; _v[1] = p.p[1]; _v[2] = p.p[2]; }
        else xformPoint(W, p.p[0], p.p[1], p.p[2], _v);
        let u0 = 0, v0 = 0, u1 = 1, v1 = 1;
        if (uv) {
          const f = sheetFrame(prep, p, lt);
          const col = f % tx, row = Math.floor(f / tx);
          u0 = col / tx; u1 = (col + 1) / tx; v1 = 1 - row / ty; v0 = 1 - (row + 1) / ty;
        }
        if (flip) { if (flip[0] > 0 && p.rnd < flip[0]) { const t = u0; u0 = u1; u1 = t; } if (flip[1] > 0 && p.rnd2 < flip[1]) { const t = v0; v0 = v1; v1 = t; } }
        const o = b.part(texels), R = b.recs;
        R[o] = _v[0]; R[o + 1] = _v[1]; R[o + 2] = _v[2]; R[o + 3] = negZ ? -p.r[2] : p.r[2] * flipSign;
        R[o + 4] = _s[0] * sizeScale; R[o + 5] = _s[1] * sizeScale; R[o + 6] = p.r[0]; R[o + 7] = p.r[1];
        R[o + 8] = _c[0]; R[o + 9] = _c[1]; R[o + 10] = _c[2]; R[o + 11] = _c[3];
        R[o + 12] = u0; R[o + 13] = v0; R[o + 14] = u1; R[o + 15] = v1;
        if (useCustom) { customData(prep, p, lt, _cd); for (let j = 0; j < 8; j++) R[o + 16 + j] = _cd[j]; }
        if (vel) {
          if (world) { R[o + vo] = p.sv[0]; R[o + vo + 1] = p.sv[1]; R[o + vo + 2] = p.sv[2]; }
          else { xformDir(W, p.sv[0], p.sv[1], p.sv[2], _v2); R[o + vo] = _v2[0]; R[o + vo + 1] = _v2[1]; R[o + vo + 2] = _v2[2]; }
        }
      }
      return;
    }
    // [CUSTOM 2026-11-29] a mesh-mode system alone in its batch is drawn instanced (Batch.toInstanced, VS_INST)
    const inst = mode === 4 && mesh && !st.trail && !st.ptrail && !st.ribbon && camRows(cam, _cam) ? b.toInstanced(mesh) : false;
    if (inst) { b.uniforms.uCenter[0] = cam.cx; b.uniforms.uCenter[1] = cam.cy; }
    // [CUSTOM 2026-12-06] (owner: "mountain's normal attacks have a thing very high above him, using outfit") a mesh
    // particle's frame by its renderer's alignment, as Unity's: View (0) faces the camera plane — the mesh's x along the
    // screen's right (mirrored with the owner, as the view billboards' roll), y up the screen, z away from the camera
    // (vfx/geom.js, the other renderer, did so already). Drawn in the system's own axes, 山's Dark Cloud (boc#3) hit
    // `lang` — a 0.05-wide wave mesh at size 100, turned so its x runs up — stood 5 tiles tall above the target
    if (mode === 4 && mesh) this._instFrame(W, !prep.world || st_alignLocal(prep), align === 0 ? flipSign : 0);
    for (let k = 0; k < n; k++) {
      const p = parts[order > 0 ? k : n - 1 - k];
      const lt = particleLook(prep, p, _c, _s);
      if (_c[3] <= 0.003) continue;
      if (prep.world) { _v[0] = p.p[0]; _v[1] = p.p[1]; _v[2] = p.p[2]; }
      else xformPoint(W, p.p[0], p.p[1], p.p[2], _v);
      const sx = _s[0] * sizeScale, sy = _s[1] * sizeScale;
      // uv rect
      let u0 = 0, v0 = 0, u1 = 1, v1 = 1;
      if (uv) {
        const f = sheetFrame(prep, p, lt);
        const col = f % tx, row = Math.floor(f / tx);
        u0 = col / tx; u1 = (col + 1) / tx; v1 = 1 - row / ty; v0 = 1 - (row + 1) / ty;
      }
      if (pr.m_Flip) { if (pr.m_Flip[0] > 0 && p.rnd < pr.m_Flip[0]) { const t = u0; u0 = u1; u1 = t; } if (pr.m_Flip[1] > 0 && p.rnd2 < pr.m_Flip[1]) { const t = v0; v0 = v1; v1 = t; } }
      if (useCustom) customData(prep, p, lt, _cd);
      if (mode === 4 && mesh) {
        if (inst) this._meshInstance(b, _v, p, _s, sizeScale, _c, u0, v0, u1, v1, useCustom, pr.m_Pivot);
        else this._meshParticle(cam, b, mesh, _v, p, _s, sizeScale, W, prep, _c, u0, v0, u1, v1, useCustom, pr.m_Pivot);
        continue;
      }
      if (mode === 1) {
        // stretched billboard: along the screen velocity
        const vx = p.sv[0], vy = p.sv[1], vz = p.sv[2];
        let wx = vx, wy = vy, wz = vz;
        if (!prep.world) { xformDir(W, vx, vy, vz, _v2); wx = _v2[0]; wy = _v2[1]; wz = _v2[2]; }
        const spd = Math.hypot(wx, wy, wz);
        proj(cam, _v[0], _v[1], _v[2], _pa);
        const e = 0.05 / Math.max(spd, 1e-3);
        proj(cam, _v[0] + wx * e, _v[1] + wy * e, _v[2] + wz * e, _pb);
        let dx = _pb.x - _pa.x, dy = _pb.y - _pa.y;
        const dl = Math.hypot(dx, dy);
        if (dl < 1e-5) { dx = 1; dy = 0; } else { dx /= dl; dy /= dl; }
        if (pr.m_FreeformStretching) {
          // [CUSTOM 2026-11-28] (owner: "civilight eterna's l2d outfit in game model changes her orbs for birds during
          // s3, the birds are flying tail first instead of face first") Unity's Freeform Stretching (the renderer's
          // m_FreeformStretching, set on 95 of the install's 10,555 stretched renderers — Civilight Eterna's outfit
          // (cetsyr …_epoque#50) birds and swords among them; tools/ofx/export.py now keeps the flag): the particle
          // is a billboard of its own X / Y size (freeformQuad), turned by its rotation (clockwise for positive
          // angles, as every billboard) on top of the stretch direction (m_RotateWithStretchDirection, on in all of
          // them), then scaled along the travel by lengthScale.
          // At rotation 0 the texture's LEFT edge leads: her birds (heads up in the texture) are turned −90°, her
          // swords (tips down) +90° — both fly head first. Drawn as a legacy stretched quad (no rotation; the quad ran
          // the texture's v along the travel, image bottom first, until 2026-11-28) her birds flew tail first.
          let hw = sx * _pa.s / 2, hh = sy * _pa.s / 2;
          const big = Math.max(hw, hh) * 2;
          if (big > maxPx && big > 0) { const f = maxPx / big; hw *= f; hh *= f; }
          const k = (pr.m_LengthScale ?? 2) + (spd > 0 && sy > 0 ? spd * (pr.m_VelocityScale ?? 0) / sy : 0);
          const piv = pr.m_Pivot;
          const q = freeformQuad(_pa.x, _pa.y, dx, dy, hw, hh, p.r[2] * flipSign, k, piv ? (piv[0] || 0) * flipSign : 0, piv ? piv[1] || 0 : 0,
            this._q4 || (this._q4 = [{ x: 0, y: 0, s: 1 }, { x: 0, y: 0, s: 1 }, { x: 0, y: 0, s: 1 }, { x: 0, y: 0, s: 1 }]));
          this._quad(b, q[0].x, q[0].y, q[1].x, q[1].y, q[2].x, q[2].y, q[3].x, q[3].y, u0, v0, u1, v1, _c, useCustom, false);
          continue;
        }
        // [CUSTOM 2026-12-04] (owner: "specter alter had some weird streaks coming from the bottom of screen" — 归溟幽灵鲨
        // 生而为一's 替身 glyph columns, ghost2_beidong_buff_01_boc#6 zifu: stretched × 5 along a rising velocity) Unity
        // stretches the quad along the velocity in the WORLD, so the camera foreshortens it like any other length: the
        // screen length is the world length × the screen pixels a world unit along the travel spans (dl over the
        // 0.05-unit probe above), not × the camera-facing scale `_pa.s` — a column rising at the tilted battle camera
        // stood several times too tall and ran off the bottom of the screen
        const along = dl < 1e-5 ? 0 : dl / 0.05;
        const len = (sy * (pr.m_LengthScale ?? 2) + spd * (pr.m_VelocityScale ?? 0)) * along;
        const w = Math.min(maxPx, sx * _pa.s) / 2;
        // [CUSTOM] (user report 2026-10-30: 拉普兰德's S2 sword glow ran a tile past the blade's tip, her speed lines far
        // behind her) the stretched quad is centred on the particle, and the renderer's pivot moves it in PARTICLE SIZES
        // (Unity Renderer module: "a multiplier of the particle size") — y along the stretch (towards the head), x
        // across it. As the head with the pivot × the stretched LENGTH, her glow (length scale 6, pivot y 1.75) sat
        // 0.9–2.1 tiles ahead of the particle. (荒芜拉普兰德's deployment glow, 2026-10-25: pivot y 0.38 of a 4-tile
        // stretch — centred it lies within 0.5 tile of where the old rule put it.)
        const pv = pr.m_Pivot, sh = pv ? (pv[1] || 0) * sy * _pa.s : 0, sw = pv ? (pv[0] || 0) * w * 2 : 0;
        const ox = dx * sh - dy * sw, oy = dy * sh + dx * sw;
        const hx = _pa.x + dx * len / 2 + ox, hy = _pa.y + dy * len / 2 + oy;
        const tx2 = _pa.x - dx * len / 2 + ox, ty2 = _pa.y - dy * len / 2 + oy;
        const nx = -dy * w, ny = dx * w;
        this._quad(b, tx2 + nx, ty2 + ny, hx + nx, hy + ny, hx - nx, hy - ny, tx2 - nx, ty2 - ny, u0, v0, u1, v1, _c, useCustom, true);
        continue;
      }
      if (mode === 2 || mode === 3 || align === 1 || align === 2) {
        // quads in 3D: horizontal (Unity: facing +y), vertical, or world / local aligned
        // [CUSTOM] (user report: 深靛's charge glow lay upside down along her staff) a Local-aligned billboard turns
        // clockwise for positive angles like every Unity billboard — its quad in the system's own plane, so a mirrored
        // system mirrors it through W (no extra sign): her `trail` (90°) ran the other way round
        const rz = mode === 0 && align === 2 ? -p.r[2] : p.r[2] * flipSign;
        const c = Math.cos(rz), s = Math.sin(rz);
        // the renderer's pivot (m_Pivot, in particle sizes) moves these quads too, turning with them as a billboard's does
        // [CUSTOM] (user reports 2026-10-25: 荒芜拉普兰德's deployment streak ran the height of the map) a Billboard-mode
        // particle is never drawn larger than m_MaxParticleSize of the viewport (Unity: "regardless of other settings",
        // whatever its alignment) — her flow streaks, 18 tiles long and turned upright, are held to half the screen
        let qx = sx, qy = sy;
        if (mode === 0 && cam) {
          proj(cam, _v[0], _v[1], _v[2], _pa);
          const big = Math.max(sx, sy) * _pa.s;
          if (big > maxPx && big > 0) { const f = maxPx / big; qx *= f; qy *= f; }
        }
        const hx = qx / 2, hy = qy / 2;
        const pv = pr.m_Pivot, px = pv ? (pv[0] || 0) * qx : 0, py = pv ? (pv[1] || 0) * qy : 0;
        const corners = [[px - hx, py - hy], [px + hx, py - hy], [px + hx, py + hy], [px - hx, py + hy]];
        const out = [_pa, _pb, _pc, { x: 0, y: 0, s: 1 }];
        const pts = this._q4 || (this._q4 = [{ x: 0, y: 0, s: 1 }, { x: 0, y: 0, s: 1 }, { x: 0, y: 0, s: 1 }, { x: 0, y: 0, s: 1 }]);
        for (let q = 0; q < 4; q++) {
          const lx = corners[q][0] * c - corners[q][1] * s, ly = corners[q][0] * s + corners[q][1] * c;
          let ox, oy, oz;
          if (mode === 2) { ox = lx; oy = 0; oz = ly; }            // horizontal: XZ plane
          else if (mode === 3) { ox = lx; oy = ly; oz = 0; }       // vertical
          else if (align === 2) {
            // [CUSTOM] (owner's report 2026-11-15: the deploy effect's falling streaks were blue flecks) a Local-aligned
            // particle with a 3D start rotation turns its quad by the X and Y angles too (Unity Euler order: Z, then X,
            // then Y) — common_char_birth_01's `xialuo` streaks (Y 90°) lie along their fall, not across it
            let vx = lx, vy = ly, vz = 0;
            if (p.r[0] || p.r[1]) {
              const ca = Math.cos(p.r[0]), sa = Math.sin(p.r[0]);
              const ty = vy * ca, tz = vy * sa; vy = ty; vz = tz;
              const cb = Math.cos(p.r[1]), sb = Math.sin(p.r[1]);
              const tx = vx * cb + vz * sb; vz = -vx * sb + vz * cb; vx = tx;
            }
            xformDir(W, vx, vy, vz, _v2); ox = _v2[0] * wInv; oy = _v2[1] * wInv; oz = _v2[2] * wInv;
          }
          else { ox = lx; oy = ly; oz = 0; }
          proj(cam, _v[0] + ox, _v[1] + oy, _v[2] + oz, pts[q]);
          _qw[q * 3] = _v[0] + ox; _qw[q * 3 + 1] = _v[1] + oy; _qw[q * 3 + 2] = _v[2] + oz;
        }
        void out;
        // ([CUSTOM 2026-12-19] (owner: "that definitely did not look like it lines up" — 异客 S3's border) a quad larger than
        // a tile is drawn as a grid of small ones (quadGrid): its texture then follows the perspective — across two screen
        // triangles it ran evenly, and her 5.8-tile frame's lines slid a fifth of a tile off the floor tiles)
        if (quadCells(_qw) > 1) { this._quadGrid(b, cam, _qw, u0, v0, u1, v1, _c, useCustom, clipQ); continue; }
        if (clipQ) for (let q = 0; q < 4; q++) _qw[q * 3 + 2] = -_qw[q * 3 + 2];
        const qi = this._quad(b, pts[0].x, pts[0].y, pts[1].x, pts[1].y, pts[2].x, pts[2].y, pts[3].x, pts[3].y, u0, v0, u1, v1, _c, useCustom, false);
        // (each corner's board point — col, row, height — for the ground test: FS uClip)
        if (clipQ && qi >= 0) for (let q = 0; q < 4; q++) { const o = (qi + q) * 4; b.c2[o] = _qw[q * 3]; b.c2[o + 1] = _qw[q * 3 + 1]; b.c2[o + 2] = _qw[q * 3 + 2]; b.c2[o + 3] = 0; }
        continue;
      }
      // view-aligned billboard
      proj(cam, _v[0], _v[1], _v[2], _pa);
      let hw = sx * _pa.s / 2, hh = sy * _pa.s / 2;
      if (hw * 2 > maxPx) { const f = maxPx / (hw * 2); hw *= f; hh *= f; }
      // Unity billboards rotate clockwise for positive angles (screen y down here)
      const rz = p.r[2] * flipSign;
      const c = Math.cos(rz), s = Math.sin(rz);
      const piv = pr.m_Pivot;
      let cx = _pa.x, cy = _pa.y;
      // the pivot moves the quad its own way, in sizes: +x right, +y up (Unity; screen y is down here, a mirrored system
      // mirrors x) — as the mesh particles
      if (piv && (piv[0] || piv[1])) { const ox = piv[0] * hw * 2 * flipSign, oy = -piv[1] * hh * 2; cx += ox * c - oy * s; cy += ox * s + oy * c; }
      const ax = c * hw, ay = s * hw, bx = -s * hh, by = c * hh;
      // corners: bottom-left, bottom-right, top-right, top-left (screen y down: "top" = −y)
      this._quad(b, cx - ax + bx, cy - ay + by, cx + ax + bx, cy + ay + by, cx + ax - bx, cy + ay - by, cx - ax - bx, cy - ay - by, u0, v0, u1, v1, _c, useCustom, false);
    }
  }

  _quad(b, x0, y0, x1, y1, x2, y2, x3, y3, u0, v0, u1, v1, c, useCustom, stretched) {
    const i = b.verts(4);
    if (i < 0) return -1;
    const P = b.pos, U = b.uv, C = b.col;
    P[i * 2] = x0; P[i * 2 + 1] = y0; P[i * 2 + 2] = x1; P[i * 2 + 3] = y1; P[i * 2 + 4] = x2; P[i * 2 + 5] = y2; P[i * 2 + 6] = x3; P[i * 2 + 7] = y3;
    if (stretched) {
      // Unity's (legacy) stretched billboards: the texture's u along the stretch, u0 (its LEFT edge) at the head — the
      // +lengthScale end, so a negative length leads with the right edge — the image upright when travelling left.
      // [CUSTOM 2026-11-28] (owner: "check these thoroughly") the quad ran v along the stretch, image bottom at the
      // head: the streak textures, drawn horizontal (trail_08, 1,344 renderers; trail_05; trail_134 …), lay ACROSS the
      // travel as short dashes; 余's birds (sk_yu, heads right in bird_01, mirrored by the material's −1 tiling) and 林's
      // fish (heads right, length −1.2) flew sideways; the light shafts of Civilight Eterna's epoque#50 trait aura
      // (mask_82_2's slice of a soft band) were thin hard lines across her. The rotation is not applied here (legacy:
      // the 6.28-random rotations of streak renderers would scatter them); a Freeform renderer is drawn as a turned
      // billboard instead (freeformQuad). Vertices: tail+n, head+n, head−n, tail−n.
      U[i * 2] = u1; U[i * 2 + 1] = v1; U[i * 2 + 2] = u0; U[i * 2 + 3] = v1; U[i * 2 + 4] = u0; U[i * 2 + 5] = v0; U[i * 2 + 6] = u1; U[i * 2 + 7] = v0;
    } else {
      U[i * 2] = u0; U[i * 2 + 1] = v0; U[i * 2 + 2] = u1; U[i * 2 + 3] = v0; U[i * 2 + 4] = u1; U[i * 2 + 5] = v1; U[i * 2 + 6] = u0; U[i * 2 + 7] = v1;
    }
    for (let q = 0; q < 4; q++) { const o = (i + q) * 4; C[o] = c[0]; C[o + 1] = c[1]; C[o + 2] = c[2]; C[o + 3] = c[3]; }
    if (useCustom) for (let q = 0; q < 4; q++) { const o = (i + q) * 4; b.c1[o] = _cd[0]; b.c1[o + 1] = _cd[1]; b.c1[o + 2] = _cd[2]; b.c1[o + 3] = _cd[3]; b.c2[o] = _cd[4]; b.c2[o + 1] = _cd[5]; b.c2[o + 2] = _cd[6]; b.c2[o + 3] = _cd[7]; }
    b.tri(i, i + 1, i + 2); b.tri(i, i + 2, i + 3);
    return i;
  }

  /**
   * [CUSTOM 2026-12-19] (owner: "that definitely did not look like it lines up" — 异客 S3's border) A quad in 3D (world corners `wc`:
   * bottom-left, bottom-right, top-right, top-left, 12 floats in the Unity battle frame) drawn as a grid of
   * quadCells(wc)² cells, each corner projected on its own and the UV / colour / custom data laid bilinearly over the
   * grid: the texture follows the perspective (the batches interpolate in screen space, evenly across each triangle).
   * `clip`: each vertex carries its board point for the ground test (vC2).
   */
  _quadGrid(b, cam, wc, u0, v0, u1, v1, c, useCustom, clip) {
    const n = quadCells(wc), m = n + 1;
    const i0 = b.verts(m * m);
    if (i0 < 0) return -1;
    const P = b.pos, U = b.uv, C = b.col;
    for (let j = 0; j < m; j++) {
      const t = j / n;
      for (let i = 0; i < m; i++) {
        const a = i / n;
        const w0 = (1 - a) * (1 - t), w1 = a * (1 - t), w2 = a * t, w3 = (1 - a) * t;
        const x = w0 * wc[0] + w1 * wc[3] + w2 * wc[6] + w3 * wc[9];
        const y = w0 * wc[1] + w1 * wc[4] + w2 * wc[7] + w3 * wc[10];
        const z = w0 * wc[2] + w1 * wc[5] + w2 * wc[8] + w3 * wc[11];
        proj(cam, x, y, z, _pa);
        const o = i0 + j * m + i;
        P[o * 2] = _pa.x; P[o * 2 + 1] = _pa.y;
        U[o * 2] = u0 + (u1 - u0) * a; U[o * 2 + 1] = v0 + (v1 - v0) * t;
        C[o * 4] = c[0]; C[o * 4 + 1] = c[1]; C[o * 4 + 2] = c[2]; C[o * 4 + 3] = c[3];
        if (useCustom) { b.c1[o * 4] = _cd[0]; b.c1[o * 4 + 1] = _cd[1]; b.c1[o * 4 + 2] = _cd[2]; b.c1[o * 4 + 3] = _cd[3]; b.c2[o * 4] = _cd[4]; b.c2[o * 4 + 1] = _cd[5]; b.c2[o * 4 + 2] = _cd[6]; b.c2[o * 4 + 3] = _cd[7]; }
        else if (clip) { b.c2[o * 4] = x; b.c2[o * 4 + 1] = y; b.c2[o * 4 + 2] = -z; b.c2[o * 4 + 3] = 0; }
      }
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = i0 + j * m + i;
      b.tri(q, q + 1, q + m + 1); b.tri(q, q + m + 1, q + m);
    }
    return i0;
  }

  /**
   * [CUSTOM 2026-11-29] What every particle of a system shares this frame, for _meshInstance and _meshParticle: the
   * system's world axes without their scale (`local`: each axis normalised on its own), identity for a world-space
   * system, the camera's axes for a View-aligned renderer (`view` ±1, 2026-12-06); the camera's rows are in `_cam`
   * (camRows).
   */
  _instFrame(W, local, view = 0) {
    const D = _wd;
    if (view) {
      // View alignment (`view`: the owner's mirror sign): the camera's right, up and forward in the effect frame
      D[0] = view; D[1] = 0; D[2] = 0; D[3] = 0; D[4] = VIEW_Z; D[5] = -VIEW_Y; D[6] = 0; D[7] = VIEW_Y; D[8] = VIEW_Z;
    } else if (local) {
      const ix = 1 / (Math.hypot(W[0], W[1], W[2]) || 1), iy = 1 / (Math.hypot(W[4], W[5], W[6]) || 1), iz = 1 / (Math.hypot(W[8], W[9], W[10]) || 1);
      D[0] = W[0] * ix; D[1] = W[1] * ix; D[2] = W[2] * ix; D[3] = W[4] * iy; D[4] = W[5] * iy; D[5] = W[6] * iy; D[6] = W[8] * iz; D[7] = W[9] * iz; D[8] = W[10] * iz;
    } else { D[0] = 1; D[1] = 0; D[2] = 0; D[3] = 0; D[4] = 1; D[5] = 0; D[6] = 0; D[7] = 0; D[8] = 1; }
  }

  /** (tests: the camera rows _drawParticles sets before its particles — camRows into the module's scratch) */
  _testCam(cam) { return camRows(cam, _cam); }

  /**
   * [CUSTOM 2026-11-29] One mesh particle as an instance (VS_INST): the matrix _meshParticle applied to every vertex —
   * the particle's rotation and size, the renderer's pivot, the system's axes, the particle's place — times the
   * camera's rows, written once.
   */
  _meshInstance(b, pos, p, size, sizeScale, c, u0, v0, u1, v1, useCustom, piv) {
    const o = b.inst(), I = b.instG.data;
    const q = eulerToQuat(p.r[0] / DEG, p.r[1] / DEG, -p.r[2] / DEG, this._pq || (this._pq = [0, 0, 0, 1]));
    const R = this._pm || (this._pm = mat4());
    const ss = sizeScale;
    _sz[0] = size[0] * ss; _sz[1] = size[1] * ss; _sz[2] = size[2] * ss;
    compose(R, _zero, q, _sz);
    const px = piv ? (piv[0] || 0) * _sz[0] : 0, py = piv ? (piv[1] || 0) * _sz[1] : 0, pz = piv ? (piv[2] || 0) * _sz[2] : 0;
    // L = D · R (columns), t = D · pivot + the particle's place
    const D = _wd, L = _lm;
    for (let j = 0; j < 3; j++) {
      const x = R[j * 4], y = R[j * 4 + 1], z = R[j * 4 + 2];
      L[j * 3] = D[0] * x + D[3] * y + D[6] * z; L[j * 3 + 1] = D[1] * x + D[4] * y + D[7] * z; L[j * 3 + 2] = D[2] * x + D[5] * y + D[8] * z;
    }
    const tx = D[0] * px + D[3] * py + D[6] * pz + pos[0], ty = D[1] * px + D[4] * py + D[7] * pz + pos[1], tz = D[2] * px + D[5] * py + D[8] * pz + pos[2];
    const A = _cam;
    for (let r = 0; r < 3; r++) {
      const a = A[r * 4], bb = A[r * 4 + 1], cc = A[r * 4 + 2];
      I[o + r * 4] = a * L[0] + bb * L[1] + cc * L[2];
      I[o + r * 4 + 1] = a * L[3] + bb * L[4] + cc * L[5];
      I[o + r * 4 + 2] = a * L[6] + bb * L[7] + cc * L[8];
      I[o + r * 4 + 3] = a * tx + bb * ty + cc * tz + A[r * 4 + 3];
    }
    I[o + 12] = c[0]; I[o + 13] = c[1]; I[o + 14] = c[2]; I[o + 15] = c[3];
    I[o + 16] = u0; I[o + 17] = v0; I[o + 18] = u1 - u0; I[o + 19] = v1 - v0;
    if (useCustom) { for (let j = 0; j < 8; j++) I[o + 20 + j] = _cd[j]; } else { for (let j = 0; j < 8; j++) I[o + 20 + j] = 0; }
  }

  _meshParticle(cam, b, mesh, pos, p, size, sizeScale, W, prep, c, u0, v0, u1, v1, useCustom, piv) {
    const V = mesh.v, UV = mesh.uv, I = mesh.i, nv = V.length / 3;
    if (!nv || nv > 2000) return;
    const i0 = b.verts(nv);
    if (i0 < 0) return;
    // particle rotation (3D, radians; Unity order Z, X, Y). Its z angle turns the particle the way a billboard's does —
    // clockwise, against a transform's z (the billboards below) — so it goes in negated: 阿罗玛's attack streak (z −90°)
    // points its tip forward, at the target; taken as a transform angle the strip lay reversed and showed behind her
    const q = eulerToQuat(p.r[0] / DEG, p.r[1] / DEG, -p.r[2] / DEG, this._pq || (this._pq = [0, 0, 0, 1]));
    const R = this._pm || (this._pm = mat4());
    compose(R, [0, 0, 0], q, [size[0] * sizeScale, size[1] * sizeScale, size[2] * sizeScale]);
    // the renderer's pivot (ParticleSystemRenderer m_Pivot, in particle sizes) moves the mesh in the system's frame,
    // not turned by the particle's own rotation: 阿罗玛's attack streaks (pivot z 0.27, turned 90° by their parent) run
    // out in front of her toward the target; turned with the particle they went off toward the camera and the strip
    // sat centred on her, half behind
    const ss = sizeScale, px = piv ? (piv[0] || 0) * size[0] * ss : 0, py = piv ? (piv[1] || 0) * size[1] * ss : 0, pz = piv ? (piv[2] || 0) * size[2] * ss : 0;
    for (let k = 0; k < nv; k++) {
      xformDir(R, V[k * 3], V[k * 3 + 1], V[k * 3 + 2], _v2);
      _v2[0] += px; _v2[1] += py; _v2[2] += pz;
      // (turned by the system's world rotation only: its scale is in the particle size — sizeScale, by ScalingMode)
      // [CUSTOM] (user report 2026-10-26: 荒芜拉普兰德's falling deployment streak was drawn huge, off at the screen's edge)
      // each of W's axes is normalised on its own: a system scaled unevenly (her flow01, 0.6 × 1.29) normalised by its x
      // axis alone was stretched 2.15× up and its pivot (z −6.18 sizes) pushed 1.67× further toward the camera — the
      // frame _instFrame set (`_wd`: those axes, the world's, or the camera's for a View-aligned renderer)
      const x = _v2[0], y = _v2[1], z = _v2[2], D = _wd;
      _v2[0] = D[0] * x + D[3] * y + D[6] * z; _v2[1] = D[1] * x + D[4] * y + D[7] * z; _v2[2] = D[2] * x + D[5] * y + D[8] * z;
      proj(cam, pos[0] + _v2[0], pos[1] + _v2[1], pos[2] + _v2[2], _pa);
      const o = i0 + k;
      b.pos[o * 2] = _pa.x; b.pos[o * 2 + 1] = _pa.y;
      const mu = UV.length ? UV[k * 2] : 0, mv = UV.length ? UV[k * 2 + 1] : 0;
      b.uv[o * 2] = u0 + (u1 - u0) * mu; b.uv[o * 2 + 1] = v0 + (v1 - v0) * mv;
      const mc = mesh.c;
      b.col[o * 4] = c[0] * (mc ? mc[k * 4] : 1); b.col[o * 4 + 1] = c[1] * (mc ? mc[k * 4 + 1] : 1); b.col[o * 4 + 2] = c[2] * (mc ? mc[k * 4 + 2] : 1); b.col[o * 4 + 3] = c[3] * (mc ? mc[k * 4 + 3] : 1);
      if (useCustom) { b.c1.set(_cd.subarray(0, 4), o * 4); b.c2.set(_cd.subarray(4, 8), o * 4); }
    }
    for (let k = 0; k + 2 < I.length; k += 3) b.tri(i0 + I[k], i0 + I[k + 1], i0 + I[k + 2]);
  }

  /** Whether a mesh is cut by the ground under it (_drawMesh: a map-frame mesh whose material depth-tests). */
  _meshClips(st, b) {
    const zt = st.mat.f?._ZTest;
    return this.opts.frame === 'map' && typeof this.player.groundAt === 'function' && zt !== 0 && zt !== 8 && !(b.uniforms.uMode[1] > 0.5);
  }

  /**
   * [CUSTOM 2026-12-19] A skinned mesh's bone matrices for this frame: bone i's world matrix × its bind pose (a bone
   * outside the prefab, -1: the renderer's own node). Kept on the node, refilled each draw.
   */
  _skinMats(st, mesh) {
    const bones = st.src.skb, bp = mesh.bp, nb = bp.length / 16;
    const out = st._skin && st._skin.length === nb ? st._skin : (st._skin = Array.from({ length: nb }, () => new Float32Array(16)));
    const pose = new Float32Array(16);
    for (let i = 0; i < nb; i++) {
      const j = bones[i];
      const BW = j != null && j >= 0 && this.nodes[j] ? this.nodes[j].W : st.W;
      for (let e = 0; e < 16; e++) pose[e] = bp[i * 16 + e];
      mul(out[i], BW, pose);
    }
    return out;
  }

  _drawMesh(cam, st, b) {
    const mesh = this.doc.meshes[st.src.mf];
    if (!mesh) return;
    const V = mesh.v, UV = mesh.uv, I = mesh.i, nv = V.length / 3;
    if (!nv) return;
    const W = st.W;
    // rim shaders (Torappu …/Rim/*: a shield bubble, clear where it faces the camera, solid towards its outline):
    // alpha × (1 − |n·view|)^RimPower with the mesh's vertex normals
    const rim = /\/Rim\//.test(st.mat.sh || '');
    // [CUSTOM 2026-11-29] a plain mesh (no rim, not clipped by the ground, no trail in its batch) is one instance of
    // itself (Batch.toInstanced, VS_INST): its world matrix times the camera's rows, no per-vertex work here. The
    // choice is made on the batch's first draw and kept.
    // [CUSTOM 2026-12-19] (owner: "what sharks? can i see?" — "yes") a skinned mesh (exporter: `skb`, the mesh's bones
    // bi / bw / bp) is bent by its bones: each vertex is the weighted sum of (bone's world matrix × its bind pose) × the
    // vertex, as Unity's SkinnedMeshRenderer — its own node's matrix does not count. 斯卡蒂 S3's shark, 伊芙利特 S3's …
    const skin = st.src.skb && mesh.bi && mesh.bp ? this._skinMats(st, mesh) : null;
    if (b.instG === undefined && (rim || st.trail || skin || !camRows(cam, _cam) || this._meshClips(st, b))) b.instG = null;
    if (b.instG !== null && camRows(cam, _cam) && b.toInstanced(mesh)) {
      b.uniforms.uClip = 0;
      b.uniforms.uCenter[0] = cam.cx; b.uniforms.uCenter[1] = cam.cy;
      const o = b.inst(), D = b.instG.data, A = _cam;
      for (let r = 0; r < 3; r++) {
        const a = A[r * 4], bb = A[r * 4 + 1], cc = A[r * 4 + 2];
        D[o + r * 4] = a * W[0] + bb * W[1] + cc * W[2];
        D[o + r * 4 + 1] = a * W[4] + bb * W[5] + cc * W[6];
        D[o + r * 4 + 2] = a * W[8] + bb * W[9] + cc * W[10];
        D[o + r * 4 + 3] = a * W[12] + bb * W[13] + cc * W[14] + A[r * 4 + 3];
      }
      D[o + 12] = 1; D[o + 13] = 1; D[o + 14] = 1; D[o + 15] = 1;
      D[o + 16] = 0; D[o + 17] = 0; D[o + 18] = 1; D[o + 19] = 1;
      for (let j = 20; j < INST; j++) D[o + j] = 0;
      return;
    }
    const i0 = b.verts(nv);
    if (i0 < 0) return;
    const N = rim ? meshNormals(mesh) : null;
    const rimPow = Math.max(0.05, st.mat.f?._RimPower ?? 1);
    const facing = N ? (this._facing && this._facing.length >= nv ? this._facing : (this._facing = new Float32Array(Math.max(nv, 64)))) : null;
    // [CUSTOM] (owner's report 2026-11-06: 深靛's S2 range fence did not line up with the far rows' tile edges, the near
    // ones did) a mesh in the map frame is depth-tested against the board in the game (its material's ZTest, LEqual):
    // the part of it under the ground is hidden — her fence stands from 0.16 below the floor, which, drawn, put its
    // foot short of the far edge. Each vertex carries its height over the board under it (player.groundAt) and the
    // shader drops what is below (a material with ZTest Always / off is drawn whole)
    const clip = this._meshClips(st, b);
    b.uniforms.uClip = clip ? 1 : 0;
    if (clip) { const gt = this.player.groundTexture(); if (gt) { b.uniforms.uGround = gt.tex; b.uniforms.uGroundN = gt.n; } else b.uniforms.uClip = 0; }
    const MW = this._mw && this._mw.length >= nv * 3 ? this._mw : (this._mw = new Float64Array(Math.max(nv * 3, 192)));
    for (let k = 0; k < nv; k++) {
      if (skin) skinPoint(skin, mesh, k, V[k * 3], V[k * 3 + 1], V[k * 3 + 2], _v);
      else xformPoint(W, V[k * 3], V[k * 3 + 1], V[k * 3 + 2], _v);
      MW[k * 3] = _v[0]; MW[k * 3 + 1] = _v[1]; MW[k * 3 + 2] = _v[2];
      proj(cam, _v[0], _v[1], _v[2], _pa);
      const o = i0 + k;
      if (clip) { b.c2[o * 4] = _v[0]; b.c2[o * 4 + 1] = _v[1]; b.c2[o * 4 + 2] = -_v[2]; }
      b.pos[o * 2] = _pa.x; b.pos[o * 2 + 1] = _pa.y;
      b.uv[o * 2] = UV.length ? UV[k * 2] : 0; b.uv[o * 2 + 1] = UV.length ? UV[k * 2 + 1] : 0;
      const mc = mesh.c;
      let a = mc ? mc[k * 4 + 3] : 1;
      if (N) {
        xformDir(skin ? skin[mesh.bi[k * 4]] : W, N[k * 3], N[k * 3 + 1], N[k * 3 + 2], _v2);
        const l = Math.hypot(_v2[0], _v2[1], _v2[2]) || 1;
        // camera forward in the Unity battle frame (x, row, −height): (0, sin tilt, cos tilt)
        const d = Math.abs((_v2[1] * VIEW_Y + _v2[2] * VIEW_Z) / l);
        a *= Math.pow(Math.max(0, 1 - d), rimPow);
      }
      b.col[o * 4] = mc ? mc[k * 4] : 1; b.col[o * 4 + 1] = mc ? mc[k * 4 + 1] : 1; b.col[o * 4 + 2] = mc ? mc[k * 4 + 2] : 1; b.col[o * 4 + 3] = a;
      if (N) facing[k] = (_v2[1] * VIEW_Y + _v2[2] * VIEW_Z);   // > 0: the normal points away from the camera
    }
    for (let k = 0; k + 2 < I.length; k += 3) {
      // a rim shield draws its front faces only (Cull Back): the far side of the bubble is not seen through it
      if (N && facing[I[k]] + facing[I[k + 1]] + facing[I[k + 2]] > 0) continue;
      // ([CUSTOM 2026-12-19] (owner: "that definitely did not look like it lines up" — 异客 S3's border) a triangle more than a
      // tile across is drawn as smaller ones (_triGrid): its texture then follows the perspective, as a big quad's — the
      // ground glows and range meshes laid over several tiles)
      if (!N && triCells(MW, I[k], I[k + 1], I[k + 2]) > 1) { this._triGrid(cam, b, MW, i0, I[k], I[k + 1], I[k + 2], clip); continue; }
      b.tri(i0 + I[k], i0 + I[k + 1], i0 + I[k + 2]);
    }
  }

  /**
   * [CUSTOM 2026-12-19] (owner: "that definitely did not look like it lines up" — 异客 S3's border) Triangle (a, b, c) of a mesh
   * whose vertices were written from `i0` (their world points in MW) drawn as triCells² smaller ones: each new vertex
   * projected on its own, its UV / colour (and board point, `clip`) the barycentric mix of the corners'.
   */
  _triGrid(cam, bt, MW, i0, a, b, c, clip) {
    const n = triCells(MW, a, b, c);
    const cnt = ((n + 1) * (n + 2)) / 2;
    const j0 = bt.verts(cnt);
    if (j0 < 0) { bt.tri(i0 + a, i0 + b, i0 + c); return; }
    const P = bt.pos, U = bt.uv, C = bt.col;
    const A = i0 + a, B = i0 + b, Cc = i0 + c;
    const row = (i) => j0 + (i * (2 * n + 3 - i)) / 2;   // (the first vertex of row i: n + 1 − i vertices each)
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const wb = i / n, wc = j / n, wa = 1 - wb - wc;
        const x = wa * MW[a * 3] + wb * MW[b * 3] + wc * MW[c * 3];
        const y = wa * MW[a * 3 + 1] + wb * MW[b * 3 + 1] + wc * MW[c * 3 + 1];
        const z = wa * MW[a * 3 + 2] + wb * MW[b * 3 + 2] + wc * MW[c * 3 + 2];
        proj(cam, x, y, z, _pa);
        const o = row(i) + j;
        P[o * 2] = _pa.x; P[o * 2 + 1] = _pa.y;
        U[o * 2] = wa * U[A * 2] + wb * U[B * 2] + wc * U[Cc * 2]; U[o * 2 + 1] = wa * U[A * 2 + 1] + wb * U[B * 2 + 1] + wc * U[Cc * 2 + 1];
        for (let e = 0; e < 4; e++) C[o * 4 + e] = wa * C[A * 4 + e] + wb * C[B * 4 + e] + wc * C[Cc * 4 + e];
        if (clip) { bt.c2[o * 4] = x; bt.c2[o * 4 + 1] = y; bt.c2[o * 4 + 2] = -z; bt.c2[o * 4 + 3] = 0; }
      }
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - i; j++) {
        const p0 = row(i) + j, p1 = row(i + 1) + j;
        bt.tri(p0, p1, p0 + 1);
        if (j < n - i - 1) bt.tri(p0 + 1, p1, p1 + 1);
      }
    }
  }

  _drawTrail(cam, st, b) {
    const tr = st.src.tr, pts = st.trail.pts;
    const n = pts.length + (st.act && st.trail.emitting ? 1 : 0);
    if (n < 2) return;
    const T = Math.max(0.02, tr.m_Time || 0.5);
    const par = tr.m_Parameters || {};
    const wm = st.wmOv ?? par.widthMultiplier ?? 1;
    const head = [st.W[12], st.W[13], st.W[14]];
    const all = st.act && st.trail.emitting ? [...pts, { x: head[0], y: head[1], z: head[2], age: 0 }] : pts;
    const scr = all.map((p) => proj(cam, p.x, p.y, p.z, { x: 0, y: 0, s: 1 }));
    const i0 = b.verts(all.length * 2);
    if (i0 < 0) return;
    const tile = par.textureMode === 1 ? trailTileU(all.map((p) => [p.x, p.y, p.z]), true) : null;   // [CUSTOM 2026-11-27] see trailTileU
    for (let k = 0; k < all.length; k++) {
      const a = scr[Math.max(0, k - 1)], c = scr[Math.min(all.length - 1, k + 1)];
      let dx = c.x - a.x, dy = c.y - a.y; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const f = all.length > 1 ? 1 - k / (all.length - 1) : 0;   // 0 at the head, 1 at the tail (Unity: 0 = head)
      const w = (par.widthCurve ? evalCurve({ m: 1, s: 1, a: par.widthCurve }, f, 0) : 1) * wm * scr[k].s / 2;
      evalGradient(par.colorGradient ? { m: 1, g: par.colorGradient } : null, f, 0, _c);
      const fade = 1 - Math.min(1, all[k].age / T);
      const o = i0 + k * 2;
      b.pos[o * 2] = scr[k].x - dy * w; b.pos[o * 2 + 1] = scr[k].y + dx * w;
      b.pos[o * 2 + 2] = scr[k].x + dy * w; b.pos[o * 2 + 3] = scr[k].y - dx * w;
      const u = tile ? tile[k] : par.textureMode === 3 ? k : f;   // [CUSTOM 2026-11-27] Tile: per world unit (trailTileU)
      b.uv[o * 2] = u; b.uv[o * 2 + 1] = 0; b.uv[o * 2 + 2] = u; b.uv[o * 2 + 3] = 1;
      for (let q = 0; q < 2; q++) { const oc = (o + q) * 4; b.col[oc] = _c[0]; b.col[oc + 1] = _c[1]; b.col[oc + 2] = _c[2]; b.col[oc + 3] = _c[3] * (fade > 0 ? 1 : 0); }
      if (k > 0) { b.tri(o - 2, o - 1, o + 1); b.tri(o - 2, o + 1, o); }
    }
  }

  /**
   * [CUSTOM] A Trails module in ribbon mode: one strip through the system's particles, oldest to newest (the newest is
   * its head: widthOverTrail / colorOverTrail at 0), each where it was left (a world-space system: the streak behind a
   * moving emitter — 夕's sword at 化境's cap). The trail's colorOverLifetime tints it.
   */
  /**
   * [CUSTOM] Trails module, Particles mode: each particle's past positions (its system's space unless the trail is in
   * world space), a point once it moved minVertexDistance, kept trail lifetime × the particle's lifetime (`lifetime` is
   * that ratio). A recycled particle (younger than its trail's last point) starts a new one.
   */
  _ptrailStep(st) {
    const tm = st.ptrail, em = st.em, md = tm.minVertexDistance ?? 0.1;
    const world = !!tm.worldSpace && !em.prep.world, W = st.W;
    for (const p of em.parts) {
      let th = p.th;
      if (!th || p.age < (p.thAge ?? 0)) { th = p.th = []; }
      p.thAge = p.age;
      const keep = (tm.lifetime ?? 1) * p.life;
      while (th.length && p.age - th[0].a > keep) th.shift();
      const w = world ? xformPoint(W, p.p[0], p.p[1], p.p[2], [0, 0, 0]) : [p.p[0], p.p[1], p.p[2]];
      const l = th[th.length - 1];
      if (!l || Math.hypot(w[0] - l.x, w[1] - l.y, w[2] - l.z) >= md) th.push({ x: w[0], y: w[1], z: w[2], a: p.age });
    }
  }

  /** Draw every particle's trail (_ptrailStep): widthOverTrail (× the particle's size), colorOverTrail × its colour. */
  _drawPTrails(cam, st, b) {
    const tm = st.ptrail, em = st.em, prep = em.prep;
    const world = !!tm.worldSpace || !!prep.world, W = st.W;
    const col = Array.isArray(tm.colorOverLifetime) ? tm.colorOverLifetime : [1, 1, 1, 1];
    const keepR = tm.lifetime ?? 1;
    for (const p of em.parts) {
      const th = p.th;
      if (!th || th.length < 1) continue;
      particleLook(prep, p, _c2, _s);
      const pc = tm.inheritParticleColor !== 0 ? [_c2[0], _c2[1], _c2[2], _c2[3]] : [1, 1, 1, 1];
      const size = tm.sizeAffectsWidth !== 0 ? (_s[0] + _s[1]) / 2 : 1;
      // the head at the particle, then its past points, newest to oldest
      // ([CUSTOM 2026-12-08] (owner: "the tentacle boss bug … streaks that are drawn towards the left side of the two
      // side board. It looks like it's attached to his tentacles") a world-space trail of a local-space system — 昆图斯's
      // enemy_dslily_buff_02_start_02 `xian`: simulation Local, trail worldSpace — keeps its past points in world space
      // (_ptrailStep), so its head is the particle put in world space too: taken as it was, its system-space position
      // stood for a world one near the field's origin, and every trail ran from his tentacles to the field's left corner)
      const head = tm.worldSpace && !prep.world ? xformPoint(W, p.p[0], p.p[1], p.p[2], [0, 0, 0]) : p.p;
      const pts = [{ x: head[0], y: head[1], z: head[2] }];
      for (let k = th.length - 1; k >= 0; k--) pts.push(th[k]);
      const n = pts.length;
      if (n < 2) continue;
      const ws = pts.map((q) => (world ? [q.x, q.y, q.z] : xformPoint(W, q.x, q.y, q.z, [0, 0, 0])));
      const scr = ws.map((w) => proj(cam, w[0], w[1], w[2], { x: 0, y: 0, s: 1 }));
      const i0 = b.verts(n * 2);
      if (i0 < 0) return;
      const span = Math.max(1e-4, keepR * p.life);
      const tile = tm.textureMode === 1 ? trailTileU(ws, false) : null;   // [CUSTOM 2026-11-27] see trailTileU
      for (let k = 0; k < n; k++) {
        const a = scr[Math.max(0, k - 1)], c = scr[Math.min(n - 1, k + 1)];
        let dx = c.x - a.x, dy = c.y - a.y; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
        // position along the trail: 0 at the particle, 1 at the end of its kept time
        const f = k === 0 ? 0 : Math.min(1, (p.age - pts[k].a) / span);
        const w = Math.max(0, evalCurve(tm.widthOverTrail ?? 1, f, p.rnd ?? 0.5)) * size * scr[k].s / 2;
        evalGradient(tm.colorOverTrail || null, f, 0, _c);
        const o = i0 + k * 2;
        b.pos[o * 2] = scr[k].x - dy * w; b.pos[o * 2 + 1] = scr[k].y + dx * w;
        b.pos[o * 2 + 2] = scr[k].x + dy * w; b.pos[o * 2 + 3] = scr[k].y - dx * w;
        const u = tile ? tile[k] : tm.textureMode === 3 ? k : f;   // [CUSTOM 2026-11-27] Tile: per world unit (trailTileU)
        b.uv[o * 2] = u; b.uv[o * 2 + 1] = 0; b.uv[o * 2 + 2] = u; b.uv[o * 2 + 3] = 1;
        for (let q = 0; q < 2; q++) { const oc = (o + q) * 4; for (let j = 0; j < 4; j++) b.col[oc + j] = _c[j] * col[j] * pc[j]; }
        if (k > 0) { b.tri(o - 2, o - 1, o + 1); b.tri(o - 2, o + 1, o); }
      }
    }
  }

  _drawRibbon(cam, st, b) {
    const tm = st.ribbon, em = st.em;
    const parts = em.parts.slice().sort((p, q) => q.age - p.age);   // oldest first
    const n = parts.length;
    if (n < 2) return;
    const world = !!em.prep.world;
    const ws = parts.map((p) => (world ? p.p : xformPoint(st.W, p.p[0], p.p[1], p.p[2], [0, 0, 0])));
    const scr = ws.map((w) => proj(cam, w[0], w[1], w[2], { x: 0, y: 0, s: 1 }));
    const i0 = b.verts(n * 2);
    if (i0 < 0) return;
    const col = Array.isArray(tm.colorOverLifetime) ? tm.colorOverLifetime : [1, 1, 1, 1];
    const tile = tm.textureMode === 1 ? trailTileU(ws, true) : null;   // [CUSTOM 2026-11-27] see trailTileU
    for (let k = 0; k < n; k++) {
      const a = scr[Math.max(0, k - 1)], c = scr[Math.min(n - 1, k + 1)];
      let dx = c.x - a.x, dy = c.y - a.y; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      // (the trail curves run from its oldest particle (0) to the newest at the emitter (1): 夕's trail is thin and clear at
      // its far end and full at her sword — the other way round it only showed once the sword had moved well away)
      const f = k / (n - 1);
      // [CUSTOM 2026-12-02] (owner: "vigil outfits … his projectiles looking off from the games video") × the particle's
      // size where the module says size affects width, as in the Particles mode: 伺夜's 叙拉古的彼面 shot is a 0.07-wide
      // ribbon through 0.07-sized particles — at width 1 its painted streak texture showed as a slab a tile across
      let size = 1;
      if (tm.sizeAffectsWidth) { particleLook(em.prep, parts[k], _c2, _s); size = (_s[0] + _s[1]) / 2; }
      const w = Math.max(0, evalCurve(tm.widthOverTrail ?? 1, f, 0)) * size * scr[k].s / 2;
      evalGradient(tm.colorOverTrail || null, f, 0, _c);
      const o = i0 + k * 2;
      b.pos[o * 2] = scr[k].x - dy * w; b.pos[o * 2 + 1] = scr[k].y + dx * w;
      b.pos[o * 2 + 2] = scr[k].x + dy * w; b.pos[o * 2 + 3] = scr[k].y - dx * w;
      const u = tile ? tile[k] : tm.textureMode === 3 ? k : f;   // [CUSTOM 2026-11-27] Tile: per world unit (trailTileU)
      b.uv[o * 2] = u; b.uv[o * 2 + 1] = 0; b.uv[o * 2 + 2] = u; b.uv[o * 2 + 3] = 1;
      for (let q = 0; q < 2; q++) { const oc = (o + q) * 4; b.col[oc] = _c[0] * col[0]; b.col[oc + 1] = _c[1] * col[1]; b.col[oc + 2] = _c[2] * col[2]; b.col[oc + 3] = _c[3] * col[3]; }
      if (k > 0) { b.tri(o - 2, o - 1, o + 1); b.tri(o - 2, o + 1, o); }
    }
  }

  _drawLine(cam, st, b) {
    const lr = st.src.lr;
    // [CUSTOM] (owner's report 2026-11-02: 节日爵士乐手's fire line) a world-space line the game draws between two points it
    // sets at run time (its caster's muzzle → its target): `opts.line` gives them (world [x, y, height] each, or a
    // function returning the pair), stretched over the authored line's vertices
    const ln = lr.m_UseWorldSpace && this.opts.line ? (typeof this.opts.line === 'function' ? this.opts.line() : this.opts.line) : null;
    const A0 = lr.m_Positions || [];
    const P0 = ln && ln[0] && ln[1] && A0.length >= 2 ? A0.map((_, k) => { const f = k / (A0.length - 1); return [ln[0][0] + (ln[1][0] - ln[0][0]) * f, ln[0][1] + (ln[1][1] - ln[0][1]) * f, ln[0][2] + (ln[1][2] - ln[0][2]) * f]; }) : A0;
    if (P0.length < 2) return;
    const par = lr.m_Parameters || {};
    const wm = st.wmOv ?? par.widthMultiplier ?? 1;
    const world = !!lr.m_UseWorldSpace;
    const scr = P0.map((p) => { const w = world ? p : xformPoint(st.W, p[0], p[1], p[2], [0, 0, 0]); return proj(cam, w[0], w[1], w[2], { x: 0, y: 0, s: 1 }); });
    const i0 = b.verts(scr.length * 2);
    if (i0 < 0) return;
    for (let k = 0; k < scr.length; k++) {
      const a = scr[Math.max(0, k - 1)], c = scr[Math.min(scr.length - 1, k + 1)];
      let dx = c.x - a.x, dy = c.y - a.y; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const f = k / (scr.length - 1);
      const w = (par.widthCurve ? evalKeys(par.widthCurve, f) : 1) * wm * scr[k].s / 2;
      evalGradient(par.colorGradient ? { m: 1, g: par.colorGradient } : null, f, 0, _c);
      const o = i0 + k * 2;
      b.pos[o * 2] = scr[k].x - dy * w; b.pos[o * 2 + 1] = scr[k].y + dx * w;
      b.pos[o * 2 + 2] = scr[k].x + dy * w; b.pos[o * 2 + 3] = scr[k].y - dx * w;
      b.uv[o * 2] = f; b.uv[o * 2 + 1] = 0; b.uv[o * 2 + 2] = f; b.uv[o * 2 + 3] = 1;
      for (let q = 0; q < 2; q++) { const oc = (o + q) * 4; b.col[oc] = _c[0]; b.col[oc + 1] = _c[1]; b.col[oc + 2] = _c[2]; b.col[oc + 3] = _c[3]; }
      if (k > 0) { b.tri(o - 2, o - 1, o + 1); b.tri(o - 2, o + 1, o); }
    }
  }

  destroy() {
    for (const st of this.nodes) if (st.batch) st.batch.destroy();
    this.container.destroy({ children: true });
    if (this.back) this.back.destroy({ children: true });
  }
}

function st_alignLocal(prep) { return !prep.world; }

const VIEW_Y = Math.sin(TILT), VIEW_Z = Math.cos(TILT);

/** Smooth vertex normals of an exported mesh (area-weighted face normals; the export carries none), cached. */
function meshNormals(mesh) {
  if (mesh._n) return mesh._n;
  const V = mesh.v, I = mesh.i, N = new Float32Array(V.length);
  for (let k = 0; k + 2 < I.length; k += 3) {
    const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2];
    const vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += nx; N[i + 1] += ny; N[i + 2] += nz; }
  }
  // vertices on a UV seam are split: merge normals of coincident positions so the rim has no seams
  const key = new Map();
  for (let i = 0; i < V.length; i += 3) {
    const kk = `${V[i].toFixed(3)},${V[i + 1].toFixed(3)},${V[i + 2].toFixed(3)}`;
    const g = key.get(kk);
    if (g) g.push(i); else key.set(kk, [i]);
  }
  for (const g of key.values()) {
    if (g.length < 2) continue;
    let x = 0, y = 0, z = 0;
    for (const i of g) { x += N[i]; y += N[i + 1]; z += N[i + 2]; }
    for (const i of g) { N[i] = x; N[i + 1] = y; N[i + 2] = z; }
  }
  mesh._n = N;
  return N;
}

// ---------------------------------------------------------------- player
/** (tests) */
export { Instance as OfxInstance };

export class OfxPlayer {
  /**
   * @param P PIXI namespace
   * @param lib OfxLibrary
   * @param layers { char: Container (upright effects, above units), ground: Container (map-frame effects, under units) }
   */
  constructor(P, lib, layers, o = null) {
    this.P = P;
    this.lib = lib;
    this.stackRule = true;   // (the stack rule above: off on the 完整 tier — render/app.js syncOfficialFx)
    this.coast = false;  // [CUSTOM 2026-12-31] 省电模式's half rate: every particle record carries its velocity (fxWorker.js)
    this.lite = false;   // [CUSTOM 2026-12-07] (owner: "Sorry not low, lite") 设置「精简特效」 (liteOf): effects that start from now on
    this.char = layers.char;
    this.ground = layers.ground || layers.char;
    this.units = layers.units || null;
    this.list = [];
    lib._init();
    // [CUSTOM 2026-12-01] `o.stream`: this player's effects through the effects' own renderer (stream.js) where the
    // renderer can (WebGL 2) and 设置 特效快速绘制 is on; a player that handles the meshes itself does not ask (dynIllust.js)
    this.stream = null;
    if (o && o.stream) {
      try {
        if (OfxStream.supported(P, lib)) this.stream = new OfxStream(P, lib, { FS, matUniforms, instancing: () => lib.instancing !== false && OFX_INST.enabled });
      } catch (e) { console.warn('[ofx] the stream renderer is not available', e); this.stream = null; }
    }
  }

  has(key, prefab) { const d = this.lib.doc(key); return !!d?.prefabs?.[prefab]; }

  /**
   * [CUSTOM] The board's tile heights as a texture (`groundAt`, read per tile centre) for the ground test of map-frame
   * meshes (FS uGround: GROUND_K steps a tile, two channels) → { tex, n: [cols, rows] }, or null without groundAt.
   * Made again at most every GROUND_REFRESH s (a tile raised or lowered in battle).
   */
  groundTexture() {
    const ga = this.groundAt;
    if (typeof ga !== 'function') return null;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let g = this._ground;
    if (g && now - g.at < GROUND_REFRESH * 1000) return g;
    const cols = GROUND_N[0], rows = GROUND_N[1];
    const data = g?.data || new Uint8Array(cols * rows * 4);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const v = groundCode(Number(ga(c, r)) || 0), o = (r * cols + c) * 4;
      data[o] = v >> 8; data[o + 1] = v & 255; data[o + 2] = 0; data[o + 3] = 255;
    }
    if (g) { g.tex.baseTexture.update(); g.at = now; return g; }
    const P = this.P;
    if (!P?.BaseTexture?.fromBuffer) return null;
    const base = P.BaseTexture.fromBuffer(data, cols, rows, { scaleMode: P.SCALE_MODES.NEAREST, mipmap: P.MIPMAP_MODES?.OFF ?? 0 });
    g = this._ground = { data, tex: new P.Texture(base), n: [cols, rows], at: now };
    return g;
  }


  /** Start an effect when its data and textures are loaded (else start loading them and return null). */
  play(key, prefab, opts = {}) {
    const doc = this.lib.doc(key);
    if (!doc) { this.lib.load(key); return null; }
    const pf = doc.prefabs?.[prefab];
    if (!pf) return null;
    if (!this.lib.ready(key, prefab)) { this.lib.prepare(key, prefab); return null; }
    // [CUSTOM] (owner's report 2026-11-02: in a busy boss round 赤刃明霄陈's dragon and 余's fire wall fell back to the
    // generic effects) no cap on running effects — at 48 a new one dropped the oldest one-shot, and with 48 loops
    // running none started at all
    if (this.stackRule && !opts.loop && this.list.length >= STACK_PEAK) this._stack(pf, opts);
    const inst = new Instance(this, doc, pf, opts, this.lite ? liteOf(this.lib, prefab, pf) : null);
    this.list.push(inst);
    return inst;
  }

  /** The stack rule (STACK_PEAK): the oldest of STACK_MAX live copies of `pf` on the new copy's spot fades out. */
  _stack(pf, opts) {
    const f = opts.follow || null, x = opts.x || 0, y = opts.y || 0;
    let n = 0, oldest = null;
    for (const it of this.list) {
      if (it.pf !== pf || it.dead || it.fade >= 0 || it.opts.loop) continue;
      if (f ? it.opts.follow !== f : (it.opts.follow || Math.abs(it.at0[0] - x) > STACK_R || Math.abs(it.at0[1] - y) > STACK_R)) continue;
      n++;
      if (!oldest || it.t > oldest.t) oldest = it;
    }
    if (n >= STACK_MAX && oldest) { oldest.fade = STACK_FADE; this.stacked = (this.stacked || 0) + 1; }
  }

  update(dt, cam) {
    const list = this.list;
    const s = this.stream;
    if (s) s.begin(cam, camRows(cam, _cam) ? _cam : null);
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i];
      try { it.update(dt); } catch (e) { if (!this._warned) { this._warned = true; console.warn('[ofx] update failed', it.pf, e); } it.dead = true; }
      if (it.dead) { it.destroy(); list.splice(i, 1); continue; }
      try { it.draw(cam); } catch (e) { if (!this._warnedD) { this._warnedD = true; console.warn('[ofx] draw failed', e); } it.dead = true; }
    }
    if (s) s.end();
  }

  clear() { for (const it of this.list) it.destroy(); this.list.length = 0; }

  /** (the renderer is going: the stream's GL objects with it) */
  destroy() { this.clear(); if (this.stream) { this.stream.destroy(); this.stream = null; } }

  get count() { return this.list.length; }
}
