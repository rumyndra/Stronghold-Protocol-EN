// [CUSTOM 2026-12-21] (owner: "audit kjera's kit … can you check the sounds") 耶拉's sounds against the game's banks
// (public/assets/audio/_unitsfx.json): S1 攻击力强化·γ型's activation (ON_SKILL_START.skcom_atk_up[3] → b_char_atkboost)
// rings once — it rang twice at the same moment once the manifest's file came content-hashed (/assets/~<hash>/…): the
// handler's "the very activation sound just played" check compared the hashed url with the table's plain one
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioManager } from '../../public/js/audio.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { TICK } from '../../server/sim/constants.js';

const manifest = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
// (the game's table as the install's extraction writes it, for her S1: its activation bank — the file is the player's own)
const table = { chars: { char_4013_kjera: { 1: { act: [['/assets/audio/sfx/battle/b_char/b_char_atkboost.mp3', 1, 1, 0, 1, 1, 1.923]] } } }, named: {} };
const file = (u) => String(u).split('/').pop();

function run(chessId, skillIndex, secs, hashed) {
  const m = structuredClone(manifest);
  const u = m.audio.sfx.units.char_4013_kjera;
  if (hashed) u.skill = u.skill.replace(/^\/assets\//, '/assets/~0123456789abcdef/');
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    units: [{ uid: 1, chessId, row: 9, col: 4, dir: 'RIGHT', skillIndex }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e8, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 6] }],
  });
  const a = new AudioManager({ win: null, getManifest: () => m, random: () => 0.5 });
  a.ctx = {};
  a.official = table.chars;
  a.namedBanks = table.named;
  a._bankOf = () => null;
  a.voice = () => false;
  let gt = 0;
  const played = [];
  a._play = (url) => { played.push([gt, file(url)]); };
  const perf = globalThis.performance;
  const now0 = perf.now.bind(perf);
  let clock = 0;
  perf.now = () => clock;
  try {
    let fired = false;
    for (let i = 0; i < Math.round(secs / TICK); i++) {
      const sk = h.unit(1).skill;
      if (!fired && h.b.time > 2 && sk) { sk.manual = false; sk.sp = sk.spCost; fired = true; }
      const n0 = h.events.length;
      h.step(1);
      gt = h.b.time;
      clock = gt * 1000;
      a.handleBattleEvents(h.events.slice(n0));
    }
  } finally { perf.now = now0; }
  return played;
}

test('耶拉 S1: one activation sound, with the manifest\'s file hashed or not', () => {
  for (const hashed of [false, true]) {
    const played = run('chess_char_3_20_a', 0, 4, hashed);
    const n = played.filter(([, f]) => f === 'b_char_atkboost.mp3').length;
    assert.equal(n, 1, `hashed ${hashed}: ${JSON.stringify(played.filter(([, f]) => /atkboost/.test(f)))}`);
  }
});
