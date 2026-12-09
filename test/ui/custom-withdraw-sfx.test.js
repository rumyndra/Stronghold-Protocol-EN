// [CUSTOM] (owner's report 2026-11-15: 琳琅诗怀雅 leaving at 0 DP made no sound) the game's BattleController.OnUnitFinished
// plays ON_CHARACTER_WITHDRAW (b_char_escape) for a plain WITHDRAW — the 行商 trait (swire2_tr: Withdraw,
// _switchToDeadState false) — and ON_UNIT_DEAD only for the death reasons (DEADLIKE_WITHDRAW: 耀骑士临光 S2's
// nearl2_s_2[withdraw] has _switchToDeadState true → the sim's `dying` → the knock-down sound).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AudioManager, deathSfxUrl, withdrawSfxUrl, WITHDRAW_REASONS } from '../../public/js/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const M = { audio: { sfx: { battle: { charDie: '/assets/audio/sfx/battle/b_char/b_char_dead.mp3' }, units: {} } } };
const op = { side: 'ally', kind: 'op', def: 'char_1033_swire2' };

test('a merchant out of DP / a plain retreat: the withdraw sound, never the knock-down one', () => {
  assert.ok(WITHDRAW_REASONS.has('merchant'));
  assert.equal(deathSfxUrl(M, op, { reason: 'merchant' }), null);
  assert.match(withdrawSfxUrl(M, op), /b_char_escape\.mp3$/);
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const a = new AudioManager({ win: null, getManifest: () => M });
  a.ctx = {}; a.official = {};
  const played = [];
  a._play = (u) => { played.push(u); return true; };
  a.units.set(5, { ...op });
  a.handleBattleEvents([['die', 5, 'merchant']]);
  assert.equal(played.length, 1);
  assert.match(played[0], /b_char_escape/);
  a.units.set(6, { ...op });
  a.handleBattleEvents([['die', 6, 'retreat', 1]]);
  assert.match(played[1], /b_char_dead/, 'a dead-state exit: the knock-down sound');
});

test('耀骑士临光 S2 retreat is a dead-state exit (dying)', () => {
  const src = readFileSync(path.join(ROOT, 'server/sim/content/kits/ops/chess_char_6_17-nearl2.js'), 'utf8');
  assert.match(src, /battle\.retreat\(unit, \{ reason: 'retreat', dying: true \}\)/);
});
