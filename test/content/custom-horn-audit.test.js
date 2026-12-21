// [CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything. animations sounds battle logic etc. ensure correct
// ness.") 号角 against the game: 血战 puts on all three of horn_t_1[reborn_effect]'s effects — the third,
// horn_t_1[effect_03] (INFINITY), stays; each S2 / S3 attack rings its mode's signal (horn_s_N[normal|overload]
// [melee|ranged].attack, ON_ABILITY_SPELL_ON) and the 过载 its horn_s_N[overload_start] bank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const run = (skillIndex, pos) => makeBattle({ autoFinish: false, timeLimit: 120, flags: { skillGrid: true },
  units: [{ uid: 1, chessId: 'chess_char_5_08_b', row: 9, col: 4, dir: 'RIGHT', skillIndex }],
  defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e9, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
  enemies: [{ key: 'dummy', pos }] });
const sfx = (h) => h.events.filter((e) => e[0] === 'fx' && e[4]?.sfx).map((e) => e[4].sfx);

test('号角 血战: its third effect horn_t_1[effect_03] stays on her', () => {
  const h = run(2, [9, 7]);
  const u = h.unit(1);
  h.step(30);
  h.b.dealDamage(null, u, { amount: 1e7, type: 'true', isAttack: false });
  h.step(3);
  assert.ok(u.alive);
  assert.ok(h.events.some((e) => e[0] === 'tfx' && e[2] === 'horn_t_1[effect_03]'));
  h.step(300);
  assert.ok(u.buffs.some((b) => b.official === 'horn_t_1[effect_03]'), 'still on 10 s later');
});

test('号角 S3: each attack rings normal, then overload signals; the 过载 rings its start', () => {
  const h = run(2, [9, 7]);
  h.step(60 * 30);
  const s = sfx(h);
  const first = s.findIndex((x) => /overload\]\[ranged\]/.test(x)), start = s.indexOf('battle.ON_BUFF_START.horn_s_3[overload_start]');
  assert.ok(s.includes('battle.ON_BUFF_START.horn_s_3[normal][ranged].attack'));
  assert.ok(start >= 0 && first > start, 'overload signals after its start');
});

test('号角 S2 blocking: melee signals, normal then overload', () => {
  const h = run(1, [9, 4.6]);
  h.step(60 * 30);
  const s = sfx(h);
  assert.ok(s.includes('battle.ON_BUFF_START.horn_s_2[normal][melee].attack'));
  assert.ok(s.includes('battle.ON_BUFF_START.horn_s_2[overload_start]'));
  assert.ok(s.includes('battle.ON_BUFF_START.horn_s_2[overload][melee].attack'));
});
