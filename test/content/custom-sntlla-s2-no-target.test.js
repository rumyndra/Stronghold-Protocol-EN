// [CUSTOM] (owner's request 2026-11-14) 寒檀 S2: her icicles keep falling on random tiles of her range with no enemy in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { COLS } from '../../server/sim/constants.js';

test('寒檀 S2: icicles fall on her range with no enemy in it', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: 'chess_char_5_21_a', row: 10, col: 3 }],
    enemies: [{ key: 'enemy_dummy', pos: [3, 8] }], captureNoisy: true, autoFinish: false, timeLimit: 60,
  });
  const u = h.unit('chess_char_5_21_a');
  h.step();
  u.skill.activate('manual', { free: true });   // (her auto trigger waits for a target; this is about what follows)
  assert.ok(u.skill.active);
  const e = h.enemy('enemy_dummy');
  assert.ok(!(u.rangeKeys || []).includes(Math.floor(e.y + 0.5) * COLS + Math.floor(e.x + 0.5)), 'the enemy is out of her range');
  h.run(5);
  const spikes = h.eventsOf('fx').filter((f) => f[1] === 'iceSpike' && f[4].id === u.id);
  assert.ok(spikes.length >= 5, `icicles fell (${spikes.length})`);
  assert.ok(spikes.every((f) => u.rangeKeys.includes(f[3] * COLS + f[2])), 'on tiles of her range');
});
