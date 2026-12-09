// [CUSTOM] (owner's report 2026-11-15: 卡西米尔's 6-member pulse had no effect / sound) each enemy a blocking member's
// pulse hits gets the game's hit buff effect (common_071_bond_kazimierz_hit_01_new) and sound (kazimierz_ex_attack →
// a_bat_kswdrn) instead of the generic ring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { KAZIMIERZ_PULSE_FX, KAZIMIERZ_PULSE_SFX } from '../../server/sim/content/bonds/core.js';

test('the pulse: the game effect on every enemy hit, its sound, no generic ring', () => {
  const ids = ['chess_char_1_19_a', 'chess_char_2_12_a', 'chess_char_2_18_a', 'chess_char_3_12_a', 'chess_char_3_17_a', 'chess_char_4_19_a'];
  const h = makeBattle({ autoFinish: false, timeLimit: 99, seed: 3, units: ids.map((c, i) => ({ chessId: c, row: 9 + (i % 3), col: 2 + Math.floor(i / 3) })),
    bonds: { kazimierzShip: { count: 6, active: true, tier: 2, layers: 0 } },
    enemies: [{ key: 'enemy_1119_vofsd', time: 1, count: 6, interval: 2, pos: [10, 9], route: { motion: 'WALK', start: [10, 9], end: [10, 3], checkpoints: [] } }] });
  const ev = [];
  for (let i = 0; i < 30 * 40 && !ev.some((e) => e[0] === 'fx' && e[1] === 'aoe' && e[4]?.src === 'bond:kazimierzShip'); i++) { h.step(1); ev.push(...h.events.splice(0)); }
  const pulse = ev.find((e) => e[0] === 'fx' && e[1] === 'aoe' && e[4]?.src === 'bond:kazimierzShip');
  assert.ok(pulse, 'a pulse');
  assert.equal(pulse[4].nofx, true);
  const hits = ev.filter((e) => e[0] === 'fx' && e[1] === 'ofx' && e[4].name === KAZIMIERZ_PULSE_FX);
  assert.equal(hits.length, pulse[4].n, 'one effect per enemy hit');
  for (const f of hits) { assert.equal(f[4].sfx, KAZIMIERZ_PULSE_SFX); assert.equal(f[4].src, f[4].id); }
});
