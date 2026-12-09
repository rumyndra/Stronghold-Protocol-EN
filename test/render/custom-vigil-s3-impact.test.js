// [CUSTOM] (owner's report 2026-11-11: "for vigil s3 … the deep boom keeps playing every shot, which is wrong") 伺夜 S3's
// three hits per attack (三连击) are three projectiles of which only projectile_chr_vigil_s3_1 has a hit bank
// (ON_PROJECTILE_HIT → p_imp_vwgun_h): its impact rings once per attack (audio.js OFFICIAL_PROJ_ONCE), not three times
// stacked; her normal attack keeps one impact per shot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AudioManager } from '../../public/js/audio.js';
import { makeBattle } from '../helpers/battleHarness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'data', 'assets.json'), 'utf8'));
const P = '/assets/audio/sfx/player/';
// her rows of the official tables (public/assets/audio/_unitsfx.json, gitignored)
const official = { char_427_vigil: {
  0: { proj: [[P + 'p_imp/p_imp_vwgun_n.mp3', 1, 1, 0, 0.8, 1.2, 0.965]], start: [[P + 'p_atk/p_atk_vwgun_n.mp3', 1, 1, 0, 0.8, 1.2, 1]] },
  3: { proj: [[P + 'p_imp/p_imp_vwgun_h.mp3', 1, 1, 0, 0.8, 1.2, 0.965]], start: [[P + 'p_atk/p_atk_vwgun_h_1.mp3', 1, 1, 0, 0.8, 1.2, 1]] },
} };

function heard(sp) {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const h = makeBattle({ autoFinish: false, timeLimit: 99, units: [{ chessId: 'chess_char_3_19_a', row: 10, col: 3, carryState: { sp } }],
    enemies: [{ key: 'enemy_1119_vofsd', time: 1, count: 1, pos: [10, 9], route: { motion: 'WALK', start: [10, 9], end: [10, 3], checkpoints: [] } }] });
  const a = new AudioManager({ win: null, getManifest: () => manifest });
  a.ctx = {}; a.official = official; a.namedBanks = {};
  const out = [];
  a._play = (url) => out.push(url.split('/').pop());
  for (let i = 0; i < 30 * 11; i++) { h.step(1); a.handleBattleEvents(h.events.splice(0)); }
  return out;
}

test('S3: one impact per three-hit attack', () => {
  const s = heard(999);
  const shots = s.filter((n) => n === 'p_atk_vwgun_h_1.mp3').length;
  assert.ok(shots >= 3, 'S3 attacks');
  const imps = s.filter((n) => n === 'p_imp_vwgun_h.mp3').length;
  assert.ok(imps >= shots - 1 && imps <= shots, `${imps} impacts for ${shots} attacks`);
});

test('her normal attack: one impact per shot', () => {
  const s = heard(0);
  const shots = s.filter((n) => n === 'p_atk_vwgun_n.mp3').length;
  assert.ok(shots >= 3);
  const imps = s.filter((n) => n === 'p_imp_vwgun_n.mp3').length;
  assert.ok(imps >= shots - 1 && imps <= shots);
});
