// shared/animScale.js — [CUSTOM] (owner's request 2026-11-19) the game's own fit of an attack clip to the attack interval.
//
// Decompiled from the game (GameAssembly, 2026-11-19):
//   AbstractAnimatedAbility.UpdatePlaybackSpeed — scale = attackTime / clipDuration, at least MIN_ANIM_SCALE (0.1), at most
//   the ability's _maxAnimScale when that is ≥ 0; the clip plays at 1 / scale.
//   ThreePartOneshotAnimation.InitAnimation — the same with its own _minAnimScale / _maxAnimScale (each only when ≥ 0).
//   An ability timed FROM_ANIMATION plays its clip at its own speed.
// The limits per clip come from each operator's battle prefab (tools/ofx/animscale.py → data/assets.json `scales` →
// shared/allyAttackClips.js `k`): [minScale, maxScale] (-1 = none) or 'fixed'. 水月's attacks ([0.1, 1]) never play slower
// than their own speed; 德克萨斯's ([-1, -1]) always fill the interval.

/**
 * [CUSTOM 2026-11-27] (owner: "her s1 movement looks very slow on base atk spd, maybe the minimum speed is skipped on her
 * by mistake somehow") A skill clip played by an ability of the skill's own prefab (battle/prefabs/[uc]skills.ab, which
 * tools/ofx/animscale.py does not read: it scans the charpacks only, so the clip has no limits in data/assets.json and
 * fell to the old 0.35–4 display window — 莎草's Skill_1, 1.567 s, played at 0.55× on her 2.85 s interval while her
 * Attack played at 1×) whose ability is a copy of the model's attack — the same clip length and strike frame, the same
 * cast effect and projectile (public/assets/ofx/_bindings.json skills.skchr_papyrs_1 vs chars.char_4139_papyrs) — takes
 * the attack clip's limits [ASSUMED: the skill prefab's _maxAnimScale is not extracted; MIN_ANIM_SCALE 0.1 applies to
 * every AbstractAnimatedAbility anyway]. Model id → { skill clip: the clip whose limits it takes }.
 */
// [CUSTOM 2026-11-27] (owner: "same bug elsewhere, yes fix those too") the other skill-prefab clips that mirror their
// model's attack clip — the same length (±0.05 s), a strike within 0.15 s of the attack's, the skill replacing that attack
// (an AUTO "next attack" or a skill whose attacks it reshoots, its projectile the attack's or its skill variant). The
// skill-prefab clips that do not mirror the attack keep the display window (test/content/custom-papyrs-audit.test.js
// lists them with the reason).
export const CLIP_LIMITS_AS = Object.freeze({
  char_4139_papyrs: Object.freeze({ Skill_1: 'Attack' }),
  char_1039_thorn2: Object.freeze({ Skill: 'Attack', Skill_2: 'Attack' }),       // 1.5 s each
  char_1046_sbell2: Object.freeze({ Skill: 'Skill_2_Attack' }),                   // 2 s; his attack clip is Skill_2_Attack
  char_1047_halo2: Object.freeze({ Skill_2: 'Attack' }),                          // 1.9 s
  char_245_cello: Object.freeze({ Skill_1: 'Attack' }),                           // 1.6 s
  char_332_archet: Object.freeze({ Skill_1: 'Attack' }),                          // 1.2 s, [0.1, -1]
  char_4010_etlchi: Object.freeze({ Skill_1: 'Attack' }),                         // 1.333 s, [0.1, -1]
  char_4026_vulpis: Object.freeze({ Skill_1: 'Attack' }),                         // 1.5 s
  char_4042_lumen: Object.freeze({ Skill_1: 'Attack' }),                          // 1.333 s
  char_4054_malist: Object.freeze({ Skill_2: 'Attack' }),                         // 1.3 s, [0.1, -1]
  char_4058_pepe: Object.freeze({ Skill_1: 'Attack' }),                           // 1.8 s, [0.1, -1]
  char_4079_haini: Object.freeze({ Skill_1: 'Attack' }),                          // 1.6 s
  char_4082_qiubai: Object.freeze({ Skill_2: 'Attack' }),                         // 1.167 s, [0.1, -1]
  char_4116_blkkgt: Object.freeze({ Skill_1: 'Attack' }),                         // 1.333 s vs 1.3 s, [0.1, -1]
  char_4122_grabds: Object.freeze({ Skill_1: 'Attack' }),                         // 1.667 s
  char_4151_tinman: Object.freeze({ Skill: 'Attack', Skill_2: 'Attack' }),        // 1.5 s each
  char_4163_rosesa: Object.freeze({ Skill_1: 'Attack' }),                         // 1.833 s
  char_423_blemsh: Object.freeze({ Skill_1: 'Attack' }),                          // 1.2 s, [0.1, 2]
  char_446_aroma: Object.freeze({ Skill_1: 'Attack' }),                           // 2.9 s
});

/**
 * [CUSTOM 2026-11-27] (owner: "I think pinecone s1 also isn't using the lower limit for animation speed. Her shot looks
 * pretty slow. Investigate") the limits the skill's own ability gives its clip, read from the skill prefabs
 * (battle/prefabs/[uc]skills.ab, the ability's _animKey / _timeMode / _maxAnimScale — AbstractAnimatedAbility.TimeMode
 * FROM_ATTACK_SPEED 0, FROM_ANIMATION 1), for the roster's skill clips that have none of their own and no CLIP_LIMITS_AS:
 *   - FROM_ANIMATION → 'fixed' (the clip at its own speed). Only 松果 S1 here: skchr_pinecn_1 is a one-shot (立即…进行一次
 *     攻击) whose Skill_1 (1.3 s, strike 0.467) played at 0.57× on her 2.3 s interval (wind 0.826 s); the other
 *     roster FROM_ANIMATION skill clips (德克萨斯 S2, 焰影苇草 S2, 纯烬艾雅法拉 S2, 忍冬 S2, 妮芙 S2) are one-shot casts too
 *     (FROM_ANIMATION_CASTS below).
 *   - FROM_ATTACK_SPEED → [MIN_ANIM_SCALE 0.1, _maxAnimScale] (-1: none): a max of 1 is "never slower than its own speed"
 *     (the lower limit 松果's S1 was missing — 攻城·浊心斯卡蒂 …), the rest fill the interval as before but without the
 *     0.35 floor of the display window.
 */
export const SKILL_CLIP_LIMITS = Object.freeze({
  char_1019_siege2: Object.freeze({ Skill_1: Object.freeze([0.1, 1]) }),                                   // skchr_siege2_1
  char_1045_svash2: Object.freeze({ Skill_2: Object.freeze([0.1, 1]) }),                                   // skchr_svash2_2
  char_206_gnosis: Object.freeze({ Skill: Object.freeze([0.1, 1]), Skill_2: Object.freeze([0.1, -1]) }),   // skchr_gnosis_1, _2
  char_222_bpipe: Object.freeze({ Skill: Object.freeze([0.1, -1]) }),                                      // skchr_bpipe_2
  char_264_f12yin: Object.freeze({ Skill: Object.freeze([0.1, -1]) }),                                     // skchr_f12yin_1
  char_294_ayer: Object.freeze({ Skill_1: Object.freeze([0.1, -1]) }),                                     // skchr_ayer_1
  char_332_archet: Object.freeze({ Skill_2: Object.freeze([0.1, -1]) }),                                   // skchr_archet_2
  char_4036_forcer: Object.freeze({ Skill: Object.freeze([0.1, -1]) }),                                    // skchr_forcer_2
  char_4039_horn: Object.freeze({ Skill_1_A: Object.freeze([0.1, 1]) }),                                   // skchr_horn_1
  char_4042_lumen: Object.freeze({ Skill_2: Object.freeze([0.1, 1]) }),                                    // skchr_lumen_2
  char_4116_blkkgt: Object.freeze({ Skill_2: Object.freeze([0.1, -1]) }),                                  // skchr_blkkgt_2
  char_4211_snhunt: Object.freeze({ Skill_1: Object.freeze([0.1, -1]) }),                                  // skchr_snhunt_1
  char_440_pinecn: Object.freeze({ Skill_1: 'fixed' }),                                                    // skchr_pinecn_1
  // [CUSTOM 2026-11-27] (owner: "For those 5 yes fix") the other roster FROM_ANIMATION skill clips — each a one-shot cast
  // (the data: 剑雨 / 枯荣共息's cast / 云霭荫佑 / 坠刃拷问 立即…, 怵然震爆 一次…), at their own speed; the casts that are
  // no attack hold the operator's attacks for the clip (FROM_ANIMATION_CASTS)
  char_102_texas: Object.freeze({ Skill: 'fixed' }),                                                       // skchr_texas_2
  char_1020_reed2: Object.freeze({ Skill_2: 'fixed' }),                                                    // skchr_reed2_2
  char_1016_agoat2: Object.freeze({ Skill_2: 'fixed' }),                                                   // skchr_agoat2_2
  char_4026_vulpis: Object.freeze({ Skill_2: 'fixed' }),                                                   // skchr_vulpis_2
  char_4146_nymph: Object.freeze({ Skill_2: 'fixed' }),                                                    // skchr_nymph_2
  // ([CUSTOM 2026-12-01] (owner, with a clip of the game: "S2 plays the same attack animation as normal attack, with a skill
  // start animation that plays very very fast") 刺玫's Skill clip is no attack: skchr_vendla_2 switches no mode (its attacks
  // stay her Attack) and plays Skill once as it starts — render/skillAttack.js NORMAL_ATTACK_SKILLS; the 2026-11-30 limits here,
  // made for Skill as her S2 attack, are gone)
});

/**
 * [CUSTOM 2026-11-27] (owner: "For those 5 yes fix" — the skills whose attack interval comes from the animation length)
 * FROM_ANIMATION skills cast without an attack of their own: the ability lasts its clip at 1×, so the operator attacks
 * again only once the clip has played (server/sim/skills.js _holdForCast; 德克萨斯's kit already held 剑雨's 2.167 s).
 * 松果 S1 and 妮芙 S2 are attacks: their wind-up is the clip at 1× instead.
 */
export const FROM_ANIMATION_CASTS = Object.freeze(new Set(['skchr_texas_2', 'skchr_reed2_2', 'skchr_agoat2_2', 'skchr_vulpis_2']));

/**
 * [CUSTOM 2026-11-27] The game's limits of a model's clip: its own (data/assets.json `scales`), else those CLIP_LIMITS_AS
 * names for it, else its skill ability's (SKILL_CLIP_LIMITS), else null.
 * @param {Record<string, any> | null | undefined} scales
 * @param {string | null | undefined} model model id (char_4139_papyrs)
 * @param {string} clip
 */
export function clipLimits(scales, model, clip) {
  const own = scales ? scales[clip] : null;
  if (own != null) return own;
  const as = model ? CLIP_LIMITS_AS[model]?.[clip] : null;
  if (as && scales && scales[as] != null) return scales[as];
  return (model && SKILL_CLIP_LIMITS[model]?.[clip]) ?? null;
}

/**
 * The speed the game plays an attack clip at, or null when the clip has no official limits (the caller keeps its own rule).
 * @param {[number, number] | 'fixed' | null | undefined} range
 * @param {number} dur clip seconds
 * @param {number} interval attack interval (game s)
 * @returns {number | null}
 */
export function officialClipSpeed(range, dur, interval) {
  if (range === 'fixed') return 1;
  if (!Array.isArray(range) || !(dur > 0) || !(interval > 0)) return null;
  let s = interval / dur;
  const [lo, hi] = range;
  if (Number.isFinite(lo) && lo >= 0) s = Math.max(s, lo);
  if (Number.isFinite(hi) && hi >= 0) s = Math.min(s, hi);
  return s > 0 ? 1 / s : null;
}
