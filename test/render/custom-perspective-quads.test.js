// [CUSTOM 2026-12-19] (owner: "that definitely did not look like it lines up" — 异客 S3's border against the floor
// grid) a large flat quad drawn as two screen triangles runs its texture evenly across the screen, so the lines inside
// 异客's 5.8-tile frame (Special_pasngr_04, at u 0.078 / 0.246) slid off the tile edges under them. A quad in 3D over a
// tile a side is drawn as a grid of cells, each corner projected (render/ofx/player.js quadCells, Instance._quadGrid),
// a mesh triangle over a tile likewise (triCells, _triGrid); the GPU paths divide by the depth (stream.js VS_MESH,
// VS_PART; player.js VS_INST).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quadCells, triCells } from '../../public/js/render/ofx/player.js';
import { Camera } from '../../public/js/render/projection.js';

const src = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('quadCells / triCells: one cell up to a tile, then one per half tile, capped', () => {
  const q = (h) => [-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0];
  assert.equal(quadCells(q(0.5)), 1);
  assert.equal(quadCells(q(1.5)), 6);
  assert.equal(quadCells(q(2.9)), 12);   // 异客's border, 5.8 a side
  assert.equal(quadCells(q(20)), 12);
  const T = (L) => new Float64Array([0, 0, 0, L, 0, 0, 0, L, 0]);
  assert.equal(triCells(T(0.9), 0, 1, 2), 3);   // (its long side √2·0.9 = 1.27)
  assert.equal(triCells(T(0.6), 0, 1, 2), 1);
  assert.equal(triCells(T(9), 0, 1, 2), 8);
});

test('a 5.8-tile flat quad: its inner line is a fifth of a tile off drawn whole, on the tile edge drawn in cells', () => {
  const cam = new Camera({ tx: 5, ty: 9.5, tz: 0, tilt: 30, dist: 12, scale: 70, cx: 900, cy: 500 });
  const P = (x, y) => cam.project(x, y, 0);
  // the quad centred on tile (9.5, 6.5) — col, row in board units — 5.8 a side; the line at u 0.246 of it
  const x0 = 6.6, x1 = 12.4, y0 = 3.6, y1 = 9.4, u = 0.246, v = 0.63;
  const truth = P(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v);
  // affine across the triangle (0, 2, 3) or (0, 1, 2): screen-space barycentrics of the corners
  const c = [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
  const affine = u >= v ? null : { x: c[0].x + (c[2].x - c[3].x) * u + (c[3].x - c[0].x) * v, y: c[0].y + (c[2].y - c[3].y) * u + (c[3].y - c[0].y) * v };
  const tile = cam.project(0, 1, 0).y - cam.project(0, 0, 0).y;
  const off = Math.hypot(affine.x - truth.x, affine.y - truth.y) / Math.abs(tile);
  assert.ok(off > 0.1, `drawn whole: ${off.toFixed(3)} of a tile off`);
  // in cells (12 a side): the line falls inside one cell, interpolated over 0.48 of a tile
  const n = quadCells([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0]);
  const i = Math.floor(u * n), j = Math.floor(v * n), a = u * n - i, b = v * n - j;
  const g = (ii, jj) => P(x0 + (x1 - x0) * ii / n, y0 + (y1 - y0) * jj / n);
  const q0 = g(i, j), q1 = g(i + 1, j), q2 = g(i + 1, j + 1), q3 = g(i, j + 1);
  const cell = a >= b ? { x: q0.x + (q1.x - q0.x) * a + (q2.x - q1.x) * b, y: q0.y + (q1.y - q0.y) * a + (q2.y - q1.y) * b }
    : { x: q0.x + (q2.x - q3.x) * a + (q3.x - q0.x) * b, y: q0.y + (q2.y - q3.y) * a + (q3.y - q0.y) * b };
  const offCell = Math.hypot(cell.x - truth.x, cell.y - truth.y) / Math.abs(tile);
  assert.ok(offCell < off / 20, `in cells: ${offCell.toFixed(4)} of a tile off`);
});

test('the CPU paths draw large quads and mesh triangles in cells; the GPU paths divide by the depth', () => {
  const p = src('public/js/render/ofx/player.js'), s = src('public/js/render/ofx/stream.js');
  assert.match(p, /if \(quadCells\(_qw\) > 1\) \{ this\._quadGrid\(/);
  assert.match(p, /if \(!N && triCells\(MW, I\[k\], I\[k \+ 1\], I\[k \+ 2\]\) > 1\) \{ this\._triGrid\(/);
  assert.match(s, /gl_Position = vec4\(\(uPT \* vec3\(s, 1\.0\)\)\.xy \* d, 0\.0, d\);/);
  assert.match(s, /gl_Position = vec4\(\(uPT \* vec3\(pos, 1\.0\)\)\.xy \* pw, 0\.0, pw\);/);
});
