// [CUSTOM] (owner's reports 2026-11-15)
// 1. 灰毫's melee strike on the enemy she blocks is a melee swing ('swing' e[4] 1: her BlockedMeleeAttack clip and sound,
//    _unitsfx.json chars.char_431_ashlok `melee` — p_imp_heavyshield_n), her shots keep the gun's.
// 2. 史尔特尔 leaving at the end of 余烬 (with her death animation) rings the knock-down sound ('die' e[3] 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { deathSfxUrl } from '../../public/js/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SFX = JSON.parse(readFileSync(path.join(ROOT, 'public/assets/audio/_unitsfx.json'), 'utf8'));
const M = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));

test('灰毫 blocking: a melee swing; her table: gun for shots, shield for melee', () => {
  const h = makeBattle({ seed: 2, timeLimit: 99, autoFinish: false,
    defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, atk: 0, speed: 0 }) } },
    units: [{ chessId: 'chess_char_2_18_a', row: 9, col: 5, dir: 'RIGHT' }],
    enemies: [{ key: 'enemy_dummy', pos: [9, 5] }] });
  const a = h.unit('chess_char_2_18_a');
  let sw = null;
  for (let i = 0; i < 30 * 8 && !sw; i++) { h.step(); sw = h.events.splice(0).find((e) => e[0] === 'swing' && e[1] === a.id) || null; }
  assert.ok(sw, 'she swings');
  assert.ok(a.blocking.length > 0, 'she blocks it');
  assert.equal(sw[4], 1, 'blocking: melee');
  const t = SFX.chars.char_431_ashlok['0'];
  assert.match(t.melee.on[0][0], /p_imp_heavyshield_n/);
  assert.match(t.on[0][0], /p_atk_heavygun_n/);
  assert.match(SFX.chars.char_431_ashlok['2'].on[0][0], /p_atk_heavygun_h/);
});

test('史尔特尔 余烬 retreat: die e[3] 1 → the knock-down sound', () => {
  const h = makeBattle({ seed: 1, timeLimit: 99, autoFinish: false, units: [{ chessId: 'chess_char_5_07_a', row: 9, col: 5 }] });
  h.run(1);
  const s = h.unit('chess_char_5_07_a');
  h.b.dealDamage(null, s, { amount: 1e9, type: 'true', canDodge: false });
  h.run(15);
  const die = h.events.splice(0).find((e) => e[0] === 'die' && e[1] === s.id);
  assert.ok(die && die[2] === 'retreat' && die[3] === 1);
  const info = { side: 'ally', kind: 'op', def: 'char_350_surtr' };
  assert.ok(deathSfxUrl(M, info, { reason: 'killed' }), 'a knock-out sounds');
  assert.equal(deathSfxUrl(M, info, { reason: 'retreat' }), null, 'a plain retreat does not');
});
