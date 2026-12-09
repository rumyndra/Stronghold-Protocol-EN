// [CUSTOM 2026-12-08] (owner: "When enemy charge their attack while being blocked, they turn around to look at a
// different operator, then turn back and shoot the blocker. They should just charge attack at the blocker") A ranged
// enemy's swing names the ally it then strikes: its 'swing' event (the client turns it to that ally for the wind-up)
// takes its targets in the strike's order — the blocker first (sortAllyTargets) — not the range query's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

test('a blocked ranged enemy winds up at its blocker, and shoots it', () => {
  // the other operator first in the list (deployed first: the range query lists it first), the blocker after
  const h = makeBattle({ autoFinish: false, timeLimit: 60, units: [
    { chessId: 'chess_char_1_04_a', row: 9, col: 5 },
    { chessId: 'chess_char_1_02_a', row: 10, col: 4 },
  ], enemies: [{ key: 'enemy_1168_dumage', time: 0, count: 1, pos: [10, 8], route: { motion: 'WALK', start: [10, 8], end: [10, 3], checkpoints: [] } }] });
  const blocker = h.b.units.find((u) => u.kind !== 'enemy' && Math.round(u.x) === 4 && Math.round(u.y) === 10);
  let swings = 0, struck = 0;
  for (let i = 0; i < 30 * 40; i++) {
    h.step(1);
    for (const ev of h.events.splice(0)) {
      const e = h.b.enemies[0];
      if (!e || ev[1] !== e.id || !e.blockedBy) continue;
      if (ev[0] === 'swing') { swings++; assert.equal(ev[2], e.blockedBy.id, 'the wind-up turns to its blocker'); }
      if (ev[0] === 'atk') { struck++; assert.equal(ev[2], e.blockedBy.id, 'and shoots it'); }
    }
  }
  assert.ok(blocker);
  assert.ok(swings >= 2 && struck >= 2, `${swings} swings, ${struck} shots while blocked`);
});
