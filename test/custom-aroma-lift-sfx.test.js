// [CUSTOM] (owner's report 2026-11-07) 阿罗玛's talent lifting an enemy rings the game's sound: aroma_t_1's PlayAudio (signal
// `levitate`) → bank battle.ON_CUSTOM_TRIGGER.levitate (p_atk_bublwlflat), named on the lift's fx (`sfx`) — once per lift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from './helpers/battleHarness.js';
import { AROMA_LIFT_SFX } from '../server/sim/content/kits/ops/chess_char_4_10-aroma.js';

test('the lift names its sound bank, one per levitation', () => {
  assert.equal(AROMA_LIFT_SFX, 'battle.ON_CUSTOM_TRIGGER.levitate');
  const h = makeBattle({
    defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e8, atk: 0, speed: 0 }) } },
    units: [{ chessId: 'chess_char_4_10_a', row: 10, col: 1 }], timeLimit: 60, hooks: ['statusApplied'], captureNoisy: true, autoFinish: false,
  });
  h.step();
  const e = h.spawn('enemy_dummy', { pos: [10, 6] });
  assert.ok(h.runUntil(() => h.hooksOf('statusApplied').some((c) => c.target === e && c.status === 'levitate'), 15), 'lifted');
  const lifts = h.eventsOf('fx').filter((ev) => ev[1] === 'ofx' && ev[4]?.name === 'common_levitate_01');
  assert.equal(lifts.length, 1);
  assert.equal(lifts[0][4].sfx, AROMA_LIFT_SFX);
});

test('the sound tool exports that bank by name', () => {
  const src = readFileSync(new URL('../tools/assets/unitsfx.py', import.meta.url), 'utf8');
  assert.match(src, /'battle\.ON_CUSTOM_TRIGGER\.levitate',/);
});
