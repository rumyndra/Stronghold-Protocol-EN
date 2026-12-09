// [CUSTOM] (user report 2026-10-13) 远程位 platforms on an official scene are copies of one picked official high-ground
// block (Battlefield #06 second half, tile 3,4), cut exactly at the tile's edges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { platformCopies, cutTile, PLATFORM_DONOR } from '../../public/js/render/board3d/platformClone.js';
import { BoardScene } from '../../public/js/render/board3d/scene.js';
import { resolveUvTable } from '../../public/js/render/board3d/atlas.js';
import { TILE_H } from '../../public/js/render/style.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** A scene chunk from quads: [{ pts: [[x,y,z]×4], n: [nx,ny,nz] }]. */
function chunk(quads, material = 'Sand', lightmap = 0) {
  const pos = [], uv = [], uv1 = [], nrm = [], col = [], idx = [];
  for (const q of quads) {
    const b = pos.length / 3;
    for (const p of q.pts) {
      pos.push(...p); uv.push(p[0] / 10, p[1] / 10); uv1.push(0.1, 0.2);
      nrm.push(Math.round(q.n[0] * 127), Math.round(q.n[1] * 127), Math.round(q.n[2] * 127), 0); col.push(255, 255, 255, 255);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return {
    material, lightmap, group: '', position: new Float32Array(pos), uv: new Float32Array(uv), uv1: new Float32Array(uv1),
    normal: new Int8Array(nrm), color: new Uint8Array(col), index: new Uint16Array(idx),
  };
}
const flat = (r, c) => [{ pts: [[c - 0.5, r - 0.5, 0], [c + 0.5, r - 0.5, 0], [c + 0.5, r + 0.5, 0], [c - 0.5, r + 0.5, 0]], n: [0, 0, 1] }];

/** The donor scene: the high-ground top over (3,4) AND (3,5) as one quad, its S and E walls only, and a taller
 *  neighbour north of it whose south wall stands on the donor's north edge (facing into the donor tile). */
function donorScene() {
  const r = 3, c = 4, z = 0.4;
  return [chunk([
    { pts: [[c - 0.5, r - 0.5, z], [c + 1.5, r - 0.5, z], [c + 1.5, r + 0.5, z], [c - 0.5, r + 0.5, z]], n: [0, 0, 1] },   // top over two tiles
    { pts: [[c - 0.5, r - 0.5, 0], [c + 0.5, r - 0.5, 0], [c + 0.5, r - 0.5, z], [c - 0.5, r - 0.5, z]], n: [0, -1, 0] },  // south wall
    { pts: [[c + 0.5, r - 0.5, 0], [c + 0.5, r + 0.5, 0], [c + 0.5, r + 0.5, z], [c + 0.5, r - 0.5, z]], n: [1, 0, 0] },   // east wall
    { pts: [[c + 0.5, r + 0.5, z], [c - 0.5, r + 0.5, z], [c - 0.5, r + 0.5, 0.9], [c + 0.5, r + 0.5, 0.9]], n: [0, -1, 0] }, // neighbour's wall, facing in
  ])];
}

test('the donor is cut at the tile edges: the two-tile top is clipped, the neighbour wall facing in is dropped', () => {
  const cut = cutTile(donorScene(), 3, 4);
  assert.ok(Math.abs(cut.top - 0.4) < 1e-6);
  for (const { t } of cut.tris) for (const v of t) {
    assert.ok(v.x >= 3.5 - 1e-6 && v.x <= 4.5 + 1e-6 && v.y >= 2.5 - 1e-6 && v.y <= 3.5 + 1e-6, 'inside the donor tile');
    assert.ok(v.z <= 0.4 + 1e-6, 'nothing of the taller neighbour');
  }
  assert.ok(Math.abs(cut.cover - 1) < 1e-6, 'the top covers exactly the tile');
});

test('a flat platform tile gets the donor block: in its tile, at the platform height, four walls, donor texture coords', () => {
  const res = platformCopies([chunk(flat(3, 3))], donorScene(), [{ r: 3, c: 3, z0: 0 }], TILE_H.platform, { r: 3, c: 4 });
  assert.equal(res.open.length, 1);
  assert.equal(res.buckets.length, 1);
  const b = res.buckets[0];
  assert.equal(b.material, 'Sand');
  let maxZ = 0;
  const dirs = new Set();
  for (let i = 0; i < b.position.length / 3; i++) {
    const x = b.position[i * 3], y = b.position[i * 3 + 1], z = b.position[i * 3 + 2];
    assert.ok(Math.abs(x - 3) <= 0.5 + 1e-5 && Math.abs(y - 3) <= 0.5 + 1e-5, `inside the platform tile ${x},${y}`);
    maxZ = Math.max(maxZ, z);
    const n = [b.normal[i * 4], b.normal[i * 4 + 1], b.normal[i * 4 + 2]];
    if (Math.abs(n[2]) < 60) dirs.add(Math.abs(n[0]) >= Math.abs(n[1]) ? (n[0] > 0 ? 'E' : 'W') : (n[1] > 0 ? 'N' : 'S'));
  }
  assert.ok(Math.abs(maxZ - TILE_H.platform) < 1e-5, `top at the platform height: ${maxZ}`);
  assert.deepEqual([...dirs].sort(), ['E', 'N', 'S', 'W']);
  // the top's texture coords are the donor's (u = x / 10 in the fake): the copied top spans the donor tile's u range
  const us = []; for (let i = 0; i < b.uv.length; i += 2) us.push(b.uv[i]);
  assert.ok(Math.min(...us) >= 0.35 - 1e-5 && Math.max(...us) <= 0.45 + 1e-5, 'the donor tile part of the texture only');
});

test('a platform the current scene already raises is left alone', () => {
  const raised = [chunk([{ pts: [[2.5, 2.5, 0.4], [3.5, 2.5, 0.4], [3.5, 3.5, 0.4], [2.5, 3.5, 0.4]], n: [0, 0, 1] }])];
  const res = platformCopies(raised, donorScene(), [{ r: 3, c: 3, z0: 0 }], TILE_H.platform, { r: 3, c: 4 });
  assert.equal(res.covered.length, 1);
  assert.equal(res.buckets.length, 0);
});

test('the donor is the picked tile: Battlefield #06 second half, a high-ground tile two right of the blue gate, one up', () => {
  const raw = JSON.parse(readFileSync(path.join(ROOT, 'data/stages.json'), 'utf8'));
  const stages = Array.isArray(raw) ? raw : raw.stages ? Object.values(raw.stages) : Object.values(raw);
  const st = stages.find((s) => s.id === PLATFORM_DONOR.stage);
  assert.ok(st);
  assert.equal(st.rows[2][2], 'E', 'the blue gate');
  const t = st.tiles[st.rows[PLATFORM_DONOR.r][PLATFORM_DONOR.c]];
  assert.equal(t.tileKey, 'tile_wall');
  assert.equal(t.buildable, 'RANGED');
});

test('BoardScene: slab until the donor scene loads, then the copies replace it', () => {
  const raw = JSON.parse(readFileSync(path.join(ROOT, 'data/stages.json'), 'utf8'));
  const stages = Array.isArray(raw) ? raw : raw.stages ? Object.values(raw.stages) : Object.values(raw);
  const st = stages.find((s) => s.id === 'act1autochess_m03');
  const plats = st.devices.filter((d) => d.role === 'platform');
  const img = { width: 4, height: 4 };
  const mats = { Sand: { shader: 'Torappu/Scene/StandardRealtimeShadow', keywords: [], colors: {}, floats: {}, textures: {}, kind: 'lit', map: 'TX' } };
  const scene = { key: 'm03', stage: st.id, chunks: [chunk(plats.flatMap((d) => flat(d.pos[0], d.pos[1])))], groups: {}, doc: { materials: mats }, images: { tex: { TX: img }, lm: [img] } };
  const donor = { key: 'donor', stage: PLATFORM_DONOR.stage, chunks: donorScene(), groups: {}, doc: { materials: mats }, images: { tex: { TX: img }, lm: [img] } };
  const R = { domElement: { addEventListener() {}, removeEventListener() {} }, shadowMap: { enabled: true, needsUpdate: false },
    capabilities: { getMaxAnisotropy: () => 8 }, info: { render: {}, memory: {} }, setClearColor() {}, setPixelRatio() {}, setSize() {}, render() {}, dispose() {} };
  const board = new BoardScene(THREE, { key: 't', images: { D: img, common: img, gate: img, BG: img }, meshes: { gate: {} }, tiles: null, uv: resolveUvTable(null), materials: {} }, { renderer: R });
  board.setStage(st);
  board.setScenePack(st.id, scene);
  assert.ok(board.official);
  assert.ok(board.meshes.raised, 'the slab while the donor scene is not loaded');
  board.setPlatformDonor(donor);
  assert.ok(!board.meshes.raised, 'the slab is gone');
  assert.ok(Object.keys(board.meshes).some((k) => k.startsWith('platform')), 'the copies are built');
  board.destroy?.();
});

test('the real block (cut from Mire Control by tools/cut-platform.mjs) is a clean block at tile 0,0 and builds copies on #03', async () => {
  const { parseSceneChunks } = await import('../../public/js/render/board3d/load.js');
  const doc = JSON.parse(readFileSync(path.join(ROOT, 'test/fixtures/platform-block/scene.json'), 'utf8'));
  const bin = readFileSync(path.join(ROOT, 'test/fixtures/platform-block/scene.bin'));
  const chunks = parseSceneChunks(doc, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  assert.ok(chunks && chunks.length >= 1);
  assert.deepEqual(doc.from, { stage: 'act2autochess_m02', r: 3, c: 4 });
  for (const ch of chunks) for (let i = 0; i < ch.position.length; i += 3) {
    assert.ok(Math.abs(ch.position[i]) <= 0.5 + 1e-4 && Math.abs(ch.position[i + 1]) <= 0.5 + 1e-4, 'inside tile 0,0');
  }
  const res = platformCopies([], chunks, [{ r: 3, c: 3, z0: 0 }], TILE_H.platform, { r: 0, c: 0 });
  assert.ok(res.buckets.length >= 1);
  const dirs = new Set(); let maxZ = 0, minZ = Infinity;
  for (const b of res.buckets) for (let i = 0; i < b.position.length / 3; i++) {
    maxZ = Math.max(maxZ, b.position[i * 3 + 2]); minZ = Math.min(minZ, b.position[i * 3 + 2]);
    const n = [b.normal[i * 4], b.normal[i * 4 + 1], b.normal[i * 4 + 2]];
    if (Math.abs(n[2]) < 50) dirs.add(Math.abs(n[0]) >= Math.abs(n[1]) ? (n[0] > 0 ? 'E' : 'W') : (n[1] > 0 ? 'N' : 'S'));
  }
  assert.ok(Math.abs(maxZ - TILE_H.platform) < 1e-4, `top at the platform height ${maxZ}`);
  assert.ok(minZ >= 0, 'nothing below the floor');
  assert.deepEqual([...dirs].sort(), ['E', 'N', 'S', 'W'], 'walls all round');
});

test('the block loads straight from its folder when the manifest does not list it', async () => {
  const { loadPlatformBlockFiles, PLATFORM_BLOCK_DIR } = await import('../../public/js/render/board3d/platformClone.js');
  const { parseSceneChunks, SCENE_TEX_GROUP } = await import('../../public/js/render/board3d/load.js');
  const files = {
    [`${PLATFORM_BLOCK_DIR}scene.json`]: readFileSync(path.join(ROOT, 'test/fixtures/platform-block/scene.json')),
    [`${PLATFORM_BLOCK_DIR}scene.bin`]: readFileSync(path.join(ROOT, 'test/fixtures/platform-block/scene.bin')),
  };
  const orig = globalThis.fetch;
  globalThis.fetch = async (u) => {
    const f = files[u];
    return f ? { ok: true, json: async () => JSON.parse(f.toString('utf8')), arrayBuffer: async () => f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) } : { ok: false };
  };
  try {
    const seen = [];
    const assets = { localUrl: (g, n) => (g === SCENE_TEX_GROUP ? `/assets/local/scene/tex/${n}.webp` : null), image: async (u) => { seen.push(u); return { width: 4, height: 4 }; } };
    const pack = await loadPlatformBlockFiles(assets, parseSceneChunks, SCENE_TEX_GROUP);
    assert.ok(pack && pack.chunks.length >= 1);
    assert.ok(seen.includes(`${PLATFORM_BLOCK_DIR}lm0.png`), 'its own lightmap crop');
    assert.ok(seen.some((u) => u.includes('/scene/tex/TX_AutochessSand_A')), 'the shared sand texture');
  } finally { globalThis.fetch = orig; }
});
