// render/board3d/scene.js — the official 卫戍协议 board as a real three.js scene (DESIGN §15), rendered on its own
// canvas UNDER the Pixi canvas (units, FX, highlights, HP bars stay in Pixi). One camera model drives both layers:
// render/projection.js `syncThreeCamera` makes the three.js PerspectiveCamera project exactly like the Pixi one.
//
//   const board = new BoardScene(THREE, pack, { canvas, quality })   (pack = load.js loadBoardPack)
//   board.setStage(stage)            geometry from the stage grid (layout.js) + devices + gates + terrain
//   board.setScenePack(id, pack)     the official scene of stage `id` (load.js loadScenePack): drawn instead of the
//                                    procedural tiles and background while that stage is set (null → procedural)
//   board.setArea(rects)             the built areas (layout.js AREAS / areaFor: normal field + pen, 联防, boss)
//   board.setFocus(rect)             the lit field (others fade, animated)
//   board.setBattleRect(rect|null)   crates / turrets inside a running battle are sim units: static ones hide
//   board.createDevice(spec)         → handle { update(cam, { x, y, z, size, height, top, side, alpha, rot }), mesh: null, destroy() }
//                                      (render/units.js DeviceView boxes, drawn as the official crate mesh)
//   board.render(cam, timeSec)       sync the camera, animate, draw
//   board.resize(w, h, dpr) · board.stats() · board.destroy()
//
// Draw calls: board (tiles + blocks + platforms, merged, MT_autochess), the pen's glass hatches (glassMaterial),
// static crates and 射击台 as official models (trap_1105_accrate / trap_1106_achplat, merged, trapMaterial —
// the atlas box / layout.js slab stay the fallbacks without the local art),
// decals (MT_autochess_common), fence pipes, blowers (merged, unlit), gate boxes (additive + alpha, merged per
// material), cyan field edges, terrain overlays (≤ 4), background plane + its shadow catcher — ~12–16 in total.
// An official scene replaces the tiles, glass, decals, pipes and background (all but the device slabs, layout.js
// buckets.raised — GitHub #569) with one mesh per material and lightmap
// page of the parts the built areas show (load.js mergeSceneChunks). Devices, gates, edges and terrain stay.
// The key light's shadow map is rendered only when the geometry changes (autoUpdate off).

import { buildBoard, objToBoard, boxProjectUV, ROWS, COLS, DEVICE_H, AREAS } from './layout.js';
import { surfaceUV } from './atlas.js';
import {
  focusUniforms, sceneBrightness, makeTexture, boardMaterial, glassMaterial, decalMaterial, pipeMaterial, unlitMaterial, gateMaterial, glowMaterial,
  waterMaterial, mireMaterial, infectionMaterial, smogMaterial, dashTexture, environmentMap, sceneMaterial, sceneWaterDecalMaterial,
  sceneEnvTexture, applyWaterMaterial, trapMaterial, stylizedWaterMaterial, promoteMaterial,
} from './materials.js';
import { syncThreeCamera } from '../projection.js';
import { mergeSceneChunks, sceneMaterialKey, sceneWaterInfo, isSceneWater } from './load.js';
import { platformCopies, PLATFORM_DONOR } from './platformClone.js';   // [CUSTOM]
import { TILE_H } from '../style.js';   // [CUSTOM]

/** [CUSTOM] focus spotlight: brightness outside the lit field (procedural board / official scene; 1 = no dimming). */
export const FOCUS_DIM = 0.72, OFFICIAL_FOCUS_DIM = 1;

/** Lighting rig (tuned against the official screenshots: bright even tops, darker sides, soft shadows). */
export const LIGHTING = Object.freeze({
  key: { color: 0xfff1df, intensity: 2.6, dir: [-5.2, -3.4, 10] },
  hemi: { sky: 0xe4ecf4, ground: 0x4a5058, intensity: 0.6 },
  env: 1.0,
  emissive: 0.25,
  roughness: 0.78,
  shadow: { size: 2048, radius: 3, bias: -0.0004, normalBias: 0.025 },
  exposure: 1.0,
  // the clear colour is the fog colour: the far background fades into the void without a visible edge
  clear: 0x0c1114,
  fog: { color: 0x0c1114, near: 17, far: 36 },
  // S_Background_common (100 × 0.4316 = 43.16 tiles); `tiles` × `tiles` mirrored copies around it so no framing
  // (21:9, 4:3, portrait fit, camera flights) sees past its edge
  bg: { z: -8, size: 43.16, color: 0.713, dim: 0.8, tiles: 3 },
});

/**
 * The gate boxes' _TintColor: the materials' own (arts/effects/[pack]map.ab), white at full alpha, steady.
 * [CUSTOM 2026-12-06] (owner: "it's still nowhere near as visible as the video i gave" / "dump the game install and match") read from the client: every part of [opt]start_box (Start_down,
 * Start_up, Start_back) is [opt]start_end_add (Torappu/Particles/Additive) and [opt]end_box's are Start_down1
 * ([opt]start_end_add) and Start_up1 ([opt]start_end_ab, Torappu/Particles/AlphaBlend) — _TintColor (1, 1, 1, 1) on all
 * three, one texture ([opt]merged_textures) whose red and blue halves give the boxes their colours through their UVs.
 * Nothing animates that tint: the `starting` controller's UVAnimation clips bind the _TintColor of renderers whose path
 * hashes match nothing in the box prefabs (another prefab's), and the prefabs' own Animators name no controller. (Was a
 * red (1, 0, 0) / blue (0, .0897, 1) tint at alpha 0.10–0.23 read from that clip [ASSUMED]: the boxes drew at a fraction
 * of the official brightness.)
 */
export const GATE_TINT = Object.freeze({
  // [CUSTOM 2026-12-06] (owner: "the boxes have an opacity setting that ours doesnt do yet, find it" / "objects in the map that have height are supposed to block part of the box, like a rock … NOT … a transparent corner or border completely") each part's colour script on the battle's
  // tiles (battle/prefabs/effects/tile.ab: a MonoBehaviour `_color` on every Meshes child, over the material's white
  // _TintColor) — tile_start's additive parts (1, .0275, .0275, .161), its alpha-blended copy (1, .051, .051, .133);
  // tile_end's additive parts (.173, .220, 1, .353), its copy (.318, .533, .788, .239). Steady: no clip animates them.
  start: { rgb: [1, 0.0275, 0.0275], alpha: [0.1608, 0.1608] },
  startAb: { rgb: [1, 0.051, 0.051], alpha: [0.1333, 0.1333] },
  end: { rgb: [0.1725, 0.2196, 1], alpha: [0.3529, 0.3529] },
  endAb: { rgb: [0.3176, 0.5333, 0.7882], alpha: [0.2392, 0.2392] },
});
/** Whether a gate part's strength is steady (its glow can be cached as drawn). */
const steady = (a) => a[0] === a[1];

/**
 * Gate pulse: a _TintColor.a curve [at 0 s and 2 s, at 1 s] of the 2 s loop. The clip's streamed keys are cubic
 * segments a·x³ + b·x² + c·x + d with flat ends (red: −0.19, 0.285, 0, 0.134 on 0–1 s, then the mirror), i.e. a
 * smoothstep between the two values.
 */
/** [CUSTOM 2026-11-26] 设置「棋盘动画」 流畅: the board's animated parts drawn at most this many times a second. */
export const SMOOTH_BOARD_HZ = 30;
/** [CUSTOM 2026-12-16] (owner: "lets try lower resolution tilt only") the board's size on the tilt's frames (_drawWholeLowRes). */
export const LOW_RES_MOVE = 0.75;
/** [CUSTOM 2026-12-06] the lit field's ease lands once its four edges together are this close (tiles). */
export const FOCUS_SNAP = 0.2;
/**
 * [CUSTOM 2026-12-06] (owner: "lets see what fxaa looks like") the board cache's FXAA (BoardScene.setFxaa): the
 * classic console FXAA (Timothy Lottes), gated to the geometry's edges (a second difference in the cached depth: the
 * painted detail on flat faces is left alone) and by FXAA 3.11's local-contrast skip — the edge's direction from the four diagonal neighbours' luma, two and four taps
 * along it, the four-tap blend kept unless it leaves the local luma range. On the cached picture's sRGB bytes (FXAA works
 * on display values); alpha kept from the centre.
 */
export const FXAA_FRAG = [
  'precision highp float; precision highp sampler2D;',
  'uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uInv; uniform float uDepthGate; out vec4 outColor;',
  'uniform float uMaskOn; uniform sampler2D tMaskA; uniform sampler2D tMaskB;',
  'float maskAt(ivec2 p, ivec2 hi) { p = clamp(p, ivec2(0), hi); vec4 a = texelFetch(tMaskA, p, 0); vec4 b = texelFetch(tMaskB, p, 0); return max(max(a.r, max(a.g, a.b)), b.a); }',
  'const float FXAA_EDGE = 0.125; const float FXAA_EDGE_MIN = 0.0312; const float FXAA_DEPTH = 0.0008;',
  'float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }',
  'void main() {',
  '  vec2 uv = gl_FragCoord.xy * uInv;',
  '  vec4 cM = texture(tColor, uv);',
  // (the gates' patch: only at the gates' own edges — a step in their glow or top within 2 px: the box lines and
  // outlines; the board around them and seen through their faint faces keeps its own pixels)
  '  if (uMaskOn > 0.5) {',
  '    ivec2 p0 = ivec2(gl_FragCoord.xy), mh = textureSize(tMaskA, 0) - 1; float hiM = 0.0, loM = 1.0;',
  '    for (int dy = -2; dy <= 2; dy++) for (int dx = -2; dx <= 2; dx++) { float m = maskAt(p0 + ivec2(dx, dy), mh); hiM = max(hiM, m); loM = min(loM, m); }',
  '    if (hiM - loM < 0.03) { outColor = texelFetch(tColor, p0, 0); return; }',
  '  }',
  // (depth-gated: only where the geometry has an edge — a step in depth to a side — is anything blended; the tiles'
  // painted detail lies on flat faces and stays exactly as drawn)
  '  ivec2 q = ivec2(gl_FragCoord.xy); ivec2 hi = textureSize(tDepth, 0) - 1;',
  '  float dM = texelFetch(tDepth, q, 0).r;',
  '  float dE = abs(texelFetch(tDepth, clamp(q + ivec2(1, 0), ivec2(0), hi), 0).r + texelFetch(tDepth, clamp(q - ivec2(1, 0), ivec2(0), hi), 0).r - 2.0 * dM);',
  '  float dN = abs(texelFetch(tDepth, clamp(q + ivec2(0, 1), ivec2(0), hi), 0).r + texelFetch(tDepth, clamp(q - ivec2(0, 1), ivec2(0), hi), 0).r - 2.0 * dM);',
  '  if (uDepthGate > 0.5 && max(dE, dN) < FXAA_DEPTH * (1.0 - dM) + 1e-6) { outColor = cM; return; }',
  '  float lNW = luma(texture(tColor, uv + vec2(-1.0, -1.0) * uInv).rgb);',
  '  float lNE = luma(texture(tColor, uv + vec2(1.0, -1.0) * uInv).rgb);',
  '  float lSW = luma(texture(tColor, uv + vec2(-1.0, 1.0) * uInv).rgb);',
  '  float lSE = luma(texture(tColor, uv + vec2(1.0, 1.0) * uInv).rgb);',
  '  float lM = luma(cM.rgb);',
  '  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));',
  '  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));',
  // (FXAA 3.11's local-contrast test: a pixel whose neighbourhood varies less than this is no edge and is left as it is
  // — the tiles' painted detail keeps its sharpness; only the geometry's stepped edges are blended)
  '  if (lMax - lMin < max(FXAA_EDGE_MIN, lMax * FXAA_EDGE)) { outColor = cM; return; }',
  '  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));',
  '  float reduce = max((lNW + lNE + lSW + lSE) * (0.25 / 8.0), 1.0 / 128.0);',
  '  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);',
  '  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * uInv;',
  '  vec3 a = 0.5 * (texture(tColor, uv + dir * (1.0 / 3.0 - 0.5)).rgb + texture(tColor, uv + dir * (2.0 / 3.0 - 0.5)).rgb);',
  '  vec3 b = a * 0.5 + 0.25 * (texture(tColor, uv - dir * 0.5).rgb + texture(tColor, uv + dir * 0.5).rgb);',
  '  float lB = luma(b);',
  '  outColor = vec4((lB < lMin || lB > lMax) ? a : b, cM.a);',
  '}',
].join('\n');

/**
 * [CUSTOM 2026-12-06] (owner: "alright you're good to do the cache now") the gates cached too: their boxes never move and
 * their tint is steady (GATE_TINT), so their additive parts are drawn once into one picture (`glow`) and the objective
 * boxes' alpha-blended top part into a second (`top`, premultiplied), each time the cache is; then added in one pass at
 * the gates' place in the order (after the live parts drawn before them — water, decals, 活性源石 — before the ones after
 * them: smog, the range bands, the battle devices): (canvas + glow · k) × (1 − top.a) + top, k today's strength over the
 * one drawn (1 while steady; a pulsing tint would make k scale a picture whose clamped edges no longer scale, so a part
 * that is not steady stays live instead — _layerOf). Exact: a sum of faces past 1 saturates the same way either way.
 */
export const GATE_COMPOSITE_FRAG = [
  'precision highp float; precision highp sampler2D;',
  'uniform sampler2D tAb; uniform sampler2D tGlow; uniform vec2 uK; out vec4 outColor;',
  'void main() {',
  '  ivec2 p = ivec2(gl_FragCoord.xy);',
  '  vec4 ab = texelFetch(tAb, p, 0); vec3 g = texelFetch(tGlow, p, 0).rgb;',
  // (the top part over the glow: canvas × (1 − top.a) + glow · (1 − top.a) + top — the glow drawn first, then the top)
  '  outColor = vec4(ab.rgb + vec3(g.r * uK.x, g.g * uK.y, g.b * uK.y) * (1.0 - ab.a), ab.a);',
  '}',
].join('\n');
/** (render layers of the cached path: 1 the cache; 5 live before the gates; 3 / 4 the gates' glow / top; 0 live after) */
const L_CACHE = 1, L_BEFORE = 5, L_GLOW = 3, L_TOP = 4, L_AFTER = 0;
const PATCH_MARGIN = 12;
/** [CUSTOM 2026-11-26] 设置「棋盘动画」 静止: the 活性源石 sheets' (map_promote_01) clock at their most visible point of the 2 s loop. */
export const PROMOTE_PEAK_T = 1.15;

export function gatePulse(t, [from, mid] = GATE_TINT.start.alpha) {
  const u = ((t % 2) + 2) % 2;
  const x = u < 1 ? u : 2 - u;
  return from + (mid - from) * x * x * (3 - 2 * x);
}

/**
 * Is a named part of an official scene (its ground rect [x0, y0, x1, y1]) shown with the built `areas`? The official
 * scene keeps each field as a sub-graphic it switches on (HIDDEN@n: the left / right normal field, the boss field);
 * a part is shown when its centre lies in one of the areas.
 */
export function sceneGroupVisible(rect, areas) {
  if (!Array.isArray(rect) || rect.length < 4) return true;
  const cx = (rect[0] + rect[2]) / 2, cy = (rect[1] + rect[3]) / 2;
  return (areas || []).some((a) => cx >= a.c0 - 0.5 && cx <= a.c1 + 0.5 && cy >= a.r0 - 0.5 && cy <= a.r1 + 0.5);
}

const areaKey = (list) => (list || []).map((a) => `${a.r0},${a.r1},${a.c0},${a.c1}`).sort().join(';');

const mergeInto = (list) => {
  // concatenate { position, normal, uv, color?, index } records
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.position.length / 3; ni += g.index.length; }
  const position = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), color = new Float32Array(nv * 3);
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const g of list) {
    const n = g.position.length / 3;
    position.set(g.position, vo * 3);
    if (g.normal) normal.set(g.normal, vo * 3);
    if (g.uv) uv.set(g.uv, vo * 2);
    if (g.color) color.set(g.color, vo * 3); else color.fill(1, vo * 3, (vo + n) * 3);
    for (let i = 0; i < g.index.length; i++) index[io + i] = g.index[i] + vo;
    vo += n; io += g.index.length;
  }
  return { position, normal, uv, color, index };
};

/** Apply a 4×4-free transform (scale s, rotate about z by `rot` quarter turns, translate) to board-space data. */
/** [CUSTOM 2026-11-27] World box { x0, x1, y0, y1, z0, z1 } of placed mesh data (null when empty): BoardScene.occluders. */
function aabbOf(m) {
  const p = m && m.position;
  if (!p || p.length < 3) return null;
  const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i + 2 < p.length; i += 3) {
    if (p[i] < b.x0) b.x0 = p[i];
    if (p[i] > b.x1) b.x1 = p[i];
    if (p[i + 1] < b.y0) b.y0 = p[i + 1];
    if (p[i + 1] > b.y1) b.y1 = p[i + 1];
    if (p[i + 2] < b.z0) b.z0 = p[i + 2];
    if (p[i + 2] > b.z1) b.z1 = p[i + 2];
  }
  if (!Number.isFinite(b.x0 + b.x1 + b.y0 + b.y1 + b.z0 + b.z1)) return null;
  // [CUSTOM 2026-11-29] the model's own corners for its silhouette (render/occlusion.js boxHull): the box over-reaches a
  // model whose top is not flat (the 阻隔工事's back edge stands 0.04–0.08 below its highest point) — a strip of floor
  // showed between the crate and the unit cut behind it
  b.pts3 = p.length / 3 <= 4096 ? p : null;
  return b;
}

function placeMesh(src, { x = 0, y = 0, z = 0, s = 1, sz = s, rot = 0 }) {
  const p = src.position, n = src.normal;
  const pos = new Float32Array(p.length), nrm = n ? new Float32Array(n.length) : null;
  const a = rot * Math.PI / 2, ca = Math.round(Math.cos(a)), sa = Math.round(Math.sin(a));
  for (let i = 0; i < p.length; i += 3) {
    const px = p[i] * s, py = p[i + 1] * s;
    pos[i] = x + px * ca - py * sa; pos[i + 1] = y + px * sa + py * ca; pos[i + 2] = z + p[i + 2] * sz;
    if (nrm) { nrm[i] = n[i] * ca - n[i + 1] * sa; nrm[i + 1] = n[i] * sa + n[i + 1] * ca; nrm[i + 2] = n[i + 2]; }
  }
  return { ...src, position: pos, normal: nrm };
}

/**
 * Grow a textured plane `k`× about (cx, cy) keeping its texel density: positions scale by k, UVs scale by k about
 * the texture centre (0..1 → (1−k)/2..(1+k)/2), so a MirroredRepeat texture tiles seamlessly around the original.
 */
export function extendPlane(src, cx, cy, k = 1) {
  if (!(k > 1) || !src || !src.position) return src;
  const p = src.position, pos = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) { pos[i] = cx + (p[i] - cx) * k; pos[i + 1] = cy + (p[i + 1] - cy) * k; pos[i + 2] = p[i + 2]; }
  let uv = src.uv;
  if (uv) { uv = new Float32Array(src.uv.length); for (let i = 0; i < uv.length; i++) uv[i] = 0.5 + (src.uv[i] - 0.5) * k; }
  return { ...src, position: pos, uv };
}

/**
 * The four upright quads of the 活性源石 tile effect map_promote_01 (battle/prefabs/effects/map.ab), in Unity
 * prefab space: root → static_offset (0, 0, 0.29) → fixed (0, 0, 0.129) → Quad … Quad (3), each the built-in Unity
 * Quad (1 × 1 in local x / y, uv 0..1) with its local position, rotation (x, y, z, w) and scale.
 */
export const PROMOTE_QUADS = Object.freeze([
  { pos: [0.462, -0.0, -0.789], rot: [0, -0.7071068, 0, 0.7071068], scale: [1, 1, 1] },
  { pos: [-0.56, -0.0, -1.178], rot: [-0, -0.7071068, 0, 0.7071068], scale: [1.899, 1, 1] },
  { pos: [-0.05, -0.5, -1.45], rot: [0.5, -0.5, 0.5, 0.5], scale: [2.784, 1, 1] },
  { pos: [-0.057, 0.494, -0.539], rot: [0.5, -0.5, 0.5, 0.5], scale: [0.526, 1, 1] },
]);
const PROMOTE_PARENT_Z = 0.29 + 0.129;

/**
 * Geometry of map_promote_01 on each tile: Unity's prefab space is the battle map's (x right, y up the board, z down),
 * ours is z up, so a point (x, y, z) of the prefab lands at (c + x, r + y, h − z) on tile (r, c) at height h.
 * [ASSUMED] the effect is spawned at the tile's centre on its surface (the tile's _height 0: our z 0).
 * @param {Array<[number, number]>} tiles [row, col]
 * @param {(r: number, c: number) => number} [heightAt] our z of the tile's surface
 * @returns {{ position: Float32Array, uv: Float32Array, index: Uint16Array|Uint32Array }}
 */
export function promoteGeometry(tiles, heightAt = () => 0) {
  // Unity's Quad mesh: four corners in local x / y, uv (0,0) (1,0) (0,1) (1,1)
  const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [-0.5, 0.5, 0, 1], [0.5, 0.5, 1, 1]];
  const rotate = ([qx, qy, qz, qw], [x, y, z]) => {
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
  };
  const pos = [], uv = [], idx = [];
  for (const [r, c] of tiles || []) {
    const h = heightAt(r, c) || 0;
    for (const q of PROMOTE_QUADS) {
      const b = pos.length / 3;
      for (const [x, y, u, v] of corners) {
        const [px, py, pz] = rotate(q.rot, [x * q.scale[0], y * q.scale[1], 0]);
        pos.push(c + q.pos[0] + px, r + q.pos[1] + py, h - (PROMOTE_PARENT_Z + q.pos[2] + pz));
        uv.push(u, v);
      }
      idx.push(b, b + 1, b + 3, b, b + 3, b + 2);
    }
  }
  const n = pos.length / 3;
  return { position: new Float32Array(pos), uv: new Float32Array(uv), index: n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
}

/** A DynamicWaterTile record the client never draws: the variant without _EMISSION discards every pixel. */
export function dynamicTileHidden(info) {
  const shader = typeof info?.shader === 'string' ? info.shader : '';
  return shader.endsWith('/DynamicWaterTile') && !(Array.isArray(info.keywords) && info.keywords.includes('_EMISSION'));
}

/** Quarter turns (counter-clockwise about +z) that point the wind device's outlet (−x in the mesh) along `dir`. */
export const DIR_TURNS = Object.freeze({ LEFT: 0, DOWN: 1, RIGHT: 2, UP: 3 });

/**
 * [CUSTOM] (owner's report 2026-11-08: "find the game's range grid too, and implement it instead of our current one") The
 * game's range tiles: battle/[pack]common.ab sprite_attack_range (256², white diagonal bands on clear, seamless) drawn
 * with its range_material (_Color alpha 0.749) over each tile in range, tinted the range orange — public/assets/ui/battle/
 * sprite_attack_range.png. One repeat per tile, laid in map space so the bands run on across neighbouring tiles.
 * [CUSTOM] (owner's report 2026-11-11 "the diagnal lines for operator's range should have an animation") the bands move:
 * range_material's _AnimationSpeed 0.5 (its shader Torappu/Battle/AttackRange — _MainTex, _Color, _UnscaledTime, _ZOffset,
 * _AnimationSpeed — ships without readable program code), read as 0.5 texture repeats (tiles) a second, the bands
 * sliding along the map's x [ASSUMED: the direction and the unit].
 */
export const RANGE_TEX_URL = '/assets/ui/battle/sprite_attack_range.png';
export const RANGE_SPEED = 0.5;
const RANGE_ALPHA = 0.749;
/** [CUSTOM] (owner's report 2026-11-16) how far above a tile's height a drawn top still carries the tile highlights: a crate (0.84 over its tile), a barrier block such as act2autochess_m03's MARTHE ones (0.63), not a start / end gate (1.0), see _surfaceZ. */
const HIGHLIGHT_RISE = 0.9;
/** Where _surfaceZ samples a tile's drawn top: its centre first, then 8 points 0.3 tile around it. */
const SURFACE_SAMPLES = [[0, 0], [-0.3, -0.3], [0, -0.3], [0.3, -0.3], [-0.3, 0], [0.3, 0], [-0.3, 0.3], [0, 0.3], [0.3, 0.3]];
/** The range bands' texture offset at scene time `t` (s): RANGE_SPEED repeats a second, wrapped to [0, 1). */
export const rangeOffset = (t) => { const v = (Number(t) || 0) * RANGE_SPEED; return v - Math.floor(v); };
const RANGE_COLOR = 0xff9a2e;
/**
 * [CUSTOM 2026-11-27] (owner: "where operator's range overlaps with boss's for the sliding bar animation, have both colors
 * visible so its more of a blend") the band texture's period along u (texture repeats; sprite_attack_range: two bands per
 * 256 px row, half of each period lit). A second band colour in the highlights (the boss's red hit tiles beside an
 * operator's orange range, LEADER_HIT_STYLE) is laid half a period along — its bands fall in the first colour's gaps — so a
 * tile both light shows alternate orange and red bands, both sliding (one texture, one offset), instead of red over orange.
 */
export const RANGE_BAND_PERIOD_U = 0.5;
/** The u shift of the n-th distinct band colour of a highlight set (0 for the first, half a band period for the second, …). */
export const rangeBandShift = (n) => ((n | 0) % 2) * RANGE_BAND_PERIOD_U / 2;
/** The longest a (re)built scene waits for its programs (render / _warmStep), ms. */
const WARM_MAX_MS = 1500;
/** Texture uploads per frame while a scene warms up: until this many ms of the frame are spent, ms. */
const WARM_UPLOAD_MS = 6;

export class BoardScene {
  /**
   * @param {any} THREE three.js module
   * @param {any} pack load.js loadBoardPack result
   * @param {{ canvas?: HTMLCanvasElement, quality?: string, antialias?: boolean, renderer?: any }} [opts]
   */
  constructor(THREE, pack, opts = {}) {
    this.THREE = THREE;
    this.pack = pack;
    this.opts = opts;
    this.destroyed = false;
    this.lost = false;
    const T = THREE;
    this.renderer = opts.renderer || new T.WebGLRenderer({
      canvas: opts.canvas, antialias: opts.antialias ?? true, alpha: false, stencil: false, depth: true,
      powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserveDrawingBuffer,
    });
    const R = this.renderer;
    R.outputColorSpace = T.SRGBColorSpace;
    R.toneMapping = T.NoToneMapping;
    R.setClearColor(LIGHTING.clear, 1);
    R.shadowMap.enabled = opts.shadows !== false;
    R.shadowMap.type = T.PCFShadowMap;
    R.shadowMap.autoUpdate = false;
    this.canvas = R.domElement;
    this._onLost = (e) => { e.preventDefault?.(); this.lost = true; };
    this.canvas.addEventListener?.('webglcontextlost', this._onLost);

    this.scene = new T.Scene();
    this.scene.fog = new T.Fog(LIGHTING.fog.color, LIGHTING.fog.near, LIGHTING.fog.far);
    this.camera = new T.PerspectiveCamera(40, 16 / 9, 0.5, 120);
    this.focus = focusUniforms(T);
    this.envMap = null;
    this.envRT = null;
    if (opts.environment !== false) {
      try {
        this.envMap = environmentMap(T, R);
        this.envRT = this.envMap?.userData?.pmremTarget || null;
        if (this.envMap) {
          this.scene.environment = this.envMap;
          this.scene.environmentIntensity = LIGHTING.env;
          this.scene.environmentRotation?.set?.(-Math.PI / 2, 0, 0);
        }
      } catch { this.envMap = null; this.envRT = null; }
    }
    this.focusTarget = null;
    const aniso = Math.min(8, R.capabilities?.getMaxAnisotropy?.() || 1);
    const img = pack?.images || {};
    this.tex = {
      D: makeTexture(T, img.D, { aniso }), N: makeTexture(T, img.N, { srgb: false, aniso }), R: makeTexture(T, img.R, { srgb: false, aniso }),
      E: makeTexture(T, img.E, { aniso }), common: makeTexture(T, img.common, { aniso }), commonE: makeTexture(T, img.commonE, { aniso }),
      BG: makeTexture(T, img.BG, { aniso }), wind: makeTexture(T, img.wind, { aniso }), gate: makeTexture(T, img.gate, { srgb: false }), gateEnd: makeTexture(T, img.gateEnd, { srgb: false }),
      waterN: makeTexture(T, img.waterN, { srgb: false, repeat: true }), caustics: makeTexture(T, img.caustics, { srgb: false, repeat: true }),
      noise: makeTexture(T, img.noise, { srgb: false, repeat: true }),
      smoothWaves: makeTexture(T, img.smoothWaves, { srgb: false, repeat: true }),
      waterNoise: makeTexture(T, img.waterNoise, { srgb: false, repeat: true }),
      promoteFlow: makeTexture(T, img.promoteFlow, { srgb: false, repeat: true }),
      promoteMask: makeTexture(T, img.promoteMask, { srgb: false, repeat: true }),
      platform: makeTexture(T, img.platform, { aniso }),
      crate: makeTexture(T, img.crate, { aniso }),
    };
    if (this.tex.BG) { this.tex.BG.wrapS = T.MirroredRepeatWrapping; this.tex.BG.wrapT = T.MirroredRepeatWrapping; }
    this.mat = {
      board: boardMaterial(T, this.tex, this.focus, { emissive: LIGHTING.emissive, roughness: LIGHTING.roughness }),
      glass: glassMaterial(T, this.tex, this.focus, { emissive: LIGHTING.emissive, roughness: LIGHTING.roughness }),
      decal: this.tex.common ? decalMaterial(T, this.tex, this.focus) : null,
      pipe: pipeMaterial(T, this.focus),
      bg: this.tex.BG ? unlitMaterial(T, this.tex.BG, new T.Color().setScalar(LIGHTING.bg.color * LIGHTING.bg.dim)) : new T.MeshBasicMaterial({ color: 0x1a1d1f }),
      wind: this.tex.wind ? unlitMaterial(T, this.tex.wind) : null,
      gateStartAdd: this.tex.gate ? gateMaterial(T, this.tex.gate, { additive: true, tint: GATE_TINT.start.rgb }) : null,
      gateEndAdd: this.tex.gate ? gateMaterial(T, this.tex.gate, { additive: true, tint: GATE_TINT.end.rgb }) : null,
      gateEndAb: this.tex.gate ? gateMaterial(T, this.tex.gate, { additive: false, tint: GATE_TINT.endAb.rgb }) : null,
      // ([CUSTOM 2026-12-06] (owner: "dump the game install and match") tile_start's Start_up again alpha-blended
      // ([opt]start_end_ab: the solid red over the board), tile_end's base parts with end_02 (T_ending_A, additive))
      gateStartAb: this.tex.gate ? gateMaterial(T, this.tex.gate, { additive: false, tint: GATE_TINT.startAb.rgb }) : null,
      gateEndBase: this.tex.gateEnd ? gateMaterial(T, this.tex.gateEnd, { additive: true, tint: GATE_TINT.end.rgb }) : null,
      edge: glowMaterial(T, dashTexture(T)),
      water: waterMaterial(T, this.tex, this.focus),
      mire: mireMaterial(T, this.tex, this.focus),
      infection: infectionMaterial(T, this.tex, this.focus),
      promote: this.tex.promoteFlow && this.tex.promoteMask ? promoteMaterial(T, this.tex, this.focus) : null,
      smog: smogMaterial(T, this.tex, this.focus),
      shadowCatcher: new T.ShadowMaterial({ opacity: 0.32, color: 0x000000 }),
      platform: this.tex.platform ? trapMaterial(T, this.tex.platform, this.focus, pack?.materials?.trap?.MT_trap_1106_achplat || null, LIGHTING.key.dir) : null,
      crate: this.tex.crate ? trapMaterial(T, this.tex.crate, this.focus, pack?.materials?.trap?.MT_trap_1105_accrate
        || { floats: { _Ambient: 0.809, _Diffuse: 0.271 } }, LIGHTING.key.dir) : null,
    };
    // lights
    const hemi = new T.HemisphereLight(LIGHTING.hemi.sky, LIGHTING.hemi.ground, LIGHTING.hemi.intensity);
    hemi.position.set(0, 0, 1);
    this.scene.add(hemi);
    const key = new T.DirectionalLight(LIGHTING.key.color, LIGHTING.key.intensity);
    key.castShadow = R.shadowMap.enabled;
    key.shadow.mapSize.set(LIGHTING.shadow.size, LIGHTING.shadow.size);
    key.shadow.radius = LIGHTING.shadow.radius;
    key.shadow.bias = LIGHTING.shadow.bias;
    key.shadow.normalBias = LIGHTING.shadow.normalBias;
    this.scene.add(key, key.target);
    this.key = key;
    this.hemi = hemi;
    // static board geometry (rebuilt by setStage / setArea) and the battle device meshes (owned by render/units.js
    // DeviceView handles: they must survive a rebuild — a camera flight between areas rebuilds mid-battle)
    this.root = new T.Group();
    this.dynamic = new T.Group();
    this.scene.add(this.root, this.dynamic);
    this.stageKey = null;
    this.stage = null;
    this.scenePacks = new Map();   // stage id → official scene pack (setScenePack)
    this.sceneRes = new Map();     // pack key → { tex, lm, mats } GPU resources (kept across rebuilds)
    this.official = null;
    this.sceneWater = [];
    this.area = AREAS.normal;
    this.areaKey = areaKey(AREAS.normal);
    this.battleRect = null;
    this.devices = new Set();
    this.time = 0;
    this.size = { w: 1, h: 1, dpr: 1 };
    this.camVersion = -1;
    this.camRef = null;
    this.frames = 0;
    // [CUSTOM 2026-11-26] 设置「画面预设」 棋盘动画 (public/js/graphics.js boardAnim): 'full' | 'smooth' | 'still' (setAnimMode)
    this.animMode = 'full';
    this._stillT = null;   // the time the animated parts are held at while 'still'
    this._liveAt = 0;      // when the animated parts were last drawn ('smooth')
    this.lastMs = 0;
    this._crateGeom = undefined;
    this._boxGeom = null;
    this._platformGeom = undefined;
  }

  // ---- geometry ----------------------------------------------------------------------------------------------

  _geometry(data) {
    const T = this.THREE;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(data.position, 3));
    if (data.normal) g.setAttribute('normal', new T.BufferAttribute(data.normal, 3));
    if (data.uv) g.setAttribute('uv', new T.BufferAttribute(data.uv, 2));
    if (data.color) g.setAttribute('color', new T.BufferAttribute(data.color, 3));
    g.setIndex(new T.BufferAttribute(data.index, 1));
    if (!data.normal) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  _mesh(data, material, { cast = true, receive = true, order = 0 } = {}) {
    if (!data || !material || !(data.index?.length > 0)) return null;
    const m = new this.THREE.Mesh(this._geometry(data), material);
    m.castShadow = cast; m.receiveShadow = receive; m.renderOrder = order;
    m.matrixAutoUpdate = false; m.updateMatrix();
    this.root.add(m);
    return m;
  }

  _clear() {
    for (const ch of [...this.root.children]) {
      this.root.remove(ch);
      ch.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    this.meshes = {};
    this._hlGen = (this._hlGen || 0) + 1;   // the tile tops may have moved: the highlights are laid again (setHighlights)
  }

  /** The old atlas box: kept for mounds and missing-art installs (including the procedural-box fallback). */
  boxGeometry() {
    if (this._boxGeom) return this._boxGeom;
    const uv = this.pack?.uv || {};
    const obj = this.pack?.meshes?.box;
    let base;
    if (obj && obj.normal) base = objToBoard(obj, 0.01);
    else base = boxData(0.9, 0.675);
    this._boxGeom = boxProjectUV(base, uv.crateTop || { src: 'D', rect: [1222, 1938, 134, 108] }, uv.crateSide || { src: 'D', rect: [1087, 1938, 134, 108] });
    this._boxGeom.color = null;
    return this._boxGeom;
  }

  /**
   * 阻隔工事: battle prefab Graphic/Mesh/trap_1105_accrate has identity parents, X rotation −90°, scale 0.01.
   * Undo OBJ's mirrored X, apply that rotation, then battle −z → board height: (−x, z, y) × 0.01 = objToBoard.
   * Keep the authored UVs and pivot (base ~0.002, top ~0.838, footprint ~1.013 × 1.019 tiles), no recentering.
   */
  clientCrateGeometry() {
    if (this._crateGeom !== undefined) return this._crateGeom;
    const obj = this.pack?.meshes?.crate;
    this._crateGeom = obj?.normal && obj?.uv && this.mat.crate ? objToBoard(obj, 0.01) : null;
    return this._crateGeom;
  }

  crateGeometry() { return this.clientCrateGeometry() || this.boxGeometry(); }

  /** DeviceView's dimensions follow the active model; 2D and missing-art boxes keep their old spec. */
  deviceSpec(spec) {
    if (spec?.top !== 'crateTop' || !this.clientCrateGeometry()) return spec;
    if (!this._crateSpec) {
      const { min, max } = this.pack.meshes.crate.bounds;
      this._crateSpec = { ...spec, size: (max[0] - min[0]) * 0.01, height: max[1] * 0.01 };
    }
    return this._crateSpec;
  }

  /**
   * The official 射击台 model in board space (trap_1106_achplat at its prefab scale 0.01: 1.05 tiles square, 0.465
   * high — render/style.js TILE_H.platform is its top), or null without the local art (layout.js draws the slab).
   */
  platformGeometry() {
    if (this._platformGeom !== undefined) return this._platformGeom;
    const obj = this.pack?.meshes?.platform;
    this._platformGeom = obj && obj.normal && obj.uv && this.mat.platform ? objToBoard(obj, 0.01) : null;
    return this._platformGeom;
  }

  /** Built areas (inclusive tile rects): rebuilds when they change. */
  setArea(rects) {
    const list = Array.isArray(rects) && rects.length ? rects : AREAS.normal;
    const k = areaKey(list);
    if (k === this.areaKey) return false;
    this.area = list;
    this.areaKey = k;
    if (this.stage) { this.stageKey = null; this.setStage(this.stage); }
    return true;
  }

  /** Rebuild everything for a stage (no-op when the same stage object/grid is set again). */
  setStage(stage) {
    if (this.destroyed) return;
    const official = stage ? this.scenePacks.get(stage.id) || null : null;
    const key = stage ? `${stage.id || ''}|${official ? official.key : ''}|${(stage.rows || []).join('/')}|${JSON.stringify((stage.devices || []).map((d) => [d.key, d.pos, d.active, d.dir]))}` : '';
    if (key === this.stageKey) return;
    this.stageKey = key;
    this.stage = stage || null;
    this._clear();
    this.sceneWater = [];
    this.official = null;
    if (!stage) { applyWaterMaterial(this.mat.water, null); return; }
    const board = buildBoard(stage, { uv: this.pack?.uv || null, area: this.area, platformMesh: !!this.platformGeometry() });
    this.board = board;
    const M = this.meshes = {};
    this.official = official && this._buildScene(official) ? official : null;
    // Apply only the active, successfully built pack: preloading another stage must not recolour this board.
    // setScenePack rebuilds the current stage, so replacement/removal also restores parameters and cube defines.
    const waterPack = this.official;
    applyWaterMaterial(this.mat.water, sceneWaterInfo(waterPack?.doc), waterPack ? {
      env: this._sceneResources(waterPack).env, envRange: waterPack.doc?.env?.range, envMips: waterPack.doc?.env?.mips,
    } : {});
    if (!this.official) {
      M.board = this._mesh(board.buckets.board, this.mat.board);
      M.glass = this._mesh(board.buckets.glass, this.mat.glass);
      M.decal = this._mesh(board.buckets.decal, this.mat.decal, { cast: false });
      M.pipe = this._mesh(board.buckets.pipe, this.mat.pipe);
    } else {
      // the scene has no device slabs: the 特制水上平台 / 封印的地面 slabs (and the 射击台's without its model) stay
      // drawn on it (units stand on them at tiles.js heightAt; GitHub #569)
      // [CUSTOM] without the official 射击台 model (mesh/trap_110 not extracted) a 远程位 platform on an official scene is a
      // copy of the player-picked official high-ground block (platformClone.js), once its scene (setPlatformDonor) has
      // loaded — the procedural slab meanwhile, or when it cannot load
      const copied = !this.platformGeometry() && this._buildPlatformCopies(this.official, board);
      if (!copied) M.raised = this._mesh(board.buckets.raised, this.mat.board);
      M.raisedDecal = this._mesh(board.buckets.raisedDecal, this.mat.decal, { cast: false });
    }
    this._buildDevices(board);
    this._buildGates(board);
    // [CUSTOM] (user request 2026-10-14) an official scene has its own deploy-area markings: no cyan dashed edges (they
    // drew over the map, pulled forward by the glow's polygon offset), and no spotlight dimming outside the lit field
    if (!this.official) this._buildEdges(board);
    this.focus.uFocusDim.value = this.official ? OFFICIAL_FOCUS_DIM : FOCUS_DIM;
    this._buildTerrain(board);
    if (!this.official) this._buildBackground(board);
    this._fitShadow(board);
    this.renderer.shadowMap.needsUpdate = true;
    this._cacheDirty = true;   // [CUSTOM] static-layer cache (render / _draw)
  }

  /**
   * [CUSTOM] The official scene the 远程位 platform copies are cut from (platformClone.js PLATFORM_DONOR); rebuilds the
   * current stage when it is on an official scene with platforms.
   */
  setPlatformDonor(pack) {
    if (this.destroyed || (this.platformDonor || null) === (pack || null)) return false;
    this.platformDonor = pack || null;
    if (this.stage && this.official && (this.board?.devices || []).some((d) => d.kind === 'platform')) { this.stageKey = null; this.setStage(this.stage); }
    return true;
  }

  /** [CUSTOM] Meshes of the platform copies (see setStage); true when they replace the procedural slab. */
  _buildPlatformCopies(pack, board) {
    const plats = (board.devices || []).filter((d) => d.kind === 'platform').map((d) => ({ r: d.r, c: d.c, z0: d.z0 }));
    const donor = this.platformDonor;
    if (!plats.length || !donor || !Array.isArray(donor.chunks)) return false;
    let res;
    // the cut block asset sits on tile doc.at (tools/cut-platform.mjs: 0,0); a whole donor scene on PLATFORM_DONOR
    const at = Array.isArray(donor.doc?.at) ? { r: donor.doc.at[0], c: donor.doc.at[1] } : PLATFORM_DONOR;
    try { res = platformCopies(this.sceneChunks || [], donor.chunks, plats, TILE_H.platform, at); } catch (err) { console.warn('[board3d] platform copies failed', err); return false; }
    if (res.open.length && !res.buckets.length) return false;
    const T = this.THREE;
    const sr = this._sceneResources(donor);
    const infos = donor.doc?.materials || {};
    let n = 0;
    for (const c of res.buckets) {
      const info = infos[c.material] || null;
      const mk = sceneMaterialKey(c, info);
      let mat = sr.mats.get(mk);
      if (!mat) {
        mat = sceneMaterial(T, {
          map: sr.tex[info?.map] || null, lightMap: c.lightmap >= 0 ? (sr.lm[c.lightmap] || null) : null, info,
          light: donor.doc?.light || null, lightRange: donor.doc?.lightRange, lightEncoding: donor.doc?.lightEncoding,
        }, this.focus);
        sr.mats.set(mk, mat);
      }
      mat.uniforms.uBright.value = sceneBrightness(this.stage?.id);   // [CUSTOM] the map it sits on
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(c.position, 3));
      g.setAttribute('normal', new T.BufferAttribute(c.normal, 4, true));
      g.setAttribute('uv', new T.BufferAttribute(c.uv, 2));
      g.setAttribute('aLm', new T.BufferAttribute(c.uv1, 2));
      g.setAttribute('aColor', new T.BufferAttribute(c.color, 4, true));
      g.setIndex(new T.BufferAttribute(c.index, 1));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, mat);
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.renderOrder = mat.userData?.blend === 'blend' ? 2 : mat.userData?.blend === 'cutout' ? -3 : -4;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      this.root.add(mesh);
      this.meshes[`platform${n++}`] = mesh;
    }
    return true;
  }

  /** Use (or drop, with null) the official scene of stage `id`; rebuilds when that stage is the current one. */
  setScenePack(id, pack) {
    if (this.destroyed || typeof id !== 'string' || !id) return false;
    const prev = this.scenePacks.get(id) || null;
    if (prev === (pack || null)) return false;
    if (prev) this._disposeScene(prev);
    if (pack) this.scenePacks.set(id, pack); else this.scenePacks.delete(id);
    if (this.stage && this.stage.id === id) { this.stageKey = null; this.setStage(this.stage); }
    return true;
  }

  /** Textures and materials of a scene pack (created once per pack, kept across rebuilds). */
  _sceneResources(pack) {
    let res = this.sceneRes.get(pack.key);
    if (res) return res;
    const T = this.THREE;
    const aniso = Math.min(8, this.renderer.capabilities?.getMaxAnisotropy?.() || 1);
    const tex = {}, data = {}, lm = [];
    for (const [name, img] of Object.entries(pack.images?.tex || {})) tex[name] = makeTexture(T, img, { aniso, repeat: true });
    for (const [name, img] of Object.entries(pack.images?.data || {})) data[name] = makeTexture(T, img, { srgb: false, aniso, repeat: true });
    for (const img of pack.images?.lm || []) lm.push(img ? makeTexture(T, img, { srgb: false }) : null);
    res = { tex, data, lm, env: sceneEnvTexture(T, pack.images?.env, pack.doc?.env), mats: new Map() };
    this.sceneRes.set(pack.key, res);
    return res;
  }

  _disposeScene(pack) {
    const res = this.sceneRes.get(pack.key);
    if (!res) return;
    for (const m of res.mats.values()) m.dispose();
    for (const t of [...Object.values(res.tex), ...Object.values(res.data), ...res.lm, res.env]) t?.dispose?.();
    this.sceneRes.delete(pack.key);
  }

  /**
   * The official scene's meshes: the base plus the fields of the built areas, one mesh per material and lightmap
   * page (`mergeSceneChunks`). A switched-off HIDDEN part is left out before the merge.
   */
  _buildScene(pack) {
    const T = this.THREE;
    const res = this._sceneResources(pack);
    const infos = pack.doc?.materials || {};
    this.sceneWater = [];
    const buckets = new Map();
    this.sceneChunks = [];   // [CUSTOM] the chunks on screen (platformClone.js: is a platform tile already raised?)
    for (const c of pack.chunks || []) {
      if (c.group && !sceneGroupVisible(pack.groups?.[c.group], this.area)) continue;
      this.sceneChunks.push(c);
      const info = infos[c.material] || null;
      const mk = sceneMaterialKey(c, info);
      let bucket = buckets.get(mk);
      if (!bucket) { bucket = { info, chunks: [] }; buckets.set(mk, bucket); }
      bucket.chunks.push(c);
    }
    let n = 0;
    for (const [mk, bucket] of buckets) {
      const c = mergeSceneChunks(bucket.chunks);
      const info = bucket.info;
      const surface = isSceneWater(info, c.material);
      const water = surface || info?.kind === 'water';
      // Torappu/Scene/DynamicWaterTile without _EMISSION (MT_Dosshore_UI, the 深水区 tile frames of act1 m05 / act2 m04)
      // compiles to `discard` for every pixel (in-season Android GLSL): the client draws nothing there. Drawn by our decal
      // shader it was the opaque blue / green sheet over the pool.
      if (dynamicTileHidden(info)) continue;
      let mat = res.mats.get(mk);
      if (!mat) {
        mat = surface
          ? stylizedWaterMaterial(T, { bump: this.tex.smoothWaves, noise: this.tex.waterNoise, caustics: this.tex.caustics }, this.focus, info,
            { env: res.env, envRange: pack.doc?.env?.range })
          : water ? sceneWaterDecalMaterial(T, this.tex, this.focus, info)
          : sceneMaterial(T, {
            bright: sceneBrightness(this.stage?.id ?? pack.doc?.stage),   // [CUSTOM]
            map: res.tex[info?.map] || null, lightMap: c.lightmap >= 0 ? (res.lm[c.lightmap] || null) : null, info,
            light: pack.doc?.light || null, lightRange: pack.doc?.lightRange, lightEncoding: pack.doc?.lightEncoding,
            normalMap: res.data[info?.normalMap] || null, glossMap: res.data[info?.glossMap] || null,
            // sRGB. sceneMaterial samples it only when _EMISSION is on, so a map without the keyword stays unlit.
            emissionMap: res.tex[info?.emissionMap] || null,
            env: res.env, envRange: pack.doc?.env?.range,
          }, this.focus);
        res.mats.set(mk, mat);
      }
      if (water) this.sceneWater.push(mat);
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(c.position, 3));
      g.setAttribute('normal', new T.BufferAttribute(c.normal, 4, true));
      g.setAttribute('uv', new T.BufferAttribute(c.uv, 2));
      g.setAttribute('aLm', new T.BufferAttribute(c.uv1, 2));
      g.setAttribute('aColor', new T.BufferAttribute(c.color, 4, true));
      g.setIndex(new T.BufferAttribute(c.index, 1));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, mat);
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.renderOrder = water ? 1 : mat.userData.blend === 'blend' ? 2 : mat.userData.blend === 'cutout' ? -3 : -4;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      mesh.userData.sceneWater = surface;
      mesh.userData.sceneSolid = !water && mat.userData.blend !== 'blend';
      this.root.add(mesh);
      this.meshes[`scene${n++}`] = mesh;
    }
    this._bakeWaterFloor();
    return n > 0;
  }

  /**
   * The height of the scene under the official water surfaces, for StylizedWater's depth colour (materials.js
   * stylizedWaterMaterial, which in the client reads the camera depth texture). One top-down orthographic render of the
   * solid scene meshes over the surfaces' bounds into a half-float target: R = the highest world z at each texel.
   * [ASSUMED] 16 texels a tile (≤ 1024 a side); the floor straight below stands in for the point seen through the pixel.
   */
  _bakeWaterFloor() {
    const T = this.THREE, R = this.renderer;
    this.waterFloorRT?.dispose?.();
    this.waterFloorRT = null;
    const water = [], solid = [];
    for (const m of this.root.children) {
      if (m.userData?.sceneWater && m.material?.userData?.stylized) water.push(m);
      else if (m.userData?.sceneSolid) solid.push(m);
    }
    if (!water.length || !T.WebGLRenderTarget || !T.OrthographicCamera || !R?.setRenderTarget) return;
    this.root.updateMatrixWorld(true);
    const box = new T.Box3();
    for (const m of water) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); }
    const pad = 0.5, x0 = box.min.x - pad, y0 = box.min.y - pad, w = box.max.x - box.min.x + 2 * pad, h = box.max.y - box.min.y + 2 * pad;
    const per = Math.min(16, 1024 / Math.max(w, h));
    const rt = new T.WebGLRenderTarget(Math.max(1, Math.ceil(w * per)), Math.max(1, Math.ceil(h * per)), {
      type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: true,
    });
    const cam = new T.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, 200);
    cam.position.set(x0 + w / 2, y0 + h / 2, 100);
    cam.up.set(0, 1, 0);
    cam.lookAt(x0 + w / 2, y0 + h / 2, 0);
    cam.updateMatrixWorld();
    const zMat = new T.ShaderMaterial({
      vertexShader: 'varying float vZ; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vZ = w.z; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying float vZ; void main() { gl_FragColor = vec4(vZ, 0.0, 0.0, 1.0); }',
      side: T.DoubleSide,
    });
    const scene = new T.Scene();
    scene.overrideMaterial = zMat;
    // nothing below a texel (open sea): a floor far down, i.e. the deep colour
    const under = new T.Mesh(new T.PlaneGeometry(w, h), zMat);
    under.position.set(x0 + w / 2, y0 + h / 2, -50);
    scene.add(under);
    const parents = solid.map((m) => m.parent);
    for (const m of solid) scene.add(m);   // borrowed for the bake, returned below
    const prevTarget = R.getRenderTarget?.() ?? null, prevClear = new T.Color(), prevAlpha = R.getClearAlpha?.() ?? 1;
    R.getClearColor?.(prevClear);
    try {
      R.setRenderTarget(rt);
      R.setClearColor(prevClear, 1);
      R.clear(true, true, true);
      R.render(scene, cam);
    } finally {
      R.setRenderTarget(prevTarget);
      R.setClearColor(prevClear, prevAlpha);
      solid.forEach((m, i) => parents[i].add(m));
      under.geometry.dispose();
      zMat.dispose();
    }
    this.waterFloorRT = rt;
    for (const m of water) {
      const u = m.material.uniforms;
      u.uFloor.value = rt.texture;
      u.uFloorRect.value.set(x0, y0, w, h);
      u.uHasFloor.value = 1;
    }
  }

  _buildDevices(board) {
    const crates = [], blowers = [], platforms = [];
    this.staticCrates = [];
    const wind = this.pack?.meshes?.blower ? objToBoard(this.pack.meshes.blower, 1) : null;
    const plat = this.platformGeometry();
    for (const mat of [this.mat.platform, this.mat.crate]) if (mat) {
      // lit by the official scene's own key light when one is drawn, else by the procedural board's
      const dir = this.official?.doc?.light?.dir;
      mat.uniforms.uLightDir.value.set(...(Array.isArray(dir) && dir.length === 3 ? dir : LIGHTING.key.dir)).normalize();
    }
    for (const d of board.devices) {
      if (d.kind === 'crate') this.staticCrates.push(d);
      else if (d.kind === 'platform' && plat) platforms.push(placeMesh(plat, { x: d.c, y: d.r, z: d.z0 }));
      else if (d.kind === 'blower' && wind && this.mat.wind) blowers.push(placeMesh(wind, { x: d.c, y: d.r, z: d.z0 + 0.078, rot: DIR_TURNS[d.dir] ?? 0 }));
      else if (d.kind === 'blower' || d.kind === 'turret') crates.push(placeMesh(boxWithTop(this.pack?.uv, d.kind), { x: d.c, y: d.r, z: d.z0 }));
      else if (d.kind === 'mound') crates.push(placeMesh(this.boxGeometry(), { x: d.c, y: d.r, z: d.z0, s: 0.95, sz: 0.55 }));
      else if (d.kind === 'bush') crates.push(placeMesh(bushData(), { x: d.c, y: d.r, z: d.z0 }));
    }
    if (blowers.length) this.meshes.blowers = this._mesh(mergeInto(blowers), this.mat.wind, { receive: false });
    if (crates.length) this.meshes.props = this._mesh(mergeInto(crates), this.mat.board);
    if (platforms.length) this.meshes.platforms = this._mesh(mergeInto(platforms), this.mat.platform);
    // [CUSTOM 2026-11-27] (owner: "barricade should hide part of the operator placed on the tile above, to show depth
    // properly") the device models' world boxes, which hide the Pixi units behind them (occluders(), render/occlusion.js)
    this._propBoxes = [...blowers, ...crates, ...platforms].map(aabbOf).filter(Boolean);
    this._rebuildCrates();
  }

  /**
   * [CUSTOM 2026-11-27] World boxes { x0, x1, y0, y1, z0, z1 } of the device models drawn now (static 阻隔工事 outside the
   * battle rect, 土石结构, blowers, turrets, 射击台 …): render/app.js hands them to render/occlusion.js. `occGen` changes
   * whenever they may have.
   */
  occluders() { return [...(this._propBoxes || []), ...(this._crateBoxes || [])]; }

  _rebuildCrates() {
    if (this.meshes.crates) { this.root.remove(this.meshes.crates); this.meshes.crates.geometry.dispose(); this.meshes.crates = null; }
    const R = this.battleRect;
    const inside = (d) => !!R && d.r >= R.r0 && d.r <= R.r1 && d.c >= R.c0 && d.c <= R.c1;
    const list = (this.staticCrates || []).filter((d) => !inside(d)).map((d) => placeMesh(this.crateGeometry(), { x: d.c, y: d.r, z: d.z0 }));
    this._crateBoxes = list.map(aabbOf).filter(Boolean);   // [CUSTOM 2026-11-27] (occluders)
    this.occGen = (this.occGen || 0) + 1;
    if (list.length) this.meshes.crates = this._mesh(mergeInto(list), this.clientCrateGeometry() ? this.mat.crate : this.mat.board);
    this.renderer.shadowMap.needsUpdate = true;
    this._cacheDirty = true;   // [CUSTOM] static-layer cache
  }

  /** Battle rect (null in prep): static crates inside it are hidden (the sim spawns them as device units). */
  /**
   * [CUSTOM] Whether the 沼泽 tiles play the game's own effect (official effects on): an official scene then hides our
   * sludge sheet under it (see the terrain meshes).
   */
  setMireFx(on) {
    this.mireFx = !!on;
    if (this.meshes?.mire) this.meshes.mire.visible = !(this.official && this.mireFx);
  }

  setBattleRect(rect) {
    const next = rect ? { r0: rect.r0, r1: rect.r1, c0: rect.c0, c1: rect.c1 } : null;
    if (JSON.stringify(next) === JSON.stringify(this.battleRect)) return;
    this.battleRect = next;
    if (this.board) this._rebuildCrates();
  }

  _buildGates(board) {
    const G = this.pack?.meshes?.gate || {};
    if (!this.tex.gate) return;
    const place = (slot) => {
      const rec = G[slot];
      if (!rec) return null;
      return objToBoard(rec.mesh, 0.01);
    };
    const parts = { startDown: place('startDown'), startUp: place('startUp'), startBack: place('startBack'), endUp: place('endUp') };
    const startAdd = [], startAb = [], endBase = [], endAdd = [], endAb = [];
    // ([CUSTOM 2026-12-06] the gates' patches: each gate's own bounds, from its placed meshes — owner: "on the right board of
    // 2 player board, one of the red boxes" was cut by a guessed box size)
    this.gateSpots = [];
    const spot = (list) => {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const m of list) for (let i = 0; i < m.position.length; i += 3) {
        const x = m.position[i], y = m.position[i + 1], z = m.position[i + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      if (x1 >= x0) this.gateSpots.push({ min: [x0, y0, z0], max: [x1, y1, z1] });
    };
    for (const g of board.gates) {
      // the tile effect's prefab rotation (0, .707, −.707, 0) maps the mesh to (x', −z', y') of the exported OBJ:
      // objToBoard's frame turned half a turn — the warning glyph on the top face points north (the official look)
      const at = { x: g.c, y: g.r, z: g.z + 0.5 + 0.003, rot: 2 };
      // ([CUSTOM 2026-12-06] (owner: "dump the game install and match") battle/prefabs/effects/tile.ab: tile_start's
      // Meshes — Start_down, Start_up, Start_back additive ([opt]start_end_add) and Start_up alpha-blended
      // ([opt]start_end_ab); tile_end's — Start_back, Start_down with end_02 (T_ending_A), Start_up1 additive and
      // alpha-blended; all white, full alpha, steady)
      const mine = [];
      const put = (part, list) => { if (!part) return; const m = placeMesh(part, at); list.push(m); mine.push(m); };
      if (g.kind === 'start') {
        put(parts.startDown, startAdd); put(parts.startUp, startAdd); put(parts.startBack, startAdd);
        put(parts.startUp, startAb);
      } else {
        put(parts.startBack, endBase); put(parts.startDown, endBase);
        put(parts.endUp, endAdd); put(parts.endUp, endAb);
      }
      spot(mine);
    }
    const opt = { cast: false, receive: false, order: 5 };
    if (startAdd.length) this.meshes.gateStart = this._mesh(mergeInto(startAdd), this.mat.gateStartAdd, opt);
    // (the alpha-blended copies over the additive parts — the official look: the solid colour on top)
    if (startAb.length && this.mat.gateStartAb) this.meshes.gateStartAb = this._mesh(mergeInto(startAb), this.mat.gateStartAb, { ...opt, order: 5.5 });
    if (endBase.length && this.mat.gateEndBase) this.meshes.gateEndBase = this._mesh(mergeInto(endBase), this.mat.gateEndBase, opt);
    if (endAdd.length) this.meshes.gateEndAdd = this._mesh(mergeInto(endAdd), this.mat.gateEndAdd, opt);
    if (endAb.length) this.meshes.gateEndAb = this._mesh(mergeInto(endAb), this.mat.gateEndAb, { ...opt, order: 5.5 });
  }

  _buildEdges(board) {
    const pos = [], uv = [], idx = [];
    const w = 0.085, e = 0.018;
    for (const s of board.edges) {
      const x0 = s.c - 0.5, x1 = s.c + 0.5, y0 = s.r - 0.5, y1 = s.r + 0.5, z = s.z + 0.006;
      let q;
      switch (s.dir) {
        case 'S': q = [[x0, y0 + e, z], [x1, y0 + e, z], [x1, y0 + e + w, z], [x0, y0 + e + w, z]]; break;
        case 'N': q = [[x1, y1 - e, z], [x0, y1 - e, z], [x0, y1 - e - w, z], [x1, y1 - e - w, z]]; break;
        case 'E': q = [[x1 - e, y0, z], [x1 - e, y1, z], [x1 - e - w, y1, z], [x1 - e - w, y0, z]]; break;
        default: q = [[x0 + e, y1, z], [x0 + e, y0, z], [x0 + e + w, y0, z], [x0 + e + w, y1, z]]; break;
      }
      const b = pos.length / 3;
      for (const p of q) pos.push(...p);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      // winding: all strips face up
      const n = [(q[1][0] - q[0][0]) * (q[3][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[3][0] - q[0][0])];
      if (n[0] >= 0) idx.push(b, b + 1, b + 2, b, b + 2, b + 3); else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    if (!pos.length) return;
    const nrm = new Float32Array(pos.length); for (let i = 2; i < nrm.length; i += 3) nrm[i] = 1;
    this.meshes.edges = this._mesh({ position: new Float32Array(pos), normal: nrm, uv: new Float32Array(uv), color: null, index: new Uint16Array(idx) }, this.mat.edge, { cast: false, receive: false, order: 3 });
  }

  _buildTerrain(board) {
    const quads = (tiles, z, inset = 0) => {
      const pos = [], uv = [], idx = [];
      for (const [r, c] of tiles) {
        const a = 0.5 - inset, b = pos.length / 3;
        pos.push(c - a, r - a, z, c + a, r - a, z, c + a, r + a, z, c - a, r + a, z);
        uv.push(0, 0, 1, 0, 1, 1, 0, 1);
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
      const nrm = new Float32Array(pos.length); for (let i = 2; i < nrm.length; i += 3) nrm[i] = 1;
      return { position: new Float32Array(pos), normal: nrm, uv: new Float32Array(uv), color: null, index: new Uint16Array(idx) };
    };
    const T = board.terrain;
    const opt = { cast: false, receive: false, order: 2 };
    // An official scene with its own water surface already carries the 深水区 pool: its sunken surface, its ledge and
    // its own water record (MT_AutochessSand_water2 on 战场#08, not the backdrop sea's). Our flat sheet at -0.035
    // covered the ledge and recoloured the pool with the backdrop record.
    if (T.water.length && !(this.official && this.sceneWater.length)) this.meshes.water = this._mesh(quads(T.water, -0.035), this.mat.water, opt);
    // [CUSTOM] (owner's report 2026-11-06: the swamp tiles lacked the game's look) on an official scene the 沼泽 is the
    // tile's own effect mapeff_mud_ground_01 (ofx/battle.js mireTiles): our sludge sheet would cover it, so it shows only
    // while that effect does not play (setMireFx)
    if (T.mire.length) {
      this.meshes.mire = this._mesh(quads(T.mire, 0.006, 0.02), this.mat.mire, opt);
      this.meshes.mire.visible = !(this.official && this.mireFx);
    }
    // The infection (活性源石) glow is our own flat patch; an official scene already carries that floor in its own
    // geometry and textures, so drawing ours on top just overlaps it (#549).
    if (T.infection.length && !this.official) this.meshes.infection = this._mesh(quads(T.infection, 0.007, 0.02), this.mat.infection, opt);
    // the tile's own effect map_promote_01: the glowing red sheets rising from its edges (official scene or not)
    if (T.infection.length && this.mat.promote) {
      const g = promoteGeometry(T.infection);
      const n = g.position.length / 3, nrm = new Float32Array(n * 3);
      for (let i = 2; i < nrm.length; i += 3) nrm[i] = 1;
      this.meshes.promote = this._mesh({ ...g, normal: nrm, color: null }, this.mat.promote, { cast: false, receive: false, order: 3 });
    }
    if (T.smog.length) {
      // two crossed haze cards per grille tile, standing up
      const pos = [], uv = [], idx = [];
      for (const [r, c] of T.smog) {
        for (const [dx, dy] of [[1, 0], [0.7, 0.7]]) {
          const b = pos.length / 3, h = 0.95, w = 0.55;
          pos.push(c - dx * w, r - dy * w, 0.02, c + dx * w, r + dy * w, 0.02, c + dx * w, r + dy * w, h, c - dx * w, r - dy * w, h);
          uv.push(0, 0, 1, 0, 1, 1, 0, 1);
          idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        }
      }
      const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = -1;
      this.meshes.smog = this._mesh({ position: new Float32Array(pos), normal: nrm, uv: new Float32Array(uv), color: null, index: new Uint16Array(idx) }, this.mat.smog, { ...opt, order: 6 });
    }
  }

  _buildBackground(board) {
    const T = this.THREE;
    const B = LIGHTING.bg;
    const cx = (COLS - 1) / 2, cy = (ROWS - 1) / 2;
    let plane = null;
    const obj = this.pack?.meshes?.bgPlane;
    if (obj) plane = objToBoard(obj, B.size / 100);
    const data = plane || { position: new Float32Array([-B.size / 2, -B.size / 2, 0, B.size / 2, -B.size / 2, 0, B.size / 2, B.size / 2, 0, -B.size / 2, B.size / 2, 0]), normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), index: new Uint16Array([0, 1, 2, 0, 2, 3]) };
    const placed = extendPlane(placeMesh(data, { x: cx, y: cy, z: B.z }), cx, cy, B.tiles);
    // the plane may face either way after the axis swap: make it face up
    if (placed.normal && placed.normal[2] < 0) {
      for (let i = 0; i < placed.normal.length; i++) placed.normal[i] = -placed.normal[i];
      const ix = placed.index;
      for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
    }
    this.meshes.bg = this._mesh({ ...placed, color: null }, this.mat.bg, { cast: false, receive: false, order: -2 });
    // the key light's shadow of the island on the ground far below (S_Background_shadow's role)
    const s = B.size;
    const q = { position: new Float32Array([cx - s / 2, cy - s / 2, B.z + 0.02, cx + s / 2, cy - s / 2, B.z + 0.02, cx + s / 2, cy + s / 2, B.z + 0.02, cx - s / 2, cy + s / 2, B.z + 0.02]), normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), color: null, index: new Uint16Array([0, 1, 2, 0, 2, 3]) };
    this.meshes.bgShadow = this._mesh(q, this.mat.shadowCatcher, { cast: false, receive: true, order: -1 });
    void T;
  }

  _fitShadow(board) {
    const k = this.key;
    const b = (board && board.bounds) || {};
    // [ASSUMED] an empty or non-finite board box (no tiles yet) centres the shadow camera at the origin
    // with a 30-tile span. A finite box keeps the previous centre and span.
    const finite = [b.x0, b.x1, b.y0, b.y1].every((v) => Number.isFinite(v));
    const cx = finite ? (b.x0 + b.x1) / 2 : 0;
    const cy = finite ? (b.y0 + b.y1) / 2 : 0;
    const span = finite ? Math.max(b.x1 - b.x0, b.y1 - b.y0) : 30;
    const d = LIGHTING.key.dir;
    const len = Math.hypot(d[0], d[1], d[2]);
    const dist = 30;
    k.position.set(cx + (d[0] / len) * dist, cy + (d[1] / len) * dist, (d[2] / len) * dist);
    k.target.position.set(cx, cy, 0);
    k.target.updateMatrixWorld();
    const cam = k.shadow.camera;
    // light-space box covering the island and its shadow on the background plane
    const half = span / 2 + 9;
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
    cam.near = 1; cam.far = dist + 30;
    cam.updateProjectionMatrix();
    k.updateMatrixWorld();
  }

  // ---- dynamic devices (battle) ------------------------------------------------------------------------------

  /** A crate / device box driven by render/units.js DeviceView (see header). */
  createDevice(spec = { top: 'crateTop' }) {
    const T = this.THREE;
    const self = this;
    const clientCrate = spec.top === 'crateTop' && this.clientCrateGeometry();
    const geom = this._geometry({ ...(clientCrate || this.boxGeometry()), color: null });
    const source = clientCrate ? this.mat.crate : this.mat.board;
    const mat = source.clone();
    mat.transparent = true;
    mat.vertexColors = false;
    // Keep focus and scene light live across stage / camera rebuilds; opacity belongs to this device alone.
    if (clientCrate) Object.assign(mat.uniforms, this.focus, { uMap: source.uniforms.uMap, uLightDir: source.uniforms.uLightDir });
    else mat.onBeforeCompile = source.onBeforeCompile;
    const mesh = new T.Mesh(geom, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.dynamic.add(mesh);
    geom.computeBoundingBox();
    const { min, max } = geom.boundingBox;
    const baseSize = Math.max(0.01, max.x - min.x), baseH = Math.max(0.01, clientCrate ? max.z : max.z - min.z);
    let dead = false;
    // [CUSTOM 2026-11-29] (owner: "Barricade is covering operators feet at the wrong position, there's a bar of yellow at
    // the operators feet of the top operator") the model's own world box as drawn now (render/occlusion.js): the client
    // 阻隔工事 is narrower front to back than across, so the square box DeviceView made from its width reached past its
    // back face and cut the unit behind it above the crate's top edge — a strip of floor showed between
    const src = geom.attributes?.position?.array || null;
    const wp = src && src.length / 3 <= 4096 ? new Float32Array(src.length) : null;
    const lp = wp ? [NaN, NaN, NaN, NaN, NaN] : null;
    const world = { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0, pts3: wp };
    const h = {
      mesh: null,
      board: this,
      get destroyed() { return dead; },
      bounds() { return mesh.visible ? world : null; },
      // (world.pts3: the model's vertices as placed now — its exact convex silhouette, render/occlusion.js boxHull)
      update(cam, b) {
        if (!b || dead) return;
        mesh.visible = (b.alpha ?? 1) > 0.01;
        mesh.position.set(b.x, b.y, b.z);
        const s = (b.size || baseSize) / baseSize;
        mesh.scale.set(s, s, Math.max(0.001, (b.height ?? baseH) / baseH));
        const sz = mesh.scale.z;
        world.x0 = b.x + min.x * s; world.x1 = b.x + max.x * s; world.y0 = b.y + min.y * s; world.y1 = b.y + max.y * s;
        world.z0 = b.z + min.z * sz; world.z1 = b.z + max.z * sz;
        if (lp && (lp[0] !== b.x || lp[1] !== b.y || lp[2] !== b.z || lp[3] !== s || lp[4] !== sz)) {
          for (let i = 0; i < src.length; i += 3) { wp[i] = b.x + src[i] * s; wp[i + 1] = b.y + src[i + 1] * s; wp[i + 2] = b.z + src[i + 2] * sz; }
          lp[0] = b.x; lp[1] = b.y; lp[2] = b.z; lp[3] = s; lp[4] = sz;
        }
        mat.opacity = Math.max(0, Math.min(1, b.alpha ?? 1));
        if (clientCrate) mat.uniforms.uOpacity.value = mat.opacity;
        mat.depthWrite = mat.opacity > 0.98;
      },
      destroy() {
        if (dead) return;
        dead = true;
        self.dynamic.remove(mesh); geom.dispose(); mat.dispose(); self.devices.delete(h);
        if (!self.destroyed) self.renderer.shadowMap.needsUpdate = true;
      },
    };
    this.devices.add(h);
    this.renderer.shadowMap.needsUpdate = true;
    return h;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-07) the tile highlights (range previews, drop targets…) drawn in the scene: `groups`
   * = [{ tiles: [[r, c, z]], style: { color, fill, line } }] (render/tiles.js hands them over while this board draws the
   * board). Each tile is a fill and an outline lying on its top (z = its height), as the Pixi highlight drew them
   * (inset 0.05, outline 0.035 tile), depth-tested against the board — a tile behind a wall or a crate is hidden by it —
   * without writing depth (units are Pixi, drawn over all of this anyway). [] clears.
   */
  setHighlights(groups) {
    const T = this.THREE;
    this._rangeWant = groups;
    if (!this.hl) { this.hl = new T.Group(); this.hl.renderOrder = 5; this.dynamic.add(this.hl); }
    // [CUSTOM] (owner's report 2026-11-13: tapping or dragging an operator makes the board choppy on a phone) the same
    // highlights asked for again change nothing; and the materials are kept (one per colour / opacity / band texture,
    // this._hlMats) instead of being disposed and made anew on every call. Disposing the last material of a shader
    // program deletes the program, so each call recompiled two shader programs on the next frame (measured on a desktop:
    // 4 shader compiles and 7–35 ms per highlight change; far more on a phone).
    const key = JSON.stringify(Array.isArray(groups) ? groups : []) + (this._rangeTex ? '|t' : '') + `|${this._hlGen || 0}`;
    if (key === this._hlKey) return;
    this._hlKey = key;
    if (!this._hlMats) this._hlMats = new Map();
    for (const m of [...this.hl.children]) { this.hl.remove(m); m.geometry.dispose(); }
    const inset = 0.05, lw = 0.035, lift = 0.012;
    let order = 0;
    // [CUSTOM 2026-11-27] (owner: "where operator's range overlaps with boss's for the sliding bar animation, have both
    // colors visible so its more of a blend") each distinct band colour in order of first use; the second is laid half a
    // band period along (rangeBandShift), so where both light a tile their bands alternate instead of one covering the other
    // (the operators' range orange always first: its bands stay where they were)
    const bandColors = [RANGE_COLOR];
    for (const g of Array.isArray(groups) ? groups : []) {
      const bc = g?.style?.stripeColor ?? RANGE_COLOR;
      if (g?.style?.stripes && !bandColors.includes(bc)) bandColors.push(bc);
    }
    for (const g of Array.isArray(groups) ? groups : []) {
      const st = g.style || {};
      const fill = [], line = [], stripe = [];
      for (const [r, c, h] of g.tiles || []) {
        // [CUSTOM 2026-12-19] (owner: "The dashed lines range tiles should operator similarly. Never raised by the tile's
        // height, always stay flat on ground level, and always visible over the tile") the striped range tiles lie on the
        // ground level (z 0) whatever the tile's height, and draw over the board (no depth test: `flat` below); the other
        // highlights (drop targets …) keep the tile's top
        const z = (st.stripes ? 0 : this._surfaceZ(r, c, Number.isFinite(h) ? h : 0)) + lift;
        const x0 = c - 0.5 + inset, x1 = c + 0.5 - inset, y0 = r - 0.5 + inset, y1 = r + 0.5 - inset;
        fill.push([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);
        const a = lw / 2;
        line.push([[x0 - a, y0 - a, z], [x1 + a, y0 - a, z], [x1 + a, y0 + a, z], [x0 - a, y0 + a, z]]);
        line.push([[x0 - a, y1 - a, z], [x1 + a, y1 - a, z], [x1 + a, y1 + a, z], [x0 - a, y1 + a, z]]);
        line.push([[x0 - a, y0 + a, z], [x0 + a, y0 + a, z], [x0 + a, y1 - a, z], [x0 - a, y1 - a, z]]);
        line.push([[x1 - a, y0 + a, z], [x1 + a, y0 + a, z], [x1 + a, y1 - a, z], [x1 - a, y1 - a, z]]);
        // [CUSTOM] (owner's report 2026-11-08: "the game doesn't have two different grid types for displaying range grids,
        // both on placement and when clicking on an operator has the diagonal dashed lines") the striped range tiles:
        // the game's own band texture over the tile's top (RANGE_TEX_URL)
        if (st.stripes) stripe.push([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);
      }
      const add = (quads, opacity, color = st.color ?? 0xff9c33, map = null, du = 0) => {
        if (!quads.length || !(opacity > 0)) return;
        const pos = new Float32Array(quads.length * 12), uv = new Float32Array(quads.length * 8), idx = new Uint32Array(quads.length * 6);
        quads.forEach((q, i) => {
          q.forEach((v, k) => { pos.set(v, i * 12 + k * 3); uv.set([v[0] + du, v[1]], i * 8 + k * 2); });
          idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
        });
        const geom = new T.BufferGeometry();
        geom.setAttribute('position', new T.BufferAttribute(pos, 3));
        geom.setAttribute('uv', new T.BufferAttribute(uv, 2));
        geom.setIndex(new T.BufferAttribute(idx, 1));
        const flat = !!st.stripes;
        const mk = `${color}|${Math.min(1, opacity)}|${map ? map.id : 0}|${flat ? 1 : 0}`;
        let mat = this._hlMats.get(mk);
        if (!mat) {
          mat = new T.MeshBasicMaterial({
            color, map, transparent: true, opacity: Math.min(1, opacity), depthTest: !flat, depthWrite: false,
            side: T.DoubleSide, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
            // [CUSTOM 2026-12-16] (owner's phone, its frame meter: "board shaders chosen again: 2178/s", these materials'
            // version climbing every draw) one pass: three.js draws a transparent double-sided material twice — back faces,
            // then front — setting needsUpdate before each, so every highlight mesh re-chose its shader twice a draw. The
            // highlights are flat quads: one pass draws exactly the same pixels
            forceSinglePass: true,
          });
          this._hlMats.set(mk, mat);
        }
        const mesh = new T.Mesh(geom, mat);
        mesh.renderOrder = 50 + order++;
        mesh.frustumCulled = false;
        this.hl.add(mesh);
      };
      add(fill, stripe.length ? Math.min(st.fill ?? 0.3, 0.12) : (st.fill ?? 0.3));
      const tex = stripe.length ? this._rangeTexture(groups) : null;
      // ([CUSTOM] 2026-11-15 `stripeColor`: the boss's hit tiles in red — the same texture, so the one offset per frame moves both)
      // ([CUSTOM 2026-11-27] the u shift of this band colour: bandColors above)
      if (tex) add(stripe, RANGE_ALPHA, st.stripeColor ?? RANGE_COLOR, tex, rangeBandShift(bandColors.indexOf(st.stripeColor ?? RANGE_COLOR)));
      add(line, st.line ?? 1);
    }
  }

  /**
   * [CUSTOM] (owner's report 2026-11-08) The game's range band texture (RANGE_TEX_URL), loaded once; the highlight groups
   * asked for before it arrived are drawn again when it does. null until then (or without one: no bands).
   */
  _rangeTexture(groups) {
    if (this._rangeTex) return this._rangeTex;
    this._rangeWant = groups;
    if (this._rangeLoading || typeof Image === 'undefined') return null;
    this._rangeLoading = true;
    const img = new Image();
    img.onload = () => {
      if (this.destroyed) return;
      const T = this.THREE;
      const tex = new T.Texture(img);
      tex.wrapS = tex.wrapT = T.RepeatWrapping;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      this._rangeTex = tex;
      if (this._rangeWant) this.setHighlights(this._rangeWant);
    };
    img.onerror = () => { this._rangeLoading = false; };
    img.src = RANGE_TEX_URL;
    return null;
  }

  /** The surfaces under tile (r, c)'s SURFACE_SAMPLES points (each highest first, ≤ 6), cached until the geometry changes. */
  _tileTops(r, c) {
    const sig = this._topsSig();
    if (!this._zCache || this._zCache.sig !== sig) this._zCache = { sig, grid: null, since: typeof performance !== 'undefined' ? performance.now() : 0 };
    if (!this._zCache.grid) {
      try { this._zCache.grid = this._buildTops(); } catch { this._zCache.grid = new Map(); }
    }
    const g = this._zCache.grid;
    if (!(r >= 0 && r < ROWS && c >= 0 && c < COLS) || !g.get) return g.get ? (g.get(`${r},${c}`) || []) : [];
    return g.get(`${r},${c}`) || [];
  }

  /**
   * [CUSTOM] (owner's report 2026-11-17: the first drag of an operator each round froze the game) every tile's
   * SURFACE_SAMPLES points' surfaces in one pass over the board's triangles (what a ray straight down at each point would
   * hit: visible meshes, their material's culling side, ≤ 6 highest first) — 9 raycasts a tile against the whole board
   * took seconds for a field's tiles on the first highlight. → Map 'r,c' → [[z…] per sample].
   */
  _buildTops() {
    const T = this.THREE;
    const NS = SURFACE_SAMPLES.length;
    const hits = new Array(ROWS * COLS * NS);
    const offs = [-0.3, 0, 0.3];
    const si = new Map(SURFACE_SAMPLES.map(([dx, dy], k) => [`${dx},${dy}`, k]));
    this.root.updateMatrixWorld(true);
    const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), M = new T.Matrix4(), IM = new T.Matrix4();
    const tri = (side) => {
      const ux = B.x - A.x, uy = B.y - A.y, vx = C.x - A.x, vy = C.y - A.y;
      const den = ux * vy - uy * vx;   // > 0: the triangle faces up (+z, toward a ray from above) — counter-clockwise from above
      if (Math.abs(den) < 1e-12) return;
      if (side === T.FrontSide && den < 0) return;
      if (side === T.BackSide && den > 0) return;
      const x0 = Math.min(A.x, B.x, C.x), x1 = Math.max(A.x, B.x, C.x), y0 = Math.min(A.y, B.y, C.y), y1 = Math.max(A.y, B.y, C.y);
      const c0 = Math.max(0, Math.ceil(x0 - 0.3)), c1 = Math.min(COLS - 1, Math.floor(x1 + 0.3));
      const r0 = Math.max(0, Math.ceil(y0 - 0.3)), r1 = Math.min(ROWS - 1, Math.floor(y1 + 0.3));
      for (let r = r0; r <= r1; r++) for (const dy of offs) {
        const py = r + dy;
        if (py < y0 || py > y1) continue;
        for (let c = c0; c <= c1; c++) for (const dx of offs) {
          const px = c + dx;
          if (px < x0 || px > x1) continue;
          const wx = px - A.x, wy = py - A.y;
          const s1 = (wx * vy - wy * vx) / den, s2 = (ux * wy - uy * wx) / den;
          if (s1 < -1e-7 || s2 < -1e-7 || s1 + s2 > 1 + 1e-7) continue;
          const z = A.z + s1 * (B.z - A.z) + s2 * (C.z - A.z);
          if (z > 30) continue;
          const k = (r * COLS + c) * NS + si.get(`${dx},${dy}`);
          (hits[k] || (hits[k] = [])).push(z);
        }
      }
    };
    const meshTris = (o, mw) => {
      const geo = o.geometry, pos = geo?.getAttribute?.('position');
      if (!pos) return;
      const idx = geo.index, n = idx ? idx.count : pos.count;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const side = mats[0]?.side ?? T.FrontSide;
      for (let i = 0; i + 2 < n; i += 3) {
        const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
        A.fromBufferAttribute(pos, ia).applyMatrix4(mw); B.fromBufferAttribute(pos, ib).applyMatrix4(mw); C.fromBufferAttribute(pos, ic).applyMatrix4(mw);
        tri(side);
      }
    };
    this.root.traverse((o) => {
      if (!o.isMesh || o.visible === false) return;
      if (o.isInstancedMesh) {
        for (let k = 0; k < o.count; k++) { o.getMatrixAt(k, IM); M.multiplyMatrices(o.matrixWorld, IM); meshTris(o, M); }
      } else meshTris(o, o.matrixWorld);
    });
    const out = new Map();
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const list = [];
      for (let k = 0; k < NS; k++) { const h = hits[(r * COLS + c) * NS + k]; list.push(h ? h.sort((a, b) => b - a).slice(0, 6) : []); }
      out.set(`${r},${c}`, list);
    }
    return out;
  }

  _topsSig() { return `${this.stageKey}|${this.areaKey}|${this.official ? 1 : 0}|${this.root.children.length}`; }

  /** [CUSTOM] The tiles' surfaces (_buildTops) worked out once the board's geometry has stayed the same for a moment, not at the first highlight. */
  _warmTops() {
    const z = this._zCache, sig = this._topsSig();
    if (!this.root.children.length) return;
    if (!z || z.sig !== sig) { this._zCache = { sig, grid: null, since: performance.now() }; return; }
    if (!z.grid && performance.now() - z.since > 400) { this._tileTops(0, 0); this._warmHighlightShaders(); }
  }

  /**
   * [CUSTOM 2026-11-23] (owner: "I see some red frames in frame time when I tap on an operator …") the two shader programs
   * of the tile highlights (setHighlights: the plain fill / outline and the banded range texture) compiled while the
   * board stands idle, with the board's tops, instead of on the first tap that shows a range (measured: ~50 ms on a
   * desktop in that frame). Two materials with the highlights' own parameters are kept, so the programs stay compiled.
   */
  _warmHighlightShaders() {
    if (this._hlWarm || !this.renderer?.compile) return;
    const T = this.THREE;
    try {
      const tex = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      tex.needsUpdate = true;
      const opts = { transparent: true, depthTest: true, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false, forceSinglePass: true,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
      const mats = [new T.MeshBasicMaterial({ ...opts, color: 0xff9c33, opacity: 0.3 }), new T.MeshBasicMaterial({ ...opts, color: 0xff9c33, opacity: 0.5, map: tex })];
      const geom = new T.BufferGeometry();
      geom.setAttribute('position', new T.BufferAttribute(new Float32Array(9), 3));
      geom.setAttribute('uv', new T.BufferAttribute(new Float32Array(6), 2));
      const g = new T.Group();
      for (const m of mats) { const mesh = new T.Mesh(geom, m); mesh.frustumCulled = false; g.add(mesh); }
      this.scene.add(g);
      this.renderer.compile(this.scene, this.camera);
      this.scene.remove(g);
      // [CUSTOM 2026-12-16] (owner's phone recording: the first tap on an operator spent ~40 ms in three.js onFirstUse —
      // getProgramParameter / getProgramInfoLog, waiting for the range highlights' programs to finish) used once, now: the
      // two meshes drawn on their own into a 1 × 1 target written as the canvas is (sRGB, `isXRRenderTarget` — the same
      // programs as on the canvas and the cache targets; their triangle has no area anyway), so the first draw of a real
      // highlight finds the programs ready. (Not the canvas itself: a canvas drawn to is shown anew, and the board relies on
      // an undrawn canvas keeping its last picture.)
      if (T.WebGLRenderTarget && this.renderer.setRenderTarget) {
        const R = this.renderer, warm = new T.Scene();
        const rt = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace, depthBuffer: true });
        rt.isXRRenderTarget = true;
        const prev = R.getRenderTarget();
        warm.add(g);
        try { R.setRenderTarget(rt); R.render(warm, this.camera); } finally { R.setRenderTarget(prev); warm.remove(g); rt.dispose(); }
      }
      this._hlWarm = { mats, tex, geom };
    } catch { this._hlWarm = { mats: [] }; }
  }


  /**
   * [CUSTOM] The drawn top of tile (r, c): the board's surface straight above the tile centre (an official scene's
   * blocks stand a little higher than render/style.js TILE_H — 0.38 against 0.30 for a forbidden block — so a highlight at
   * the TileField height would lie inside the block), used when it is within 0.35 tile of `h` (the TileField height)
   * or a lower floor (down to −0.3: the sunken strips behind the separator walls); a deep pit there keeps `h`.
   * [CUSTOM] (owner's report 2026-11-16: the range tiles were not drawn over the bench tiles nor over a wooden crate) a
   * top up to HIGHLIGHT_RISE above `h` — a crate, a bench pad — is used too, so the highlight lies on it instead of
   * inside it; anything taller (a roof, a tall rock) keeps `h`. Cached until the geometry changes.
   */
  _surfaceZ(r, c, h) {
    const tops = this._tileTops(r, c);
    const ok = (top) => top != null && ((top >= h && top - h <= HIGHLIGHT_RISE) || Math.abs(top - h) <= 0.35 || (top < h && top > -0.3));
    // [CUSTOM] (owner's report 2026-11-17) the highest surface that passes the test, not only the highest surface: on a
    // red gate's tile (S / E, h 0) the gate's 1.0-tall box hid the block under it (0.38), so the range lay at h inside it
    const best = (list) => (Array.isArray(list) ? list.find(ok) : undefined);
    // the centre decides as before; the samples around it only raise the highlight over bumps of the same block (a taller
    // thing on one side — a cactus, a post — fails the same test and is left out)
    const z0 = best(tops[0]);
    if (z0 === undefined) return h;
    let z = z0;
    for (let i = 1; i < tops.length; i++) { const t = best(tops[i]); if (t !== undefined && t > z) z = t; }
    return z;
  }



  // ---- view ------------------------------------------------------------------------------------------------------

  /** The lit field rect ({ r0, r1, c0, c1 } tiles; null = everything lit). Animated in render(). */
  setFocus(rect) {
    this.focusTarget = rect ? [rect.c0 - 0.5, rect.r0 - 0.5, rect.c1 + 0.5, rect.r1 + 0.5] : [-50, -50, 70, 70];
  }

  /**
   * 设置「画面预设」 棋盘阴影 (public/js/graphics.js shadows): the key light's shadow on or off (antialias is fixed at context
   * creation). setQuality(q) is the old name: 'low' meant off.
   */
  setQuality(q) { return this.setShadows(q !== 'low'); }

  setShadows(on) {
    on = !!on;
    const R = this.renderer;
    if (R.shadowMap.enabled === on && this.key.castShadow === on) return false;
    R.shadowMap.enabled = on;
    this.key.castShadow = on;
    R.shadowMap.needsUpdate = true;
    this._cacheDirty = true;   // [CUSTOM] static-layer cache
    return true;
  }

  /**
   * [CUSTOM 2026-11-26] (owner: "make the board update less but look mostly smooth" / "toggles board animation … drawn as a
   * still image … active originium … just have it be at the peak visibility always, no animation") 设置「棋盘动画」:
   *   'full'    the animated parts (water, gates, 沼泽, 活性源石, smog, promote flow) drawn every frame, as before;
   *   'smooth'  drawn at most SMOOTH_BOARD_HZ times a second — the frames between draw nothing on the board (its canvas
   *             keeps its picture); a camera move, an easing focus, a battle device or a rebuild still draws every frame;
   *   'still'   held: the pulses at their most visible (the veins' and the bubbles' uPeak, the gates' strongest alpha),
   *             the flows on one frame — and all of it joins the static-layer cache, so a still frame draws nothing.
   * The range bands keep sliding (they are live).
   */
  /**
   * [CUSTOM 2026-12-01] The static-layer cache made or removed, live (the game's 棋盘缓存 is setReuse below since 2026-12-06).
   * On a multisampled canvas it stays off whatever this says (_makeCache).
   */
  setCache(on) {
    on = on !== false;
    if ((this.opts.cache !== false) === on) return;
    this.opts = { ...this.opts, cache: on };
    this._disposeCache();
    this._cache = undefined;   // (re-made on the next draw, or null when off)
    this._cacheDirty = true;   // (the camera draws every layer outside the cache's own passes: the meshes' layers 0 / 1 need no reset)
  }

  /**
   * [CUSTOM 2026-12-06] (owner: "package … board caching … into one toggle named "Power Saver"") 设置「省电模式」's 棋盘缓存
   * (public/js/graphics.js boardCache), live: off, the cache's still picture is not reused — every frame is drawn whole
   * (_draw) — while its targets stay, because the smoothing (FXAA, always on in the game) runs through them. setCache
   * above removes the cache altogether (no smoothing either): the engine's own switch, for a dev page or a test.
   */
  setReuse(on) {
    on = on !== false;
    if ((this.opts.reuse !== false) === on) return;
    this.opts = { ...this.opts, reuse: on };
    if (this._cache) this._cache.valid = false;
    this._cacheDirty = true;
  }

  /**
   * [CUSTOM 2026-12-06] (owner: "lets see what fxaa looks like") 棋盘边缘平滑 (opts.fxaa; always on in the game since
   * "remove anti aliasing and fxaa, fxaa is always on now" — the switch is the engine's own): FXAA over the cached still picture, live. It runs once each time the cache is drawn (a still board reuses the
   * smoothed picture: next to no cost); frames drawn whole (a camera move, a rebuild) are not smoothed. Without the cache
   * (棋盘缓存 off, or 抗锯齿 on) it does nothing.
   */
  setFxaa(on) {
    on = on !== false;
    if ((this.opts.fxaa !== false) === on) return;
    this.opts = { ...this.opts, fxaa: on };
    if (this._cache) this._cache.valid = false;
  }

  _disposeCache() {
    const c = this._cache;
    if (!c) return;
    c.rt.dispose(); c.mat.dispose(); c.quad.geometry.dispose();
    c.aa?.dispose(); c.fx?.dispose();
    c.glow?.dispose(); c.top?.dispose(); c.cp?.dispose(); c.gm?.dispose(); c.frame?.dispose();
  }

  setAnimMode(mode) {
    const m = mode === 'smooth' || mode === 'still' ? mode : 'full';
    if (m === this.animMode) return false;
    this.animMode = m;
    const peak = m === 'still' ? 1 : 0;
    for (const k of ['mire', 'infection']) if (this.mat?.[k]?.uniforms?.uPeak) this.mat[k].uniforms.uPeak.value = peak;
    this._stillT = null;
    this._cacheDirty = true;
    return true;
  }

  resize(w, h, dpr = 1) {
    const W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
    if (W === this.size.w && H === this.size.h && dpr === this.size.dpr) return;
    this.size = { w: W, h: H, dpr };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(W, H, false);
    this.camVersion = -1;
    this._cacheDirty = true;   // [CUSTOM] static-layer cache
  }

  /** Draw a frame with projection camera `cam` at time `t` (seconds). */
  render(cam, t = 0) {
    if (this.destroyed || this.lost || !cam) return false;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (typeof performance !== 'undefined') { try { this._warmTops(); } catch { /* cosmetic */ } }
    const dt = Math.max(0, Math.min(0.1, t - this.time));
    this.time = t;
    let changed = false;   // [CUSTOM] something the cached static layer shows changed this frame (see _draw)
    this._camMoved = false;
    if (cam !== this.camRef || cam.version !== this.camVersion) {
      this.camRef = cam; this.camVersion = cam.version; changed = true; this._camMoved = true;
      syncThreeCamera(cam, this.camera, this.size.w, this.size.h, { near: Math.max(0.3, cam.dist * 0.08), far: cam.dist + 70 });
    }
    // focus falloff (eased)
    const F = this.focus.uFocus.value;
    if (this.focusTarget) {
      const k = Math.min(1, dt * 5);
      const tg = this.focusTarget;
      const off = Math.abs(F.x - tg[0]) + Math.abs(F.y - tg[1]) + Math.abs(F.z - tg[2]) + Math.abs(F.w - tg[3]);
      // [CUSTOM] (owner's request 2026-11-05: lower power) the easing lands on the target once within 0.001 tile (it
      // only approached it before, so the lit field changed a little every frame for ever and nothing could be reused)
      // [CUSTOM 2026-12-06] (owner: "it takes pretty long for the fxaa to take effect when switching camera back from viewing
      // upcoming enemies") it lands within FOCUS_SNAP (about 0.05 tile an edge, on a 2.2-tile soft edge: ~1 % of its
      // brightness) — at 0.001 the last second of the ease moved the lit edge by invisible amounts, and every one of those
      // frames drew the board whole (no cache, so no 棋盘边缘平滑, and full cost) until it landed
      if (off > 40 || (off > 0 && off < FOCUS_SNAP)) { F.set(tg[0], tg[1], tg[2], tg[3]); changed = true; }
      else if (off > 0) { F.set(F.x + (tg[0] - F.x) * k, F.y + (tg[1] - F.y) * k, F.z + (tg[2] - F.z) * k, F.w + (tg[3] - F.w) * k); changed = true; }
    }
    // [CUSTOM] (owner's report 2026-11-24: a half-second freeze in 协议启动！'s zoom) a scene drawn the first time compiles
    // every shader program and uploads every texture inside that frame (profiled: three's onFirstUse / getUniforms and
    // texSubImage2D in the board's first frame, under the 协议启动！ screen): the programs of a (re)built scene compile first
    // through KHR_parallel_shader_compile (compileAsync), then its textures upload a few per frame, and only then is it
    // drawn — meanwhile nothing is drawn (the canvas keeps its picture: none yet, or the previous scene's)
    if (this._warmFor !== this.stageKey && this._warmStep()) return false;
    // [CUSTOM 2026-11-26] 设置「棋盘动画」 静止: the animated parts' clock held (setAnimMode)
    const still = this.animMode === 'still';
    if (!still) this._stillT = null;
    else if (this._stillT == null) this._stillT = t;
    const ta = still ? this._stillT : t;
    // gate pulses (the official clip's _TintColor.a curves) — held at their strongest when still
    const gate = (a) => (still ? Math.max(a[0], a[1]) : gatePulse(t, a));
    if (this.mat.gateStartAdd) this.mat.gateStartAdd.uniforms.uAlpha.value = gate(GATE_TINT.start.alpha);
    if (this.mat.gateEndAdd) this.mat.gateEndAdd.uniforms.uAlpha.value = gate(GATE_TINT.end.alpha);
    if (this.mat.gateEndAb) this.mat.gateEndAb.uniforms.uAlpha.value = gate(GATE_TINT.endAb.alpha);
    if (this.mat.gateStartAb) this.mat.gateStartAb.uniforms.uAlpha.value = gate(GATE_TINT.startAb.alpha);
    if (this.mat.gateEndBase) this.mat.gateEndBase.uniforms.uAlpha.value = gate(GATE_TINT.end.alpha);
    // ([CUSTOM 2026-12-06] (owner: "remove it if game doesn't") no leak flash on the objective box: the official
    // end box ([pack]map.ab [opt]end_box) has only its looping glow — no hit state)
    for (const k of ['water', 'mire', 'infection', 'smog', 'promote']) if (this.mat[k]) this.mat[k].uniforms.uTime.value = ta;
    // (still: the 活性源石 tile's rising red sheets, map_promote_01 — a flow scrolling 0.5 of its texture a second, a 2 s
    // loop — held where they show most: measured 2026-11-26 over the loop at 0.1 s steps (act1autochess_m04, the
    // sheets' red pixels): 4–19 at their faintest (1.8–0.0 s), 843–848 at 1.1–1.2 s)
    if (still && this.mat.promote) this.mat.promote.uniforms.uTime.value = PROMOTE_PEAK_T;
    if (this.official) for (const m of this.sceneWater || []) m.uniforms.uTime.value = ta;
    // the range bands slide (RANGE_SPEED)
    if (this._rangeTex && this.hl?.children.length) this._rangeTex.offset.x = rangeOffset(t);
    this._draw(changed);
    this.frames++;
    if (t0) this.lastMs = this.lastMs * 0.9 + ((typeof performance !== 'undefined' ? performance.now() : t0) - t0) * 0.1;
    return true;
  }

  /**
   * One step of the warm-up of the scene built for `stageKey` (see render): true while it still runs. compileAsync starts
   * the programs; WARM_MAX_MS bounds the wait (a driver without the extension, a promise that never settles: the frame
   * then compiles what is left, as before); the textures then upload WARM_UPLOAD_MS of them per frame.
   */
  _warmStep() {
    const key = this.stageKey;
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const finish = () => { this._warmFor = key; this._warm = null; this._cacheDirty = true; return false; };
    if (!this._warm || this._warm.key !== key) {
      const R = this.renderer;
      if (typeof R?.compileAsync !== 'function' || !now) return finish();
      const w = { key, at: now, compiled: false, queue: null };
      this._warm = w;
      try {
        R.compileAsync(this.scene, this.camera).then(() => { w.compiled = true; }, () => { w.compiled = true; });
      } catch { return finish(); }
      return true;
    }
    const w = this._warm;
    if (!w.compiled && now - w.at < WARM_MAX_MS) return true;
    if (!w.queue) w.queue = this._sceneTextures();
    const until = now + WARM_UPLOAD_MS;
    while (w.queue.length) {
      const tex = w.queue.pop();
      try { this.renderer.initTexture(tex); } catch { /* drawn (and uploaded) by the frame instead */ }
      if ((typeof performance !== 'undefined' ? performance.now() : until) >= until) break;
    }
    return w.queue.length ? true : finish();
  }

  /** The textures the scene's materials use (maps and texture uniforms), each once. */
  _sceneTextures() {
    const out = new Set();
    const add = (v) => { if (v && v.isTexture && !v.isRenderTargetTexture && !v.isVideoTexture) out.add(v); };
    this.scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const k of Object.keys(m)) add(m[k]);
        if (m.uniforms) for (const u of Object.values(m.uniforms)) add(u && u.value);
      }
    });
    return [...out];
  }

  // ---- [CUSTOM] static-layer cache (owner's request 2026-11-05: the game heats phones; lower the power draw without
  // losing picture or smoothness) ---------------------------------------------------------------------------------------
  // Most of the board never changes between frames: the tiles, blocks, scene meshes and background (opaque, no animated
  // uniform). While the camera, the lit field and the geometry stay as they are, that part is drawn once into a render
  // target (colour + depth) and each frame only copies it to the canvas, then draws the rest on top as before: the
  // animated and transparent meshes (gates, water, mire, smog, promote, decals, edges, battle devices). A frame where
  // anything the cached part shows changes (camera move, focus easing, rebuild, shadow update, resize) is drawn the old
  // way, whole; the cache is rebuilt on the next still frame, and at least once a second as a safety net.
  // The target is flagged like an XR target so three.js writes it exactly like the canvas (sRGB-encoded 8-bit bytes,
  // same shader programs, same clear and fog colours); the copy reads those bytes back unchanged with texelFetch.
  // Measured in Chromium (SwiftShader): the frame is byte-for-byte the same as the direct draw, 3–9× less render work.
  // When nothing live is drawn either, a still frame draws nothing (the canvas keeps its picture).

  /** Layer 1 = cached static meshes (the camera's layer 0 draws everything else live). */
  _isStatic(o) {
    if (!o.isMesh || o.visible === false) return false;
    // [CUSTOM 2026-11-26] 设置「棋盘动画」 静止: every board mesh is held still — all but the battle devices and the range
    // bands join the cache (transparent ones too: drawn into it in the usual order, before anything live)
    if (this.animMode === 'still') {
      for (let p = o.parent; p; p = p.parent) if (p === this.dynamic || p === this.hl) return false;
      return true;
    }
    const m = o.material;
    if (!m || Array.isArray(m) || m.transparent || m.alphaTest > 0) return false;
    const u = m.uniforms;
    if (u && (u.uTime || u.uAlpha)) return false;
    const M = this.mat;
    if (m === M.gateStartAdd || m === M.gateEndAdd || m === M.gateEndAb || m === M.gateStartAb || m === M.gateEndBase || m === M.water || m === M.mire || m === M.infection
      || m === M.smog || m === M.promote) return false;
    if ((this.sceneWater || []).includes(m)) return false;
    for (let p = o.parent; p; p = p.parent) if (p === this.dynamic) return false;
    return true;
  }

  /** A number that changes when a mesh is added to, removed from, shown or hidden on the board. */
  _sceneSig() {
    let s = 0, n = 0;
    this.root.traverse((o) => { n++; s = (Math.imul(s, 31) + o.id * 2 + (o.visible ? 1 : 0)) | 0; });
    return `${n}:${s}`;
  }

  _makeCache() {
    const T = this.THREE, R = this.renderer;
    if (this.opts.cache === false || !T.WebGLRenderTarget || !T.DepthTexture || !T.RawShaderMaterial || !T.GLSL3
      || !R.getContext || !R.getDrawingBufferSize || !R.capabilities?.isWebGL2) return null;
    try {
      const gl = R.getContext();
      // Only without multisampling ([CUSTOM 2026-12-01] 设置 抗锯齿 off — graphics.js antialias / boardCache exclude each other): with it,
      // the copied picture has one colour and one depth per pixel, so a transparent mesh drawn over the edge of a cached
      // block blends a little differently on the edge pixels (measured: 0.3% of pixels, up to 65/255) — not identical
      if (gl.getContextAttributes?.()?.antialias) return null;
      const size = R.getDrawingBufferSize(new T.Vector2());
      const rt = new T.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
        type: T.UnsignedByteType, format: T.RGBAFormat, colorSpace: T.SRGBColorSpace, internalFormat: 'RGBA8',
        // (linear: FXAA reads between pixels; the copy reads whole pixels with texelFetch, which no filter touches)
        minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, depthBuffer: true, stencilBuffer: false,
      });
      // internalFormat RGBA8: the texture and its multisample buffer must be the same format (an sRGB colour space alone
      // makes the texture SRGB8_ALPHA8, which would also convert on every read and write)
      rt.texture.internalFormat = 'RGBA8';
      rt.isXRRenderTarget = true;   // three.js: output colour space = the texture's (sRGB), tone mapping as on the canvas
      rt.depthTexture = new T.DepthTexture(rt.width, rt.height);
      const mat = new T.RawShaderMaterial({
        glslVersion: T.GLSL3,
        uniforms: { tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture } },
        vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: [
          'precision highp float; precision highp sampler2D;',
          'uniform sampler2D tColor; uniform sampler2D tDepth; out vec4 outColor;',
          'void main() { ivec2 p = ivec2(gl_FragCoord.xy); outColor = texelFetch(tColor, p, 0); gl_FragDepth = texelFetch(tDepth, p, 0).r; }',
        ].join('\n'),
        depthTest: true, depthWrite: true, depthFunc: T.AlwaysDepth, blending: T.NoBlending, toneMapped: false,
      });
      const quad = new T.Mesh(new T.PlaneGeometry(2, 2), mat);
      quad.frustumCulled = false;
      const scene = new T.Scene();
      scene.add(quad);
      const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      // [CUSTOM 2026-12-06] (owner: "lets see what fxaa looks like") FXAA (棋盘边缘平滑): the cached picture smoothed
      // into `aa` once each time it is drawn; the copy then reads its colour from `aa` and its depth from `rt` (the depth
      // stays per pixel: a transparent live mesh over a cached edge meets the unsmoothed edge there)
      const aa = new T.WebGLRenderTarget(rt.width, rt.height, {
        type: T.UnsignedByteType, format: T.RGBAFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter,
        generateMipmaps: false, depthBuffer: false, stencilBuffer: false,
      });
      aa.texture.internalFormat = 'RGBA8';
      const fx = new T.RawShaderMaterial({
        glslVersion: T.GLSL3,
        uniforms: { tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture }, uInv: { value: new T.Vector2(1 / rt.width, 1 / rt.height) }, uDepthGate: { value: 1 },
          uMaskOn: { value: 0 }, tMaskA: { value: rt.texture }, tMaskB: { value: rt.texture } },
        vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: FXAA_FRAG, depthTest: false, depthWrite: false, blending: T.NoBlending, toneMapped: false,
      });
      const fxQuad = new T.Mesh(quad.geometry, fx);
      fxQuad.frustumCulled = false;
      const fxScene = new T.Scene();
      fxScene.add(fxQuad);
      // ([CUSTOM 2026-12-06] (owner: "alright you're good to do the cache now") the gates' two pictures, a plain copy (rt → a
      // target, without FXAA) and the gates' composite pass)
      const tgt = () => { const t = new T.WebGLRenderTarget(rt.width, rt.height, { type: T.UnsignedByteType, format: T.RGBAFormat,
        minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false }); t.texture.internalFormat = 'RGBA8'; return t; };
      const glow = tgt(), top = tgt();
      // (the gates' patch: their rectangle drawn again here — board, live parts, gates — and smoothed back onto the canvas)
      const frame = new T.WebGLRenderTarget(rt.width, rt.height, { type: T.UnsignedByteType, format: T.RGBAFormat, colorSpace: T.SRGBColorSpace,
        minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, depthBuffer: true, stencilBuffer: false });
      frame.texture.internalFormat = 'RGBA8';
      frame.isXRRenderTarget = true;   // (written exactly like the canvas, as the cache target)
      frame.depthTexture = new T.DepthTexture(frame.width, frame.height);   // (the whole frames' FXAA reads it)
      const vs = 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
      const cp = new T.RawShaderMaterial({ glslVersion: T.GLSL3, uniforms: { tColor: { value: rt.texture } }, vertexShader: vs,
        fragmentShader: 'precision highp float; precision highp sampler2D; uniform sampler2D tColor; out vec4 outColor; void main() { outColor = texelFetch(tColor, ivec2(gl_FragCoord.xy), 0); }',
        depthTest: false, depthWrite: false, blending: T.NoBlending, toneMapped: false });
      const gm = new T.RawShaderMaterial({ glslVersion: T.GLSL3, uniforms: { tAb: { value: top.texture }, tGlow: { value: glow.texture }, uK: { value: new T.Vector2(0, 0) } },
        vertexShader: vs, fragmentShader: GATE_COMPOSITE_FRAG, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
        blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
        blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor });
      const one = (m) => { const q = new T.Mesh(quad.geometry, m); q.frustumCulled = false; const sc = new T.Scene(); sc.add(q); return sc; };
      const cpScene = one(cp), gateScene = one(gm);
      // the lights light both layers
      this.hemi.layers.enableAll(); this.key.layers.enableAll();
      if (R.info) R.info.autoReset = false;
      return { rt, mat, quad, scene, cam, size, valid: false, at: 0, sig: '', aa, fx, fxScene, glow, top, cp, cpScene, gm, gateScene, gates: 0, rects: null, frame };
    } catch (err) {
      console.warn('[board3d] static cache unavailable', err);
      return null;
    }
  }

  _draw(changed) {
    const R = this.renderer, C = this.camera;
    if (this._cache === undefined) this._cache = this._makeCache();
    const cache = this._cache;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!cache) {
      // [CUSTOM 2026-11-26] 设置「棋盘动画」 without the cache (antialiasing on): the board is drawn whole when it is drawn;
      // 'smooth' draws it at most SMOOTH_BOARD_HZ times a second and 'still' only when something changed (the range bands
      // slide on at the smooth rate) — a camera move, a rebuild or a device draws every frame
      const sig = this._sceneSig();
      if (sig !== this._noCacheSig) { this._noCacheSig = sig; changed = true; }
      if (this._cacheDirty || R.shadowMap.needsUpdate) { this._cacheDirty = false; changed = true; }
      if (!changed && this._wholeRests(now)) return;
      R.render(this.scene, C);
      this._liveAt = now;
      return;
    }
    R.info?.reset?.();
    const sig = this._sceneSig();
    if (sig !== cache.sig) { cache.sig = sig; changed = true; }
    if (this._cacheDirty || R.shadowMap.needsUpdate) { this._cacheDirty = false; changed = true; }
    R.getDrawingBufferSize(cache.size);
    const W = Math.max(1, cache.size.x), H = Math.max(1, cache.size.y);
    if (cache.rt.width !== W || cache.rt.height !== H) {
      cache.rt.setSize(W, H); cache.aa.setSize(W, H); cache.glow.setSize(W, H); cache.top.setSize(W, H); cache.frame.setSize(W, H); cache.valid = false;
    }
    // [CUSTOM 2026-12-06] (owner: "package … board caching … into one toggle named "Power Saver"" / "fxaa is always on now")
    // 棋盘缓存 off (opts.reuse false, setReuse): nothing is reused — the board is drawn whole every frame it is drawn (at
    // 棋盘动画's rate, as without a cache), through the same smoothing as any frame drawn whole
    const whole = this.opts.reuse === false;
    if (whole && !changed && this._wholeRests(now)) return;
    if (changed || whole) {
      // drawn whole, as before (the shadow map, when due, sees every caster)
      cache.valid = false;
      C.layers.enableAll();
      // ([CUSTOM 2026-12-06] (owner: "i still see it jagged for like a second") smoothed — [CUSTOM 2026-12-06] (owner, on his
      // phone: "camera movement looks choppy in idle prep phase … looking at upcoming enemies and back, and when operators
      // are selected or dragged"; its perf overlay: the frames GPU-bound, the browser waiting 6–9 ms of each) but not while
      // the camera itself moves: the board drawn into `frame` and smoothed back cost a full-screen pass and a target's
      // round trip on every frame of a flight, where the motion hides the steps anyway; the frames after it (the focus
      // easing in, which the jagged second was) are smoothed as before)
      if (this.opts.fxaa !== false && !this._camMoved) this._drawWholeSmoothed(cache, W, H);
      else if (this._camMoved && this.lowResMove) this._drawWholeLowRes(cache, W, H);
      else R.render(this.scene, C);
      this._liveAt = now;
      return;
    }
    if (!cache.valid || now - cache.at > 1000) {
      let live = 0, before = 0, gates = 0;
      this.root.traverse((o) => {
        if (!o.isMesh) return;
        const L = this._layerOf(o);
        o.layers.set(L);
        if (L === L_CACHE || !o.visible) return;
        // (the cached gates are steady: they need no redraw of their own — a still board with gates draws nothing, the
        // canvas keeps its picture, composite included)
        if (L === L_GLOW || L === L_TOP) { gates++; return; }
        live++;
        if (L === L_BEFORE) before++;
      });
      cache.live = live; cache.before = before; cache.gates = gates;
      C.layers.set(L_CACHE);
      const prev = R.getRenderTarget();
      R.setRenderTarget(cache.rt);
      R.render(this.scene, C);
      // ([CUSTOM 2026-12-06] (owner: "lets see what fxaa looks like") 棋盘边缘平滑: smoothed once here, reused by every copy)
      const smooth = this.opts.fxaa !== false;
      cache.fx.uniforms.uInv.value.set(1 / W, 1 / H);
      const pass = (into, depthGate = true) => {
        R.setRenderTarget(into);
        if (smooth) { cache.fx.uniforms.uDepthGate.value = depthGate ? 1 : 0; R.render(cache.fxScene, cache.cam); }
        else R.render(cache.cpScene, cache.cam);
      };
      // (with gates the cache's colour target is then reused for their pictures: the board's own colour moves to `aa`,
      // smoothed or plainly copied)
      if (smooth || gates) pass(cache.aa);
      cache.mat.uniforms.tColor.value = smooth || gates ? cache.aa.texture : cache.rt.texture;
      if (gates) this._drawGates(cache, W, H);
      R.setRenderTarget(prev);
      cache.valid = true;
      cache.at = now;
    } else if (!cache.live && !this.dynamic.children.some((o) => o.visible)) {
      // Nothing on the board moves and nothing animated is drawn over it (an official scene without water or gates in
      // view, no battle devices): the canvas already shows exactly this frame — a WebGL canvas that is not drawn keeps
      // its last picture — so nothing is drawn at all
      cache.skipped = (cache.skipped || 0) + 1;
      return;
    } else if (this.animMode === 'smooth' && now - this._liveAt < 1000 / SMOOTH_BOARD_HZ - 1
      && !this.dynamic.children.some((o) => o.visible)) {
      // [CUSTOM 2026-11-26] 设置「棋盘动画」 流畅: the animated parts at most SMOOTH_BOARD_HZ times a second — between, the canvas
      // keeps the last picture (the slow water, gate and tile motions read as smooth; nothing else on the board changed)
      cache.skipped = (cache.skipped || 0) + 1;
      return;
    }
    this._liveAt = now;
    const auto = R.autoClear;
    R.render(cache.scene, cache.cam);   // clears the canvas, copies colour + depth
    R.autoClear = false;
    try {
      if (cache.gates) {
        // ([CUSTOM 2026-12-06] (owner: "alright you're good to do the cache now") the live parts before the gates, the gates,
        // the rest — the order of the direct draw; with a battle device on the board the gates are drawn live as before:
        // a device in front of a box must hide its glow, which the cached glow cannot know)
        if (cache.before) { C.layers.set(L_BEFORE); R.render(this.scene, C); }
        if (this._devicesShown()) {
          C.layers.set(L_GLOW); R.render(this.scene, C);
          C.layers.set(L_TOP); R.render(this.scene, C);
        } else this._compositeGates(cache);
      }
      C.layers.set(L_AFTER);
      R.render(this.scene, C);
      if (cache.gates && cache.rects && this.opts.fxaa !== false && !this._devicesShown()) this._patchGates(cache);
    } finally { R.autoClear = auto; C.layers.enableAll(); }
  }

  /**
   * A board drawn whole (no cache, or 棋盘缓存 off) with nothing changed: whether this frame draws nothing — 棋盘动画 'smooth'
   * draws at most SMOOTH_BOARD_HZ times a second and 'still' only the sliding range bands, at that rate; 'full' and a
   * shown battle device draw every frame.
   */
  _wholeRests(now) {
    if (this.animMode === 'full' || this.dynamic.children.some((o) => o.visible)) return false;
    const bands = !!this.hl?.children.some((o) => o.visible);
    if (this.animMode === 'still' && !bands) return true;
    return now - this._liveAt < 1000 / SMOOTH_BOARD_HZ - 1;
  }

  /**
   * [CUSTOM 2026-12-06] (owner: "i still see it jagged for like a second") 棋盘边缘平滑 on the frames drawn whole too (a
   * camera move, the lit field easing, a rebuild): drawn into `frame`, then one FXAA pass onto the canvas, gated by
   * that frame's own depth as the cache's is. Only while the board moves; a still board goes back to the cache.
   */
  _drawWholeSmoothed(cache, W, H) {
    const R = this.renderer, C = this.camera, F = cache.frame, fx = cache.fx;
    const prev = R.getRenderTarget();
    F.scissorTest = false;
    F.viewport.set(0, 0, W, H);
    R.setRenderTarget(F);
    R.render(this.scene, C);
    R.setRenderTarget(prev);
    fx.uniforms.uInv.value.set(1 / W, 1 / H);
    fx.uniforms.tColor.value = F.texture; fx.uniforms.tDepth.value = F.depthTexture; fx.uniforms.uDepthGate.value = 1;
    try { R.render(cache.fxScene, cache.cam); } finally {
      fx.uniforms.tColor.value = cache.rt.texture; fx.uniforms.tDepth.value = cache.rt.depthTexture;
    }
  }

  /**
   * [CUSTOM 2026-12-16] (owner, Samsung A34: "lets try lower resolution tilt only, since with 75% resolution i can see fps
   * increase") a frame of the tilt (render/app.js sets lowResMove while the side-by turn runs and the camera moves): the
   * board drawn into the lower left LOW_RES_MOVE of `frame` and stretched over the canvas (linear filtering) — the tilt
   * lasts SIDE_BY.ms and its motion hides the softness; the first still frame after it draws the cache at full size.
   */
  _drawWholeLowRes(cache, W, H) {
    const R = this.renderer, C = this.camera, F = cache.frame;
    const w = Math.max(1, Math.round(W * LOW_RES_MOVE)), h = Math.max(1, Math.round(H * LOW_RES_MOVE));
    if (!cache.up) {
      const T = this.THREE;
      const up = new T.RawShaderMaterial({ glslVersion: T.GLSL3,
        uniforms: { tColor: { value: F.texture }, uOut: { value: new T.Vector2(1, 1) }, uSub: { value: new T.Vector2(1, 1) }, uMax: { value: new T.Vector2(1, 1) } },
        vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        // (the sub-rectangle's own edge kept half a texel in, so the stretch never reads beyond what was drawn)
        fragmentShader: 'precision highp float; precision highp sampler2D; uniform sampler2D tColor; uniform vec2 uOut; uniform vec2 uSub; uniform vec2 uMax; out vec4 outColor;'
          + ' void main() { vec2 uv = min(gl_FragCoord.xy / uOut * uSub, uMax); outColor = texture(tColor, uv); }',
        depthTest: false, depthWrite: false, blending: T.NoBlending, toneMapped: false });
      const q = new T.Mesh(cache.quad.geometry, up); q.frustumCulled = false;
      const sc = new T.Scene(); sc.add(q);
      cache.up = { mat: up, scene: sc };
    }
    const prev = R.getRenderTarget();
    F.scissorTest = false;
    F.viewport.set(0, 0, w, h);
    R.setRenderTarget(F);
    R.render(this.scene, C);
    R.setRenderTarget(prev);
    const u = cache.up.mat.uniforms;
    u.uOut.value.set(W, H); u.uSub.value.set(w / F.width, h / F.height); u.uMax.value.set((w - 0.5) / F.width, (h - 0.5) / F.height);
    u.tColor.value = F.texture;
    R.render(cache.up.scene, cache.cam);
    F.viewport.set(0, 0, F.width, F.height);
  }

  /** A battle device shown on the board (the dynamic group's meshes; the range bands' group is not one). */
  _devicesShown() { return this.dynamic.children.some((o) => o.visible && o !== this.hl); }

  /**
   * [CUSTOM 2026-12-06] (owner: "alright you're good to do the cache now") 棋盘边缘平滑 for the gates: their rectangle
   * drawn again into `frame` (the same passes, cut to it) and smoothed back over the canvas — FXAA on the finished pixels,
   * after the glow was added (the only place it can smooth a bright edge). The cost follows the boxes' size on screen.
   */
  _patchGates(cache) {
    const R = this.renderer, C = this.camera, F = cache.frame, fx = cache.fx;
    const prev = R.getRenderTarget(), pr = R.getPixelRatio ? R.getPixelRatio() : 1;
    F.viewport.set(0, 0, F.width, F.height);
    for (const r of cache.rects) {
      // (drawn PATCH_MARGIN px wider than it is written back: the FXAA reads up to 9 px around a pixel)
      const mx = Math.max(0, r.x - PATCH_MARGIN), my = Math.max(0, r.y - PATCH_MARGIN);
      F.scissor.set(mx, my, Math.min(F.width, r.x + r.w + PATCH_MARGIN) - mx, Math.min(F.height, r.y + r.h + PATCH_MARGIN) - my);
      F.scissorTest = true;
      R.setRenderTarget(F);
      R.autoClear = true;
      R.render(cache.scene, cache.cam);   // the board, colour + depth (the clear is cut to the rectangle too)
      R.autoClear = false;
      if (cache.before) { C.layers.set(L_BEFORE); R.render(this.scene, C); }
      this._compositeGates(cache, r);
      C.layers.set(L_AFTER); R.render(this.scene, C);
      F.scissorTest = false;
      R.setRenderTarget(prev);
      fx.uniforms.tColor.value = F.texture; fx.uniforms.uDepthGate.value = 0;
      fx.uniforms.uMaskOn.value = 1; fx.uniforms.tMaskA.value = cache.glow.texture; fx.uniforms.tMaskB.value = cache.top.texture;
      if (R.setScissor) { R.setScissor(r.x / pr, r.y / pr, r.w / pr, r.h / pr); R.setScissorTest(true); }
      try { R.render(cache.fxScene, cache.cam); } finally {
        if (R.setScissorTest) R.setScissorTest(false);
        fx.uniforms.tColor.value = cache.rt.texture; fx.uniforms.uDepthGate.value = 1;
        fx.uniforms.uMaskOn.value = 0; fx.uniforms.tMaskA.value = cache.rt.texture; fx.uniforms.tMaskB.value = cache.rt.texture;
      }
    }
  }


  /**
   * [CUSTOM 2026-12-06] (owner: "alright you're good to do the cache now") the render layer of a mesh on the cached path:
   * the cache, the gates' glow (additive) or top (alpha-blended, constant), live before the gates (the live parts the
   * direct draw orders before them: water, decals, 活性源石, the edges), or live after (smog, the range bands, the battle
   * devices — and anything added between rebuilds, which lands on layer 0).
   */
  _layerOf(o) {
    if (this._isStatic(o)) return L_CACHE;
    const m = o.material, M = this.mat;
    if (m && ((m === M.gateStartAdd && steady(GATE_TINT.start.alpha)) || ((m === M.gateEndAdd || m === M.gateEndBase) && steady(GATE_TINT.end.alpha)))) return L_GLOW;
    if (m && ((m === M.gateEndAb && steady(GATE_TINT.endAb.alpha)) || (m === M.gateStartAb && steady(GATE_TINT.startAb.alpha)))) return L_TOP;
    for (let p = o.parent; p; p = p.parent) if (p === this.dynamic) return L_AFTER;
    return (o.renderOrder | 0) < 4 ? L_BEFORE : L_AFTER;
  }

  /**
   * [CUSTOM 2026-12-06] (owner: "alright you're good to do the cache now") the gates' two pictures, drawn once each time
   * the cache is: into the cache's colour target (its board colour is already in `aa`), its depth kept so the board hides
   * what it should (the gates write none), then copied into `glow` and `top`, at the strength they are drawn at.
   */
  _drawGates(cache, W, H) {
    const R = this.renderer, C = this.camera, M = this.mat;
    const auto = R.autoClear;
    const cc = R.getClearColor ? R.getClearColor(new this.THREE.Color()) : null, ca = R.getClearAlpha ? R.getClearAlpha() : 1;
    try {
      R.autoClear = false;
      R.setClearColor(0x000000, 0);
      for (const [L, into] of [[L_GLOW, cache.glow], [L_TOP, cache.top]]) {
        R.setRenderTarget(cache.rt);
        R.clear?.(true, false, false);   // colour only: the board's depth stays
        C.layers.set(L);
        R.render(this.scene, C);
        // (copied plainly: smoothing a bright glow before it is added does nothing — its edge pixels saturate on the board
        // either way; the patch smooths the finished pixels instead, _patchGates)
        R.setRenderTarget(into);
        R.render(cache.cpScene, cache.cam);
      }
    } finally {
      if (cc) R.setClearColor(cc, ca);
      R.autoClear = auto;
    }
    // (the strengths it was drawn at: the composite scales by today's over these — 1 while the tint is steady)
    cache.glowAt = [M.gateStartAdd?.uniforms.uAlpha.value || 1, M.gateEndAdd?.uniforms.uAlpha.value || 1];
    cache.rects = this._gatesRects(W, H);
  }

  /**
   * The gates' rectangles on the drawing buffer (px, y up, padded): one a gate, overlapping ones merged; null when one
   * is not wholly in front of the camera (the patch then covers everything).
   */
  _gatesRects(W, H) {
    const T = this.THREE, C = this.camera, v = new T.Vector3();
    C.updateMatrixWorld?.();
    const rects = [];
    for (const g of this.gateSpots || []) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        // (the gate's own bounds, from its placed meshes, in the board's world: the gates' meshes sit untransformed)
        v.set(i & 1 ? g.max[0] : g.min[0], i & 2 ? g.max[1] : g.min[1], i & 4 ? g.max[2] : g.min[2]);
        const mw = this.meshes.gateStart?.matrixWorld || this.meshes.gateEndBase?.matrixWorld || this.meshes.gateEndAdd?.matrixWorld;
        if (mw) v.applyMatrix4(mw);
        v.applyMatrix4(C.matrixWorldInverse);
        if (v.z >= 0) return null;
        v.applyMatrix4(C.projectionMatrix);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      const px = (n, S) => Math.max(0, Math.min(S, (n * 0.5 + 0.5) * S));
      const l = Math.max(0, Math.floor(px(x0, W)) - 3), b = Math.max(0, Math.floor(px(y0, H)) - 3);
      const r = Math.min(W, Math.ceil(px(x1, W)) + 3), t = Math.min(H, Math.ceil(px(y1, H)) + 3);
      if (r > l && t > b) rects.push({ x: l, y: b, w: r - l, h: t - b });
    }
    // (merged while two overlap: a cluster of gates is one patch)
    for (let merged = true; merged;) {
      merged = false;
      for (let i = 0; i < rects.length && !merged; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], c = rects[j];
        if (a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h) {
          const x = Math.min(a.x, c.x), y = Math.min(a.y, c.y);
          rects[i] = { x, y, w: Math.max(a.x + a.w, c.x + c.w) - x, h: Math.max(a.y + a.h, c.y + c.h) - y };
          rects.splice(j, 1); merged = true; break;
        }
      }
    }
    return rects.length ? rects : null;
  }

  /** The gates added at today's strengths, in their rectangles only (each a scissored pass). */
  _compositeGates(cache, only = null) {
    const R = this.renderer, M = this.mat;
    const at = cache.glowAt || [1, 1];
    const k = (m, i) => (m ? m.uniforms.uAlpha.value / (at[i] || 1) : 0);
    cache.gm.uniforms.uK.value.set(k(M.gateStartAdd, 0), k(M.gateEndAdd, 1));
    const rects = only ? [only] : cache.rects, pr = R.getPixelRatio ? R.getPixelRatio() : 1;
    if (!rects || !R.setScissor || only) { R.render(cache.gateScene, cache.cam); return; }   // (in the patch: its own cut)
    try {
      R.setScissorTest(true);
      for (const r of rects) { R.setScissor(r.x / pr, r.y / pr, r.w / pr, r.h / pr); R.render(cache.gateScene, cache.cam); }
    } finally { R.setScissorTest(false); }
  }

  stats() {
    const info = this.renderer.info;
    return { calls: info?.render?.calls ?? 0, triangles: info?.render?.triangles ?? 0, textures: info?.memory?.textures ?? 0, geometries: info?.memory?.geometries ?? 0, frames: this.frames, cpuMs: Math.round(this.lastMs * 100) / 100, lost: this.lost };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const d of [...this.devices]) d.destroy();
    this._clear();
    for (const p of [...this.scenePacks.values()]) this._disposeScene(p);
    this.waterFloorRT?.dispose?.();
    for (const m of this._hlMats?.values() || []) m.dispose();
    for (const m of this._hlWarm?.mats || []) m.dispose();
    this._hlWarm?.tex?.dispose(); this._hlWarm?.geom?.dispose();
    for (const m of this.hl?.children || []) m.geometry?.dispose?.();
    this._disposeCache(); this._cache = null;
    this.scenePacks.clear();
    this.mat.edge?.map?.dispose?.(); // canvas dash texture (not in this.tex)
    for (const m of Object.values(this.mat)) m?.dispose?.();
    for (const t of Object.values(this.tex)) t?.dispose?.();
    // PMREM's render target owns the environment texture. Disposing the texture alone leaks the framebuffer.
    // app.js rebuilds 3D by destroy() then a new BoardScene. [ASSUMED] the target's dispose frees the texture too.
    if (this.envRT) {
      try { this.envRT.dispose(); } catch { /* ignore */ }
    } else {
      this.envMap?.dispose?.();
    }
    this.envRT = null;
    this.envMap = null;
    this.canvas.removeEventListener?.('webglcontextlost', this._onLost);
    try { this.renderer.dispose(); } catch { /* ignore */ }
    try { this.renderer.forceContextLoss?.(); } catch { /* ignore */ }
  }
}

// ---- small procedural meshes (fallbacks / rare devices) ------------------------------------------------------------

/** Axis-aligned box on the ground, centred on the origin: size × size × height. */
export function boxData(size, height) {
  const a = size / 2, pos = [], nrm = [], uv = [], idx = [];
  const faces = [
    [[0, 0, 1], [[-a, -a, height], [a, -a, height], [a, a, height], [-a, a, height]]],
    [[0, -1, 0], [[-a, -a, 0], [a, -a, 0], [a, -a, height], [-a, -a, height]]],
    [[1, 0, 0], [[a, -a, 0], [a, a, 0], [a, a, height], [a, -a, height]]],
    [[0, 1, 0], [[a, a, 0], [-a, a, 0], [-a, a, height], [a, a, height]]],
    [[-1, 0, 0], [[-a, a, 0], [-a, -a, 0], [-a, -a, height], [-a, a, height]]],
  ];
  for (const [n, q] of faces) {
    const b = pos.length / 3;
    for (const p of q) { pos.push(...p); nrm.push(...n); }
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nrm), uv: new Float32Array(uv), index: new Uint16Array(idx) };
}

/** Device box with an atlas top (blower fallback ▶▶ hatch, turret target plate) and grey sides. */
function boxWithTop(uvTable, kind) {
  const size = kind === 'turret' ? 0.72 : 0.86, h = kind === 'turret' ? 0.34 : DEVICE_H.platform;
  const b = boxData(size, h);
  const top = surfaceUV(uvTable?.mech || { src: 'D', rect: [1088, 708, 356, 310] });
  const side = surfaceUV(uvTable?.graySide || { src: 'D', rect: [272, 1664, 272, 120] });
  const uv = new Float32Array(b.uv.length);
  for (let f = 0; f < 5; f++) uv.set(f === 0 ? top : side, f * 8);
  return { ...b, uv, color: null };
}

/** Low green blob (act1 m07 bushes: inactive in 盟约, kept for completeness). */
function bushData() {
  const b = boxData(0.7, 0.32);
  return { ...b, uv: new Float32Array(b.uv.length).fill(0.02), color: new Float32Array((b.position.length / 3) * 3).fill(0).map((_, i) => [0.25, 0.48, 0.22][i % 3]) };
}
