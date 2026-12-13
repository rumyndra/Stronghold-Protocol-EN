// tools/cut-platform.mjs — [CUSTOM 2026-12-13] (owner: "do whatever it takes for the repo to have the tools needed for a
// fresh install to match the game, one to one") The 远程位 platform block of the official scenes, cut once from its donor
// battlefield: public/assets/local/scene/platform-block/{scene.json, scene.bin, lm0.png}. render/board3d/platformClone.js
// names this tool and reads its output; the tool itself was never in the repository (the block on the first computer
// was cut by a throwaway script), so a fresh install had the procedural slab instead.
//
//   node tools/cut-platform.mjs [--scenes public/assets/local/scene] [--png <python with Pillow>]
//
// The donor tile (platformClone.js PLATFORM_DONOR: act2autochess_m02, row 3, column 4) is clipped to its footprint with
// the game's own cutTile(), moved to tile 0,0 and written as one unindexed chunk per material + lightmap page, in the
// scene format (load.js parseSceneChunks). Each lightmap page the block uses is cropped to the block's part of it (a
// 2 px margin) and the lightmap coordinates are re-based on the crop. The crop needs an image library: it is done by
// tools/local-extract/crop_png.py with the extractor's Python (Pillow).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cutTile, PLATFORM_DONOR, PLATFORM_BLOCK } from '../public/js/render/board3d/platformClone.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERTEX_BYTES = 36;   // position f32×3, uv f32×2, uv1 f32×2, normal i8×4, colour u8×4 (load.js SCENE_VERTEX_BYTES)
const MARGIN = 2;

function parseChunks(doc, buf) {
  const out = [];
  for (const c of doc.chunks) {
    const n = c.verts | 0, m = (c.tris | 0) * 3;
    let p = c.offset | 0;
    const position = new Float32Array(buf, p, n * 3); p += n * 12;
    const uv = new Float32Array(buf, p, n * 2); p += n * 8;
    const uv1 = new Float32Array(buf, p, n * 2); p += n * 8;
    const normal = new Int8Array(buf, p, n * 4); p += n * 4;
    const color = new Uint8Array(buf, p, n * 4); p += n * 4;
    const index = c.index32 ? new Uint32Array(buf, p, m) : new Uint16Array(buf, p, m);
    out.push({ material: c.material, lightmap: Number.isInteger(c.lightmap) ? c.lightmap : -1, position, uv, uv1, normal, color, index });
  }
  return out;
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

export function cutPlatform({ scenes, python }) {
  const from = path.join(scenes, PLATFORM_DONOR.stage);
  const doc = JSON.parse(fs.readFileSync(path.join(from, 'scene.json'), 'utf8'));
  const bin = fs.readFileSync(path.join(from, 'scene.bin'));
  const chunks = parseChunks(doc, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  const cut = cutTile(chunks, PLATFORM_DONOR.r, PLATFORM_DONOR.c);
  if (!cut.tris.length || !(cut.top > 0)) throw new Error('the donor tile has no geometry');
  // the block itself: the material and lightmap page of its top face, from the ground up — what lies under the board
  // on that tile (the sea bed, the water plane, skirts below the ground) and stray faces of other pages are left out
  const UPZ = 0.85 * 127;
  const topTri = cut.tris.find((x) => (x.t[0].nz + x.t[1].nz + x.t[2].nz) / 3 >= UPZ && Math.max(x.t[0].z, x.t[1].z, x.t[2].z) >= cut.top - 1e-6);
  if (topTri) cut.tris = cut.tris.filter((x) => x.ch.material === topTri.ch.material && x.ch.lightmap === topTri.ch.lightmap && Math.max(x.t[0].z, x.t[1].z, x.t[2].z) >= 0);
  const dest = path.join(scenes, PLATFORM_BLOCK);
  fs.mkdirSync(dest, { recursive: true });

  // lightmap pages: the block's part of each, cropped
  const pages = [...new Set(cut.tris.map((x) => x.ch.lightmap).filter((p) => p >= 0))].sort((a, b) => a - b);
  const crop = new Map();
  pages.forEach((page, i) => {
    const src = path.join(from, `lm${page}.png`);
    const [W, H] = pngSize(src);
    let u0 = 1, u1 = 0, v0 = 1, v1 = 0;
    for (const x of cut.tris) if (x.ch.lightmap === page) for (const v of x.t) { u0 = Math.min(u0, v.u1); u1 = Math.max(u1, v.u1); v0 = Math.min(v0, v.w1); v1 = Math.max(v1, v.w1); }
    const x0 = Math.max(0, Math.floor(u0 * W) - MARGIN), x1 = Math.min(W, Math.ceil(u1 * W) + MARGIN);
    const y0 = Math.max(0, Math.floor((1 - v1) * H) - MARGIN), y1 = Math.min(H, Math.ceil((1 - v0) * H) + MARGIN);
    const r = spawnSync(python, [path.join(ROOT, 'tools', 'local-extract', 'crop_png.py'), src, path.join(dest, `lm${i}.png`), String(x0), String(y0), String(x1), String(y1)], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`lightmap crop failed (lm${page}.png)`);
    crop.set(page, { i, W, H, x0, y0, w: x1 - x0, h: y1 - y0 });
  });

  // one unindexed chunk per material + page
  const groups = new Map();
  for (const x of cut.tris) {
    const k = `${x.ch.material}|${x.ch.lightmap}`;
    if (!groups.has(k)) groups.set(k, { material: x.ch.material, lightmap: x.ch.lightmap, tris: [] });
    groups.get(k).tris.push(x.t);
  }
  const parts = [], outChunks = [];
  let offset = 0;
  for (const g of groups.values()) {
    const n = g.tris.length * 3;
    const buf = Buffer.alloc(n * VERTEX_BYTES + n * 2 + ((n * 2) % 4 ? 2 : 0));
    const c = crop.get(g.lightmap);
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    let i = 0;
    for (const t of g.tris) for (const v of t) {
      const x = v.x - PLATFORM_DONOR.c, y = v.y - PLATFORM_DONOR.r;
      buf.writeFloatLE(x, i * 12); buf.writeFloatLE(y, i * 12 + 4); buf.writeFloatLE(v.z, i * 12 + 8);
      buf.writeFloatLE(v.u, n * 12 + i * 8); buf.writeFloatLE(v.w, n * 12 + i * 8 + 4);
      const lu = c ? (v.u1 * c.W - c.x0) / c.w : v.u1, lv = c ? 1 - ((1 - v.w1) * c.H - c.y0) / c.h : v.w1;
      buf.writeFloatLE(lu, n * 20 + i * 8); buf.writeFloatLE(lv, n * 20 + i * 8 + 4);
      const clampI8 = (q) => Math.max(-127, Math.min(127, Math.round(q)));
      buf.writeInt8(clampI8(v.nx), n * 28 + i * 4); buf.writeInt8(clampI8(v.ny), n * 28 + i * 4 + 1); buf.writeInt8(clampI8(v.nz), n * 28 + i * 4 + 2); buf.writeInt8(clampI8(v.nw), n * 28 + i * 4 + 3);
      const u8 = (q) => Math.max(0, Math.min(255, Math.round(q)));
      buf.writeUInt8(u8(v.r), n * 32 + i * 4); buf.writeUInt8(u8(v.g), n * 32 + i * 4 + 1); buf.writeUInt8(u8(v.b), n * 32 + i * 4 + 2); buf.writeUInt8(u8(v.a), n * 32 + i * 4 + 3);
      buf.writeUInt16LE(i, n * VERTEX_BYTES + i * 2);
      b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.min(b[2], v.z); b[3] = Math.max(b[3], x); b[4] = Math.max(b[4], y); b[5] = Math.max(b[5], v.z);
      i++;
    }
    outChunks.push({ material: g.material, lightmap: c ? c.i : -1, group: '', verts: n, tris: g.tris.length, index32: false, offset, bounds: b });
    parts.push(buf);
    offset += buf.length;
  }
  const out = Buffer.concat(parts);
  const materials = {};
  for (const ch of outChunks) if (doc.materials?.[ch.material]) materials[ch.material] = doc.materials[ch.material];
  const block = {
    version: 1, stage: PLATFORM_BLOCK, from: { stage: PLATFORM_DONOR.stage, r: PLATFORM_DONOR.r, c: PLATFORM_DONOR.c }, at: [0, 0], top: cut.top,
    lightmaps: pages.length, lightRange: doc.lightRange, ...(doc.lightEncoding ? { lightEncoding: doc.lightEncoding } : {}), light: doc.light,
    binBytes: out.length, materials, chunks: outChunks,
  };
  fs.writeFileSync(path.join(dest, 'scene.bin'), out);
  fs.writeFileSync(path.join(dest, 'scene.json'), JSON.stringify(block));
  return { tris: cut.tris.length, pages: pages.length, top: cut.top, bytes: out.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const r = cutPlatform({ scenes: path.resolve(arg('--scenes', path.join(ROOT, 'public', 'assets', 'local', 'scene'))), python: arg('--png', 'python') });
  console.log(`platform block: ${r.tris} triangles, ${r.pages} lightmap page(s), top ${r.top.toFixed(3)}, ${r.bytes} bytes`);
}
