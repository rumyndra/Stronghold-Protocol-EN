// [CUSTOM] (owner's report 2026-11-20: a feared enemy ran onto the hidden half) the game's 联防 field with one helper (AutoChessMapAreaManager._SwitchToHelpBattleMap,
// isMultiPlayerHelp false) disables the rightNormal area ((6,11),(12,20)): _HideTile turns its graphics off and sets its
// passableMask to 0. The sim field is the helper's half then — nothing walks, flies or runs in fear onto the hidden half —
// while the field meta keeps the whole unite rect the client frames.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../../server/sim/Battle.js';
import { GEO } from '../../shared/constants.js';
import { reachableTiles } from '../../server/sim/fear.js';

const mk = (players) => new Battle({ kind: 'unite', stageId: 'act2autochess_m01', rect: { ...GEO.UNITE_RECT }, players, autoFinish: false, timeLimit: 30 });
const P = (id, colOffset) => ({ playerId: id, colOffset, units: [] });

test('a fear on the lone field never picks a tile of the hidden half', () => {
  const b = mk([P('a', 0)]);
  const e = { x: 8, y: 10, motion: 'WALK', route: null, mem: {} };
  const tiles = reachableTiles(b, e, { hx: 8, hy: 10, sx: 5, sy: 10, self: false });
  assert.ok(tiles.length > 0);
  for (const k of tiles) assert.ok(k % 21 <= 10, `col ${k % 21}`);
});
