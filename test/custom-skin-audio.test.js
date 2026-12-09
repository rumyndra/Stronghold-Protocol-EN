// [CUSTOM 2026-11-28] (owner: "Continue with voice and sound effects that accompany the outfits") the tools that read an
// outfit's sounds and voice out of the install: tools/local-extract/skin-audio.mjs (the tables), skin_audio.py (the
// audio and the manifest records), and what they wrote into this install's local manifest, when it has one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { renameBanks, hookRenames, voiceSlots, voiceDubs, DUB_OF, GENERIC_EVENTS } from '../tools/local-extract/skin-audio.mjs';

const url = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(url(p), 'utf8');
const noPython = spawnSync('python3', ['--version']).status !== 0 && 'no python3';

test('a hook is a rename of banks: the target\'s sounds under the hooked name, silence when the target does not exist', () => {
  const audio = { soundFXBanks: [
    { name: 'battle.ON_ABILITY_ON.char_x.attack', sounds: [{ asset: 'a' }] },
    { name: 'battle.ON_ABILITY_ON.char_x.attack.sanrio#2', sounds: [{ asset: 'b' }] },
    { name: 'battle.ON_UNIT_DEAD.char', sounds: [{ asset: 'dead' }] },
  ], other: 1 };
  const pairs = [['ON_ABILITY_ON', 'char_x.attack', 'ON_ABILITY_ON', 'char_x.attack.sanrio#2'], ['ON_UNIT_DEAD', 'char', 'ON_UNIT_DEAD', 'char.none'], ['bad']];
  assert.deepEqual(hookRenames(pairs), [['battle.ON_ABILITY_ON.char_x.attack', 'battle.ON_ABILITY_ON.char_x.attack.sanrio#2'], ['battle.ON_UNIT_DEAD.char', 'battle.ON_UNIT_DEAD.char.none']]);
  const out = renameBanks(audio, hookRenames(pairs));
  const by = Object.fromEntries(out.soundFXBanks.map((b) => [b.name, b.sounds[0].asset]));
  assert.deepEqual(by, { 'battle.ON_ABILITY_ON.char_x.attack.sanrio#2': 'b', 'battle.ON_ABILITY_ON.char_x.attack': 'b' });
  assert.equal(out.other, 1);
  assert.equal(audio.soundFXBanks.length, 3, 'the table itself is not changed');
  // a voiced swap on top of a hook composes
  const two = renameBanks(audio, [['battle.ON_ABILITY_ON.char_x.attack', 'battle.ON_ABILITY_ON.char_x.attack.sanrio#2'], ['battle.ON_ABILITY_ON.char_x.attack', 'battle.ON_UNIT_DEAD.char']]);
  assert.equal(two.soundFXBanks.find((b) => b.name === 'battle.ON_ABILITY_ON.char_x.attack').sounds[0].asset, 'dead');
  assert.deepEqual({ ...DUB_OF }, { JP: 'jp', CN_MANDARIN: 'cn', EN: 'en', KR: 'kr' });
  assert.deepEqual({ ...GENERIC_EVENTS }, { ON_UNIT_BORN: 'born', ON_UNIT_DEAD: 'die', ON_CHARACTER_WITHDRAW: 'withdraw' });
});

test('an outfit\'s voice set: its lines by slot (the battle slots), the dubs it is recorded in', () => {
  const charword = {
    charWords: {
      a: { wordKey: 'char_x_boc#6', placeType: 'BATTLE_START', voiceId: 'CN_019', voiceIndex: 19 },
      b: { wordKey: 'char_x_boc#6', placeType: 'BATTLE_SELECT', voiceId: 'CN_022', voiceIndex: 22 },
      c: { wordKey: 'char_x_boc#6', placeType: 'BATTLE_SELECT', voiceId: 'CN_021', voiceIndex: 21 },
      d: { wordKey: 'char_x', placeType: 'BATTLE_SELECT', voiceId: 'CN_021', voiceIndex: 21 },
      e: { wordKey: 'char_x_boc#6', placeType: 'HOME_PLACE', voiceId: 'CN_002', voiceIndex: 2 },
    },
    voiceLangDict: { 'char_x_boc#6': { dict: { JP: {}, EN: {}, CN_MANDARIN: {}, LINKAGE: {} } } },
  };
  const slots = voiceSlots(charword, 'char_x_boc#6');
  assert.deepEqual(slots.select, ['CN_021', 'CN_022']);
  assert.ok(Object.values(slots).flat().includes('CN_019'));
  assert.ok(!Object.values(slots).flat().includes('CN_002'), 'only the battle lines');
  assert.deepEqual(voiceDubs(charword, 'char_x_boc#6'), ['jp', 'en', 'cn']);
  assert.deepEqual(voiceDubs(charword, 'nope'), []);
});

test('the outfit list names the outfits with a voice set of their own', () => {
  const list = JSON.parse(read('tools/local-extract/skin_list.json'));
  const voiced = list.skins.filter((s) => s.voice);
  assert.ok(voiced.length >= 15, `${voiced.length} voiced outfits`);
  for (const s of voiced) {
    assert.match(s.voice, /^char_[0-9]+_[a-z0-9]+[_@#A-Za-z0-9]*$/, s.id);
    assert.ok(s.voice.startsWith(s.char), `${s.id}: ${s.voice}`);
    assert.ok(!s.own, 'an operator\'s own look has the operator\'s voice');
  }
  assert.match(read('tools/local-extract/skin_list_build.py'), /voiceType/);
});

test('the extractor reads the outfits\' audio after the outfits and keeps an earlier run\'s records', () => {
  const extract = read('tools/local-extract/extract.py');
  assert.match(extract, /skin_audio\.build\(ab_root, out_root, chars, print\)/);
  assert.match(extract, /skin_audio\.keep\(old_chars, chars\)/);
  const py = read('tools/local-extract/skin_audio.py');
  assert.match(py, /VOICE_DIRS = \{'voice': 'jp', 'voice_cn': 'cn', 'voice_en': 'en', 'voice_kr': 'kr'\}/);
  assert.match(py, /shutil\.which\('ffmpeg'\)/, 'without ffmpeg the step is skipped, not failed');
  assert.match(py, /unitsfx\.main\(str\(audio_file\)\)/, 'the official table is the project\'s own generator\'s');
  assert.match(py, /sfxbanks\.main\(str\(audio_file\)\)/);
});

test('skin_audio.py: the patch between two tables, the file names, the records an earlier run left', { skip: noPython }, () => {
  const code = `
import json, sys
sys.path.insert(0, sys.argv[1])
import skin_audio as s
out = {
  'diff': s.diff({'a': 1, 'b': {'x': 1, 'y': 2}, 'c': [1, 2], 'd': 3}, {'a': 1, 'b': {'x': 1, 'z': 5}, 'c': [1, 3], 'e': 4}),
  'same': s.diff({'a': {'b': [1]}}, {'a': {'b': [1]}}),
  'safe': s.safe_path('player/p_atk/p_atk_shotgunx_n_sanrio#2'),
  'rel': s.rel_of('Audio/Sound_Beta_2/Voice_EN/char_1012_skadi2_iteration#2/FX_023'),
}
new = {'char_x': {'skins': {'char_x@a#1': {'spine': 1}, 'char_x@b#2': {'voice': {'id': 'v', 'en': {'select': 'e'}}}}}}
old = {'char_x': {'skins': {'char_x@a#1': {'sfx': {'units': {}}, 'voice': {'id': 'v', 'jp': {'select': 'j'}}},
                            'char_x@b#2': {'voice': {'id': 'v', 'jp': {'select': 'j'}, 'fx': {'jp': {'units': {}}}}}}}}
s.keep(old, new)
out['keep'] = new
print(json.dumps(out))
`;
  const r = spawnSync('python3', ['-c', code, url('tools/local-extract').pathname], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.diff, { b: { z: 5, y: null }, c: [1, 3], e: 4, d: null });
  assert.equal(out.same, null);
  assert.equal(out.safe, 'player/p_atk/p_atk_shotgunx_n_sanrio_2');
  assert.equal(out.rel, 'voice_en/char_1012_skadi2_iteration#2/fx_023');
  const skins = out.keep.char_x.skins;
  assert.deepEqual(skins['char_x@a#1'], { spine: 1, sfx: { units: {} }, voice: { id: 'v', jp: { select: 'j' } } });
  assert.deepEqual(skins['char_x@b#2'].voice, { id: 'v', jp: { select: 'j' }, en: { select: 'e' }, fx: { jp: { units: {} } } });
});

test('this install\'s local manifest: every outfit sound and voice line it names is one of the audio folders\'', { skip: !existsSync(url('data/local-assets.json')) && 'no local manifest' }, () => {
  const man = JSON.parse(read('data/local-assets.json'));
  const OK = /^\/assets\/(?:local\/audio\/(?:sfx|voice)|audio\/sfx)\/[A-Za-z0-9_./-]+\.mp3$/;
  let lines = 0, sounds = 0;
  const urlsOf = (node, out = []) => {
    if (typeof node === 'string') { if (node.endsWith('.mp3')) out.push(node); } else if (Array.isArray(node)) node.forEach((x) => urlsOf(x, out));
    else if (node && typeof node === 'object') Object.values(node).forEach((x) => urlsOf(x, out));
    return out;
  };
  for (const [cid, c] of Object.entries(man.chars || {})) {
    for (const u of urlsOf(c.voiceFx)) { assert.match(u, OK, `${cid} voiceFx`); sounds++; }
    for (const [sid, s] of Object.entries(c.skins || {})) {
      if (s.voice) {
        assert.equal(typeof s.voice.id, 'string', sid);
        for (const dub of ['jp', 'cn', 'en', 'kr']) for (const u of urlsOf(s.voice[dub])) { assert.match(u, new RegExp(`^/assets/local/audio/voice/${dub}/`), sid); lines++; }
        for (const u of urlsOf(s.voice.fx)) { assert.match(u, OK, sid); sounds++; }
      }
      if (s.sfx) {
        for (const u of urlsOf({ ...s.sfx, banks: null })) { assert.match(u, OK, sid); sounds++; }
        for (const k of Object.keys(s.sfx.banks || {})) assert.match(k, OK, sid);
        for (const p of Object.values(s.sfx.pools || {})) for (const k of Object.keys(p.sounds || {})) assert.match(k, /^[A-Za-z0-9_./-]+\.mp3$/, sid);
      }
    }
  }
  // (a manifest from before this step names none: nothing to check then)
  assert.ok(lines >= 0 && sounds >= 0);
});
