// [CUSTOM] (owner's report 2026-11-11: "i'm not seeing the fear effect or the sound for siracusa") 叙拉古's 6-member proc
// plays the bond buff's own effect (common_071_bond_siracusa_hit_01 on the target) and sound (siracusa_ex_attack →
// a_bat_xscthrtcl) instead of the generic flash, and fears the target (status 'fear': common_buff_fear).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle } from '../helpers/battleHarness.js';
import { SIRACUSA_PROC_FX, SIRACUSA_PROC_SFX } from '../../server/sim/content/bonds/core.js';
import { AudioManager } from '../../public/js/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'data', 'assets.json'), 'utf8'));

test('the proc: its own effect and sound, no generic flash; the target is feared', () => {
  const ids = ['chess_char_1_07_a', 'chess_char_1_08_a', 'chess_char_2_16_a', 'chess_char_3_15_a', 'chess_char_3_18_a', 'chess_char_4_10_a'];
  const h = makeBattle({ autoFinish: false, timeLimit: 99, seed: 3, units: ids.map((c, i) => ({ chessId: c, row: 9 + (i % 3), col: 2 + Math.floor(i / 3) })),
    bonds: { siracusaShip: { count: 6, active: true, tier: 2, layers: 0 } },
    enemies: [{ key: 'enemy_1119_vofsd', time: 1, count: 6, interval: 2, pos: [10, 9], route: { motion: 'WALK', start: [10, 9], end: [10, 3], checkpoints: [] } }] });
  const ev = [];
  for (let i = 0; i < 30 * 40 && !ev.some((e) => e[0] === 'status' && e[2] === 'fear'); i++) { h.step(1); ev.push(...h.events.splice(0)); }
  const proc = ev.find((e) => e[0] === 'fx' && e[1] === 'bondProc' && e[4].src === 'bond:siracusaShip');
  assert.ok(proc, 'a proc');
  assert.equal(proc[4].nofx, true);
  assert.equal(proc[4].sfx, SIRACUSA_PROC_SFX);
  const fx = ev.find((e) => e[0] === 'fx' && e[1] === 'ofx' && e[4].name === SIRACUSA_PROC_FX);
  assert.ok(fx && fx[4].id === proc[4].id && fx[4].src === proc[4].id, 'its effect on the target');
  assert.ok(ev.some((e) => e[0] === 'status' && e[2] === 'fear' && e[3] === 1), 'feared');

  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const a = new AudioManager({ win: null, getManifest: () => manifest });
  a.ctx = {}; a.official = {};
  a.namedBanks = { [SIRACUSA_PROC_SFX]: [['/assets/audio/sfx/ambience/a_bat/a_bat_xscthrtcl.mp3', 1, 1, 0, 0.8, 1.2, 1.762]] };
  const heard = [];
  a._play = (url) => heard.push(url.split('/').pop());
  a.handleBattleEvents([proc]);
  assert.deepEqual(heard, ['a_bat_xscthrtcl.mp3']);
});
