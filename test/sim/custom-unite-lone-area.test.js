// [CUSTOM] (owner's report 2026-11-20) the game's 联防 field with one helper (AutoChessMapAreaManager._SwitchToHelpBattleMap,
// isMultiPlayerHelp false) disables the rightNormal area ((6,11),(12,20)): _HideTile turns its graphics off and sets its
// passableMask to 0. The sim field is the helper's half then — nothing walks, flies or runs in fear onto the hidden half —
// while the field meta keeps the whole unite rect the client frames.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../../server/sim/Battle.js';
import { GEO } from '../../shared/constants.js';

const mk = (players) => new Battle({ kind: 'unite', stageId: 'act2autochess_m01', rect: { ...GEO.UNITE_RECT }, players, autoFinish: false, timeLimit: 30 });
const P = (id, colOffset) => ({ playerId: id, colOffset, units: [] });

test('one helper: the sim field is cols 0–10, the meta the whole unite rect; two helpers: the whole field', () => {
  const one = mk([P('a', 0)]);
  assert.deepEqual([one.rect.c0, one.rect.c1], [0, 10]);
  assert.deepEqual([one.grid.rect.c0, one.grid.rect.c1], [0, 10]);
  assert.equal(one.grid.walkable(10, 14), false, 'the hidden half walks nowhere');
  assert.equal(one.grid.flyPassable(10, 14), false, 'nor flies');
  assert.deepEqual(one.fieldMeta().rect, { ...GEO.UNITE_RECT });
  const two = mk([P('a', 0), P('b', 8)]);
  assert.deepEqual([two.rect.c0, two.rect.c1], [0, 20]);
});
