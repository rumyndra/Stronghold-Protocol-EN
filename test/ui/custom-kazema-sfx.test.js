// [CUSTOM 2026-12-06] (owner: "I think kazemaru is missing something check vfx sfx") 风丸's official sounds: the S2 替身's
// appearance (its own talent bank), her attacks as her 替身 (her Stand mode's bank), and one switch-back sound, not two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../../public/js/audio.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const N = '/x/p_imp_brightensword_n.mp3', H = '/x/p_imp_brightensword_h.mp3';
function audio() {
  const a = new AudioManager({ win: null, getManifest: () => ({ audio: { sfx: { ui: {}, battle: {}, units: {} } } }) });
  a.ctx = {};
  a.official = { char_4016_kazema: { 0: { on: [[N, 1, 1, 0, 1, 1]] } } };
  a.namedBanks = {
    'battle.ON_ABILITY_ON.char_4016_kazema.attack.1': [[H, 1, 1, 0, 1, 1]],
    'battle.ON_ABILITY_START.token_10022_kazema_shadow.T.1': [['/x/p_skill_brightenswordborn_token.mp3', 1, 1, 0, 1, 1]],
  };
  const played = [];
  a._play = (url) => { played.push(url); };
  a._playUnitUrl = () => {};
  a._bankOf = () => null;
  a.units.set(1, { def: 'char_4016_kazema', snd: 'char_4016_kazema', side: 'ally', kind: 'op' });
  a.units.set(9, { def: 'enemy_x', snd: 'enemy_x', side: 'enemy', kind: 'enemy' });
  return { a, played };
}

test('as her 替身 she rings the Stand mode\'s bank (…attack.1, brightensword_h); back as herself, her own', () => {
  const { a, played } = audio();
  const atk = () => { a.swingAt.clear(); a.handleBattleEvents([['atk', 1, 9, 'none']]); };
  atk();
  a.handleBattleEvents([['fx', 'substitute', 4, 9, { id: 1, form: 'doll', dur: 21 }]]);
  atk();
  a.handleBattleEvents([['fx', 'swap', 4, 9, { id: 1, form: null }]]);
  atk();
  assert.deepEqual(played, [N, H, N]);
});

test('the S2 替身 rings its own appearance bank; the switch back rings once', () => {
  const h = makeBattle({ seed: 7, autoFinish: false, timeLimit: 400, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 3e5, atk: 900, speed: 0 }) } },
    units: [{ chessId: 'chess_char_2_11_b', row: 9, col: 4, carryState: { sp: 999 } }], enemies: [{ key: 'e', pos: [9, 5] }] });
  const evs = [];
  for (let i = 0; i < 30 * 30; i++) { h.step(); evs.push(...h.events.splice(0)); }
  const summon = evs.find((e) => e[0] === 'fx' && e[1] === 'summon');
  assert.equal(summon?.[4].token, 'token_10022_kazema_shadow');
  const { a, played } = audio();
  a.handleBattleEvents([summon]);
  assert.deepEqual(played, ['/x/p_skill_brightenswordborn_token.mp3']);
  a.handleBattleEvents([['fx', 'summon', 1, 1, { id: 77, token: 'token_other' }]]);
  assert.equal(played.length, 1, 'no other summon');

  // her own switch to the 替身 and back (S1 loadout: no skill to keep her standing)
  const k = makeBattle({ seed: 7, autoFinish: false, timeLimit: 400, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 3e5, atk: 900, speed: 0 }) } },
    units: [{ chessId: 'chess_char_2_11_b', row: 9, col: 4, carryState: { sp: 0 }, skillIndex: 0 }], enemies: [{ key: 'e', pos: [9, 5] }, { key: 'e', pos: [8, 5] }] });
  const all = [];
  for (let i = 0; i < 90 * 30; i++) { k.step(); all.push(...k.events.splice(0)); }
  const back = all.filter((e) => e[0] === 'fx' && [].concat(e[4]?.sfx ?? []).includes('battle.ON_BUFF_START.kazema_switch2normal'));
  assert.equal(back.length, 1, 'b_char_set once');
  assert.ok(all.some((e) => e[0] === 'fx' && e[1] === 'substitute' && e[4]?.form === 'doll'));
});
