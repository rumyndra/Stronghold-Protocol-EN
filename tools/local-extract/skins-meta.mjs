// tools/local-extract/skins-meta.mjs — [CUSTOM 2026-11-28] (owner: "update the extractor to include all relevant outfits …
// for the skins that you suspect would look or sound different from base skin, do a audit against game install code")
// the manifest records and the audit of the outfits skins.py extracted.
//
//   node tools/local-extract/skins-meta.mjs --raw <.cache/local-skins.json> --root <install> [--out <public/assets/local>]
//        [--only <skinId,…>] [--audit <file>]
//
// stdout: { chars: { <charId>: { skins: { <skinId>: record }, dynE2?: record } }, log: [lines] } — what extract.py merges
// into data/local-assets.json `chars` (the server merges those into the served data/assets.json: an outfit is then one of
// chars[<charId>].skins, exactly what a cosmetic plugin's overlay writes — docs/SKINS.md).
//
// An outfit's battle model plays the operator's own animation ROLES (data/assets.json chars[<charId>].spine.<face>.anims:
// which clip is the attack, each skill's Begin / Loop / End, the corrections of tools/assets/skillclips.mjs) — the game
// asks both models for the same anim KEYS and each prefab's CharacterAnimator._animations names its own clip for a key. So
// a role's clip is carried over key by key: operator clip → the key(s) the operator's table gives it → the outfit's clip for
// that key; a clip no key names keeps its name. Durations, strike frames (OnAttack), events and bounds are the outfit
// skeleton's own. The operator's clip speed limits (`scales`, tools/ofx/animscale.py: the abilities', not the model's) follow
// the clips.
//
// The audit (.cache/skins-audit.json, summarised by docs/SKINS.md) lists, per outfit, everything that differs from the
// operator's own model or that the outfit's prefab changes in the game:
//   anims     an anim key whose clip differs, a role's clip the outfit's skeleton lacks
//   timing    a role's clip whose length or strike frames differ (> 1 frame, 1/30 s) — the battle times attacks from the
//             operator's own clips (shared/allyAttackClips.js), so the client plays these with the outfit's own strike
//   events    event names the two skeletons do not share
//   mounts    a mount point (muzzle / special point) on another bone, or on a bone the skeleton lacks; hit / head points
//   scale     another _spineScale or FaceSwitcher placement
//   effects   CharacterSkinHooker._replaceEffectPairs / _fakeProjectileConfigs, CharacterSkin._overrideEffects
//   audio     CharacterAudioHooker._replaceAudioPairs
//   skins     other _spineSkins (a model that switches Spine skins by key)

import fs from 'node:fs';
import path from 'node:path';
import { parseSkel } from '../assets/skel.mjs';

const args = process.argv.slice(2);
const arg = (name, def = null) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : def; };
const ROOT = path.resolve(arg('--root', path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')));
const OUT = path.resolve(arg('--out', path.join(ROOT, 'public/assets/local')));
const RAW = arg('--raw', path.join(ROOT, '.cache/local-skins.json'));
const AUDIT = arg('--audit', path.join(ROOT, '.cache/skins-audit.json'));
const only = arg('--only') ? new Set(arg('--only').split(',').filter(Boolean)) : null;
const FRAME = 1 / 30;

const readJson = (p, def = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; } };
const raw = readJson(RAW, { skins: {}, base: {} });
const assets = readJson(path.join(ROOT, 'data/assets.json'), {});
const bindings = readJson(path.join(ROOT, 'public/assets/ofx/_bindings.json'), {});
const log = [];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** '/assets/local/x/y.png' → the file under --out; any other '/assets/…' → under <root>/public. */
function fileOf(url) {
  if (typeof url !== 'string') return null;
  if (url.startsWith('/assets/local/')) return path.join(OUT, url.slice('/assets/local/'.length));
  return path.join(ROOT, 'public', url.replace(/^\//, ''));
}

const skelCache = new Map();
function skel(url) {
  if (!url) return null;
  if (skelCache.has(url)) return skelCache.get(url);
  let info = null;
  try {
    const bytes = fs.readFileSync(fileOf(url));
    info = url.endsWith('.json') ? jsonSkel(JSON.parse(bytes.toString('utf8'))) : parseSkel(bytes, undefined, { detail: true });
  } catch (e) { log.push(`  warn ${url}: skeleton unreadable (${e.message})`); }
  skelCache.set(url, info);
  return info;
}

/**
 * The same summary of a Spine JSON skeleton (a few animated illustrations ship JSON, not the binary .skel): its clips
 * and their lengths (the last key of any timeline), bones, events. No bounds (they need the posed meshes).
 */
function jsonSkel(doc) {
  const durations = {};
  const last = (v) => {
    let t = 0;
    if (Array.isArray(v)) { for (const x of v) t = Math.max(t, last(x)); }
    else if (isObj(v)) { if (Number.isFinite(v.time)) t = Math.max(t, v.time); for (const x of Object.values(v)) if (x && typeof x === 'object') t = Math.max(t, last(x)); }
    return t;
  };
  for (const [name, anim] of Object.entries(doc.animations || {})) durations[name] = Math.round(last(anim) * 1000) / 1000;
  return { animations: Object.keys(durations), durations, hits: {}, events: Object.keys(doc.events || {}), bounds: null,
    bones: (doc.bones || []).map((b) => b.name), slots: (doc.slots || []).map((x) => x.name), skins: [] };
}

/** The clips of a roles object whose LENGTH matters to the battle: one-shot ones (a begin / end, the deploy, the death) and the attack. */
function timedClips(anims) {
  const out = new Set();
  const walk = (v, key) => {
    if (typeof v === 'string') { if (key === 'begin' || key === 'end' || key === 'deploy' || key === 'die') out.add(v); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (k !== 'via' && k !== 'index') walk(x, k); }
  };
  walk(anims, null);
  if (isObj(anims?.attack) && typeof anims.attack.loop === 'string') out.add(anims.attack.loop);
  if (typeof anims?.attackDown === 'string') out.add(anims.attackDown);
  return out;
}

/** Every clip name a roles object uses. */
function roleClips(anims) {
  const out = new Set();
  const walk = (v) => {
    if (typeof v === 'string') out.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (k !== 'via' && k !== 'index') walk(x); }
  };
  walk(anims);
  return out;
}

/** A roles object with every clip name mapped; a clip the model lacks → null (and listed in `lost`). */
function mapRoles(anims, map, has, lost) {
  const walk = (v, key) => {
    if (typeof v === 'string') {
      if (key === 'via') return v;
      const to = map.get(v) ?? v;
      if (has.has(to)) return to;
      lost.add(v);
      return null;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (isObj(v)) {
      const out = {};
      for (const [k, x] of Object.entries(v)) out[k] = walk(x, k);
      // a skill clip set whose loop is gone is no clip set
      if ('loop' in out && 'begin' in out && out.loop == null && v.loop != null) return null;
      return out;
    }
    return v;
  };
  return walk(anims, null);
}

/** operator clip → outfit clip, through the two prefabs' anim-key tables. */
function clipMap(baseAnim, skinAnim) {
  const map = new Map();
  const diffs = [];
  if (!isObj(baseAnim) || !isObj(skinAnim)) return { map, diffs };
  const byClip = new Map();
  for (const [key, clip] of Object.entries(baseAnim)) { if (clip) { if (!byClip.has(clip)) byClip.set(clip, []); byClip.get(clip).push(key); } }
  for (const [clip, keys] of byClip) {
    const to = keys.map((k) => skinAnim[k]).find((c) => typeof c === 'string' && c);
    if (to && to !== clip) map.set(clip, to);
  }
  for (const key of new Set([...Object.keys(baseAnim), ...Object.keys(skinAnim)])) {
    if ((baseAnim[key] || '') !== (skinAnim[key] || '')) diffs.push({ key, base: baseAnim[key] ?? null, skin: skinAnim[key] ?? null });
  }
  return { map, diffs };
}

const near = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) <= FRAME + 1e-6;
const sameList = (a, b) => (a || []).length === (b || []).length && (a || []).every((x, i) => near(x, (b || [])[i]));

/** A face of an outfit: its manifest Spine entry and what differs from the operator's. */
function face(charId, faceName, sp, baseEntry, map, notes) {
  const info = skel(sp.skel);
  if (!info || !info.animations.length) return null;
  const has = new Set(info.animations);
  const entry = { skel: sp.skel, atlas: sp.atlas, textures: sp.textures, pma: false };
  if (baseEntry && isObj(baseEntry.anims)) {
    const lost = new Set();
    entry.anims = mapRoles(baseEntry.anims, map, has, lost);
    if (lost.size) notes.anims.push({ face: faceName, missingClips: [...lost].sort() });
    // the roles' timing against the operator's own: the strike frames of any clip, the length of the clips whose length
    // the battle shows (timedClips — an idle or a held loop of another length changes nothing)
    const timed = timedClips(baseEntry.anims);
    for (const clip of roleClips(baseEntry.anims)) {
      const to = map.get(clip) ?? clip;
      if (!has.has(to)) continue;
      const d0 = baseEntry.animations?.[clip], d1 = info.durations[to];
      const h0 = baseEntry.hits?.[clip] || [], h1 = info.hits[to] || [];
      if ((timed.has(clip) && d0 != null && !near(d0, d1)) || !sameList(h0, h1)) {
        notes.timing.push({ face: faceName, clip: to, ...(to !== clip ? { baseClip: clip } : {}), duration: [d0 ?? null, d1 ?? null], hits: [h0, h1] });
      }
    }
    const e0 = new Set(baseEntry.events || []), e1 = new Set(info.events || []);
    const onlyBase = [...e0].filter((x) => !e1.has(x)), onlySkin = [...e1].filter((x) => !e0.has(x));
    if (onlyBase.length || onlySkin.length) notes.events.push({ face: faceName, onlyBase, onlySkin });
    if (isObj(baseEntry.scales)) {
      const scales = {};
      for (const [clip, range] of Object.entries(baseEntry.scales)) { const to = map.get(clip) ?? clip; if (has.has(to)) scales[to] = range; }
      if (Object.keys(scales).length) entry.scales = scales;
    }
  } else {
    notes.anims.push({ face: faceName, noBase: true });
  }
  entry.animations = info.durations;
  entry.events = info.events;
  entry.hits = info.hits;
  entry.bounds = info.bounds;
  return { entry, info };
}

/** The mount points of a prefab side as the bindings write them ({ muzzle?, sp?, hit?, head? }). */
function mountsOf(side) {
  const out = {};
  if (!isObj(side)) return out;
  if (side.muzzle) out.muzzle = side.muzzle;
  if (Array.isArray(side.sp) && side.sp.length) out.sp = side.sp;
  for (const k of ['hit', 'head']) if (Array.isArray(side[k])) out[k] = side[k];
  return out;
}

const chars = {};
const audit = { generated: null, count: 0, flagged: 0, skins: {} };
const counts = { skins: 0, models: 0, art: 0, dyn: 0, tokens: 0 };

for (const [skinId, s] of Object.entries(raw.skins || {})) {
  if (only && !only.has(skinId)) continue;
  const charId = s.char;
  const c = (chars[charId] ||= {});
  if (s.own) {
    // the operator's own 精英二 picture, animated
    if (s.dyn) {
      const info = skel(s.dyn.skel);
      c.dynE2 = dynRecord(s.dyn, info);
      counts.dyn++;
    }
    continue;
  }
  const base = assets.chars?.[charId];
  const basePrefab = raw.base?.[charId] || null;
  const notes = { anims: [], timing: [], events: [], mounts: [], scale: [], effects: null, audio: null, skins: null };
  const rec = { name: s.name, group: s.group, sort: s.sort };
  if (isObj(s.i18n)) rec.i18n = s.i18n;
  if (s.drawer) rec.drawer = s.drawer;
  for (const k of ['avatar', 'portrait']) if (typeof s[k] === 'string') rec[k] = s[k];
  if (s.art?.path) {
    rec.illust = s.art.path;
    rec.art = { w: s.art.w, h: s.art.h, ...(s.art.ui ? { ui: s.art.ui } : {}), ...(s.art.offset ? { offset: s.art.offset } : {}), ...(s.art.battle ? { battle: s.art.battle } : {}) };
    counts.art++;
  }
  const { map, diffs } = clipMap(basePrefab?.animations, s.prefab?.animations);
  if (diffs.length) notes.anims.push({ keys: diffs });
  if (s.spine) {
    const spine = {};
    const bones = {};
    for (const f of ['front', 'back']) {
      if (!s.spine[f]) continue;
      const r = face(charId, f, s.spine[f], base?.spine?.[f] || (f === 'back' ? null : base?.spine?.front), map, notes);
      if (r) { spine[f] = r.entry; bones[f] = new Set(r.info.bones || []); }
    }
    if (spine.front) { rec.spine = spine; counts.models++; }
    // mount points: the outfit's own (the client prefers them), compared with the operator's (bindings)
    const mounts = {};
    for (const f of ['front', 'back']) {
      const m = mountsOf(s.prefab?.sides?.[f]);
      if (!Object.keys(m).length) continue;
      mounts[f] = m;
      const b = bindings.chars?.[charId]?.mounts?.[f] || {};
      const row = { face: f };
      if ((m.muzzle || null) !== (b.muzzle || null)) row.muzzle = [b.muzzle || null, m.muzzle || null];
      const sp0 = b.sp || [], sp1 = m.sp || [];
      if (sp0.length !== sp1.length || sp0.some((x, i) => (x || null) !== (sp1[i] || null))) row.sp = [sp0, sp1];
      for (const k of ['hit', 'head']) {
        if (Array.isArray(b[k]) && Array.isArray(m[k]) && (Math.abs(b[k][0] - m[k][0]) > 0.01 || Math.abs(b[k][1] - m[k][1]) > 0.01)) row[k] = [b[k], m[k]];
      }
      const missing = [m.muzzle, ...(m.sp || [])].filter((x) => x && bones[f] && !bones[f].has(x));
      if (missing.length) row.missingBones = missing;
      if (Object.keys(row).length > 1) notes.mounts.push(row);
    }
    if (Object.keys(mounts).length) rec.mounts = mounts;
  }
  if (s.prefab && basePrefab) {
    if (Math.abs((s.prefab.spineScale ?? 1) - (basePrefab.spineScale ?? 1)) > 1e-4) notes.scale.push({ spineScale: [basePrefab.spineScale, s.prefab.spineScale] });
    const a = basePrefab.switcher, b = s.prefab.switcher;
    if (a && b && (Math.abs(a.scale[0] - b.scale[0]) > 1e-3 || Math.abs(a.scale[1] - b.scale[1]) > 1e-3 || Math.abs(a.pos[0] - b.pos[0]) > 1e-3 || Math.abs(a.pos[1] - b.pos[1]) > 1e-3)) notes.scale.push({ switcher: [a, b] });
    if (JSON.stringify(basePrefab.spineSkins || {}) !== JSON.stringify(s.prefab.spineSkins || {})) notes.skins = [basePrefab.spineSkins || {}, s.prefab.spineSkins || {}];
  }
  // the model's own factor against the operator's (the renderer draws every operator at one scale: only a difference matters)
  if (s.prefab && basePrefab) {
    const k = ((s.prefab.spineScale ?? 1) * (s.prefab.switcher?.scale?.[0] ?? 0.27)) / ((basePrefab.spineScale ?? 1) * (basePrefab.switcher?.scale?.[0] ?? 0.27));
    if (Number.isFinite(k) && Math.abs(k - 1) > 1e-3) rec.modelScale = Math.round(k * 1e4) / 1e4;
  }
  // what the prefab replaces in the game: effects, projectiles, sounds
  const fx = {};
  if (s.prefab) {
    if (Object.keys(s.prefab.effects || {}).length) fx.effects = s.prefab.effects;
    if ((s.prefab.projectiles || []).length) fx.projectiles = s.prefab.projectiles;
    if (Object.keys(s.prefab.overrides || {}).length) fx.overrides = s.prefab.overrides;
    if ((s.prefab.audio || []).length) fx.audio = s.prefab.audio;
  }
  if (fx.effects || fx.projectiles || fx.overrides) notes.effects = { effects: fx.effects || {}, projectiles: fx.projectiles || [], overrides: fx.overrides || {} };
  if (fx.audio) notes.audio = fx.audio;
  if (Object.keys(fx).length) rec.fx = fx;
  if (s.dyn) { rec.dyn = dynRecord(s.dyn, skel(s.dyn.skel)); counts.dyn++; }
  if (isObj(s.tokens)) {
    const tokens = {};
    for (const [tokenId, t] of Object.entries(s.tokens)) {
      const tbase = assets.tokens?.[tokenId];
      const tb = tbase?.spine && (tbase.spine.skel ? { front: tbase.spine } : tbase.spine);
      const tnotes = { anims: [], timing: [], events: [], mounts: [], scale: [] };
      const spine = {};
      for (const f of ['front', 'back']) {
        if (!t.spine?.[f]) continue;
        const r = face(tokenId, f, t.spine[f], tb?.[f] || tb?.front || null, new Map(), tnotes);
        if (r) spine[f] = r.entry;
      }
      if (spine.front) {
        tokens[tokenId] = { skin: t.skin, spine };
        const tfx = {};
        if (Object.keys(t.prefab?.effects || {}).length) tfx.effects = t.prefab.effects;
        if ((t.prefab?.audio || []).length) tfx.audio = t.prefab.audio;
        if (Object.keys(tfx).length) tokens[tokenId].fx = tfx;
        counts.tokens++;
        const flagged = tnotes.anims.length || tnotes.timing.length || tfx.effects || tfx.audio;
        if (flagged) (notes.tokens ||= {})[tokenId] = { ...(tnotes.anims.length ? { anims: tnotes.anims } : {}), ...(tnotes.timing.length ? { timing: tnotes.timing } : {}), ...tfx };
      }
    }
    if (Object.keys(tokens).length) rec.tokens = tokens;
  }
  // an outfit this install has nothing of (a bundle newer than the client): no record — nothing to wear
  if (!rec.spine && !rec.illust && !rec.avatar && !rec.portrait) { counts.absent = (counts.absent || 0) + 1; continue; }
  (c.skins ||= {})[skinId] = rec;
  counts.skins++;
  // the audit row: only what differs
  const row = {};
  for (const [k, v] of Object.entries(notes)) if (v && (!Array.isArray(v) || v.length)) row[k] = v;
  audit.count++;
  if (Object.keys(row).length) { audit.flagged++; audit.skins[skinId] = { char: charId, name: s.i18n?.en?.name || s.name, ...row }; }
}

/** The manifest record of an animated illustration. */
function dynRecord(d, info) {
  return {
    skel: d.skel, atlas: d.atlas, textures: d.textures,
    animation: d.animation || 'Idle', loop: d.loop !== false, timeScale: d.timeScale ?? 1,
    pos: d.pos, scale: d.scale, unit: d.unit ?? 0.01, camera: d.camera, max: d.max, adjust: d.adjust,
    ...(d.initialSkin ? { skin: d.initialSkin } : {}),
    ...(info ? { animations: info.durations, ...(info.bounds ? { bounds: info.bounds } : {}) } : {}),
  };
}

// a partial run keeps the audit rows of the other outfits
const prev = readJson(AUDIT, null);
if (only && prev && isObj(prev.skins)) {
  for (const [id, row] of Object.entries(prev.skins)) if (!only.has(id) && !(id in audit.skins)) audit.skins[id] = row;
  audit.count = Math.max(audit.count, prev.count || 0);
  audit.flagged = Object.keys(audit.skins).length;
}
audit.generated = 'tools/local-extract/skins-meta.mjs';
try { fs.mkdirSync(path.dirname(AUDIT), { recursive: true }); fs.writeFileSync(AUDIT, JSON.stringify(audit, null, 1)); } catch (e) { log.push(`  warn audit not written (${e.message})`); }
log.push(`skins: ${counts.skins} outfits (${counts.models} battle models, ${counts.art} illustrations, ${counts.tokens} summon models), ${counts.dyn} animated illustrations; audit: ${Object.keys(audit.skins).length} outfits differ from their operator (${path.relative(ROOT, AUDIT) || AUDIT})`);
process.stdout.write(JSON.stringify({ chars, log }));
