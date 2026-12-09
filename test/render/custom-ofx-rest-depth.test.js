// [CUSTOM] order-0 renderers behind the operator (prefab z into the screen) draw behind her — 瑕光 S3's wings / horses
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { restDepth, drawsBehind } from '../../public/js/render/ofx/player.js';

const quad = { v: [0.1, 0.1, 0, -0.1, 0.1, 0, 0.1, -0.1, 0, -0.1, -0.1, 0] };

test('order-0 mesh placed behind the root (z > 0.05) draws behind; at z 0 or in front it does not', () => {
  const doc = { meshes: { q: quad } };
  const pf = { nodes: [
    { p: -1, t: [5, 1, 3], q: [0, 0, 0, 1], s: [1, 1, 1] },               // root: its own transform is left out
    { p: 0, t: [0, 0.5, 0.23], q: [0, 0, 0, 1], s: [1, 1, 1], mr: { so: 0 }, mf: 'q' },
    { p: 0, t: [0, 0.5, 0], q: [0, 0, 0, 1], s: [1, 1, 1], mr: { so: 0 }, mf: 'q' },
    { p: 0, t: [0, 0.5, -0.3], q: [0, 0, 0, 1], s: [1, 1, 1], mr: { so: 0 }, mf: 'q' },
    { p: 0, t: [0, 0.5, 0], q: [0, 0, 0, 1], s: [1, 1, 1], mr: { so: -2 }, mf: 'q' },
  ] };
  restDepth(doc, pf);
  const [, back, mid, front, neg] = pf.nodes;
  assert.ok(Math.abs(back._rz - 0.23) < 1e-6);
  assert.equal(drawsBehind(back, 0, true), true);
  assert.equal(drawsBehind(mid, 0, true), false);
  assert.equal(drawsBehind(front, 0, true), false);
  assert.equal(drawsBehind(neg, -2, true), true);
  assert.equal(drawsBehind(back, 0, false), false, 'map / dir frames: sorting order only');
  assert.equal(drawsBehind(back, 1, true), false, 'a positive order stays in front');
});

test('瑕光 S3 buff: wings and horses (order 0, z ≈ 0.2) draw behind her', () => {
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/blemsh.json', import.meta.url)));
  const pf = doc.prefabs.blemsh_skill_03_buff;
  restDepth(doc, pf);
  for (const name of ['Plane002', 'ma']) {
    const n = pf.nodes.find((x) => x.n === name && x.mr);
    assert.equal(drawsBehind(n, n.mr.so, true), true, name);
  }
});

// [CUSTOM] (owner's report 2026-11-03) 雷蛇 S1's shield dome (common_ignite_defense: centre z 0.08, but reaching z −0.46
// in front of her) wraps her: drawn over her
test('雷蛇 S1 shield (common_ignite_defense): the dome around her draws in front', () => {
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/common.json', import.meta.url)));
  const pf = doc.prefabs.common_ignite_defense;
  restDepth(doc, pf);
  for (const name of ['hudun', 'hudun_2', 'hudun_3']) {
    const n = pf.nodes.find((x) => x.n === name && x.mr);
    assert.ok(n._rz > 0.05, `${name} centre behind the plane`);
    assert.equal(drawsBehind(n, n.mr.so, true), false, name);
  }
});
