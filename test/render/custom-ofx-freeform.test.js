// [CUSTOM 2026-11-28] (owner: "civilight eterna's l2d outfit in game model changes her orbs for birds during s3, the birds
// are flying tail first instead of face first in the direction its traveling") Unity's Freeform Stretching
// (render/ofx/player.js freeformQuad): a turned billboard whose texture's left edge leads at rotation 0 — her birds
// (heads up in the texture, rotation −90°) and swords (tips down, +90°) fly head first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freeformQuad } from '../../public/js/render/ofx/player.js';

const quad = () => [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
/** The image's edges' midpoints on screen: corners are bottom-left, bottom-right, top-right, top-left. */
const edges = (q) => ({ bottom: mid(q[0], q[1]), right: mid(q[1], q[2]), top: mid(q[2], q[3]), left: mid(q[3], q[0]) });
const ahead = (p, d) => p.x * d[0] + p.y * d[1];
const lead = (q, d) => { const e = edges(q); return Object.entries(e).sort((a, b) => ahead(b[1], d) - ahead(a[1], d))[0][0]; };

test('rotation 0: the texture\'s left edge leads, upright when travelling left', () => {
  for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1], [Math.SQRT1_2, -Math.SQRT1_2]]) {
    assert.equal(lead(freeformQuad(0, 0, d[0], d[1], 10, 5, 0, 1, 0, 0, quad()), d), 'left', String(d));
  }
  const q = freeformQuad(0, 0, -1, 0, 10, 5, 0, 1, 0, 0, quad());
  assert.ok(edges(q).top.y < edges(q).bottom.y, 'travelling left the image\'s top is up (screen y down)');
});

test('her birds (head up, −90°) and swords (tip down, +90°) lead with head and tip, whatever the travel', () => {
  for (const d of [[1, 0], [0, -1], [-0.6, 0.8]]) {
    assert.equal(lead(freeformQuad(0, 0, d[0], d[1], 8, 4, -Math.PI / 2, 2, 0, 0, quad()), d), 'top', `bird ${d}`);
    assert.equal(lead(freeformQuad(0, 0, d[0], d[1], 3, 4, Math.PI / 2, 2, 0, 0, quad()), d), 'bottom', `sword ${d}`);
  }
});

test('the length scale stretches along the travel; the sizes keep their own axes', () => {
  // a sword: 0.3 × 0.4, +90°, length scale 2 → 0.8 along the travel (its Y, turned onto it), 0.3 across
  const q = freeformQuad(0, 0, 1, 0, 15, 20, Math.PI / 2, 2, 0, 0, quad());
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 80) < 1e-9);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 30) < 1e-9);
});

test('the documents carry the flag on the renderers that use it (her outfit\'s birds and swords), not on the legacy ones', () => {
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/sk_cetsyr.json', import.meta.url), 'utf8'));
  const nodes = doc.prefabs['cetsyr_skill_03_buff_range_01_epoque#50'].nodes;
  const birds = nodes.filter((n) => n.n === 'flower' && n.pr?.m_FreeformStretching === 1);
  assert.equal(birds.length, 3);
  for (const b of birds) assert.equal(b.ps.InitialModule.startRotation, -1.5708);
  assert.equal(nodes.filter((n) => /^jian/.test(n.n) && n.pr?.m_FreeformStretching === 1).length, 8);
  const base = JSON.parse(readFileSync(new URL('../../public/assets/ofx/accast.json', import.meta.url), 'utf8'));
  assert.ok(!JSON.stringify(base).includes('m_FreeformStretching'));
  assert.match(readFileSync(new URL('../../tools/ofx/export.py', import.meta.url), 'utf8'), /R_DROP_OFF = \('m_FreeformStretching', 'm_RotateWithStretchDirection'\)/);
});
