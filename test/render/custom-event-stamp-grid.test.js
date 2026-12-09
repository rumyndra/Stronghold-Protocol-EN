// [CUSTOM] (owner's report 2026-11-03: Wild Mane's pushed enemies "sometimes teleport") a b.ev batch stamped with the
// unrounded game time (battle/runner.js, the bench: 21.333333…) belongs to the snapshot of that tick, whose time is
// rounded to 1 ms (21.333): the look-ahead into the interval before it (a push's slide) must find it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotBuffer } from '../../public/js/render/interp.js';

const snap = (t, x) => ({ t: Math.round(t * 1000) / 1000, units: [[1, x, 9, 100, 100, 0, 0, 0, 0]] });

test('an event batch stamped 21.3333… is the 21.333 snapshot\'s: the look-ahead before that snapshot sees it', () => {
  const b = new SnapshotBuffer({ delay: 0.034, rate: 0.5 });
  const t0 = 640 / 30 - 1 / 30, t1 = 640 / 30;                 // 21.3 → 21.333333… (rounds down to 21.333)
  assert.ok(t1 > Math.round(t1 * 1000) / 1000, 'the tick that rounds down');
  b.push(snap(t0, 7.7), 0);
  const push = ['fx', 'displace', 9.4, 9, { id: 1, dur: 0.9, n: 1 }];
  b.pushEvents([push], 0.067, t1);
  b.push(snap(t1, 9.4), 0.067);
  const renderT = 21.31;                                        // inside the interval before the push's snapshot
  const seen = [];
  b.forEachUpcoming(renderT, b.nextSnapT(renderT), (ev, t) => seen.push([ev, t]));
  assert.equal(seen.length, 1, 'found ahead of its snapshot');
  assert.equal(seen[0][1], 21.333, 'stamped on the snapshot grid');
});
