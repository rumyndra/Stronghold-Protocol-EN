// [CUSTOM] (owner's report 2026-11-13: "lappland's melee attacks are playing the sfx of her ranged attack") a 领主's melee
// swing (sim 'swing' e[4] 1, 'atk' kind 'none') rings her melee ability's banks (`melee` in _unitsfx.json, from
// battle.ON_ABILITY_*.char_140_whitew.combat — p_atk_sword_n / p_imp_sword_n), not her ranged shot's swordwave; her ranged
// attacks keep theirs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { AudioManager } from '../../public/js/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'data', 'assets.json'), 'utf8'));
const B = (f) => [[`/assets/audio/sfx/player/${f}.mp3`, 1, 1, 0, 1, 1, 1]];
const OFFICIAL = { char_140_whitew: { 0: { on: B('p_atk/p_atk_swordwave_n'), proj: B('p_imp/p_imp_swordwave_n'),
  melee: { on: B('p_atk/p_atk_sword_n'), hit: B('p_imp/p_imp_sword_n') } } } };

function heard(enemyPos) {
  const DEFS = { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0 }) } };
  const h = makeBattle({ defs: DEFS, autoFinish: false, timeLimit: 400, seed: 3,
    units: [{ chessId: 'chess_char_2_16_a', row: 10, col: 3 }], enemies: [{ key: 'enemy_dummy', pos: enemyPos }] });
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const a = new AudioManager({ win: null, getManifest: () => manifest });
  a.ctx = {}; a.official = OFFICIAL; a.namedBanks = {};
  const out = [];
  a._play = (url) => out.push(url.split('/').pop());
  for (const u of h.b.units) a._track({ id: u.id, spine: u.side === 'enemy' ? u.defId : 'char_140_whitew', defId: u.defId, side: u.side === 'enemy' ? 'enemy' : 'ally' });
  for (let i = 0; i < 30 * 6; i++) {
    h.step(1);
    const ev = h.events.splice(0);
    a.handleBattleEvents(ev);
  }
  return out;
}

test('her melee strikes ring the melee ability, her ranged ones the swordwave', () => {
  const melee = heard([10, 3]);
  assert.ok(melee.includes('p_atk_sword_n.mp3') && melee.includes('p_imp_sword_n.mp3'), melee.join(' '));
  assert.ok(!melee.some((f) => /swordwave/.test(f)), 'no ranged sound on a melee hit');
  const ranged = heard([10, 5]);
  assert.ok(ranged.includes('p_atk_swordwave_n.mp3'), ranged.join(' '));
  assert.ok(!ranged.some((f) => /_sword_n/.test(f)));
});
