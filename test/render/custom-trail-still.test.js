// [CUSTOM 2026-12-19] (owner: "skadi non alter: has weird red streaks during s3 attack swings" — "it being straight and
// out under her like that is obviously wrong") render/ofx/player.js _trailStep: a trail renderer places a point once its
// head is minVertexDistance from the last point PLACED, expired or not — a head that stands still is left with none, so
// a later jump (her S3 shark sent back to the start of its path when the aura loops) starts a new trail instead of a
// straight streak from the spot where it rested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxInstance } from '../../public/js/render/ofx/player.js';

function trailNode() {
  const W = new Float64Array(16); W[0] = W[5] = W[10] = W[15] = 1;
  return { src: { tr: { m_Time: 0.4, m_MinVertexDistance: 0.1 } }, trail: { pts: [], emitting: true }, act: true, W };
}
const step = (st, dt) => OfxInstance.prototype._trailStep.call({ player: {} }, st, dt);
const at = (st, x, y) => { st.W[12] = x; st.W[13] = y; };

test('a still trail head is left with no points once they expire', () => {
  const st = trailNode();
  at(st, 0, 0); step(st, 0.02);
  assert.equal(st.trail.pts.length, 1, 'the first point is placed at once');
  for (let i = 0; i < 50; i++) step(st, 0.02);   // 1 s without moving
  assert.equal(st.trail.pts.length, 0, 'no fresh point keeps a still head company');
});

test('after resting, a jump starts a new trail where it lands (no streak back to the resting spot)', () => {
  const st = trailNode();
  at(st, 0, 0); step(st, 0.02);
  for (let i = 0; i < 50; i++) step(st, 0.02);
  at(st, 3, 1); step(st, 0.02);
  assert.equal(st.trail.pts.length, 1);
  assert.deepEqual([st.trail.pts[0].x, st.trail.pts[0].y], [3, 1]);
});

test('a moving head still lays a point every minVertexDistance', () => {
  const st = trailNode();
  for (let i = 0; i <= 10; i++) { at(st, i * 0.06, 0); step(st, 0.01); }
  assert.deepEqual(st.trail.pts.map((p) => +p.x.toFixed(2)), [0, 0.12, 0.24, 0.36, 0.48, 0.6]);
});
