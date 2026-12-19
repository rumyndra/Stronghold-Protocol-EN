// [CUSTOM 2026-12-19] (owner: "what sharks? can i see?" — "yes") skinned meshes (斯卡蒂 S3's shark, 铃兰 S3's ribbons, …):
// the exporter writes their bones (tools/ofx/export.py skin_data, node `skb`), the player bends each vertex by them
// (render/ofx/player.js _skinMats / skinPoint): Σ weight × (bone world matrix × bind pose) × vertex.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxInstance, skinPoint } from '../../public/js/render/ofx/player.js';

const ident = () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
const moved = (x, y, z) => { const m = ident(); m[12] = x; m[13] = y; m[14] = z; return m; };

test('a vertex follows its bone: bone world × bind pose', () => {
  // the bind pose undoes the bone's rest place (bone rests at x=2): the vertex at x=2 sits on the bone
  const mesh = { bp: Array.from(moved(-2, 0, 0)), bi: [0, 0, 0, 0], bw: [1, 0, 0, 0] };
  const st = { src: { skb: [1] }, W: ident() };
  const self = { nodes: [st, { W: moved(5, 1, 0) }] };   // the bone has moved to (5, 1)
  const M = OfxInstance.prototype._skinMats.call(self, st, mesh);
  const out = [0, 0, 0];
  skinPoint(M, mesh, 0, 2, 0, 0, out);
  assert.deepEqual(out.map((v) => +v.toFixed(5)), [5, 1, 0]);
});

test('two bones blend by weight', () => {
  const mesh = { bp: [...ident(), ...ident()], bi: [0, 1, 0, 0], bw: [0.25, 0.75, 0, 0] };
  const st = { src: { skb: [1, 2] }, W: ident() };
  const self = { nodes: [st, { W: moved(4, 0, 0) }, { W: moved(0, 8, 0) }] };
  const out = [0, 0, 0];
  skinPoint(OfxInstance.prototype._skinMats.call(self, st, mesh), mesh, 0, 0, 0, 0, out);
  assert.deepEqual(out.map((v) => +v.toFixed(5)), [1, 6, 0]);
});

test('a bone outside the prefab (-1) uses the renderer node itself', () => {
  const mesh = { bp: Array.from(ident()), bi: [0, 0, 0, 0], bw: [1, 0, 0, 0] };
  const st = { src: { skb: [-1] }, W: moved(3, 0, 0) };
  const out = [0, 0, 0];
  skinPoint(OfxInstance.prototype._skinMats.call({ nodes: [st] }, st, mesh), mesh, 0, 1, 0, 0, out);
  assert.deepEqual(out.map((v) => +v.toFixed(5)), [4, 0, 0]);
});

test('the exporter writes a skinned renderer as a mesh with its bones (no longer only flagged `skin`)', () => {
  const src = readFileSync(new URL('../../tools/ofx/export.py', import.meta.url), 'utf8');
  assert.match(src, /def skin_data\(m, h\):/);
  assert.match(src, /n\['skb'\] = \[\(b\.path_id if b else 0\) for b in po\.m_Bones\]/);
  assert.match(src, /n\['skb'\] = \[tf2node\.get\(pid, -1\) for pid in n\['skb'\]\]/);
});
