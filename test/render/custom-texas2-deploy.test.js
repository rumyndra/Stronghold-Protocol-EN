// [CUSTOM] (owner's report 2026-11-10: "texas the omertosa is completely silent no sounds" / "when she deploys she leaves
// a weird streak visible and non moving") 缄默德克萨斯 (char_1028_texas2):
//   * a skill on from the deployment deploys with its mode's official Born clip (bindings modes.S3.swap.Born = Start_3),
//     so the model throws the sword her start effect sends up (render/ofx battle.js deployClip, spine.js deploy(clip));
//   * her kit's burst fx draw nothing generic (`nofx`) and name the game's own sounds (`sfx`): the S3 start bank and
//     each rain sword's projectile hit; her S3-mode normal attack no longer rings the rain sword's landing (OFFICIAL_DROP).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';
import { SpineActor } from '../../public/js/render/spine.js';
import { AudioManager } from '../../public/js/audio.js';
import { makeBattle } from '../helpers/battleHarness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'data', 'assets.json'), 'utf8'));

// the shape of public/assets/ofx/_bindings.json chars.char_1028_texas2 / skills (gitignored game data: the needed rows)
const BIND = {
  chars: { char_1028_texas2: { modeOrder: ['Default', 'S1', 'S2', 'S3'], modes: {
    Default: { abilities: [{ name: 'Attack' }] }, S1: { abilities: [{ name: 'Attack' }] },
    S2: { abilities: [{ name: 'Attack' }], swap: { Born: 'Start_2', Idle: 'Skill_2_Idle' } },
    S3: { abilities: [{ name: 'Attack' }], swap: { Born: 'Start_3', Idle: 'Skill_3_Idle' } },
  } } },
  skills: {
    skchr_texas2_1: { modes: [1] }, skchr_texas2_2: { modes: [2] },
    skchr_texas2_3: { modes: [3], anims: ['Idle', 'Start_3', 'Start_3_2'] },
  },
};
const fakeOfx = () => Object.assign(Object.create(OfxBattle.prototype), { bind: BIND });
const view = (skillIndex, extra = {}) => ({ id: 1, info: { spine: 'char_1028_texas2', kind: 'op', side: 'ally', skillIndex, skillPrefab: `skchr_texas2_${skillIndex + 1}` }, ...extra });

test('a skill on from the deployment deploys with its mode\'s Born clip; otherwise the model\'s Start', () => {
  const o = fakeOfx();
  assert.equal(o.deployClip(view(2), true), 'Start_3');
  assert.equal(o.deployClip(view(1), true), 'Start_2');
  assert.equal(o.deployClip(view(0), true), null, 'S1 has no Born swap');
  assert.equal(o.deployClip(view(2), false), null, 'a skill not on at the deployment');
  assert.equal(o.deployClip({ id: 2, info: { spine: 'char_002_amiya', kind: 'op', side: 'ally', skillIndex: 0 } }, true), null);
});

test('SpineActor.deploy plays the given clip when the model has it, else its Start', () => {
  const played = [];
  const fake = {
    dead: false, roles: { deploy: 'Start', idle: 'Idle' }, clock: 0,
    has: (n) => ['Start', 'Start_3', 'Idle'].includes(n), dur: () => 1,
    _play: (n) => played.push(n),
  };
  SpineActor.prototype.deploy.call(fake, 'Start_3');
  SpineActor.prototype.deploy.call(fake, 'Start_9');
  SpineActor.prototype.deploy.call(fake);
  assert.deepEqual(played, ['Start_3', 'Start', 'Start']);
});

test('her S3 battle names the official sounds; the S3-mode attack rings no rain-sword landing', () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const h = makeBattle({ autoFinish: false, units: [{ chessId: 'chess_char_4_16_a', row: 10, col: 5 }],
    enemies: [{ key: 'enemy_1007_slime', time: 1, count: 2, interval: 1.5, pos: [10, 9], route: { motion: 'WALK', start: [10, 9], end: [10, 2], checkpoints: [] } }] });
  h.run(10);
  const fx = h.events.filter((e) => e[0] === 'fx');
  const storm = fx.find((e) => e[1] === 'swordStorm');
  assert.ok(storm && storm[4].nofx === true, 'no generic blast for the deploy burst');
  assert.equal(storm[4].sfx, 'battle.ON_ABILITY_START.skchr_texas2_3.2');
  const rain = fx.find((e) => e[1] === 'ofx' && e[4]?.name === 'texas2_skill_03_hit_02');
  assert.ok(rain, 'a rain sword fell');
  assert.equal(rain[4].sfx, 'battle.ON_PROJECTILE_HIT.projectile_chr_texas2_s3_sword_rain');

  // the official tables' rows for her (public/assets/audio/_unitsfx.json, gitignored)
  const P = '/assets/audio/sfx/player/';
  const official = { char_1028_texas2: {
    0: { hit: [[P + 'p_atk/p_atk_reticentsword_n.mp3', 1, 2, 0, 1, 1, 0.59]] },
    3: { hit: [[P + 'p_atk/p_atk_reticentsword_n.mp3', 1, 2, 0, 1, 1, 0.59]], proj: [[P + 'p_imp/p_imp_reticentsword_s.mp3', 1, 1, 0, 0.8, 1.2, 0.965]] },
  } };
  const named = {
    'battle.ON_ABILITY_START.skchr_texas2_3.2': [[P + 'p_skill/p_skill_reticentsword_s.mp3', 1, 1, 0.4, 1, 1, 1.358]],
    'battle.ON_PROJECTILE_HIT.projectile_chr_texas2_s3_sword_rain': [[P + 'p_imp/p_imp_reticentsword_s.mp3', 1, 1, 0, 0.8, 1.2, 0.965]],
  };
  const a = new AudioManager({ win: null, getManifest: () => manifest });
  a.ctx = {}; a.official = official; a.namedBanks = named;
  const heard = [];
  a._play = (url) => { heard.push(url.split('/').pop()); };
  a.handleBattleEvents(h.events);
  assert.ok(heard.includes('p_skill_reticentsword_s.mp3'), 'the S3 start sound');
  assert.ok(heard.includes('p_atk_reticentsword_n.mp3'), 'her attack');
  const rains = fx.filter((e) => e[1] === 'ofx' && e[4]?.name === 'texas2_skill_03_hit_02').length;
  assert.equal(heard.filter((n) => n === 'p_imp_reticentsword_s.mp3').length, rains, 'one landing per rain sword, none per attack');
});
