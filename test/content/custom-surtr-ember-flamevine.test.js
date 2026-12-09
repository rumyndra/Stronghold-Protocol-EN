// [CUSTOM] (owner's reports 2026-11-15)
// 1. 史尔特尔's 余烬 state (official surtr_t_2[withdraw]) ends with a 'tfx' at 0 when she leaves the field — 不屈 can
//    redeploy her at once, so the view never lies down to clear it (battle/deploy.js _remove).
// 2. 灼藤 lights a 卷心籽 its aura touches: the 'onfire' form with its skill sound; the lit seedling's blast and the vine's
//    first-attack blast play the game's effects and sounds (content/enemies/element.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { FTZLC_ONFIRE_SFX, FTZLC_BOOM_FX, FTZLC_BOOM_SFX } from '../../server/sim/content/enemies/element.js';

test('余烬: its official effect ends when she leaves the field', () => {
  const h = makeBattle({ seed: 1, timeLimit: 99, autoFinish: false, units: [{ chessId: 'chess_char_5_07_a', row: 9, col: 5 }] });
  h.run(1);
  h.events.splice(0);
  const s = h.unit('chess_char_5_07_a');
  h.b.dealDamage(null, s, { amount: 1e9, type: 'true', canDodge: false });
  h.step();
  const ev = h.events.splice(0);
  assert.ok(ev.some((e) => e[0] === 'tfx' && e[1] === s.id && e[2] === 'surtr_t_2[withdraw]' && e[3] > 0), 'the state starts');
  h.run(9);
  const after = h.events.splice(0);
  assert.ok(after.some((e) => e[0] === 'tfx' && e[1] === s.id && e[2] === 'surtr_t_2[withdraw]' && e[3] === 0), 'and ends with her retreat');
});

test('灼藤 lights a 卷心籽 on contact: form onfire + its sound; the lit seedling blasts with the game effect', () => {
  const route = { motion: 'WALK', start: [10, 9], end: [10, 1], checkpoints: [] };
  const h = makeBattle({ seed: 1, timeLimit: 99, autoFinish: false, units: [],
    enemies: [{ key: 'enemy_10067_ftsjc', time: 0, pos: [10, 9], route }, { key: 'enemy_10065_ftzlc', time: 0, pos: [10, 9], route }] });
  const ev = [];
  for (let i = 0; i < 30 * 5 && !ev.some((e) => e[0] === 'fx' && e[1] === 'ignite'); i++) { h.step(); ev.push(...h.events.splice(0)); }
  const ig = ev.find((e) => e[0] === 'fx' && e[1] === 'ignite');
  assert.ok(ig, 'lit');
  assert.equal(ig[4].form, 'onfire');
  assert.equal(ig[4].sfx, FTZLC_ONFIRE_SFX);
  const seed = h.b.enemies.find((e) => e.defId === 'enemy_10065_ftzlc');
  h.b.dealDamage(null, seed, { amount: 1e9, type: 'true' });
  h.step();
  const boom = h.events.splice(0).find((e) => e[0] === 'fx' && e[1] === 'ofx' && e[4].name === FTZLC_BOOM_FX);
  assert.ok(boom && boom[4].sfx === FTZLC_BOOM_SFX && boom[4].at === 'spot', 'its blast');
});
