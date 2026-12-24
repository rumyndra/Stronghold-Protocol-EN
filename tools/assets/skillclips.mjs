// tools/assets/skillclips.mjs — correct the per-skill Spine clips of data/assets.json from the game's own mapping.
//
//   node tools/assets/skillclips.mjs [--dry]
//
// tools/assets/anim-roles.mjs picks a skill's clip by name (Skill_n → skill n). The game instead plays, while a skill's
// mode runs, its attack ability's anim key (`_animKey`) through that mode's swap table (`_replaceAnimPairs`):
// 风笛 S3 (skchr_bpipe_3) attacks with Skill_2_Loop (3 strikes), and "Skill" (2 strikes) is her S2's; 夕 S3 swaps
// Attack → Skill_3_Attack (clip Skill3_Attack). public/assets/ofx/_bindings.json (tools/ofx/bindings.py) carries both:
// skills[skillId].modes → chars[charId].modeOrder → modes[name].abilities[].anim + modes[name].swap.
//
// For each character skill (data/chess.json `skills`: skillId + index) whose mode names a clip that differs from the
// name-guessed one, the skill gets that clip (its _Begin / _End around a _Loop). A skill that held that clip by name
// and has no official mapping of its own takes the clip the corrected skill had (the two were swapped).
// Front and back models are each corrected against their own animation names.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// [CUSTOM 2026-12-23] (owner: "executer s1 is using s2 animation? when did this change to wrong") also a module:
// tools/fetch-assets.mjs applies fixSkillClips to the manifest it builds — a setup run from the local client
// (fetch-assets --client) rebuilt data/assets.json from the name rules alone and dropped every correction below
// (送葬人 S1 back on Skill_Right_*, 36 more models)
let B = null;

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** The model's clip for an anim key: exact, else the same letters / digits ignoring case and separators. */
function clipName(names, key) {
  if (!key) return null;
  if (names.includes(key)) return key;
  const k = norm(key);
  return names.find((n) => norm(n) === k) ?? null;
}

/** begin / loop / end around a clip: Skill_2_Loop → Skill_2_Begin (or _Start) … Skill_2_End. */
function clipOf(names, loop) {
  const m = /^(.*?)[_]?loop$/i.exec(loop);
  if (!m) return { begin: null, loop, end: null };
  const p = m[1];
  return { begin: clipName(names, `${p}_Begin`) ?? clipName(names, `${p}_Start`), loop, end: clipName(names, `${p}_End`) };
}

/** The anim key the game plays for a skill's attacks: its mode's attack ability's key through the mode's swaps. */
function officialKey(charId, skillId) {
  const c = B.chars?.[charId];
  const sk = B.skills?.[skillId];
  if (!c || !sk || !Array.isArray(sk.modes) || !sk.modes.length) return null;
  const mode = c.modes?.[(c.modeOrder || [])[sk.modes[0]]];
  if (!mode) return null;
  const abs = mode.abilities || [];
  // its main attack (Attack / Common), not a special one beside it (令 S3's S3FireToToken)
  const ab = abs.find((a) => /^(attack|common)$/i.test(a.name || '')) || abs.find((a) => /attack/i.test(a.name || '')) || abs[0];
  let key = ab?.anim || 'Attack';
  if (mode.swap && mode.swap[key]) key = mode.swap[key];
  return { key, idle: mode.swap?.Idle || null, named: !!ab?.anim };
}

/** The clip family of a name (Skill_2_Start → skill2). */
const famOf = (n) => (n ? norm(String(n).replace(/_?(begin|start|end|loop|idle|attack)$/i, '')) : null);

/** Whether `cur`'s Begin / End / Idle are of the family another skill of the character officially attacks with. */
function claimedElsewhere(charId, sk, idx, names, cur) {
  const mine = new Set([cur.begin, cur.end, cur.idle].filter(Boolean).map(famOf));
  if (!mine.size) return false;
  for (const [j, id] of sk) {
    if (j === idx) continue;
    const k = officialKey(charId, id)?.key;
    const loop = k && clipName(names, k);
    if (loop && !/^attack$/i.test(loop) && mine.has(famOf(loop))) return true;
  }
  return false;
}

/**
 * Correct `assets` (a data/assets.json body) in place from `chess` (data/chess.json) and `bindings`
 * (public/assets/ofx/_bindings.json). → the report lines (one per clip changed).
 */
export function fixSkillClips(assets, chess, bindings) {
  B = bindings;
  // character → its skills (all chess variants)
  const skillsOf = new Map();
  for (const v of Object.values(chess)) {
    if (!v?.charId || !Array.isArray(v.skills)) continue;
    const m = skillsOf.get(v.charId) || new Map();
    for (const s of v.skills) if (s?.skillId && Number.isInteger(s.index)) m.set(s.index, s.skillId);
    skillsOf.set(v.charId, m);
  }

  const report = [];
  for (const [charId, entry] of Object.entries(assets.chars || {})) {
    const sk = skillsOf.get(charId);
    if (!sk) continue;
    // [CUSTOM 2026-12-23] (owner: "What did you do for executor? I still his s1 using wrong attack") the character's outfits
    // too (data/local-assets.json chars[id].skins[skinKey].spine, tools/local-extract): the game's skill → clip mapping is the
    // character's whatever outfit it wears, and 送葬人's boc#1 still had S1 on Skill_Right_* from the name rules
    const models = [[charId, entry?.spine], ...Object.entries(entry?.skins || {}).map(([k, s]) => [k, s?.spine])];
    for (const [label, spine] of models) for (const side of ['front', 'back']) {
      const sp = spine?.[side];
      const names = Array.isArray(sp?.animations) ? sp.animations : sp?.animations ? Object.keys(sp.animations) : null;   // { name: duration }
      const anims = sp?.anims;
      if (!names || !anims?.skills) continue;
      const fixed = new Map();   // index → clip
      for (const [idx, skillId] of sk) {
        const off = officialKey(charId, skillId);
        const key = off?.key;
        if (!key) continue;
        // [CUSTOM] (user report 2026-10-17) a skill whose own mode names the plain attack clip attacks with it (送葬人 S1:
        // mode S1's Attack plays "Attack"; the name rules gave it Skill_Right_*, a Begin / Loop / End taken for a stance
        // that looped with no enemy): the attack's clips, via 'attack'
        if (/^attack$/i.test(key)) {
          const cur = anims.skills[String(idx)], atk = anims.attack;
          const own = B.skills?.[skillId]?.anims;   // (a skill whose prefab plays a clip of its own keeps it: 宴 S1, 仇白 S2)
          if (off.named && Array.isArray(own) && !own.length && cur && atk?.loop && cur.via !== 'attack' && cur.loop !== atk.loop && clipName(names, key) === atk.loop) {
            fixed.set(idx, { clip: { begin: atk.begin ?? null, loop: atk.loop, end: atk.end ?? null, idle: null, via: 'attack' }, was: cur });
          }
          continue;
        }
        const loop = clipName(names, key);
        const cur = anims.skills[String(idx)];
        if (!loop || !cur || (cur.loop === loop && !((cur.begin || cur.end || cur.idle) && !clipOf(names, loop).begin && !clipOf(names, loop).end && claimedElsewhere(charId, sk, idx, names, cur)))) continue;
        const own = clipOf(names, loop);
        let clip;
        if (own.begin || own.end) clip = own;                                   // its own Begin / End (风笛 Skill_2_*)
        // [CUSTOM] (owner's Mizuki audit 2026-11-19) the name-guessed Begin / End / Idle belong to ANOTHER skill when that skill's
        // official clip is of their family: 水月 S2 (mode S1: Skill_1, no stance) had S3's Skill_2_Start / _End / _Idle umbrella
        // stance around it — that skill attacks with its one clip and nothing else
        else if (claimedElsewhere(charId, sk, idx, names, cur)) { fixed.set(idx, { clip: { begin: null, loop, end: null, idle: null }, was: cur }); continue; }
        else if (cur.begin || cur.end) clip = { begin: cur.begin, loop, end: cur.end };   // the skill's (令 S3 Skill_3_Begin / End)
        else clip = { begin: /^skill/i.test(cur.loop) ? cur.loop : null, loop, end: null };   // its one clip opens it (秋白 S2)
        // the pose between attacks: the mode's Idle swap, else the new clip family's own _Idle, else the skill's
        const fam = /^(.*?)_?(loop|attack)$/i.exec(loop)?.[1];
        clip.idle = clipName(names, off.idle) ?? (fam && clipName(names, `${fam}_Idle`)) ?? (own.begin || own.end ? null : cur.idle ?? null);
        fixed.set(idx, { clip, was: cur });
      }
      for (const [idx, { clip, was }] of fixed) {
        const cur = anims.skills[String(idx)];
        // the skill that held this clip by name, with no official clip of its own, takes the one we replace
        for (const [j, other] of Object.entries(anims.skills)) {
          // (a skill set to the normal attack takes nobody's clip: no swap)
          if (clip.via === 'attack' || +j === idx || fixed.has(+j) || other.loop !== clip.loop) continue;
          // (only a single clip changes hands: a Begin / Loop / End set is another skill's stance, not this one's)
          if (was.begin || was.end || was.via) continue;
          anims.skills[j] = { ...other, begin: was.begin, loop: was.loop, end: was.end, ...(was.via ? { via: was.via } : {}) };
          if (!was.via) delete anims.skills[j].via;
          report.push(`${label} ${side} skill ${+j + 1}: ${other.loop} → ${was.loop} (swapped)`);
        }
        // `official`: the clip is the game's own attack clip for this skill — the renderer's stance guess (render/spine.js
        // stanceClip: a Begin + Loop with no Idle is a stance) leaves it an attack
        anims.skills[String(idx)] = clip.via === 'attack'
          ? { begin: clip.begin, loop: clip.loop, end: clip.end, via: 'attack', index: cur.index ?? idx, idle: null }
          : { begin: clip.begin, loop: clip.loop, end: clip.end, index: cur.index ?? idx, idle: clip.idle ?? null, official: true };
        report.push(`${label} ${side} skill ${idx + 1} (${sk.get(idx)}): ${was.loop} → ${clip.loop}`);
      }
      // [CUSTOM] (user report 2026-10-17) a skill that plays no clip of its own — no mode (skills[id].modes empty, no mode
      // named after it) and no clip in its own prefab (skills[id].anims empty) — attacks as without it: 雷蛇 S1 held the
      // "Skill" clip by name, which is her S2 mode's attack clip, and raised and lowered her shield every attack. Only a
      // clip another skill's mode attacks with changes hands (a name-guessed clip nothing official claims stays).
      const c = B.chars?.[charId];
      for (const [idx, skillId] of sk) {
        const rec = B.skills?.[skillId];
        const cur = anims.skills[String(idx)];
        if (!c || !rec || !cur || cur.via === 'attack' || fixed.has(idx)) continue;
        if ((rec.modes || []).length || !Array.isArray(rec.anims) || rec.anims.length) continue;
        const own = (m) => new RegExp(`^S${idx + 1}(?![0-9])`).test(m);
        if (Object.keys(c.modes || {}).some(own)) continue;
        const owners = Object.entries(c.modes || {}).filter(([, md]) => (md.abilities || []).some((a) => {
          let k = a.anim || 'Attack';
          if (md.swap && md.swap[k]) k = md.swap[k];
          return norm(k) === norm(cur.loop);
        })).map(([m]) => m);
        if (!owners.length || owners.some(own)) continue;
        const atk = anims.attack;
        if (!atk?.loop) continue;
        anims.skills[String(idx)] = { begin: atk.begin ?? null, loop: atk.loop, end: atk.end ?? null, via: 'attack', index: cur.index ?? idx, idle: null };
        report.push(`${label} ${side} skill ${idx + 1} (${skillId}): ${cur.loop} → the attack (${owners.join(', ')}'s clip)`);
      }
      // [CUSTOM 2026-12-09] (owner: "record keeper's s1 animation has wrong timing, cuts short or something") a skill with no
      // mode whose own prefab's abilities all play the plain attack clip (skills[id].anims every one "Attack") attacks with the
      // attack clip: 录武官 S1 skchr_reckpr_1 ([uc]skills.ab, its one ability _animKey "Attack", _maxAnimScale 1) held the name
      // rules' Skill_Begin / Skill_Loop / Skill_End — her S2 mode's stance — and, an instant skill, ended mid-clip
      for (const [idx, skillId] of sk) {
        const rec = B.skills?.[skillId];
        const cur = anims.skills[String(idx)];
        const atk = anims.attack;
        if (!rec || !cur || !atk?.loop || cur.via === 'attack' || fixed.has(idx)) continue;
        if ((rec.modes || []).length || !Array.isArray(rec.anims) || !rec.anims.length) continue;
        if (!rec.anims.every((k) => clipName(names, k) === atk.loop)) continue;
        anims.skills[String(idx)] = { begin: atk.begin ?? null, loop: atk.loop, end: atk.end ?? null, via: 'attack', index: cur.index ?? idx, idle: null };
        report.push(`${label} ${side} skill ${idx + 1} (${skillId}): ${cur.loop} → the attack (its own ability plays it)`);
      }
      // the primary skill clip mirrors its slot
      if (anims.skill && Number.isInteger(anims.skill.index) && anims.skills[String(anims.skill.index)]) anims.skill = anims.skills[String(anims.skill.index)];
    }
  }
  B = null;
  return report;
}

/**
 * [CUSTOM 2026-12-23] Correct data/assets.json under `root` where it stands (tools/setup.mjs, after the battle effects are
 * built: the bindings are made after the manifest on a first setup). Its `hash` is that of the corrected body
 * (tools/assets/manifest.mjs contentHash). data/local-assets.json (the outfit models, tools/local-extract) is corrected the
 * same way when present. Nothing without the bindings or the chess data. → the clips changed (0: unchanged).
 */
export async function fixManifestFile(root = ROOT) {
  const bind = path.join(root, 'public', 'assets', 'ofx', '_bindings.json');
  const ch = path.join(root, 'data', 'chess.json');
  if (![bind, ch].every((f) => fs.existsSync(f))) return 0;
  const chess = JSON.parse(fs.readFileSync(ch, 'utf8'));
  const bindings = JSON.parse(fs.readFileSync(bind, 'utf8'));
  let n = 0;
  for (const name of ['assets.json', 'local-assets.json']) {
    const man = path.join(root, 'data', name);
    if (!fs.existsSync(man)) continue;
    const m = JSON.parse(fs.readFileSync(man, 'utf8'));
    const report = fixSkillClips(m, chess, bindings);
    if (!report.length) continue;
    n += report.length;
    if (m.hash !== undefined) {
      const { contentHash } = await import('./manifest.mjs');
      const { version, hash, generator, stats, ...body } = m;
      m.hash = contentHash(body);
    }
    const tmp = `${man}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(m));
    fs.renameSync(tmp, man);
  }
  return n;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const DRY = process.argv.includes('--dry');
  const assets = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
  const chess = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/chess.json'), 'utf8'));
  const bindings = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/ofx/_bindings.json'), 'utf8'));
  const report = fixSkillClips(assets, chess, bindings);
  console.log(report.join('\n') || 'no changes');
  console.log(report.length, 'clip changes');
  if (!DRY && report.length) fs.writeFileSync(path.join(ROOT, 'data/assets.json'), JSON.stringify(assets));
  // (the outfit models, data/local-assets.json, when present)
  const lp = path.join(ROOT, 'data/local-assets.json');
  if (fs.existsSync(lp)) {
    const local = JSON.parse(fs.readFileSync(lp, 'utf8'));
    const r2 = fixSkillClips(local, chess, bindings);
    console.log(r2.join('\n') || 'outfits: no changes');
    console.log(r2.length, 'outfit clip changes');
    if (!DRY && r2.length) fs.writeFileSync(lp, JSON.stringify(local));
  }
}
