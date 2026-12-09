// tools/gen-attack-clips.mjs — [CUSTOM] writes shared/allyAttackClips.js from data/assets.json: for every operator /
// summon model, its attack clip [duration, strike time] and each skill's attack clip, so the sim can give operators
// the same wind-up the client animates (server/sim/ai.js allyWindup); and, for an attack of several rounds, when each
// lands (ai.js hitRounds): the official ability's rule from public/assets/ofx/_bindings.json (tools/ofx/bindings.py
// `rounds`) — each round on the clip's next attack event (`_waitAttackEventForAllAttacks`: 风笛 S3's 3 strikes, the
// clip's strike times follow) or `_triggerDelta` s apart (空弦 S3's 3 arrows, 0.18 s).
// Run: node tools/gen-attack-clips.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { clipLimits } from '../shared/animScale.js';
const a =JSON.parse(readFileSync(new URL('../data/assets.json', import.meta.url), 'utf8'));
const chess = JSON.parse(readFileSync(new URL('../data/chess.json', import.meta.url), 'utf8'));
const bindUrl = new URL('../public/assets/ofx/_bindings.json', import.meta.url);
const B = existsSync(bindUrl) ? JSON.parse(readFileSync(bindUrl, 'utf8')) : { chars: {}, skills: {} };
if (!existsSync(bindUrl)) console.warn('no public/assets/ofx/_bindings.json: no round timings');
const out = {};
const r3 = (v) => Math.round(v * 1000) / 1000;
const clip = (e, name) => {
  const dur = Number(e.animations?.[name]);
  if (!name || !(dur > 0)) return null;
  const h = e.hits?.[name];
  const hit = Array.isArray(h) && Number.isFinite(h[0]) ? Math.min(dur, Math.max(0, h[0])) : dur * 0.5;
  return [r3(dur), r3(hit)];
};
// character → skill index → skill id (every chess variant)
const skillsOf = new Map();
for (const v of Object.values(chess)) {
  if (!v?.charId || !Array.isArray(v.skills)) continue;
  const m = skillsOf.get(v.charId) || new Map();
  for (const s of v.skills) if (s?.skillId && Number.isInteger(s.index)) m.set(s.index, s.skillId);
  skillsOf.set(v.charId, m);
}
/** The main attack ability of a mode (Attack / Common, as tools/assets/skillclips.mjs). */
const mainAbility = (mode) => {
  const abs = mode?.abilities || [];
  return abs.find((x) => /^(attack|common)$/i.test(x.name || '')) || abs.find((x) => /attack/i.test(x.name || '')) || abs[0] || null;
};
/** The round rule of a mode's attack: 'e' (each round on the clip's next attack event), a gap in s, or null (together). */
const ruleOf = (mode) => {
  // the main attack's, else the mode's other attack that fires in rounds (圣约送葬人's '1', 玛恩纳 S2's DoubleAttack)
  const busy = (x) => Array.isArray(x?.rounds) && (x.rounds[2] || x.rounds[1] > 0);
  const ab = busy(mainAbility(mode)) ? mainAbility(mode) : (mode?.abilities || []).find(busy);
  const r = ab?.rounds;
  if (!Array.isArray(r)) return null;
  if (r[2]) return 'e';
  return r[1] > 0 ? r3(r[1]) : null;
};
/** [dur, hit] + the round rule: [dur, hit, gap] or [dur, hit, 0, [strike times…]] (all the clip's attack events). */
const withRule = (e, name, c, rule) => {
  if (!c || rule == null) return c;
  if (rule !== 'e') return [...c, rule];
  const h = e.hits?.[name];
  return Array.isArray(h) && h.length > 1 ? [...c, 0, h.map(r3)] : c;
};
const add = (id, e) => {
  if (!e || !e.anims) return;
  const r = {};
  // the client's own fix (render/spine.js ROLE_FIX): 缪尔赛思's 流形 attacks as the figure
  const atkName = /token_10030_mlyss_wtrman/.test(id) && e.animations?.A_Attack ? 'A_Attack' : e.anims.attack?.loop;
  const bc = B.chars?.[id];
  const modeOf = (n) => bc?.modes?.[(bc.modeOrder || [])[n]] || null;
  const at = withRule(e, atkName, clip(e, atkName), ruleOf(bc?.modes?.Default || modeOf(0)));
  if (at) r.a = at;
  // [CUSTOM] (owner's request 2026-11-19) the game's speed limits of each clip (data/assets.json `scales`, tools/ofx/animscale.py;
  // shared/animScale.js): k.a for the attack, k.s[i] for a skill's clip
  const sc = e.scales || {};
  const k = { s: {} };
  if (at && sc[atkName] != null) k.a = sc[atkName];
  // [CUSTOM 2026-11-20] (owner's report: 灰毫's attacks played too fast) the melee strike of a mode that also shoots — a
  // 要塞's BlockedMeleeAttack / MeleeAttack, a 领主's Combat (render/ofx/battle.js meleeAbility): its own clip, so the
  // sim winds a melee swing up on that clip's strike frame (灰毫's Attack02: 1.467 s, strike 0.7 s), not the shot's
  const dm = bc?.modes?.Default || modeOf(0);
  const dab = dm?.abilities || [];
  const mel = dab.some((x) => x.proj) ? dab.find((x) => !x.proj && x.anim && /combat|melee/i.test(`${x.name || ''} ${x.anim || ''}`)) : null;
  const mc = mel && mel.anim !== atkName ? clip(e, mel.anim) : null;
  if (mc) { r.m = mc; if (sc[mel.anim] != null) k.m = sc[mel.anim]; }
  const sk = {};
  // skill index → its mode: the skill prefab's mode switch (bindings skills[id].modes), else the mode the game names
  // after it (S1, S2, S3 — 玛恩纳 S2, whose prefab switches by another route)
  const skillMode = (i) => {
    const sid = skillsOf.get(id)?.get(Number(i));
    const n = sid ? B.skills?.[sid]?.modes?.[0] : null;
    if (Number.isInteger(n)) return modeOf(n);
    return bc?.modes?.[`S${Number(i) + 1}`] || null;
  };
  const idxs = new Set([...(skillsOf.get(id)?.keys() || []), ...Object.keys(e.anims.skills || {}).map(Number)]);
  // a skill whose mode attacks in rounds but has no clip of its own (帕拉斯 S1): the attack clip with that mode's rule
  for (const i of idxs) {
    const rule = ruleOf(skillMode(i));
    const s = e.anims.skills?.[String(i)];
    if (rule != null && (!s || s.via === 'attack' || s.loop === e.anims.idle)) {
      const c = withRule(e, atkName, clip(e, atkName), rule);
      if (c) { sk[i] = c; if (sc[atkName] != null) k.s[i] = sc[atkName]; }
    }
  }
  const ruleOfSkill = (i) => ruleOf(skillMode(i));
  for (const [i, s] of Object.entries(e.anims.skills || {})) {
    if (!s || s.via === 'attack' || s.loop === e.anims.idle) continue;
    // ([CUSTOM 2026-12-01] (owner, with a clip of the game) 刺玫 S2 attacks with her Attack — the client's NORMAL_ATTACK_SKILLS
    // (render/skillAttack.js): its Skill clip only starts the skill, so the sim winds its attacks up on Attack as at other times)
    if (/^char_494_vendla$/.test(id)) continue;   // (and slot 0, the common 狂暴: no clip of its own)
    // the client's skill stances (render/spine.js withStances): a stance attacks with no clip of its own (the
    // normal attack's timing), a stance with its own <prefix>_Attack clip attacks with that one
    let loop = s.loop;
    // (the game's own attack clip of the skill — tools/assets/skillclips.mjs `official` — is no stance: 风笛 S3)
    // ([CUSTOM 2026-12-01] (owner: "fix executor s2 animation timing") 送葬人 S2's Skill_*_Loop IS his attack — the
    // client's ROLE_FIX `restHold` (render/spine.js) — so the sim winds up on it (strike 0.1 s, two shots), not on his
    // plain Attack (strike 0.533 s): the client stretched the loop to that wind-up, 0.2×, out of time with the shots)
    const restHold = /^char_279_excu$/.test(id) && /^Skill_(?:Right|Down|Up)_Loop$/.test(String(loop || ''));
    if (!restHold && !s.official && !s.idle && s.begin && /loop$/i.test(String(loop || ''))) {
      const prefix = String(loop).replace(/_?loop$/i, '');
      loop = [`${prefix}_Attack`, `${prefix}Attack`].find((n) => Object.hasOwn(e.animations || {}, n)) || null;
      if (!loop) continue;
    }
    const c = withRule(e, loop, clip(e, loop), ruleOfSkill(i));
    // [CUSTOM 2026-11-27] (owner: "her s1 movement looks very slow on base atk spd, maybe the minimum speed is skipped on
    // her by mistake somehow") a skill-prefab clip with no limits extracted takes those shared/animScale.js
    // CLIP_LIMITS_AS names (莎草's Skill_1: her Attack's)
    const lim = clipLimits(sc, id, loop);
    if (c) { sk[i] = c; if (lim != null) k.s[i] = lim; else delete k.s[i]; }
  }
  if (Object.keys(sk).length) r.s = sk;
  if (k.a != null || k.m != null || Object.keys(k.s).length) {
    r.k = {};
    if (k.a != null) r.k.a = k.a;
    if (k.m != null) r.k.m = k.m;
    if (Object.keys(k.s).length) r.k.s = k.s;
  }
  if (r.a || r.s) out[id] = r;
};
for (const [id, c] of Object.entries(a.chars || {})) add(id, c.spine?.front);
for (const [id, t] of Object.entries(a.tokens || {})) add(id, t.spine);
const body = `// shared/allyAttackClips.js — GENERATED by tools/gen-attack-clips.mjs from data/assets.json; do not edit.
// [CUSTOM] model id → { a: [attack clip duration, strike time], s: { skillIndex: [duration, strike time] } } (seconds);
// an attack of several rounds adds its official rule: [dur, hit, gap s] or [dur, hit, 0, [the clip's strike times]];
// m: the melee strike's clip of a model that also shoots ([CUSTOM 2026-11-20], 要塞 / 领主);
// k: the game's clip speed limits { a: range, m: range, s: { skillIndex: range } } (shared/animScale.js: [minScale, maxScale] | 'fixed').
export const ALLY_ATTACK_CLIPS = Object.freeze(${JSON.stringify(out)});
`;
writeFileSync(new URL('../shared/allyAttackClips.js', import.meta.url), body);
console.log(Object.keys(out).length, 'models', body.length, 'bytes');
