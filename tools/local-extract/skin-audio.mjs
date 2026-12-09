#!/usr/bin/env node
// tools/local-extract/skin-audio.mjs — [CUSTOM 2026-11-28] (owner: "Continue with voice and sound effects that accompany
// the outfits") the tables of an outfit's own sounds and voice, from the game's own tables. Called by skin_audio.py
// (which reads the audio out of the install and writes the manifest); on its own it prints what it found.
//
//   node tools/local-extract/skin-audio.mjs --manifest <local manifest> [--list skin_list.json] --out <dir>
//
// What the game does (Torappu.Battle.CharacterAudioHooker, audio_data.json):
//   * HOOK — an outfit's battle prefab carries _replaceAudioPairs: (event, sub-signal) → (event', sub-signal'). A sound
//     bank is named battle.<event>.<sub-signal>, so the pair swaps one bank for another (TryHookAudio); a pair whose
//     target bank does not exist is silence. 4 roster outfits: 能天使 / 艾雅法拉 / 澄闪's Sanrio outfits (their own
//     shots, impacts and skill sounds) and 归溟幽灵鲨 boc#6 (no withdraw / death sound).
//   * VOICED — soundFxVoiceLang: bank → { voice id → { voice language → bank } }: a sound that is sung or spoken, from
//     the voice bundle of the dub the unit speaks (浊心斯卡蒂's song when she is deployed and at each skill's start;
//     伊桑's laugh). The voice id is the operator's, or the outfit's own voice set's (skin_table voiceId).
// Both are a rename of banks, so each VARIANT (an outfit's hook; a voice id × dub, on top of the outfit's hook) is the
// game's audio table with those banks renamed — and the project's own generators run on it unchanged: here the
// manifest's unit table (tools/assets/plan.mjs buildPlan → audio.sfx.units[charId] and its pools), in skin_audio.py the
// official per-skill table (tools/assets/unitsfx.py). Nothing about which role takes which bank is decided here.
//
// Out (<dir>/variants.json):
//   { variants: [{ key, char, skin: skinId|null, lang: 'jp'|…|null, voice: voiceId|null, audioData: file,
//                  units: the unit table (sound paths under sound_beta_2, e.g. player/p_atk/x.mp3), pools: { id: params },
//                  generic: { born|die|withdraw: path|null } (the class sounds the hook swaps: `….char`) }],
//     base: { charId: units } (the same build with nothing renamed — skin_audio.py checks it against data/assets.json),
//     voices: { voiceId: { slot: [line ids, 'CN_019' …] } }, voiceLangs: { voiceId: ['jp', …] } }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexAudio, VOICE_SLOTS, VOICE_BATTLE_SLOTS } from '../assets/audio.mjs';
import { buildPlan, charModesFromIndex } from '../assets/plan.mjs';
import { versionAssetData, presentationUnion } from '../assets/versions.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const arg = (name, dflt = null) => { const i = process.argv.indexOf(name); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt; };

/** audio_data voiceLangType → the client's dub (public/js/voicePrefs.js VOICE_LANGS). */
export const DUB_OF = Object.freeze({ JP: 'jp', CN_MANDARIN: 'cn', EN: 'en', KR: 'kr' });
/** The class sounds a hook can swap: the pair's event when its sub-signal is `char`. */
export const GENERIC_EVENTS = Object.freeze({ ON_UNIT_BORN: 'born', ON_UNIT_DEAD: 'die', ON_CHARACTER_WITHDRAW: 'withdraw' });

/**
 * The game's audio table with banks renamed: `renames` = [[from, to]] (bank names). Every bank named `from` goes; when
 * a bank named `to` exists, a copy of it takes the name `from` (the target itself stays). Later renames see the
 * earlier ones' result, so a hook then a voiced swap of the same bank compose.
 * @param {any} audioData @param {Array<[string, string]>} renames
 */
export function renameBanks(audioData, renames) {
  let banks = Array.isArray(audioData?.soundFXBanks) ? audioData.soundFXBanks : [];
  for (const [from, to] of renames) {
    if (!from || !to || from === to) continue;
    const target = banks.find((b) => b && b.name === to);
    banks = banks.filter((b) => !b || b.name !== from);
    if (target) banks.push({ ...target, name: from });
  }
  return { ...audioData, soundFXBanks: banks };
}

/** An outfit's hook pairs ([event, sub, event', sub']) as bank renames. */
export const hookRenames = (pairs) => (Array.isArray(pairs) ? pairs : [])
  .filter((p) => Array.isArray(p) && p.length >= 4 && p.every((x) => typeof x === 'string' && x))
  .map(([ev, sub, ev2, sub2]) => [`battle.${ev}.${sub}`, `battle.${ev2}.${sub2}`]);

/** A planned leaf / literal / plain value → the sound path under sound_beta_2 (or the value). */
function plain(node) {
  if (node === null || node === undefined) return undefined;
  if (typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(plain);
  if (Array.isArray(node.alts)) {
    const rel = node.alts[0]?.rel;
    return typeof rel === 'string' ? rel.replace(/^audio\/sfx\//, '') : undefined;
  }
  const keys = Object.keys(node);
  // (manifest.mjs literal(): one symbol-less wrapper key — its JSON value)
  const syms = Object.getOwnPropertySymbols(node);
  if (!keys.length && syms.length === 1) return JSON.parse(JSON.stringify(node[syms[0]]));
  if (keys.length === 1 && /literal/i.test(keys[0]) && syms.length === 0) return JSON.parse(JSON.stringify(node[keys[0]]));
  const out = {};
  for (const k of keys) { const v = plain(node[k]); if (v !== undefined) out[k] = v; }
  return out;
}

/** The lines of a voice set by slot: charword_table charWords with this word key → { slot: ['CN_019', …] } (voiceIndex order). */
export function voiceSlots(charword, voiceId, only = VOICE_BATTLE_SLOTS) {
  const keep = new Set(only);
  const seen = new Map();
  for (const e of Object.values(charword?.charWords || {})) {
    if (!e || e.wordKey !== voiceId) continue;
    const slot = VOICE_SLOTS[e.placeType];
    if (!slot || !keep.has(slot) || typeof e.voiceId !== 'string' || !/^CN_\d+$/.test(e.voiceId)) continue;
    if (!seen.has(slot)) seen.set(slot, new Map());
    const m = seen.get(slot);
    const index = Number.isFinite(e.voiceIndex) ? e.voiceIndex : 0;
    if (!m.has(e.voiceId) || index < m.get(e.voiceId)) m.set(e.voiceId, index);
  }
  const out = {};
  for (const [slot, m] of seen) out[slot] = [...m.entries()].sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  return out;
}

/** The dubs a voice set is recorded in (charword_table voiceLangDict) as the client's names. */
export function voiceDubs(charword, voiceId) {
  const dict = charword?.voiceLangDict?.[voiceId]?.dict || {};
  return Object.keys(dict).map((k) => DUB_OF[k]).filter(Boolean);
}

function inputs(root) {
  const r = (p) => readJson(path.join(root, p));
  const fxIndexPath = path.join(root, 'public', 'assets', 'local', 'fx', 'index.json');
  const sets = versionAssetData(root);
  const all = presentationUnion(sets);
  const extraHandbook = {};
  for (const d of sets) for (const b of Object.values(d.bosses || {})) if (b?.enemyKey && typeof b.handbookId === 'string') extraHandbook[b.enemyKey] ??= b.handbookId;
  let modelsData = null;
  try { modelsData = r('.cache/ark-models/models_data.json'); } catch { modelsData = { data: {} }; }
  return {
    audioData: r('.cache/gamedata/excel/audio_data.json'),
    charword: r('.cache/gamedata/excel/charword_table.json'),
    plan: {
      assets07: r('docs/research/07-assets.json'), ops03: r('docs/research/03-operators.json'),
      enemies05: r('docs/research/05-enemies.json'), maps05: r('docs/research/05-maps.json'),
      modelsData, charword: null,
      extraEnemyIds: Object.keys(all.enemies), extraTokenIds: Object.keys(all.tokens), extraHandbook,
      extraOperators: all.operators, extraBands: all.bands, extraItems: all.items, extraBonds: all.bonds, moduleTypes: all.moduleTypes,
      charModes: fs.existsSync(fxIndexPath) ? charModesFromIndex(readJson(fxIndexPath)) : null,
    },
  };
}

/** One character's unit table and the pools it names, built on `audioData`. */
function tablesOf(planIn, audioData, charIds) {
  const plan = buildPlan({ ...planIn, audio: indexAudio(audioData) });
  const sfx = plan.template?.audio?.sfx || {};
  const out = {};
  for (const id of charIds) {
    const units = plain(sfx.units?.[id]) || {};
    const ids = new Set();
    const walk = (n) => { if (!n || typeof n !== 'object') return; for (const [k, v] of Object.entries(n)) { if (/pools$/i.test(k) && v && typeof v === 'object') for (const x of Object.values(v)) ids.add(x); else walk(v); } };
    walk(units);
    const pools = {};
    for (const pid of ids) { const p = plain(sfx.pools?.[pid]); if (p) pools[pid] = p; }
    out[id] = { units, pools };
  }
  return out;
}

export function main() {
  const manifestPath = arg('--manifest');
  const outDir = arg('--out');
  if (!manifestPath || !outDir) { console.error('usage: skin-audio.mjs --manifest <local manifest> [--list skin_list.json] --out <dir>'); return 2; }
  const manifest = readJson(manifestPath);
  const list = readJson(arg('--list', path.join(ROOT, 'tools', 'local-extract', 'skin_list.json')));
  const roster = new Set(Object.keys(readJson(path.join(ROOT, 'data', 'assets.json')).chars || {}));
  const { audioData, charword, plan } = inputs(ROOT);
  fs.mkdirSync(outDir, { recursive: true });
  const bankNames = new Set(audioData.soundFXBanks.map((b) => b.name));
  const firstPath = (name) => { const b = audioData.soundFXBanks.find((x) => x.name === name); const a = b?.sounds?.find((s) => s.asset)?.asset; return a ? a.replace(/^audio\/sound_beta_2\//i, '').toLowerCase() + '.mp3' : null; };

  // the outfits of this manifest: their hook, their voice set
  const outfits = [];
  for (const [charId, c] of Object.entries(manifest.chars || {})) {
    for (const [skinId, s] of Object.entries(c.skins || {})) {
      const rec = list.skins.find((x) => x.id === skinId);
      outfits.push({ charId, skinId, pairs: Array.isArray(s?.fx?.audio) ? s.fx.audio : [], voice: rec?.voice || null });
    }
  }
  // the voiced banks: voice id → dub → [[bank, voiced bank]]
  const voiced = new Map();
  for (const [bank, byVoice] of Object.entries(audioData.soundFxVoiceLang || {})) {
    for (const [voiceId, langs] of Object.entries(byVoice || {})) {
      for (const [type, to] of Object.entries(langs || {})) {
        const dub = DUB_OF[type];
        if (!dub || !bankNames.has(to)) continue;
        if (!voiced.has(voiceId)) voiced.set(voiceId, new Map());
        if (!voiced.get(voiceId).has(dub)) voiced.get(voiceId).set(dub, []);
        voiced.get(voiceId).get(dub).push([bank, to]);
      }
    }
  }

  const variants = [];
  const add = (v, renames) => {
    const file = path.join(outDir, `audio_${variants.length}.json`);
    const data = renameBanks(audioData, renames);
    fs.writeFileSync(file, JSON.stringify(data));
    const t = tablesOf(plan, data, [v.char])[v.char];
    variants.push({ ...v, audioData: file, renames, units: t.units, pools: t.pools });
  };
  for (const o of outfits) {
    const hook = hookRenames(o.pairs);
    if (hook.length) {
      const generic = {};
      for (const [ev, sub, ev2, sub2] of o.pairs) {
        if (sub === 'char' && GENERIC_EVENTS[ev]) generic[GENERIC_EVENTS[ev]] = bankNames.has(`battle.${ev2}.${sub2}`) ? firstPath(`battle.${ev2}.${sub2}`) : null;
      }
      add({ key: o.skinId, char: o.charId, skin: o.skinId, lang: null, voice: null, generic }, hook);
    }
    // the outfit's own voice set's voiced sounds, on top of its hook
    if (o.voice && voiced.has(o.voice)) {
      for (const [dub, swaps] of voiced.get(o.voice)) add({ key: `${o.skinId}|${dub}`, char: o.charId, skin: o.skinId, lang: dub, voice: o.voice, generic: {} }, [...hook, ...swaps]);
    }
  }
  // the operators' own voiced sounds (the voice id is the operator)
  for (const [voiceId, byDub] of voiced) {
    if (!roster.has(voiceId)) continue;
    for (const [dub, swaps] of byDub) add({ key: `${voiceId}|${dub}`, char: voiceId, skin: null, lang: dub, voice: voiceId, generic: {} }, swaps);
  }

  const chars = [...new Set(variants.map((v) => v.char))];
  const baseTables = tablesOf(plan, audioData, chars);
  const base = {};
  for (const id of chars) base[id] = baseTables[id].units;

  const voices = {}, voiceLangs = {};
  for (const o of outfits) {
    if (!o.voice || voices[o.voice]) continue;
    voices[o.voice] = voiceSlots(charword, o.voice);
    voiceLangs[o.voice] = voiceDubs(charword, o.voice);
  }
  const doc = { variants, base, voices, voiceLangs };
  fs.writeFileSync(path.join(outDir, 'variants.json'), JSON.stringify(doc, null, 1));
  console.log(`${variants.length} sound variant(s) of ${chars.length} operator(s); ${Object.keys(voices).length} outfit voice set(s)`);
  for (const v of variants) console.log(`  ${v.key}: ${v.renames.length} bank(s) renamed`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
