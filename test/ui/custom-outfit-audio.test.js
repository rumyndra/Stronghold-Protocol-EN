// [CUSTOM 2026-11-28] (owner: "Continue with voice and sound effects that accompany the outfits") the sounds and the
// voice set an outfit brings (the local manifest's chars[charId].skins[skinId].sfx / .voice, chars[charId].voiceFx —
// tools/local-extract/skin_audio.py), as public/js/audio.js plays them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioManager, soundChar, outfitOf, layered, oneOf, outfitVoiceDub, unitVoiceLine, deathSfxUrl, deploySfxUrl, withdrawSfxUrl } from '../../public/js/audio.js';
import { mediaUrl } from '../../public/js/media.js';

const OP = 'char_1032_excu2';
const SKIN = 'char_1032_excu2@sanrio#2';
const VOICED = 'char_1032_excu2@sale#12';
const SONG = 'char_1012_skadi2';
const SONG_SKIN = 'char_1012_skadi2@iteration#2';
const L = '/assets/local/audio';
const bank = (url, gain = 1) => [[url, 1, 1, 0, 0.8, 1.2, gain]];

function manifest() {
  return {
    audio: {
      voice: { [OP]: { select: '/v/cn/select.mp3', place: '/v/cn/place.mp3' }, [SONG]: { select: '/v/cn/s.mp3' } },
      voiceJp: { [OP]: { select: '/v/jp/select.mp3', place: '/v/jp/place.mp3' }, [SONG]: { select: '/v/jp/s.mp3' } },
      voiceEn: { [OP]: { select: '/v/en/select.mp3' } },
      sfx: {
        ui: {},
        battle: { deploy: '/g/set.mp3', charDie: '/g/b_char_dead.mp3', charWithdraw: '/g/escape.mp3' },
        units: {
          [OP]: { attack: '/assets/audio/sfx/player/p_atk/n.mp3', pools: { attack: 'pool.n' }, attacks: { 0: '/assets/audio/sfx/player/p_atk/n_d.mp3' }, skill: '/assets/audio/sfx/b/boost.mp3' },
          [SONG]: { born: '/assets/audio/sfx/b/plain_born.mp3', skills: { 0: '/assets/audio/sfx/p/plain_s1.mp3' } },
        },
        pools: { 'pool.n': { maxSoundAllowed: 2, popOldest: true, sounds: { 'player/p_atk/n.mp3': { minPitch: 0.8, maxPitch: 1.2, delay: 0 } }, mixer: 1 } },
      },
    },
    chars: {
      [OP]: {
        skins: {
          [SKIN]: {
            sfx: {
              units: { attack: `${L}/sfx/player/p_atk/n_sanrio_2.mp3`, attacks: null },
              official: { 0: { on: bank(`${L}/sfx/player/p_atk/n_sanrio_2.mp3`) }, 2: { start: bank(`${L}/sfx/player/p_atk/fr_sanrio_2.mp3`, 1.23), proj: null } },
              named: { 'battle.ON_BUFF_START.excu2_multi': bank(`${L}/sfx/player/p_atk/double_sanrio_2.mp3`), 'battle.ON_PROJECTILE_HIT.gone': null },
              pools: { 'pool.n': { maxSoundAllowed: 2, popOldest: true, sounds: { 'player/p_atk/n_sanrio_2.mp3': { minPitch: 0.8, maxPitch: 1.2, delay: 0.1 } }, mixer: 1 } },
              banks: { [`${L}/sfx/player/p_atk/n_sanrio_2.mp3`]: [2, 1, 0.8, 1.2, 0] },
              generic: { die: null, withdraw: null },
            },
          },
          [VOICED]: { voice: { id: 'char_1032_excu2_sale#12', jp: { select: [`${L}/voice/jp/x/cn_021.mp3`, `${L}/voice/jp/x/cn_022.mp3`], place: `${L}/voice/jp/x/cn_023.mp3` }, en: { select: `${L}/voice/en/x/cn_021.mp3` } } },
        },
      },
      [SONG]: {
        voiceFx: { jp: { units: { born: [`${L}/voice/jp/s/fx_023.mp3`, `${L}/voice/jp/s/fx_024.mp3`], skills: { 0: [`${L}/voice/jp/s/fx_025_1.mp3`] } } } },
        skins: {
          [SONG_SKIN]: { voice: { id: 'char_1012_skadi2_iteration#2', jp: { select: `${L}/voice/jp/i/cn_021.mp3` }, en: { select: `${L}/voice/en/i/cn_021.mp3` },
            fx: { jp: { units: { born: [`${L}/voice/jp/i/fx_023.mp3`] } }, en: { units: { born: [`${L}/voice/en/i/fx_023.mp3`] } } } } },
        },
      },
    },
  };
}

function manager(m = manifest(), { lang = 'cn', worn = null } = {}) {
  const a = new AudioManager({ win: null, getManifest: () => m });
  a.ctx = {};
  a.official = { [OP]: { 0: { on: bank('/assets/audio/sfx/player/p_atk/n.mp3'), hit: bank('/assets/audio/sfx/player/p_imp/n.mp3') }, 2: { on: bank('/assets/audio/sfx/player/p_atk/h.mp3'), proj: bank('/assets/audio/sfx/player/p_imp/h.mp3') } } };
  a.namedBanks = { 'battle.ON_BUFF_START.excu2_multi': bank('/assets/audio/sfx/player/p_atk/double.mp3'), 'battle.ON_PROJECTILE_HIT.gone': bank('/assets/audio/sfx/x.mp3') };
  a.banks = {};
  a.voiceLang = lang;
  a.random = () => 0;
  if (worn) a.wornSkin = worn;
  const played = [];
  a._play = (url, o) => { played.push([url, o || {}]); };
  a._playUnitUrl = (url) => { played.push([url, {}]); };
  return { a, played, urls: () => played.map((p) => p[0]) };
}

test('a sound id: an outfit names its operator; a patch lays over a table without touching it', () => {
  assert.equal(soundChar(SKIN), OP);
  assert.equal(soundChar(OP), OP);
  assert.equal(soundChar('enemy_1000_gopro'), 'enemy_1000_gopro');
  const m = manifest();
  assert.equal(outfitOf(m, SKIN), m.chars[OP].skins[SKIN]);
  assert.equal(outfitOf(m, OP), null);
  assert.equal(outfitOf(m, 'char_1032_excu2@nope'), null);
  const base = Object.freeze({ a: 1, b: Object.freeze({ x: 1, y: 2 }), c: [1] });
  assert.deepEqual(layered(base, { a: null, b: { y: null, z: 3 }, c: [2], d: 4 }), { b: { x: 1, z: 3 }, c: [2], d: 4 });
  assert.deepEqual(base, { a: 1, b: { x: 1, y: 2 }, c: [1] });
  assert.equal(layered(base, undefined), base);
  assert.equal(oneOf(['a', 'b'], () => 0.99), 'b');
  assert.equal(oneOf('a'), 'a');
  assert.equal(oneOf([]), null);
});

test('an outfit\'s own sounds: its unit table, its official banks, its pool and its bank settings — the operator\'s for anyone else', () => {
  const { a } = manager();
  // the operator herself: nothing laid over
  assert.equal(a._sound(OP), null);
  assert.equal(a._officialOf(OP, 0).on[0][0], '/assets/audio/sfx/player/p_atk/n.mp3');
  // in the outfit: the patch over her table — what it does not name stays (her hit), null removes (S2's projectile)
  const o0 = a._officialOf(SKIN, 0);
  assert.equal(o0.on[0][0], `${L}/sfx/player/p_atk/n_sanrio_2.mp3`);
  assert.equal(o0.hit[0][0], '/assets/audio/sfx/player/p_imp/n.mp3');
  const o2 = a._officialOf(SKIN, 2);
  assert.equal(o2.start[0][0], `${L}/sfx/player/p_atk/fr_sanrio_2.mp3`);
  assert.equal(o2.on[0][0], '/assets/audio/sfx/player/p_atk/h.mp3');
  assert.equal('proj' in o2, false);
  assert.equal(a._officialOf(OP, 2).proj[0][0], '/assets/audio/sfx/player/p_imp/h.mp3');   // (the shared table is untouched)
  // the unit table
  assert.equal(a._unitSfx(SKIN).attack, `${L}/sfx/player/p_atk/n_sanrio_2.mp3`);
  assert.equal(a._unitSfx(SKIN).attacks, undefined);
  assert.equal(a._unitSfx(SKIN).skill, '/assets/audio/sfx/b/boost.mp3');
  assert.equal(a._unitSfx(OP).attack, '/assets/audio/sfx/player/p_atk/n.mp3');
  // a named bank as the outfit hears it: swapped, silenced, or the game's own
  assert.equal(a._named(SKIN, 'battle.ON_BUFF_START.excu2_multi')[0][0], `${L}/sfx/player/p_atk/double_sanrio_2.mp3`);
  assert.equal(a._named(SKIN, 'battle.ON_PROJECTILE_HIT.gone'), null);
  assert.equal(a._named(OP, 'battle.ON_BUFF_START.excu2_multi')[0][0], '/assets/audio/sfx/player/p_atk/double.mp3');
  // the settings of a sound the local manifest brought
  assert.deepEqual(a._bankOf(`${L}/sfx/player/p_atk/n_sanrio_2.mp3`), { max: 2, pop: true, lo: 0.8, hi: 1.2, delay: 0 });
  // (the served manifest content-hashes the URLs it names; the settings are kept under the plain one)
  assert.deepEqual(a._bankOf('/assets/~0123456789abcdef/local/audio/sfx/player/p_atk/n_sanrio_2.mp3'), { max: 2, pop: true, lo: 0.8, hi: 1.2, delay: 0 });
});

test('a unit in the outfit rings the outfit\'s sounds; the same operator without it rings her own', () => {
  // (an outfit whose patch names no official bank, an operator without an official row: the manifest's unit table plays)
  const m = manifest();
  delete m.chars[OP].skins[SKIN].sfx.official;
  const { a, played, urls } = manager(m, { worn: (charId, ownerId, sent) => sent });
  a.official = {};
  a.setFieldUnits([
    { id: 1, kind: 'op', side: 'ally', spine: OP, defId: 'chess_x', ownerId: 'p1', skin: SKIN },
    { id: 2, kind: 'op', side: 'ally', spine: OP, defId: 'chess_x', ownerId: 'p2', skin: null },
    { id: 9, kind: 'enemy', side: 'enemy', spine: 'enemy_1000_gopro', defId: 'enemy_1000_gopro' },
  ]);
  assert.equal(a.units.get(1).snd, SKIN);
  assert.equal(a.units.get(2).snd, OP);
  assert.equal(a.units.get(9).snd, 'enemy_1000_gopro');
  a.handleBattleEvents([['atk', 1, 9, 'none', 1]]);
  a.handleBattleEvents([['atk', 2, 9, 'none', 1]]);
  assert.deepEqual(urls(), [`${L}/sfx/player/p_atk/n_sanrio_2.mp3`, '/assets/audio/sfx/player/p_atk/n.mp3']);
  // the outfit's own pool (its delay), keyed by the same path under sfx/
  assert.equal(played[0][1].pool.sounds['player/p_atk/n_sanrio_2.mp3'].delay, 0.1);
  assert.equal(played[1][1].pool.sounds['player/p_atk/n.mp3'].delay, 0);
});

test('an outfit\'s official bank rings even where the operator has no row of her own', () => {
  const { a, urls } = manager(manifest(), { worn: (charId, ownerId, sent) => sent });
  a.official = {};
  a.setFieldUnits([{ id: 1, kind: 'op', side: 'ally', spine: OP, defId: 'c', ownerId: 'p1', skin: SKIN }, { id: 9, kind: 'enemy', side: 'enemy', spine: 'e', defId: 'e' }]);
  a.handleBattleEvents([['atk', 1, 9, 'none', 1]]);
  assert.deepEqual(urls(), [`${L}/sfx/player/p_atk/n_sanrio_2.mp3`]);
});

test('a sim-named bank rings as the event\'s own unit hears it', () => {
  const { a, urls } = manager(manifest(), { worn: (charId, ownerId, sent) => sent });
  a.setFieldUnits([{ id: 1, kind: 'op', side: 'ally', spine: OP, defId: 'c', ownerId: 'p1', skin: SKIN }, { id: 2, kind: 'op', side: 'ally', spine: OP, defId: 'c', ownerId: 'p2' }]);
  a.handleBattleEvents([['fx', 'ofx', 0, 0, { id: 1, sfx: 'battle.ON_BUFF_START.excu2_multi' }]]);
  a.handleBattleEvents([['fx', 'ofx', 0, 0, { id: 2, sfx: 'battle.ON_BUFF_START.excu2_multi' }]]);
  a.handleBattleEvents([['fx', 'ofx', 0, 0, { id: 1, sfx: 'battle.ON_PROJECTILE_HIT.gone' }]]);   // (swapped for silence)
  assert.deepEqual(urls(), [`${L}/sfx/player/p_atk/double_sanrio_2.mp3`, '/assets/audio/sfx/player/p_atk/double.mp3']);
});

test('the class sounds an outfit swaps: no death and no withdraw sound; its own deploy sound', () => {
  const m = manifest();
  const info = { def: OP, defId: 'chess_x', kind: 'op', side: 'ally' };
  assert.equal(deathSfxUrl(m, info, { reason: 'killed' }), '/g/b_char_dead.mp3');
  assert.equal(deathSfxUrl(m, info, { reason: 'killed', generic: { die: null } }), null);
  assert.equal(deathSfxUrl(m, info, { reason: 'killed', generic: { die: '/x/own.mp3' } }), '/x/own.mp3');
  assert.equal(deathSfxUrl(m, info, { reason: 'killed', units: { die: '/x/unit.mp3' }, generic: { die: null } }), '/x/unit.mp3');
  assert.equal(withdrawSfxUrl(m, info), '/g/escape.mp3');
  assert.equal(withdrawSfxUrl(m, info, { generic: { withdraw: null } }), null);
  assert.equal(deploySfxUrl(m, info), '/g/set.mp3');
  assert.equal(deploySfxUrl(m, info, { generic: { born: '/x/born.mp3' } }), '/x/born.mp3');
  assert.equal(deploySfxUrl(m, info, { units: { born: ['/x/a.mp3', '/x/b.mp3'] }, random: () => 0.6 }), '/x/b.mp3');
  // through the manager: the unit in the outfit dies and withdraws in silence
  const { a, urls } = manager(m, { worn: (charId, ownerId, sent) => sent });
  a.setFieldUnits([{ id: 1, kind: 'op', side: 'ally', spine: OP, defId: 'chess_x', ownerId: 'p1', skin: SKIN }, { id: 2, kind: 'op', side: 'ally', spine: OP, defId: 'chess_x', ownerId: 'p2' }]);
  a.handleBattleEvents([['die', 1, 'killed', 1]]);
  a.handleBattleEvents([['die', 1, 'retreat']]);
  assert.deepEqual(urls(), []);
  a.handleBattleEvents([['die', 2, 'killed', 1]]);
  assert.deepEqual(urls(), ['/g/b_char_dead.mp3']);
});

test('an outfit\'s own voice set: the wanted dub when it is recorded, else 日本語, else English, else the operator\'s own line', () => {
  const m = manifest();
  const v = m.chars[OP].skins[VOICED].voice;
  assert.equal(outfitVoiceDub(v, 'jp'), 'jp');
  assert.equal(outfitVoiceDub(v, 'en'), 'en');
  assert.equal(outfitVoiceDub(v, 'cn'), 'jp');       // (not recorded in 中文 on this server)
  assert.equal(outfitVoiceDub(v, 'kr'), 'jp');
  assert.equal(outfitVoiceDub(v, 'native'), 'jp');
  assert.equal(outfitVoiceDub(v, 'en', 'place'), 'jp');   // (a slot the wanted dub lacks)
  assert.equal(outfitVoiceDub(v, 'cn', 'start'), null);
  assert.equal(outfitVoiceDub(null, 'jp'), null);
  assert.equal(outfitVoiceDub({ id: 'x' }, 'jp'), null);
  // the line: the outfit's, with the operator's own as the fallback of a file that will not load
  assert.deepEqual(unitVoiceLine(m, OP, 'select', { skin: VOICED, lang: 'cn', wish: 'cn', random: () => 0.9 }),
    { url: `${L}/voice/jp/x/cn_022.mp3`, fallback: '/v/cn/select.mp3', dub: 'jp' });
  assert.deepEqual(unitVoiceLine(m, OP, 'select', { skin: VOICED, lang: 'en', wish: 'en', random: () => 0 }),
    { url: `${L}/voice/en/x/cn_021.mp3`, fallback: '/v/en/select.mp3', dub: 'en' });
  // no outfit, an outfit without a voice set, another operator's outfit, a slot it lacks: the operator's own line
  assert.deepEqual(unitVoiceLine(m, OP, 'select', { lang: 'jp', random: () => 0 }), { url: '/v/jp/select.mp3', fallback: '/v/cn/select.mp3' });
  assert.equal(unitVoiceLine(m, OP, 'select', { skin: SKIN, lang: 'cn' }).url, '/v/cn/select.mp3');
  assert.equal(unitVoiceLine(m, OP, 'select', { skin: SONG_SKIN, lang: 'cn' }).url, '/v/cn/select.mp3');
  assert.equal(unitVoiceLine(m, OP, 'start', { skin: VOICED, lang: 'cn' }), null);
});

test('the manager speaks in the worn outfit\'s voice: a battle line, the 选中 line of a card, the preview', () => {
  const m = manifest();
  const { a } = manager(m, { worn: (charId, ownerId, sent) => (ownerId === 'p1' ? VOICED : sent) });
  a.voiceGain = {};
  a.volumes = { ...a.volumes, muted: false, voice: 1 };
  const said = [];
  a._playVoice = (url, token, volume, fallback) => { said.push([url, fallback]); };
  a.setFieldUnits([{ id: 1, kind: 'op', side: 'ally', spine: OP, defId: 'chess_x', ownerId: 'p1' }, { id: 2, kind: 'op', side: 'ally', spine: OP, defId: 'chess_x', ownerId: 'p2' }]);
  assert.equal(a.units.get(1).skin, VOICED);
  assert.equal(a.units.get(1).snd, VOICED);
  assert.equal(a.units.get(2).skin, null);
  assert.equal(a.skinFor(OP, 'p1'), VOICED);
  assert.equal(a.skinFor(OP, 'p2'), null);
  assert.equal(a.voice(OP, 'select', { skin: a.skinFor(OP, 'p1') }), true);
  let line = said.pop();
  assert.match(line[0], /^\/assets\/local\/audio\/voice\/jp\/x\/cn_02[12]\.mp3$/);   // (one of the slot's two lines)
  assert.equal(line[1], '/v/cn/select.mp3');
  a.voiceGate.reset();
  assert.equal(a.voice(OP, 'select', { skin: a.skinFor(OP, 'p2') }), true);
  assert.deepEqual(said.pop(), ['/v/cn/select.mp3', null]);
  a.voiceGate.reset();
  assert.equal(a.previewVoice(OP, undefined, VOICED), true);
  line = said.pop();
  assert.match(line[0], /^\/assets\/local\/audio\/voice\/jp\/x\/cn_02[12]\.mp3$/);
  assert.equal(a.previewVoice(OP, 'en', VOICED), true);
  assert.equal(said.pop()[0], `${L}/voice/en/x/cn_021.mp3`);
  assert.equal(a.previewVoice(OP), true);
  assert.equal(said.pop()[0], '/v/cn/select.mp3');
});

test('voiced sounds follow the voice the unit speaks: the operator\'s in her dub, her outfit\'s in the dub that is heard', () => {
  const m = manifest();
  // 中文 (no voiced set recorded on this server): the plain sound
  let x = manager(m, { lang: 'cn', worn: (c, o, sent) => sent });
  assert.equal(x.a._sound(SONG), null);
  assert.equal(x.a._unitSfx(SONG).born, '/assets/audio/sfx/b/plain_born.mp3');
  // 日本語: sung — one of the takes; the skill's own start too
  x = manager(m, { lang: 'jp', worn: (c, o, sent) => sent });
  assert.deepEqual(x.a._unitSfx(SONG).born, [`${L}/voice/jp/s/fx_023.mp3`, `${L}/voice/jp/s/fx_024.mp3`]);
  x.a.setFieldUnits([{ id: 1, kind: 'op', side: 'ally', spine: SONG, defId: 'chess_s', ownerId: 'p1', skillIndex: 0 }]);
  x.a.random = () => 0.7;
  x.a.handleBattleEvents([['deploy', 1]]);
  assert.equal(x.urls()[0], `${L}/voice/jp/s/fx_024.mp3`);
  assert.equal(x.a.unit(SONG, 'skill', 1, 0), true);
  assert.equal(x.urls()[1], `${L}/voice/jp/s/fx_025_1.mp3`);
  // her outfit with its own voice set: its own song, in the dub the outfit's voice is heard in (中文 wanted → 日本語)
  x = manager(m, { lang: 'cn', worn: (c, o, sent) => sent });
  assert.deepEqual(x.a._unitSfx(SONG_SKIN).born, [`${L}/voice/jp/i/fx_023.mp3`]);
  x = manager(m, { lang: 'en', worn: (c, o, sent) => sent });
  assert.deepEqual(x.a._unitSfx(SONG_SKIN).born, [`${L}/voice/en/i/fx_023.mp3`]);
  assert.equal(x.a._unitSfx(SONG_SKIN).skills[0], '/assets/audio/sfx/p/plain_s1.mp3');   // (what the outfit's set does not voice stays plain)
});

test('the landing sound of a prep piece follows the outfit it is drawn in', () => {
  const m = manifest();
  m.chars[OP].skins[SKIN].sfx.units.born = `${L}/sfx/b/born_sanrio.mp3`;
  const { a } = manager(m);
  const landed = [];
  a._playLanding = (url) => { landed.push(url); };
  assert.equal(a.deployCue({ def: OP, defId: 'chess_x', kind: 'op', skin: SKIN }, 'v1'), true);
  assert.equal(a.deployCue({ def: OP, defId: 'chess_x', kind: 'op' }, 'v2'), true);
  assert.equal(a.deployCue({ def: OP, defId: 'chess_x', kind: 'op', skin: SONG_SKIN }, 'v3'), true);   // (another operator's: ignored)
  assert.deepEqual(landed, [`${L}/sfx/b/born_sanrio.mp3`, '/g/set.mp3', '/g/set.mp3']);
});

test('the local audio is fetched without its extension, like the rest', () => {
  assert.equal(mediaUrl(`${L}/voice/jp/char_x_boc_6/cn_021.mp3`, 'http://h'), '/media/local/voice/jp/char_x_boc_6/cn_021');
  assert.equal(mediaUrl('/assets/~0123456789abcdef/local/audio/sfx/player/p_atk/x.mp3', 'http://h'), '/media/~0123456789abcdef/local/sfx/player/p_atk/x');
  assert.equal(mediaUrl('/assets/local/char/skin/x.png', 'http://h'), '/assets/local/char/skin/x.png');
  const server = readFileSync(new URL('../../server/http/media.js', import.meta.url), 'utf8');
  assert.match(server, /segments\[0\] === 'local'/);
  assert.match(server, /'assets', 'local', 'audio'/);
});

test('the callers pass the outfit: the field\'s units, the card, the result line, the landing', () => {
  const read = (p) => readFileSync(new URL(`../../public/js/${p}`, import.meta.url), 'utf8');
  assert.match(read('main.js'), /wornSkin: \(charId, ownerId, sent\) =>/);
  assert.match(read('ui/detailPanel.js'), /audio\.voice\(selectChar, 'select', \{ skin: audio\.skinFor\(selectChar, detail\.ownerId, detail\.skin \?\? null\) \}\)/);
  assert.match(read('screens/game.js'), /\{ skin: audio\.skinFor\(charId, pid \?\? undefined\) \}/);
  assert.match(read('render/units.js'), /deployCue\?\.\(\{[^}]*skin: this\.info\.kind === 'op' \? this\.info\.skin : null \}/);
});
