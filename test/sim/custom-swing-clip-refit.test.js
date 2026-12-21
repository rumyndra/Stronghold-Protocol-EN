// [CUSTOM 2026-12-21] (owner: "the enemy strong prisoner's fourth attack unleashes, but it appears to swing down much
// faster than normal? investigate") an attack interval that moves during a swing re-fits the swing by its clip's own
// speed (ai.js attackClipRefit): 强壮囚犯 freed as its 4th swing starts (6.6 → 3.3 s, a 1 s clip at its own speed) still
// strikes 0.5 s into the swing, as every other swing — it struck after 0.26 s, the client's clip doubled in speed
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

test('强壮囚犯: the swing freed mid-way keeps its wind-up (no rate factor for the clip)', () => {
  const h = makeBattle({ autoFinish: false, timeLimit: 120,
    units: [{ uid: 1, chessId: 'chess_char_1_02_a', row: 9, col: 4, dir: 'RIGHT', skillIndex: 0 }],
    enemies: [{ key: 'enemy_1119_vofsd', pos: [9, 6] }] });
  h.step(1);
  const x = h.enemies()[0];
  const swings = [], strikes = [], rates = [];
  for (let i = 0; i < 32 * 30; i++) {
    const n0 = h.events.length;
    h.step(1);
    h.eventsOf('swing');
    for (const ev of h.events.slice(n0)) {
      if (ev[1] !== x.id) continue;
      if (ev[0] === 'swing') swings.push(h.b.time);
      if (ev[0] === 'atk') strikes.push(h.b.time);
      if (ev[0] === 'rate') rates.push(ev);
    }
  }
  assert.ok(swings.length >= 5 && x.mem.ab.list.some((a) => a.free), 'freed on its 4th attack');
  for (let i = 0; i < 5; i++) assert.ok(Math.abs(strikes[i] - swings[i] - 0.5) < 0.05, `swing ${i + 1}: ${(strikes[i] - swings[i]).toFixed(2)} s`);
  assert.ok(rates.length && rates.every((r) => r[3] == null), 'the clip is not re-timed');
});
