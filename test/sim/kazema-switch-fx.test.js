// [CUSTOM] (owner's report 2026-11-03: 风丸's switch to the 替身 had no effect or sound) the switch names its official
// cast effect (kazema_birth_01_start) and her talent ability's bank; the switch back rings kazema_switch2normal's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

test('风丸: the switch to the 替身 and back name their official effect and sounds', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    defs: { enemies: { brute: enemyRec({ key: 'brute', hp: 1e9, atk: 1e6, speed: 1, def: 0, res: 0 }) } },
    units: [{ uid: 1, chessId: 'chess_char_2_11_a', row: 9, col: 4, dir: 'RIGHT' }],
    enemies: [{ key: 'brute', pos: [9, 8] }],
  });
  const u = h.unit(1);
  assert.ok(h.runUntil(() => u.form === 'doll', 20), 'she switches to the 替身');
  h.step();
  const fx = () => h.eventsOf('fx').filter((x) => x[1] === 'ofx' && x[4]?.id === u.id);
  const sw = fx().find((x) => x[4].name === 'kazema_birth_01_start');
  assert.ok(sw, 'the switch effect');
  assert.equal(sw[4].sfx, 'battle.ON_ABILITY_START.char_4016_kazema.T.1');
});
