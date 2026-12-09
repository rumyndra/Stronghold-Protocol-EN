// [CUSTOM] (user report 2026-10-25, history 0.2.3 §28.29) the render clock never goes back onto the snapshots before
// the deployments: a long frame at a battle's start ran it past the newest snapshot and the hard snap set it back onto
// the first one — every view left the sample, died and was rebuilt (荒芜拉普兰德's Start clip and birth streak lost).
// The snapshot drone tuple carries a drone's phase and target.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotBuffer, normalizeSnapshot } from '../../public/js/render/interp.js';

const U = (id, x, y) => [id, x, y, 100, 100, 5, 10, 0, 0];
const snap = (t, units, extra = {}) => ({ fieldId: 'n:1', t, units, dp: 10, killed: 0, total: 5, ...extra });

test('a long frame after the first snapshots does not set the clock back before them', () => {
  const b = new SnapshotBuffer({ delay: 0.1, rate: 2 });
  b.push(snap(0, []), 0);
  b.update(0);
  b.push(snap(1 / 30, [U(1, 3, 3)]), 0.02);
  b.update(0.02); b.update(0.04);
  const before = b.renderT;
  b.update(1.3);                         // a 1.26 s frame (a model loading)
  assert.ok(b.renderT >= before, `clock ${b.renderT} went back from ${before}`);
  for (let k = 1; k <= 20; k++) { b.push(snap(1 / 30 + k / 30, [U(1, 3, 3)]), 1.3 + k * 0.02); b.update(1.3 + k * 0.02); assert.ok(b.sample().has(1), `unit left the sample at frame ${k}`); }
});

test('a server jump far ahead still snaps the clock forward', () => {
  const b = new SnapshotBuffer({ delay: 0.1, rate: 2, snapAfter: 0.5 });
  b.push(snap(0, [U(1, 0, 0)]), 0);
  b.update(0);
  b.push(snap(30, [U(1, 3, 3)]), 0.1);
  b.update(0.11);
  assert.ok(b.renderT > 29);
});

test('the drone tuple carries its phase and target', () => {
  const s = normalizeSnapshot(snap(1, [U(1, 3, 3), U(2, 5, 3)], { drones: [[1, 0, 4, 3, 1, 0, null, 'c', 2], [1, 1, 5, 3, 1, 0, null, 'l', 2], [1, 2, 3, 4, 0, 1]] }));
  const b = new SnapshotBuffer();
  b.push(s.raw, 0);
  const d = b.dronesAt(1);
  assert.deepEqual(d.map((x) => [x.index, x.phase, x.target]), [[0, 'c', 2], [1, 'l', 2], [2, null, null]]);
});

test('the drone count of a 驭械术师 (b.snap funnels) reaches funnelsAt', () => {
  const b = new SnapshotBuffer();
  b.push(snap(1, [U(1, 3, 3)], { funnels: [[1, 2], [9, 3], [1.5, 1]] }), 0);
  assert.deepEqual([...b.funnelsAt(1)], [[1, 2]]);
});
