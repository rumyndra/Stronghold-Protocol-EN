// A point unit is on ONE tile: its position rounded as the game rounds it (GameAssembly GridPosition.FromVectorPosition →
// Mathf.RoundToInt: a half goes to the EVEN tile — user request 2026-10-17). Until then (custom of 2026-10-13) a unit
// exactly on the line between two tiles counted as on both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyKeys, bodyInKeys, bodyOnTile, bodyTileReach, gridRound } from '../../server/sim/body.js';
import { tileKeyOf } from '../../server/sim/targeting.js';
import { COLS } from '../../server/sim/constants.js';

const key = (r, c) => r * COLS + c;

test('gridRound: nearest, a half to the even one', () => {
  assert.deepEqual([2.5, 3.5, 4.5, 5.5, 3.49, 3.51, 3, -0.5].map(gridRound), [2, 4, 4, 6, 3, 4, 3, 0]);
});

test('point unit inside a tile occupies only that tile', () => {
  assert.deepEqual(bodyKeys({ x: 3.2, y: 2.1 }), [key(2, 3)]);
  assert.deepEqual(bodyKeys({ x: 3.49, y: 2 }), [key(2, 3)]);
});

test('point unit on a vertical tile edge is on the even column only', () => {
  const u = { x: 3.5, y: 2 };                    // between columns 3 and 4 → 4
  assert.deepEqual(bodyKeys(u), [key(2, 4)]);
  assert.ok(!bodyInKeys(u, [key(2, 3)]));
  assert.ok(bodyInKeys(u, new Set([key(2, 4)])));
  assert.ok(!bodyOnTile(u, 2, 3) && bodyOnTile(u, 2, 4));
  assert.equal(bodyTileReach(u, 2, 3), 1);
  assert.equal(tileKeyOf(u), key(2, 4));
  const v = { x: 4.5, y: 2 };                    // between columns 4 and 5 → 4
  assert.deepEqual(bodyKeys(v), [key(2, 4)]);
  assert.equal(tileKeyOf(v), key(2, 4));
});

test('point unit on a horizontal edge is on the even row only', () => {
  const u = { x: 4, y: 1.5 };                    // between rows 1 and 2 → 2
  assert.ok(!bodyInKeys(u, [key(1, 4)]) && bodyInKeys(u, [key(2, 4)]));
});

test('a corner counts for one tile', () => {
  assert.deepEqual(bodyKeys({ x: 2.5, y: 2.5 }), [key(2, 2)]);
});
