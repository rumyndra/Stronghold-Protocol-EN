// [CUSTOM] (owner's report 2026-11-14) 炎佑 with no enemy wanders to random low tiles of the field; in a one-helper 联防
// (the field shows the helper's half only) it keeps to that half instead of flying into the hidden right half.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { spawnYanyou } from '../../server/sim/content/tokens.js';

test('lone-helper 联防: the wander stays on the left half', () => {
  const h = makeBattle({ kind: 'unite', timeLimit: 300, autoFinish: false, seed: 9,
    units: [{ uid: 1, chessId: 'chess_char_1_02_a', row: 10, col: 3 }] });
  h.step();
  const y = spawnYanyou(h.b, h.b.players[0].playerId, { count: 1 })[0];
  assert.ok(y);
  const R = h.b.fieldRect, mid = Math.floor((R.c0 + R.c1) / 2);   // (the field's middle column: the sim field ends there)
  let maxX = -1;
  for (let i = 0; i < 30 * 120; i++) { h.step(); maxX = Math.max(maxX, y.x); }
  assert.ok(maxX <= mid + 1e-6, `stayed left of the middle column (max x ${maxX.toFixed(2)})`);
});
