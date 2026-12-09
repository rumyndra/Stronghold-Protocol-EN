// render/board3d/platformClone.js — [CUSTOM] (user report 2026-10-13) the 远程位 platforms on an official scene, built
// from one official high-ground block the player picked: Battlefield #06 (下半) 沼泽控制 (act2autochess_m02), the
// 'h' (tile_wall, RANGED / HIGH) tile at row 3, column 4 — two right of the blue gate (2, 2), one up.
//
// An official scene bakes the stage's own blocks into its geometry, but a 射击台 the scene does not draw (Battlefield
// #03's, a hidden one of #02 the match switches on) had nothing there. The donor block is cut out of its scene exactly
// at the tile's edges (triangles clipped to the footprint, every vertex attribute interpolated; a wall standing on the
// edge is kept only when it faces out of the tile — a neighbour's wall facing in is the neighbour's), walls missing on
// some side (the neighbour was as high) are closed by turning a present wall about the tile's centre, and the block is
// placed on every platform tile the current scene leaves flat, scaled to the platform's standing height, with the
// donor scene's own materials and lightmap page. Pure data (no three import): scene.js builds the meshes.
//
// Scene chunk layout (load.js parseSceneChunks): position f32×3 (board space: x = column, y = row, z = height), uv f32×2,
// uv1 (lightmap) f32×2, normal i8×4 (÷127), colour u8×4, index u16/u32.

/** The block the player picked (Battlefield #06 second half, the high-ground tile two right of the blue gate, one up). */
export const PLATFORM_DONOR = Object.freeze({ stage: 'act2autochess_m02', r: 3, c: 4 });
/**
 * The scene asset tools/cut-platform.mjs writes once from that tile (group scene/<PLATFORM_BLOCK>: the block alone, moved
 * to tile 0,0, with its own lightmap crops), so the game never loads the whole donor battlefield.
 */
export const PLATFORM_BLOCK = 'platform-block';

const E = 1e-3;
const UP = 0.85;     // a top face: normal z ≥ this
const SIDE = 0.4;    // a wall: |normal z| ≤ this

/** One vertex of chunk `ch` as a flat attribute record. */
function vert(ch, v) {
  const P = ch.position, N = ch.normal, C = ch.color;
  return {
    x: P[v * 3], y: P[v * 3 + 1], z: P[v * 3 + 2], u: ch.uv[v * 2], w: ch.uv[v * 2 + 1], u1: ch.uv1[v * 2], w1: ch.uv1[v * 2 + 1],
    nx: N[v * 4], ny: N[v * 4 + 1], nz: N[v * 4 + 2], nw: N[v * 4 + 3], r: C[v * 4], g: C[v * 4 + 1], b: C[v * 4 + 2], a: C[v * 4 + 3],
  };
}
const KEYS = ['x', 'y', 'z', 'u', 'w', 'u1', 'w1', 'nx', 'ny', 'nz', 'nw', 'r', 'g', 'b', 'a'];
const lerp = (p, q, t) => { const o = {}; for (const k of KEYS) o[k] = p[k] + (q[k] - p[k]) * t; return o; };

/** Sutherland–Hodgman: the polygon `poly` clipped to the half-plane where f(v) ≥ 0. */
function clipHalf(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const fp = f(p), fq = f(q);
    if (fp >= -E) out.push(p);
    if ((fp >= -E) !== (fq >= -E)) out.push(lerp(p, q, fp / (fp - fq)));
  }
  return out;
}

/** A triangle clipped to the tile (r, c)'s footprint → triangles (fan), or [] when nothing is inside. */
function clipToTile(tri, r, c) {
  let poly = tri;
  for (const f of [(v) => v.x - (c - 0.5), (v) => (c + 0.5) - v.x, (v) => v.y - (r - 0.5), (v) => (r + 0.5) - v.y]) {
    poly = clipHalf(poly, f);
    if (poly.length < 3) return [];
  }
  const out = [];
  for (let i = 1; i + 1 < poly.length; i++) out.push([poly[0], poly[i], poly[i + 1]]);
  return out;
}

const area2 = (t) => Math.abs((t[1].x - t[0].x) * (t[2].y - t[0].y) - (t[2].x - t[0].x) * (t[1].y - t[0].y)) / 2;
const nrm = (t) => [(t[0].nx + t[1].nx + t[2].nx) / 3 / 127, (t[0].ny + t[1].ny + t[2].ny) / 3 / 127, (t[0].nz + t[1].nz + t[2].nz) / 3 / 127];
const wallDir = (n) => (Math.abs(n[0]) >= Math.abs(n[1]) ? (n[0] > 0 ? 'E' : 'W') : (n[1] > 0 ? 'N' : 'S'));

/**
 * The geometry of chunks over tile (r, c), clipped to its footprint: { tris: [{ ch, t, dir }], top, cover } — `top`
 * the highest upward face, `cover` the share of the tile covered by upward faces at least `minZ` high.
 */
export function cutTile(chunks, r, c, { minZ = -Infinity } = {}) {
  const tris = [];
  let top = -Infinity, cover = 0;
  for (const ch of chunks || []) {
    const P = ch.position, ix = ch.index;
    if (!P || !ix || !ch.normal || !ch.uv || !ch.uv1 || !ch.color) continue;
    for (let i = 0; i + 2 < ix.length; i += 3) {
      // quick reject: the triangle's bounding box misses the footprint
      const a = ix[i], b = ix[i + 1], d = ix[i + 2];
      const xs = [P[a * 3], P[b * 3], P[d * 3]], ys = [P[a * 3 + 1], P[b * 3 + 1], P[d * 3 + 1]];
      if (Math.max(...xs) < c - 0.5 - E || Math.min(...xs) > c + 0.5 + E || Math.max(...ys) < r - 0.5 - E || Math.min(...ys) > r + 0.5 + E) continue;
      for (const t of clipToTile([vert(ch, a), vert(ch, b), vert(ch, d)], r, c)) {
        const n = nrm(t);
        let dir = null;
        if (Math.abs(n[2]) <= SIDE) {
          dir = wallDir(n);
          // a wall standing on the footprint's edge belongs to the tile it faces out of
          const onE = t.every((v) => Math.abs(v.x - (c + 0.5)) < 0.02), onW = t.every((v) => Math.abs(v.x - (c - 0.5)) < 0.02);
          const onN = t.every((v) => Math.abs(v.y - (r + 0.5)) < 0.02), onS = t.every((v) => Math.abs(v.y - (r - 0.5)) < 0.02);
          if ((onE && dir !== 'E') || (onW && dir !== 'W') || (onN && dir !== 'N') || (onS && dir !== 'S')) continue;
        } else if (area2(t) < 1e-6) continue;
        if (n[2] >= UP) {
          const z = Math.max(t[0].z, t[1].z, t[2].z);
          top = Math.max(top, z);
          if (z >= minZ) cover += area2(t);
        }
        tris.push({ ch, t, dir });
      }
    }
  }
  return { tris, top, cover };
}

/**
 * Copies of the donor cut onto `targets` ([{ r, c, z0, h }]), as buckets per donor material + lightmap page:
 * [{ material, lightmap, position, uv, uv1, normal, color, index }].
 * @param {{ tris: any[], top: number }} cut cutTile() of the donor tile
 * @param {{ r: number, c: number }} at the donor tile
 */
export function placeCut(cut, at, targets) {
  if (!cut || !cut.tris.length || !(cut.top > 0)) return [];
  const have = new Set(cut.tris.map((x) => x.dir).filter(Boolean));
  const ANG = { E: 0, N: 90, W: 180, S: 270 };
  const from = ['E', 'N', 'W', 'S'].find((d) => have.has(d)) || null;
  const turns = from ? ['E', 'N', 'W', 'S'].filter((d) => !have.has(d)).map((d) => (ANG[d] - ANG[from] + 360) % 360) : [];
  const rot = (deg, x, y) => { const t = deg * Math.PI / 180, cs = Math.round(Math.cos(t)), sn = Math.round(Math.sin(t)); return [x * cs - y * sn, x * sn + y * cs]; };
  const buckets = new Map();
  const push = (bk, v, tg, deg) => {
    const k = (tg.z0 + tg.h) / cut.top;   // the copy's top lands on the platform's standing height
    const [dx, dy] = rot(deg, v.x - at.c, v.y - at.r);
    const [nx, ny] = rot(deg, v.nx, v.ny);
    bk.v.push(dx + tg.c, dy + tg.r, Math.max(0, v.z) * k, v.u, v.w, v.u1, v.w1, nx, ny, v.nz, v.nw, v.r, v.g, v.b, v.a);
  };
  for (const { ch, t, dir } of cut.tris) {
    const key = `${ch.material}|${ch.lightmap}`;
    let bk = buckets.get(key);
    if (!bk) { bk = { material: ch.material, lightmap: ch.lightmap, v: [] }; buckets.set(key, bk); }
    for (const tg of targets) {
      for (const v of t) push(bk, v, tg, 0);
      if (dir === from) for (const deg of turns) for (const v of t) push(bk, v, tg, deg);
    }
  }
  const out = [];
  for (const bk of buckets.values()) {
    const n = bk.v.length / 15;
    const position = new Float32Array(n * 3), uv = new Float32Array(n * 2), uv1 = new Float32Array(n * 2);
    const normal = new Int8Array(n * 4), color = new Uint8Array(n * 4);
    const index = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 15;
      position.set([bk.v[o], bk.v[o + 1], bk.v[o + 2]], i * 3);
      uv.set([bk.v[o + 3], bk.v[o + 4]], i * 2);
      uv1.set([bk.v[o + 5], bk.v[o + 6]], i * 2);
      normal.set([Math.round(bk.v[o + 7]), Math.round(bk.v[o + 8]), Math.round(bk.v[o + 9]), Math.round(bk.v[o + 10])], i * 4);
      color.set([Math.round(bk.v[o + 11]), Math.round(bk.v[o + 12]), Math.round(bk.v[o + 13]), Math.round(bk.v[o + 14])], i * 4);
      index[i] = i;
    }
    out.push({ material: bk.material, lightmap: bk.lightmap, position, uv, uv1, normal, color, index });
  }
  return out;
}

/**
 * The whole step: the platforms the current scene leaves flat (`open`; one it already raises is `covered` and left
 * alone) get copies of the donor block. `buckets` is empty when the donor cut is empty.
 * @param {object[]} sceneChunks the current scene's visible chunks
 * @param {object[]} donorChunks every chunk of the donor scene
 * @param {{ r: number, c: number, z0: number }[]} platforms
 * @param {number} h the platform height (style.js TILE_H.platform)
 * @param {{ r: number, c: number }} [at] the donor tile
 */
export function platformCopies(sceneChunks, donorChunks, platforms, h, at = PLATFORM_DONOR) {
  const covered = [], open = [];
  for (const p of platforms) {
    const here = cutTile(sceneChunks, p.r, p.c, { minZ: p.z0 + 0.1 });
    if (here.cover >= 0.6) covered.push(p); else open.push(p);
  }
  if (!open.length) return { covered, open, buckets: [] };
  const cut = cutTile(donorChunks, at.r, at.c);
  return { covered, open, buckets: placeCut(cut, at, open.map((p) => ({ r: p.r, c: p.c, z0: p.z0, h }))) };
}

/** [CUSTOM] Where the block asset lives (tools/cut-platform.mjs writes it there; also shipped as files). */
export const PLATFORM_BLOCK_DIR = '/assets/local/scene/platform-block/';

/**
 * The block asset straight from its folder, for an install whose data/local-assets.json does not list it (the files
 * copied in by hand): the same pack shape as load.js loadScenePack. The albedo textures are the shared scene/tex ones
 * the manifest lists. null when the folder is empty or the files do not match.
 * @param {any} assets public/js/assets.js store (localUrl, image)
 * @param {(doc: any, buf: ArrayBuffer) => any[]|null} parse load.js parseSceneChunks
 * @param {string} texGroup load.js SCENE_TEX_GROUP
 */
export async function loadPlatformBlockFiles(assets, parse, texGroup) {
  try {
    // ([CUSTOM 2026-11-30] the server's cache policy, as load.js fetchText — was `cache: 'no-cache'`)
    const r = await fetch(`${PLATFORM_BLOCK_DIR}scene.json`);
    if (!r.ok) return null;
    const doc = await r.json();
    const b = await fetch(`${PLATFORM_BLOCK_DIR}scene.bin`);
    if (!b.ok) return null;
    const chunks = parse(doc, await b.arrayBuffer());
    if (!chunks || !chunks.length) return null;
    const img = async (u) => { if (!u || typeof assets?.image !== 'function') return null; const i = await assets.image(u, { retry: true }).catch(() => null); return i && (i.width || i.naturalWidth) > 0 ? i : null; };
    const names = [...new Set(Object.values(doc.materials || {}).map((m) => (m && typeof m.map === 'string' ? m.map : null)).filter(Boolean))];
    const tex = {};
    await Promise.all(names.map(async (n) => {
      const u = typeof assets?.localUrl === 'function' ? assets.localUrl(texGroup, n) : null;
      const i = await img(u ? encodeURI(u) : null);
      if (i) tex[n] = i;
    }));
    const lm = await Promise.all(Array.from({ length: Math.max(0, Math.min(16, doc.lightmaps | 0)) }, (_, i) => img(`${PLATFORM_BLOCK_DIR}lm${i}.png`)));
    return { key: `${PLATFORM_BLOCK_DIR}#${doc.binBytes | 0}`, stage: PLATFORM_BLOCK, doc, chunks, groups: {}, images: { tex, lm } };
  } catch { return null; }
}
