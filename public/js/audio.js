// Audio manager (Web Audio): BGM per phase, UI SFX, per-unit battle SFX, operator battle voice. Never throws.
//
// Sources: data/assets.json → audio (docs/ASSETS.md):
//   bgm { lobby, prep, combat, combatAlts?: [ {intro?, loop}, … ], boss: { intro?, loop } },
//   bossBgm { [bossId]: { intro?, loop } },
//   voice { [charId]: { start, faceEnemy, select, place, skill1…skill4, squad, squadFirst, result*, gacha } },
//   voiceJp / voiceEn / voiceKr / voiceNative { [charId]: { …the same slots } } (日本語 / English / 한국어 / the
//   operator's own-language dub; settings 语音语言 and the per-operator override; see voiceLine / VOICE_TREES),
//   sfx.ui { click, buy, sell, refresh, freeze, levelup, merge, equip, ready, timer, yourTurn, … },
//   sfx.battle { deploy, tokenDeploy, charDie, tokenDie?, enemyDie, enemyHit, heal, killCoin, … },
//   sfx.units { [charId|tokenId|enemyId]: { attack?, hit?, skill?, die?, born?, mix?: { [role]: { p?, vol? } } } }.
//
// - The AudioContext is created on the first user gesture (pointerdown/keydown/touchend), so browsers
//   never block or warn; everything requested before that is remembered (BGM) or dropped (SFX).
// - Channels: master → { bgm, sfx, voice } gains; volumes from settings (0..1) + mute. Tab hidden ⇒ suspend.
// - BGM: `intro` then `loop` (1 s crossfade); switching tracks fades out/in (0.8 s). The same loop URL
//   keeps playing across phases (prep and combat share a track). While the music is silent — muted, or the BGM volume
//   at 0 — no track is downloaded (≈ 14 MB a match): the wanted one is remembered, another one playing stops, and the
//   track the screen wants then starts once the music is audible again (`setVolumes`; host bandwidth, layer 0).
// - 开战 BGM: `bgm.combatAlts` are the mode's own battle tracks (塞壬唱片 骑士之日 / 无畏者). The track is fixed per
//   round, not drawn: 无畏者 through rounds 1–7 and 骑士之日 from round 8 on (`combatTrackFor`, the official
//   schedule), so every client of a match hears the same one, a fight never switches track halfway through and the
//   联防 that follows a 作战 keeps its round's track.
// - 干员战斗语音 (`audio.voice`, user request): an operator says the official line of the moment it is in —
//   行动出发 start, 行动开始 faceEnemy, 部署 place, 作战中1-4 skillN and the settlement's 结算 result* (battle-only),
//   and 选中干员 select whenever the player taps an operator — in the prep, the shop and the hand too (the owner's
//   request of 2026-10-08 「添加一下干员点击上去的语气一样的语音」, which lifts 2026-10-03's 「整备阶段不需要干员语音」 for
//   this line only). Voices are seconds long and a battle deploys eight
//   operators, then fires dozens of skills, so they run on their own channel (own gain, settings 干员语音) through
//   VoiceGate: one line at a time, a global gap, a per-unit per-slot cooldown, and a higher-priority line taking the
//   channel over — the official scheduling of `audio_data.json battleVoice.voiceTypeOptions` (a tap's 选中 line skips
//   the gap: VOICE_TAP_SLOTS). Dubs: 中文 `audio.voice` (default), 日本語 `audio.voiceJp`, English `audio.voiceEn`,
//   한국어 `audio.voiceKr` and the operator's own-language dub `audio.voiceNative` (settings 语音语言, the 本土语言
//   switch and the per-operator override; not tied to the interface language). A line the chosen tree or the host
//   lacks falls back to the Chinese file of the same name (voiceLine).
// - Battle SFX from `b.ev` tuples (`handleBattleEvents`): attack / hit use their official bank's maxSoundAllowed,
//   popOldest, and the played file's minPitch / maxPitch / delay (audio_data.json, #680). Aliases share a pool; distinct
//   banks sharing a file do not. [ASSUMED] The remake's MAX_VOICES ceiling (none since 2026-11-23), 160 ms per-unit cooldown and 45 ms per-URL
//   gap remain on top to guard high game speeds; sounds without pool metadata keep the legacy two-copy cap.
//   A `['skill', id, 1]` that arrives before its
//   unit is known is held and played once the unit is tracked (`pendingSkill`): a unit that casts inside its own deploy
//   tick emits that first cue before its `['spawn', unitInfo]`, and dropping it left the one cast silent while every
//   later one played (GitHub PR #292 by @LimitlessHPPK).
// - Impact sounds (user playtest #4 item 6): a 'dmg' plays the `hit` sound of the unit whose hostile attack ('atk' on a
//   unit of the other side) aimed at the target — once, within IMPACT_WINDOW_MS, and only for phys / arts / true damage.
//   A heal "attack" ('atk' of a healer on an ally, chain heals) never makes the healer the author of the next damage
//   on that ally (纯烬艾雅法拉's heals made every later hit on a healed ally ring her impact sound), element gauge fills
//   and DoTs play none, and a chain bounce ('chain' / 'chainHeal': its first id is the previous target) plays no attack
//   sound of that target. An operator's attack / hit sound that is a skill-mode file of its own (official names end in
//   `_n` for the normal attack, `_d` / `_h` / `_s` for its skill modes — the manifest picked 纯烬艾雅法拉's S3 impact
//   p_imp_gtshpbrnch_s as her `hit`) never plays for a normal attack (normalAttackSfx).
// - The attack sound of the RUNNING skill (`attacks`, 技能1 / 2 / 3 = `_d` / `_h` / `_s`): an operator whose every attack
//   belongs to a skill mode has no normal attack bank at all — 司霆惊蛰 (解放者: she only attacks while a skill runs) was
//   completely silent when she attacked (report 「三技能攻击没有音效」). The manifest then carries that mode's own file
//   per skill index (`attacks`, tools/assets/audio.mjs pickModeAttacks) and it plays while the skill is active, from the
//   `['skill', id, 1]` / `0` events; a unit with a normal bank too (能天使 S2 过载模式, 史尔特尔 S2) keeps that bank
//   outside the skill. Being the official file of that very skill, it is not the normalAttackSfx case above.
// - …and its impact (`hits`): a mode's swing is not always the whole difference — 赤刃明霄陈 S3's slashes swing
//   p_atk_hljdswd_s AND land p_imp_hljdswd_s, while her normal attack uses p_atk_hljdswd_n / p_imp_hljdswd_n
//   (report 「开启三技能后斩击音效应该和普通攻击不一样」). Same mechanism and the same window: the `hit` of an attack
//   aimed while the skill ran — the attacker's state travels with `lastAttacker`.
// - The official bank mix of a unit's own attack / hit / die / born sound (`mix`, tools/assets/audio.mjs bankMix; community
//   report #30): it plays with chance `p` — 猎狗pro / 深池侦察犬's attack bank is 80 % silence, so they bark on about one
//   attack in five (never replaced by the generic enemy sound) — at its base gain × `vol`, capped at 1: an official volume
//   below 1 is quieter (妖怪's 0.7), none is louder than before (unitGain).
// - Deaths/deployments follow the official per-class defaults (unitSoundClass): only operators play the
//   operator-knocked-down sound; summons use the token sounds; a summon used up by its own effect (fx `consumed`,
//   香槟炸弹) plays its impact sound instead of a death sound.
// - A prep piece that plays its Start clip again (render/units.js land(), PR #416: the round start's replay of the own
//   board, a purchase, a move onto or across the board) makes its battle deploy sound once (`deployCue`): the same file
//   and gain through the SFX channel's volume and mute, in its own voices (LAND_VOICES) instead of the battle limiter —
//   a full pool hands the oldest landing's voice to the newest, so every piece of the chain is heard.
// - Buffers are fetched once and cached (LRU); failed fetch/decode ⇒ silent (logged once as a warning). A cosmetic
//   plugin's sound that fails (DESIGN §32 P1a) is reported (`onFailed`, main.js: the cosmetic layers — its entry falls
//   back to the art beneath it) and the entry the manifest names then plays instead, once: the BGM track, the voice line
//   of the same slot, the same UI / battle / unit sound, the bond cue (`fellBack`). When the manifest changes under the music (a room's
//   set arriving, a personal plugin switched — main.js), the screen's track plays again if its URLs changed
//   (`refreshBgm`; the same loop keeps playing).
//
// `bgmKeyFor(route, pub)` picks the track for the current screen/phase (main.js calls `audio.install()`,
// which follows the store).

import { sanitizeVoiceOverrides, voiceLangFor, VOICE_LANGS, VOICE_TREES, VOICE_PICKS } from './voicePrefs.js';
export { VOICE_TREES } from './voicePrefs.js';
import { PHASE } from '../../shared/constants.js';
import { mediaUrl } from './media.js';
import { unhashedUrl } from '../../shared/assetPaths.js';

// [CUSTOM] (user request 2026-10-13) was 8, then 32 — [CUSTOM 2026-11-23] (owner: "remove the sound cap") no ceiling on the
// battle's voices: every sound plays, each bank still held to its own official maxSoundAllowed / popOldest
const MAX_VOICES = Infinity;
// [ASSUMED] Remake anti-spam intervals, retained at high game speeds; not official audio pool parameters (#680).
// [CUSTOM 2026-12-05] (owner: "remove all fixed limits from the game that are listed in settings") both were listed in 设置「画面预设」 and are
// now 0 (were 160 / 45 ms): no gap between one unit's sounds or between copies of one file; the limiter keeps the mechanism
const UNIT_COOLDOWN_MS = 0;
const URL_GAP_MS = 0;
const LAND_DEDUP_MS = 160;
/** [CUSTOM 2026-12-09] the mix limiter (AudioManager install): above −3 dBFS the mix is held down hard (20:1, no knee,
 * 3 ms attack — fast enough to catch a crowded volley's peaks) and let back over 250 ms; below it, nothing changes */
const MIX_LIMIT = Object.freeze({ threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.25 });   // the landing sounds' own once-per-landing guard (_playLanding)
const MAX_PER_URL = 2;
/**
 * [CUSTOM] Priority sounds — an operator knocked out, a leader dying, a skill starting, an operator deployed — are the
 * cues a crowded fight must not swallow: they may use PRIORITY_EXTRA voices beyond MAX_VOICES, up to PRIORITY_PER_URL
 * copies of one sound, and skip the per-URL gap (two operators falling in the same tick both play). The unit cooldown
 * still holds.
 */
const PRIORITY_EXTRA = 4;
/**
 * [CUSTOM] Per-operator fixes over the manifest's unit sounds (data/assets.json audio.sfx.units), merged role by role
 * (null removes a role):
 *  - 空弦 S3: her rapid-fire swing file was in the S3 impact slot.
 *  - 缄默德克萨斯: the manifest had her swing file (p_atk_reticentsword_n) as her impact, at the bank's double volume, no
 *    swing at all, and her S2 impact file as her S2 swing — the swing is the swing again, S2's impact file its impact.
 */
const SFX_FIX = Object.freeze({
  // [CUSTOM] (user report 2026-10-14) skills whose official start sound is an ON_ABILITY_START.<skillId> bank (not
  // ON_SKILL_START), which tools/assets/audio.mjs skips: they rang the generic activation sound. Keyed by the chess
  // piece's skill slot. 小满 S2 乡音沉沉 also gets its own impact (projectile_chr_grabds_s2 → p_imp_cteflt_h).
  char_4122_grabds: Object.freeze({
    skills: Object.freeze({ 1: '/assets/audio/sfx/player/p_skill/p_skill_ctefltpn.mp3' }),
    hits: Object.freeze({ 1: '/assets/audio/sfx/player/p_imp/p_imp_cteflt_h.mp3' }),
  }),
  // [CUSTOM] (user report 2026-10-14) skill-mode attack banks whose files carry no _d/_h/_s letter (tools/assets/audio.mjs
  // pickModeBanks skips them): 宴 S2's impact (ON_ABILITY_HIT…attack.2 → p_imp_darksword_n), 拉普兰德 S2's swing
  // (attack.1 → p_atk_katanawave_n), 伊内丝 S2's swing (attack.1 → p_atk_insasn_h_2)
  // [CUSTOM] (owner's report 2026-11-04) 帝国炮火先兆者 / 中枢先兆者: the ability's hit IS the shot (its shell lands 3 s
  // later without a source, so no damage ever rang it): ON_ABILITY_HIT …attack (e_atk_energyshotcast) rings with the
  // attack — it played the generic enemy hit before. The lock beep and the landing are named by the sim (enemies/fly.js).
  enemy_1112_emppnt: Object.freeze({ attack: '/assets/audio/sfx/enemy/e_atk/e_atk_energyshotcast.mp3', pools: Object.freeze({ attack: 'battle.ON_ABILITY_HIT.enemy_1112_emppnt.attack' }), hit: null }),
  enemy_1112_emppnt_2: Object.freeze({ attack: '/assets/audio/sfx/enemy/e_atk/e_atk_energyshotcast.mp3', pools: Object.freeze({ attack: 'battle.ON_ABILITY_HIT.enemy_1112_emppnt_2.attack' }), hit: null }),
  char_337_utage: Object.freeze({ hits: Object.freeze({ 1: '/assets/audio/sfx/player/p_imp/p_imp_darksword_n.mp3' }) }),
  // [CUSTOM] (owner's report 2026-11-10 "op:for gun normal attack sounds off, theres no water splash sound like game")
  // 假想敌：铳's attack is three banks: ON_ABILITY_START …attack.0 (e_atk_mchntr_n_u, the wind-up — the manifest's
  // `attack`), ON_ABILITY_ON …attack.0 (e_atk_mchntrfr_n_u, the shot going off — missing) and ON_PROJECTILE_HIT
  // projectile_enemy_achunt (e_imp_mchntr_n_u, the manifest's `hit`). `fire` rings the shot at the strike.
  enemy_9017_achunt: Object.freeze({ fire: '/assets/audio/sfx/enemy/e_atk/e_atk_mchntrfr_n_u.mp3' }),
  enemy_9017_achunt_2: Object.freeze({ fire: '/assets/audio/sfx/enemy/e_atk/e_atk_mchntrfr_n_u.mp3' }),
  char_140_whitew: Object.freeze({ attacks: Object.freeze({ 1: '/assets/audio/sfx/player/p_atk/p_atk_katanawave_n.mp3' }) }),
  char_4087_ines: Object.freeze({ attacks: Object.freeze({ 1: '/assets/audio/sfx/player/p_atk/p_atk_insasn_h_2.mp3' }) }),
  char_102_texas: Object.freeze({ skills: Object.freeze({ 1: '/assets/audio/sfx/player/p_skill/p_skill_swordrain.mp3' }) }),
  // [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong sound") 雪猎: the manifest's `skill`
  // (b_char_atkboost) is her S2's own ON_SKILL_START.skchr_snhunt_2 — S1 强力击·β型 has no ON_SKILL_START bank (only its
  // ability's ON_ABILITY_START / _ON, rung with its shot) and rang S2's activation: S2 keeps it, S1 has none
  char_4211_snhunt: Object.freeze({ skill: null, skills: Object.freeze({ 1: '/assets/audio/sfx/battle/b_char/b_char_atkboost.mp3' }) }),
  char_4191_tippi: Object.freeze({ skills: Object.freeze({ 1: '/assets/audio/sfx/player/p_skill/p_skill_pmtjtckp.mp3' }) }),
  // 凛御银灰 (user report 2026-10-31): her S3's own start sound (ON_SKILL_START.skchr_svash2_3 → p_skill_snwlprdg_s), which
  // the manifest lacks; it had her S2 cast sound (p_skill_snwlprdg_h) in this slot, and S2 had none. Her S2's sounds — its
  // official ON_ABILITY_* banks — are named by the sim on the slash (kits/ops chess_char_5_14-svash2.js)
  char_1045_svash2: Object.freeze({ skills: Object.freeze({ 2: '/assets/audio/sfx/player/p_skill/p_skill_snwlprdg_s.mp3' }) }),
  // 空弦 (Archetto) S3: her rapid-fire swing (p_atk_archet_s) sat in the S3 impact slot — it is her S3 swing; S3's impacts
  // are her normal ones
  char_332_archet: Object.freeze({
    attacks: Object.freeze({ 2: '/assets/audio/sfx/player/p_atk/p_atk_archet_s.mp3' }), hits: null,
  }),
  char_1028_texas2: Object.freeze({
    attack: '/assets/audio/sfx/player/p_atk/p_atk_reticentsword_n.mp3', hit: null,
    attacks: null, hits: Object.freeze({ 1: '/assets/audio/sfx/player/p_imp/p_imp_reticentsword_h.mp3' }), mix: null,
  }),
});
/**
 * [CUSTOM] Roles of the official sound table (_unitsfx.json, tools/assets/unitsfx.py) that a skill's own ability does not
 * have: the table adds a skill ability's banks to its mode's attack banks, so the normal attack's leak in. By operator
 * and skill number (1-based, `_officialOf`). 古米 S1 备用军粮 (user report 2026-10-31): its heal is the ability
 * skchr_sunbr_1, whose only bank is ON_ABILITY_ON (p_atk_heal_n, the heal sound) — her frying-pan impact
 * (ON_ABILITY_HIT.char_196_sunbr.attack, p_imp_pot_n) is her normal attack's and rang on every S1 heal.
 */
const OFFICIAL_DROP = Object.freeze({
  char_196_sunbr: Object.freeze({ 1: Object.freeze(['hit']) }),
  // [CUSTOM] (owner's report 2026-11-10) 缄默德克萨斯 S3: her normal attack in the S3 mode fires no projectile (bindings
  // modes.S3: Attack, cast / hit only) — the table's `proj` (p_imp_reticentsword_s) is her S3 rain swords' landing
  // (battle.ON_PROJECTILE_HIT.projectile_chr_texas2_s3_sword_rain), which the sim now names on each sword (kit fx 'ofx' sfx)
  char_1028_texas2: Object.freeze({ 3: Object.freeze(['proj']) }),
});
/**
 * [CUSTOM] (owner's report 2026-11-11: "for vigil s3 … the deep boom keeps playing every shot, which is wrong") attacks of
 * several hits whose official projectile-hit bank belongs to ONE of their projectiles: the impact rings once per attack,
 * not once per hit. By operator and skill number (1-based, `_officialOf`). 伺夜 S3: each of its Attack_A / _B / _C fires
 * projectile_chr_vigil_s3_1 + _s3_2 + _s3_3 (bindings modes.S3) and only _s3_1 has an ON_PROJECTILE_HIT bank
 * (p_imp_vwgun_h); its three hits (三连击, 'atk' e[4] 3) rang it three times stacked, and its 领袖的尊严 bonus once more.
 */
const OFFICIAL_PROJ_ONCE = Object.freeze({
  char_427_vigil: Object.freeze({ 3: true }),
});
/**
 * [CUSTOM] (owner's report 2026-11-05: 星熊's S3 had no sound) skills whose running attacks ARE the skill's own ability
 * (no mode of their own, so the official table keeps the normal attack's banks for them): by operator and skill number
 * (1-based, `_officialOf`), the roles replaced by the skill ability's named banks (_unitsfx.json `named`; null = none).
 * 星熊 S3 力之锯: the shield saw is skchr_hsguma_3's own loop (bindings skills.skchr_hsguma_3: Skill_Begin / Skill_Loop,
 * hit hsguma_skill_03_hit) — ON_ABILITY_ON p_aoe_shieldatk_n as it cuts, ON_ABILITY_HIT p_imp_arrow_h on each enemy; its
 * ON_ABILITY_START (b_char_atkboost) is the activation the table already has (`act`), no swing sound of the normal attack.
 */
const OFFICIAL_SKILL_ATTACK = Object.freeze({
  char_136_hsguma: Object.freeze({ 3: Object.freeze({ start: null, on: 'battle.ON_ABILITY_ON.skchr_hsguma_3', hit: 'battle.ON_ABILITY_HIT.skchr_hsguma_3' }) }),
  // [CUSTOM] (owner's report 2026-11-18: "Pinecone doesn't look and sound right") 松果 S1 RMA长钉: the spike is the skill's
  // own shot (kit: its pending attack, Skill_1's strike) and its sound is that ability's hit bank —
  // battle.ON_ABILITY_HIT.skchr_pinecn_1, p_atk_staplegun_h 0.2 s after the strike, alone: the table rang it at the press
  // (`act`) and the normal attack's p_atk_staplegun_n at the strike
  char_440_pinecn: Object.freeze({ 1: Object.freeze({ act: null, hit: 'battle.ON_ABILITY_HIT.skchr_pinecn_1' }) }),
  // [CUSTOM 2026-12-19] (owner: "does gnosis s2 have a wind up?" → "yes") 灵知 S2 零度爆发: the burst is the skill's own
  // attack (sim kit: its pending attack, Skill_2's strike) — its swing battle.ON_ABILITY_ON.skchr_gnosis_2
  // (p_atk_iceprick_h) on the strike, not at the press (the table's `act`), and its hit bank ON_ABILITY_HIT.skchr_gnosis_2
  // (p_imp_iceprick_h, 0.1 s after) on each enemy, which the kit rang itself at the press
  char_206_gnosis: Object.freeze({ 2: Object.freeze({ act: null, on: 'battle.ON_ABILITY_ON.skchr_gnosis_2', hit: 'battle.ON_ABILITY_HIT.skchr_gnosis_2' }) }),
  // [CUSTOM 2026-11-22] (owner: "ulpianus s3 assets gfx sfx audit") 乌尔比安 S3: after the anchor he fights in his
  // S3_Respawn_A mode (skchr_ulpia_3's RespawnEnd: RespawnCharacter — in place when the anchor took his own tile), the
  // 4th of his modes: battle.ON_ABILITY_START / _HIT.char_4145_ulpia.attack.3 (p_atk_wtrbatnchr / p_imp_wtrbatnchr), not
  // the S3 mode's attack.2 the table gives; the anchor's landing (ON_PROJECTILE_REACH) rings with the kit's anchor fx, not
  // with his strikes
  char_4145_ulpia: Object.freeze({ 3: Object.freeze({ start: 'battle.ON_ABILITY_START.char_4145_ulpia.attack.3', hit: 'battle.ON_ABILITY_HIT.char_4145_ulpia.attack.3', reach: null }) }),
});
/**
 * [CUSTOM 2026-12-06] (owner: "I think kazemaru is missing something check vfx sfx") a 傀儡师 fighting as her 替身 (sim fx
 * 'substitute' form 'doll' until the 'swap' back): her attack is her Stand mode's ability (bindings chars[…].modes.Stand,
 * the 2nd of her modes) and rings its own bank — 风丸: battle.ON_ABILITY_ON.char_4016_kazema.attack.1
 * (p_imp_brightensword_h, the 替身's sound); she rang her own normal swing (…attack, p_imp_brightensword_n). 归溟幽灵鲨's
 * Stand mode has no bank of its own (her normal attack's stay).
 */
const DOLL_ATTACK = Object.freeze({ char_4016_kazema: 'battle.ON_ABILITY_ON.char_4016_kazema.attack.1' });
/**
 * [CUSTOM 2026-12-06] (the same report) a summon whose appearance rings a bank of its own (sim fx 'summon' `token`): 风丸's
 * S2 替身 — its talent kazema_standin[damage] fires as it comes (the 折纸生花 burst), battle.ON_ABILITY_START.
 * token_10022_kazema_shadow.T.1 (p_skill_brightenswordborn_token), as her own switch rings …char_4016_kazema.T.1 (the kit's
 * fx). It rang only the generic token deployment.
 */
const SUMMON_SFX = Object.freeze({ token_10022_kazema_shadow: 'battle.ON_ABILITY_START.token_10022_kazema_shadow.T.1' });
/** Mode suffix of a skill's own files by skill slot (official naming: _d / _h / _s = 技能1 / 2 / 3). */
const SKILL_MODE_SUFFIX = ['_d', '_h', '_s'];
/** A unit's sound table with SFX_FIX applied. */
function unitSfx(manifest, defId) {
  const u = manifest?.audio?.sfx?.units?.[defId];
  const fix = SFX_FIX[defId];
  if (!fix) return u;
  const out = { ...(u || {}) };
  for (const [k, v] of Object.entries(fix)) { if (v === null) delete out[k]; else out[k] = v; }
  return out;
}
// ---- [CUSTOM 2026-11-28] (owner: "Continue with voice and sound effects that accompany the outfits") --------------
// An outfit can bring its own sounds, its own voice set and voiced sounds (tools/local-extract/skin_audio.py: the local
// manifest's chars[charId].skins[skinId].sfx / .voice, chars[charId].voiceFx). They are PATCHES — the difference between
// the game's tables with the outfit's banks swapped in and the plain ones — laid over the tables this file already
// reads, so every fix above stays. A tracked unit carries a SOUND ID: its model id, or the outfit it wears
// (`<charId>@<outfit>`); unit(), _officialOf() and the deploy / death sounds take that id.
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** A tracked unit's sound id (`snd`; a unit tracked by hand — tests — has its model id only). */
const sndOf = (u) => u?.snd ?? u?.def;
/** The operator of a sound id: an outfit's id is `<charId>@<outfit>`, any other id is itself. */
export const soundChar = (id) => { const i = typeof id === 'string' ? id.indexOf('@') : -1; return i > 0 ? id.slice(0, i) : id; };
/** The outfit record a sound id names (manifest chars[charId].skins[skinId]), or null. */
export function outfitOf(manifest, id) {
  const charId = soundChar(id);
  const rec = charId !== id ? manifest?.chars?.[charId]?.skins?.[id] : null;
  return isObj(rec) ? rec : null;
}
/** A patch over a table: nested objects key by key, anything else replaces, null removes the entry. Nothing is mutated. */
export function layered(base, patch) {
  if (!isObj(patch)) return patch === undefined ? base : patch;
  const out = isObj(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = isObj(v) ? layered(out[k], v) : v;
  }
  return out;
}
/** One of a sound's takes (a voiced bank has several: 浊心斯卡蒂's song), or the sound itself. */
export const oneOf = (v, random = Math.random) => (Array.isArray(v) ? (v.length ? v[Math.min(v.length - 1, Math.floor(random() * v.length))] : null) : v);
/**
 * The dubs an outfit's own voice set falls back to when it is not recorded in the wanted one — 日本語, then English (the
 * two an EN install holds; the other voice packs are downloaded when chosen in the game's settings) — before the
 * operator's own voice.
 */
export const OUTFIT_DUBS = Object.freeze(['jp', 'en']);
/**
 * The dub an outfit's voice set (`skins[id].voice`: { id, <dub>: { slot: url | [urls] }, fx }) is heard in: the wanted
 * one when it is recorded, else OUTFIT_DUBS in turn; null when it has no line (of `slot`, when given) at all.
 */
export function outfitVoiceDub(voice, wanted, slot = null) {
  if (!isObj(voice)) return null;
  const has = (d) => isObj(voice[d]) && (slot ? [].concat(voice[d][slot] ?? []).some((u) => typeof u === 'string' && u) : Object.keys(voice[d]).length > 0);
  for (const d of [wanted, ...OUTFIT_DUBS]) if (VOICE_LANGS.includes(d) && has(d)) return d;
  return null;
}
/**
 * The line a unit says: its outfit's own voice set when it wears one that has the slot (outfitVoiceDub), with the
 * operator's own line as the fallback of a file that will not load — else the operator's own (voiceLine).
 * @param {any} manifest @param {string} charId @param {string} slot
 * @param {{ skin?: string|null, lang?: string, wish?: string, random?: () => number }} [o] lang: the dub the operator's
 *   own lines are heard in (voiceLangFor); wish: the dub the player asked for (before what this server has)
 * @returns {{ url: string, fallback: string|null, dub?: string } | null}
 */
export function unitVoiceLine(manifest, charId, slot, { skin = null, lang = 'cn', wish = lang, random = Math.random } = {}) {
  const base = voiceLine(manifest?.audio, charId, slot, lang, random);
  const voice = skin && soundChar(skin) === charId ? outfitOf(manifest, skin)?.voice : null;
  const dub = outfitVoiceDub(voice, wish, slot);
  if (!dub) return base;
  const url = oneOf([].concat(voice[dub][slot]).filter((u) => typeof u === 'string' && u), random);
  return url ? { url, fallback: base?.url ?? null, dub } : base;
}
const PRIORITY_PER_URL = 4;
// [ASSUMED] Bound decoding/delayed attack requests independently of playing voices (#680 review). Stalled URLs
// keep one decode subscriber across field changes; only the latest request per bank/unit waits for that decode.
const POOL_PENDING_MAX = 64;
const POOL_DECODE_MAX_MS = 2500; // [ASSUMED] Older undecoded attacks are obsolete, like the impact attribution window.
/**
 * [CUSTOM] (owner's report 2026-11-02) 漏怪: the original Arknights exit alarm (`sfx.battle.leak`, `battle/b_ui/b_ui_alarmenter`) runs **1.44 s**, and the
 * official bank is a one-shot: `battle.ON_ENEMY_REACHED_EXIT` carries `maxSoundAllowed: 1` with `popOldest: true` on the
 * `Battle_UI_Important` mixer, i.e. **never two at once** (a new escape replaces the one still ringing) — played as such:
 * every leak rings the moment it happens. (Upstream shared one alarm between leaks within 1.5 s.)
 */
/** [CUSTOM] Whether an enemy's attack sound is its ability's ON_ABILITY_START bank (played at the swing start). */
function enemySwingSound(manifest, defId) {
  const id = manifest?.audio?.sfx?.units?.[defId]?.pools?.attack;
  return typeof id === 'string' && id.startsWith('battle.ON_ABILITY_START.');
}

const LEAK_BANK = Object.freeze({ max: 1, pop: true, lo: 1, hi: 1, delay: 0 });
const BUFFER_CACHE = 180;
/** [CUSTOM 2026-11-20] how long after the context starts the UI sounds are fetched (warmUi). */
const WARM_UI_DELAY_MS = 600;
/** Decoded-PCM budget of the buffer cache beside its entry count: a voice line decodes to 0.4–1.3 MB (see _buffer). */
const BUFFER_BYTES = 64 * 1024 * 1024;
/**
 * An idle buffer above this much PCM is a music track (≈ 44 s of 48 kHz stereo; a voice line is 0.4–1.3 MB): when the
 * budget is over, such tracks leave first, before the LRU walk would flush the small sounds older than them (_trimBuffers).
 * [ASSUMED] The line (a quarter of the budget) is a remake choice, no official counterpart.
 */
const BIG_BUFFER = BUFFER_BYTES / 4;
/** Decoded PCM bytes of an AudioBuffer (float32 per channel). */
const pcmBytes = (buf) => (buf?.length || 0) * (buf?.numberOfChannels || 1) * 4;
/** The URL scheme of the player's own lobby track (setLobbyTrack): never fetched, the bytes come from this browser. */
export const LOCAL_BGM = 'local-bgm:';
const XFADE_S = 1;
const FADE_S = 0.8;
/** Voice: shortest gap between two lines, and the crossfade of a higher-priority line taking the channel (official 0.1 s). */
const VOICE_GAP_MS = 1200;
const VOICE_XFADE_S = 0.1;
/** 'atk' projectile kinds whose first id is the previous bounce target (sim ai.js), not the attacker. */
const CHAIN_KINDS = new Set(['chain', 'chainHeal']);
/** 'dmg' types that are an attack's impact (element gauge fills / 元素伤害 carry the element's name instead). */
const IMPACT_TYPES = new Set(['phys', 'arts', 'true']);
/** [CUSTOM 2026-12-18] An enemy's strike this soon (real ms) after its skill cast is that skill's (its `on` / `hit` / `proj` banks). */
const CAST_STRIKE_MS = 4000;
/** A 'dmg' later than this (real ms) after the attack aimed at the target is not that attack's impact. */
const IMPACT_WINDOW_MS = 2500;
/** Casts held for a unit that is not tracked yet (`pendingSkill`): a hold per unit of a field, never more than this. */
const PENDING_SKILL_MAX = 64;
/**
 * Prep landing sounds (deployCue, PR #416) at once: their own pool, apart from the battle limiter. A landing over the cap
 * takes the oldest landing's voice (it fades out in LAND_STEAL_S) instead of being dropped — 192 of the 210 operators
 * land with the same 1.41 s b_char_set and the round start lands one every 50 ms, so the battle rule (≤ 2 copies of a
 * file, the rest dropped) left all but the first two silent. 3: at the replay's 50 ms rhythm every copy still rings for
 * 150 ms before it is taken over — b_char_set's attack, its loudest part, lies in its first 100 ms, and b_char_tokenset
 * (0.5 s) has 95 % of its energy in 150 ms — while three copies sum at most one more than the battle's two; a fourth would
 * add ~2.5 dB of level to a dense chain and no further attack. [ASSUMED] (no source gives the official cap: its born bank
 * allows any number of copies).
 */
export const LAND_VOICES = 3;
/** Seconds a landing sound taken over by a newer one fades out (a hard stop clicks). */
const LAND_STEAL_S = 0.03;
/** Official operator sound files of a skill mode: `…_d` / `…_h` / `…_s` (+ digits) — the normal attack's end in `_n`. */
const SKILL_MODE_FILE = /_(d|h|s)\d*\.mp3$/i;

// ---- pure helpers (unit-tested) -----------------------------------------------------------------------

/**
 * BGM key for a route + match phase.
 * @param {'title'|'lobby'|'room'|'game'|string} route
 * @param {any} pub m.public (may be null)
 * @param {0|1|null} [combatTrack] the round's own 开战 track index into `bgm.combatAlts` (combatTrackFor; omitted ⇒
 *   plain 'combat', i.e. the manifest's default combat track)
 * @returns {string|null} 'lobby' | 'prep' | 'combat' | 'combat:<i>' | 'unite' | 'boss' | 'boss:<bossId>' | null
 */
export function bgmKeyFor(route, pub, combatTrack = null) {
  if (route !== 'game') return route === 'title' || route === 'lobby' || route === 'room' ? 'lobby' : null;
  const phase = pub?.phase;
  if (!phase) return 'lobby';
  switch (phase) {
    case PHASE.INFO_CHECK: case PHASE.BAND_DRAFT: case PHASE.BATTLE_CHECK: case PHASE.RESULT: case PHASE.LOBBY:
      return 'lobby';
    case PHASE.UNITE:
      // 联防 has its own track: the official `escaped_single` / `escaped_multi` levels declare
      // `bgmEvent = corrosion` (level_act1autochess_escaped_*.json), so the rescue phase is not the 作战's track.
      // resolveBgm falls back to `bgm.combat` when a manifest predates it.
      return 'unite';
    case PHASE.COMBAT:
      // 开战 BGM: the round's own track — 骑士之日 / 无畏者 are fixed per round, not drawn (combatTrackFor)
      return combatTrack == null ? 'combat' : `combat:${combatTrack ? 1 : 0}`;
    case PHASE.FINAL_ASSAULT:
      return pub.bossId ? `boss:${pub.bossId}` : 'boss';
    case PHASE.HIDDEN_CORE:
      return pub.hiddenBossId ? `boss:${pub.hiddenBossId}` : pub.bossId ? `boss:${pub.bossId}` : 'boss';
    default:
      return 'prep';
  }
}

/**
 * Resolve a BGM key to { intro?, loop } URLs from the manifest: `boss:<id>` falls back to the generic boss track,
 * `combat:<i>` to the i-th `bgm.combatAlts` entry (and to `bgm.combat` when the manifest has none), and `unite`
 * (联防's own track) to `bgm.combat` when the manifest predates it.
 * @param {any} manifest
 * @param {string|null} key
 * @returns {{ intro: string|null, loop: string }|null}
 */
export function resolveBgm(manifest, key) {
  const a = manifest?.audio;
  if (!a || !key) return null;
  let t = null;
  if (key.startsWith('boss:')) t = a.bossBgm?.[key.slice(5)] || a.bgm?.boss;
  else if (key.startsWith('combat:')) t = a.bgm?.combatAlts?.[Number(key.slice('combat:'.length))] || a.bgm?.combat;
  else if (key === 'unite') t = a.bgm?.unite || a.bgm?.combat;
  else t = a.bgm?.[key];
  if (!t || typeof t.loop !== 'string') return null;
  return { intro: typeof t.intro === 'string' ? t.intro : null, loop: t.loop };
}

/**
 * The last round that plays 无畏者 (1–7); from the next round on it is 骑士之日 (8–13) — the official schedule
 * (docs/ASSETS.md "BGM"; the two tracks are the 塞壬唱片 act13side battle themes).
 */
export const COMBAT_TRACK_SWITCH_ROUND = 7;

/**
 * The round's own 开战 track index into `bgm.combatAlts` (plan.mjs order: 0 = `m_bat_kazimierz2_1` 骑士之日,
 * 1 = `m_bat_kazimierz2_2` 无畏者). The mode does not draw these: the official schedule plays one per round, 无畏者
 * through the early rounds (1–7) and 骑士之日 from round 8 to the last normal round (8–13). Everything after that is
 * the boss rounds (最终攻势 / 隐秘核心), which have their own tracks and never ask for `combat:<i>`.
 * @param {number|null|undefined} round m.public.round
 * @returns {0|1|null} null when the round is unknown ⇒ the manifest's plain `combat` track
 */
export function combatTrackFor(round) {
  const r = Number(round);
  if (!Number.isFinite(r) || r < 1) return null;
  return r <= COMBAT_TRACK_SWITCH_ROUND ? 1 : 0;
}

/**
 * Official sound class of a battle unit (audio_data `battle.ON_UNIT_DEAD|BORN.<class>` defaults):
 * 'enemy' | 'char' (operators: b_char_dead “干员被击倒” / b_char_set) | 'token' (summons: b_char_tokendead /
 * b_char_tokenset) | 'device' (stage devices: the act crate trap_1105 dies with b_char_tokendead, no born sound).
 * Band map characters (预备干员-医疗 / Touch, `char_*` ids) are characters although the sim runs them as tokens.
 * @param {{ side?: string, kind?: string, defId?: string, def?: string }|null} info tracked unit (UnitInfo subset)
 */
export function unitSoundClass(info) {
  if (!info) return 'char';
  if (info.side === 'enemy') return 'enemy';
  const id = String(info.defId ?? info.def ?? '');
  if (info.kind === 'device') return 'device';
  if (info.kind === 'token') return /^char_/.test(id) ? 'char' : 'token';
  return 'char';
}

/**
 * URL of the generic token death sound (b_char_tokendead): sfx.battle.tokenDie, else next to charDie — without charDie's
 * content-hash segment, which names charDie's bytes, not this file's (the plain URL is cached for a day).
 */
function tokenDieUrl(manifest) {
  const b = manifest?.audio?.sfx?.battle;
  if (typeof b?.tokenDie === 'string') return b.tokenDie;
  return typeof b?.charDie === 'string' && /b_char_dead\.mp3$/.test(b.charDie) ? unhashedUrl(b.charDie).replace(/b_char_dead\.mp3$/, 'b_char_tokendead.mp3') : null;
}

/**
 * [CUSTOM] (owner's report 2026-11-15: 艾丽妮… 琳琅诗怀雅 leaving at 0 DP made no sound) Removal reasons the game finishes as a
 * plain WITHDRAW (Entity.FinishReason 4 — the buff templates' Withdraw node with _switchToDeadState false: the 行商 trait
 * swire2_tr / lmlee_tr / …): BattleController.OnUnitFinished plays battle.ON_CHARACTER_WITHDRAW (b_char_escape) for those,
 * ON_UNIT_DEAD only for the death reasons (Entity.IfReasonIsDeath: HP_ZERO, FALLDOWN, DEADLIKE_WITHDRAW).
 */
export const WITHDRAW_REASONS = Object.freeze(new Set(['merchant', 'retreat']));
/** URL of the operator withdraw sound (b_char_escape), next to charDie (see tokenDieUrl). */
export function withdrawSfxUrl(manifest, info, { generic = null } = {}) {
  if (!info || unitSoundClass(info) !== 'char') return null;
  // ([CUSTOM 2026-11-28] an outfit that swaps the class sound — 归溟幽灵鲨 boc#6 leaves in silence)
  if (generic && Object.hasOwn(generic, 'withdraw')) return typeof generic.withdraw === 'string' ? generic.withdraw : null;
  const b = manifest?.audio?.sfx?.battle;
  if (typeof b?.charWithdraw === 'string') return b.charWithdraw;
  return typeof b?.charDie === 'string' && /b_char_dead\.mp3$/.test(b.charDie) ? unhashedUrl(b.charDie).replace(/b_char_dead\.mp3$/, 'b_char_escape.mp3') : null;
}
/** battle.ON_CHARACTER_WITHDRAW.char: not important, the default mixer, pitch 0.9 … 1.1 (audio_data). */
const WITHDRAW_BANK = Object.freeze({ max: 0, pop: false, lo: 0.9, hi: 1.1 });

/**
 * Death sound of a battle unit ('die' event): the unit's own ON_UNIT_DEAD sound, else its class default — only
 * operators play the operator-knocked-down sound (charDie). A summon that fired and was used up (香槟炸弹: its
 * explosion is the sound) is silent, and so is an operator leaving without being knocked out, when the event says so
 * (`reason` ≠ 'killed').
 * @param {any} manifest data/assets.json
 * @param {{ side?: string, kind?: string, defId?: string, def?: string, boss?: boolean }|null} info
 * @param {{ consumed?: boolean, reason?: string|null }} [o]
 * @returns {string|null} sound URL
 */
export function deathSfxUrl(manifest, info, { consumed = false, reason = null, units = undefined, generic = null } = {}) {
  if (!info || consumed) return null;
  const cls = unitSoundClass(info);
  if (cls === 'char' && reason && reason !== 'killed') return null;
  // ([CUSTOM 2026-11-28] `units`: the unit's table with its outfit's sounds laid over; `generic`: the class sounds the
  // outfit swaps — AudioManager._sound)
  const own = (units === undefined ? manifest?.audio?.sfx?.units?.[info.def] : units)?.die;
  if (typeof own === 'string') return own;
  if (cls === 'char' && generic && Object.hasOwn(generic, 'die')) return typeof generic.die === 'string' ? generic.die : null;
  const b = manifest?.audio?.sfx?.battle ?? {};
  // [CUSTOM] (owner's question 2026-11-22) the game's battle.ON_UNIT_DEAD.enemy (b_enemy_dead_n) for every enemy without a
  // bank of its own, a leader too: no audio_data bank plays b_enemy_dead_h (the leaders' heavy death was ours)
  if (cls === 'enemy') return b.enemyDie ?? null;
  if (cls === 'char') return typeof b.charDie === 'string' ? b.charDie : null;
  return tokenDieUrl(manifest);
}

/**
 * Deployment sound of an allied unit ('deploy' event): its own ON_UNIT_BORN sound, else operators b_char_set
 * (sfx.battle.deploy), summons b_char_tokenset (tokenDeploy); stage devices have none.
 * @returns {string|null}
 */
export function deploySfxUrl(manifest, info, { units = undefined, generic = null, random = Math.random } = {}) {
  if (!info || info.side === 'enemy') return null;
  // ([CUSTOM 2026-11-28] `units` / `generic`: see deathSfxUrl; a voiced deploy sound is one of several takes)
  const own = oneOf((units === undefined ? manifest?.audio?.sfx?.units?.[info.def] : units)?.born, random);
  if (typeof own === 'string') return own;
  const b = manifest?.audio?.sfx?.battle ?? {};
  const cls = unitSoundClass(info);
  if (cls === 'device') return null;
  if (cls === 'char' && generic && Object.hasOwn(generic, 'born')) return typeof generic.born === 'string' ? generic.born : null;
  const url = cls === 'token' ? (b.tokenDeploy ?? b.deploy) : b.deploy;
  return typeof url === 'string' ? url : null;
}

/**
 * Whether a unit's manifest `attack` / `hit` sound may play for its normal attacks: an operator's (`char_*`) sound file
 * of one of its skill modes (`_d` / `_h` / `_s`, see header) may not. Enemy files use `_h` for heavy weapons (always
 * allowed), and so may summons.
 * @param {string} defId the unit's model id (sfx.units key)
 * @param {string} url
 */
export function normalAttackSfx(defId, url) {
  return typeof url === 'string' && !(typeof defId === 'string' && defId.startsWith('char_') && SKILL_MODE_FILE.test(url));
}

/**
 * Gain of a unit's own sound with its manifest mix (sfx.units[id].mix[role]: the official bank's volume): `base` × `vol`,
 * never above `base` (a bank louder than 1 plays as before — community report #30 asked for quieter, not louder).
 * @param {number} base the role's base gain (attack / hit 0.55, die / born / skill 0.8)
 * @param {{ vol?: number }|null|undefined} mix
 */
export function unitGain(base, mix) {
  const v = mix && Number(mix.vol);
  return Number.isFinite(v) && v >= 0 ? base * Math.min(1, v) : base;
}

/**
 * Whether a unit's own sound plays this time: its official bank's chance `mix.p` (sounds with a file over all the weights;
 * 猎狗pro's attack bank 20 of 100). `roll` ∈ [0, 1).
 */
export function unitSoundPlays(mix, roll) {
  const p = mix && Number(mix.p);
  return !(Number.isFinite(p) && p >= 0 && p < 1) || roll < p;
}

/**
 * Voice priorities — the official battle voice types (`audio_data.json battleVoice.voiceTypeOptions`) mapped onto the
 * manifest's slots: BATTLE_START 100, BATTLE_FACE_ENEMY 90, SKILL_ACTIVE 70, PASSIVE_IMP 60, PASSIVE_NOR 50,
 * PLACE_CHAR 20, FOCUS_CHAR 10 (选中干员). The settlement lines are no battle voice of the official scheduler: they sit at
 * 85, above 作战中 (70) but below 接敌 (90), so a battle's last word is never cut off by an ordinary line. The three
 * prep-only slots (编入队伍 / 任命队长 / 干员报到) keep their levels although nothing plays them (see the header).
 */
export const VOICE_PRIORITY = Object.freeze({
  start: 100, faceEnemy: 90,
  skill1: 70, skill2: 70, skill3: 70, skill4: 70,
  resultFour: 85, resultThree: 85, resultTwo: 85, resultLose: 85,
  gacha: 60, squadFirst: 45, squad: 30, place: 20, select: 10,
});

/**
 * Per-unit per-slot cooldowns (ms): the official 10 s of the 作战中 (passive skill) lines, 3 s between 接敌 lines. 选中干员
 * has none — official FOCUS_CHAR `cooldown: 0` (it was 1.5 s until 0.2.2, when a tap in the prep made it audible).
 */
export const VOICE_COOLDOWN_MS = Object.freeze({
  start: 0, faceEnemy: 3000,
  skill1: 10000, skill2: 10000, skill3: 10000, skill4: 10000,
  resultFour: 0, resultThree: 0, resultTwo: 0, resultLose: 0,
  gacha: 0, squadFirst: 0, squad: 0, place: 0, select: 0,
});

/**
 * The slot a player's tap asks for: 选中干员 (official FOCUS_CHAR — priority 10, cooldown 0, `overlapIfSamePriority:
 * true`). The battle lines are timed by the gate's global gap; a tap is the player's own request and answers at once:
 * on an idle channel it always plays (no gap, no cooldown), a newer tap replaces the 选中 line still on air (the same
 * priority, overlapIfSamePriority), and it still never interrupts a higher-priority line (部署, 作战中, 开战 …). Nor does
 * it start a gap of its own: the battle lines keep the gap of the last battle line (a tap restarting it dropped a 部署 /
 * 技能 / 接敌, which the battle asks for once, after a 选中 line shorter than the gap had already ended — many are).
 */
export const VOICE_TAP_SLOTS = Object.freeze(['select']);

/**
 * The line an operator says for a slot, in the chosen dub (settings 语音语言, ui/gameLogic/settings.js VOICE_LANGS,
 * or 'native'): { url, fallback }, or null for an operator no dub voices (the 预备干员 / 原型干员 stand-ins,
 * 盟约·辅助干员, summons) or a slot it lacks. 'cn' draws from `audio.voice`. Any other lang draws from
 * VOICE_TREES (`voiceJp` / `voiceEn` / `voiceKr` / `voiceNative`), the same slots and file names, and falls back
 * to the Chinese line twice over: per slot when that tree lacks it (a file the fetch could not get is left out of
 * the manifest), and per line at play time — `fallback` is the Chinese file of the same name, played when the host
 * does not have the chosen one. A slot with several lines draws one (`random` ∈ [0, 1)).
 * @param {any} audio the manifest's `audio`
 * @param {string} charId
 * @param {string} slot
 * @param {'cn'|'jp'|'en'|'kr'|'native'|string} [lang]
 * @param {() => number} [random]
 * @returns {{ url: string, fallback: string|null } | null}
 */
export function voiceLine(audio, charId, slot, lang = 'cn', random = Math.random) {
  const lines = (line) => (Array.isArray(line) ? line : [line]).filter((u) => typeof u === 'string' && u);
  const draw = (list) => (list.length ? list[Math.min(list.length - 1, Math.floor(random() * list.length))] : null);
  const cn = lines(audio?.voice?.[charId]?.[slot]);
  const tree = VOICE_TREES[lang];
  const dub = tree ? draw(lines(audio?.[tree]?.[charId]?.[slot])) : null;
  if (dub) {
    const file = (u) => u.slice(u.lastIndexOf('/') + 1);
    return { url: dub, fallback: cn.find((u) => file(u) === file(dub)) ?? draw(cn) };
  }
  const url = draw(cn);
  return url ? { url, fallback: null } : null;
}

/**
 * The settlement slot of a finished 作战: 完美作战 ⇒ 3星结束行动 (绝境 / 终极 ⇒ 完成高难行动 instead), a leaked enemy
 * ⇒ 非3星结束行动, nothing killed at all ⇒ 行动失败.
 * @param {{perfect?:boolean, leaked?:number, killed?:number, total?:number, hard?:boolean}} [o]
 * @returns {'resultFour'|'resultThree'|'resultTwo'|'resultLose'}
 */
export function resultVoiceSlot(o = {}) {
  const leaked = Number.isFinite(o.leaked) ? o.leaked : 0;
  const killed = Number.isFinite(o.killed) ? o.killed : 0;
  const total = Number.isFinite(o.total) ? o.total : 0;
  if (o.perfect) return o.hard ? 'resultFour' : 'resultThree';
  if (total > 0 && killed <= 0) return 'resultLose';
  if (leaked > 0) return 'resultTwo';
  return o.hard ? 'resultFour' : 'resultThree';
}

/**
 * Who says a battle's **result** line (结算): an operator of THAT battle's own field. Never the field the player happens
 * to be looking at (review on #73): reading the tracked units of the field on screen made a teammate's operator say the
 * viewer's 作战结束 line while the viewer was watching them.
 * `pp` is that battle's own `perPlayer` entry (BattleResult, sim/Battle.js): `unitsEnd` lists what stood on its field
 * when the battle ended. Its `defId` names the CHESS (`chess_char_*`) or a summon piece (`token_*`, which does not talk);
 * the voice bank belongs to the operator (`char_*`), so `charOf` maps a chess id to its charId (the chess record's
 * `charId`). Without it only ids that already are a charId count — a real result then has no speaker, which is how the
 * line stayed silent in every battle until 0.1.4's fix.
 * Survivors speak first — the line reports how the battle went, and a wiped-out squad is the only case where a fallen
 * operator ends up saying it. Ties are drawn like every other unit sound.
 * @param {{ unitsEnd?: Array<{ defId?: string|null, alive?: boolean }> } | null | undefined} pp that battle's perPlayer
 * @param {() => number} [random]
 * @param {((defId: string) => string|null|undefined) | null} [charOf] chess id → charId
 * @returns {string|null} charId, or null when that battle fielded no operator at all
 */
export function resultSpeaker(pp, random = Math.random, charOf = null) {
  const ops = [];
  for (const u of Array.isArray(pp?.unitsEnd) ? pp.unitsEnd : []) {
    if (!u || typeof u.defId !== 'string') continue;
    const id = u.defId.startsWith('char_') ? u.defId : charOf ? charOf(u.defId) : null;
    if (typeof id === 'string' && id.startsWith('char_')) ops.push({ id, alive: !!u.alive });
  }
  const standing = ops.filter((o) => o.alive);
  const pool = standing.length ? standing : ops;   // only a wiped-out squad is spoken for by a fallen operator
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))].id;
}

/** Concurrency + cooldown gate for battle SFX. Pure (time is passed in). */
/** Gestures that may unlock audio: iOS Safari only accepts touchend / click / keydown; pointerdown covers the rest. */
const UNLOCK_EVENTS = ['pointerdown', 'touchend', 'click', 'keydown'];

export class SfxLimiter {
  /** @param {{ maxVoices?: number, unitCooldownMs?: number, urlGapMs?: number, maxPerUrl?: number }} [o] */
  constructor(o = {}) {
    this.maxVoices = o.maxVoices ?? MAX_VOICES;
    this.unitCooldownMs = o.unitCooldownMs ?? UNIT_COOLDOWN_MS;
    this.urlGapMs = o.urlGapMs ?? URL_GAP_MS;
    // [ASSUMED] Legacy fallback for sounds without official pool metadata (and prep landing voices).
    this.maxPerUrl = o.maxPerUrl ?? MAX_PER_URL;
    this.active = 0;
    this.lastByUnit = new Map();
    this.lastByUrl = new Map();
    this.activeByUrl = new Map();
  }

  /**
   * Whether a sound may start now; records it when allowed (call `release(url)` when it ends).
   * @param {number} now ms
   * @param {string|number|null} unitKey e.g. `${unitId}:atk`
   * @param {string} url
   */
  tryAcquire(now, unitKey, url, maxPerUrl = this.maxPerUrl, o = null) {
    if (o) {
      // [CUSTOM] a unit sound on its official bank (AudioManager._play `bank`): `o` = { priority, popOldest, skipGap, bank }
      if (unitKey != null) {
        const t = this.lastByUnit.get(unitKey);
        if (t != null && now - t < this.unitCooldownMs) return false;
      }
      const u = this.lastByUrl.get(url);
      if (!o.priority && !o.skipGap && u != null && now - u < this.urlGapMs) return false;
      // [CUSTOM] (user report 2026-10-14) the official banks are maxSoundAllowed 2 with popOldest: a third copy stops the
      // oldest one instead of being dropped (an operator attacking faster than her impact sound is long kept going
      // silent for a beat after every two hits). `popOldest()` frees a slot synchronously and says whether it did.
      // `bank`: the file's own official bank (sound banks table, AudioManager._bankOf): its maxSoundAllowed (0 = no limit)
      // and popOldest — 空弦 S3's burst p_atk_archet_s is maxSoundAllowed 1: one copy at a time, a new one replacing it
      const bank = o.bank;
      const own = bank ? (bank.max > 0 ? bank.max : Infinity) : maxPerUrl;
      const cap = o.priority ? Math.max(own, PRIORITY_PER_URL) : own;
      if ((this.activeByUrl.get(url) || 0) >= cap && !((bank ? bank.pop : true) && o.popOldest && o.popOldest())) return false;
      if (this.active >= this.maxVoices + (o.priority || o.reserve ? PRIORITY_EXTRA : 0)) return false;
    } else {
      if (this.active >= this.maxVoices) return false;
      if ((this.activeByUrl.get(url) || 0) >= maxPerUrl) return false;
      if (!this.gapsAllow(now, unitKey, url)) return false;
    }
    if (unitKey != null) this.lastByUnit.set(unitKey, now);
    this.lastByUrl.set(url, now);
    if (this.lastByUnit.size > 600) this.lastByUnit.clear();
    if (this.lastByUrl.size > 400) this.lastByUrl.clear();
    this.active += 1;
    this.activeByUrl.set(url, (this.activeByUrl.get(url) || 0) + 1);
    return true;
  }

  /** Read-only gap check before a pool takes over its oldest instance. */
  gapsAllow(now, unitKey, url) {
    if (unitKey != null) {
      const t = this.lastByUnit.get(unitKey);
      if (t != null && now - t < this.unitCooldownMs) return false;
    }
    const u = this.lastByUrl.get(url);
    if (u != null && now - u < this.urlGapMs) return false;
    return true;
  }

  /** A sound started by tryAcquire ended. */
  release(url) {
    this.active = Math.max(0, this.active - 1);
    const n = this.activeByUrl.get(url) || 0;
    if (n <= 1) this.activeByUrl.delete(url); else this.activeByUrl.set(url, n - 1);
  }

  /**
   * Whether `unitKey` is still inside its cooldown at `now` (ms) — read only; a caller that takes a voice by stealing
   * (AudioManager._playLanding) asks first, so a refused key never costs another sound its voice.
   * @param {number} now ms
   * @param {string|number|null} unitKey
   */
  cooling(now, unitKey) {
    if (unitKey == null) return false;
    const t = this.lastByUnit.get(unitKey);
    return t != null && now - t < this.unitCooldownMs;
  }
}

/**
 * Voice gate: one line at a time, a global gap between two lines, a per-unit per-slot cooldown, and takeover by a
 * clearly more important line (the caller fades the playing one out first). A tap's 选中干员 skips the gap and the
 * cooldown on an idle channel, replaces a 选中 line on air and starts no gap itself (VOICE_TAP_SLOTS). Pure — the clock
 * is passed in.
 */
export class VoiceGate {
  /** @param {{ gapMs?: number, preemptMargin?: number, maxUnits?: number }} [o] */
  constructor(o = {}) {
    this.gapMs = Number.isFinite(o.gapMs) ? o.gapMs : VOICE_GAP_MS;
    // a line only takes the channel over when its priority beats the playing one by this margin: an equal-priority
    // line (two 作战中 of different operators) waits for its turn instead of cutting the other off
    this.preemptMargin = Number.isFinite(o.preemptMargin) ? o.preemptMargin : 10;
    this.maxUnits = Number.isFinite(o.maxUnits) ? o.maxUnits : 400;
    this.playing = null;      // { slot, pri } of the line on air
    this.lastAt = -Infinity;
    this.unitUntil = new Map();
  }

  /** Drop all state (a new field must not inherit the previous battle's cooldowns). */
  reset() {
    this.playing = null;
    this.lastAt = -Infinity;
    this.unitUntil.clear();
  }

  /**
   * May a `slot` line from `unitKey` start now?
   * @param {string} slot
   * @param {string|number|null} unitKey the cooldown key (a battle unit id; null = no per-unit cooldown)
   * @param {number} now ms
   * @returns {'play'|'preempt'|'drop'}
   */
  request(slot, unitKey, now) {
    const pri = VOICE_PRIORITY[slot] ?? 0;
    const tap = VOICE_TAP_SLOTS.includes(slot);
    if (this.playing) {
      if (tap && this.playing.slot === slot) return 'preempt';   // a newer tap replaces the 选中 line on air
      if (pri < this.playing.pri + this.preemptMargin) return 'drop';
      return 'preempt';                       // a clearly more important line takes the channel
    }
    if (tap) return 'play';                   // a tap on an idle channel always answers (FOCUS_CHAR cooldown 0, no gap)
    if (now - this.lastAt < this.gapMs) return 'drop';
    if (unitKey != null && now < (this.unitUntil.get(`${unitKey}:${slot}`) || 0)) return 'drop';
    return 'play';
  }

  /** Record a line that started (call right after request() answered play / preempt). */
  start(slot, unitKey, now) {
    this.playing = { slot, pri: VOICE_PRIORITY[slot] ?? 0 };
    if (!VOICE_TAP_SLOTS.includes(slot)) this.lastAt = now;   // the gap is between battle lines: a tap starts none
    const cd = VOICE_COOLDOWN_MS[slot] ?? 0;
    if (unitKey != null && cd > 0) {
      if (this.unitUntil.size > this.maxUnits) this.unitUntil.clear();
      this.unitUntil.set(`${unitKey}:${slot}`, now + cd);
    }
  }

  /** The line ended (naturally, by takeover or by a stop). */
  release() { this.playing = null; }
}

// ---- manager -----------------------------------------------------------------------------------------------

/**
 * Could Web Audio decode this response? A host without the `/media/` route answers 404; some static hosts answer a
 * missing path with 200 + the SPA's index.html instead, and fetching *that* would fail to decode as silently as a
 * 404 would — so the fallback looks at the declared type too.
 *
 * A response that declares no type at all is not treated as wrong: absence of a header is not evidence of an HTML
 * page, and fetch stubs / minimal hosts legitimately omit it.
 * @param {{ ok?: boolean, headers?: { get?: (n: string) => string | null } }} res
 */
function isAudioResponse(res) {
  if (!res || !res.ok) return false;
  const type = res.headers?.get?.('content-type');
  return !type || /^\s*audio\//i.test(type);
}
export class AudioManager {
  /**
   * @param {{ getManifest?: () => any, win?: any, onFailed?: (url: string) => boolean }} [opts]
   *   onFailed: a sound did not load — whether that made the manifest fall back (a cosmetic plugin's file: see the header)
   */
  constructor(opts = {}) {
    this.getManifest = typeof opts.getManifest === 'function' ? opts.getManifest : () => null;
    this.onFailed = typeof opts.onFailed === 'function' ? opts.onFailed : null;
    /** sounds whose failure made the manifest fall back (a cosmetic plugin's file): a caller picks its entry again */
    this.fellBack = new Set();
    this.random = typeof opts.random === 'function' ? opts.random : Math.random;   // a unit sound's chance (mix.p)
    this.win = opts.win ?? (typeof window !== 'undefined' ? window : null);
    this.ctx = null;
    this.master = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.voiceGain = null;
    this.volumes = { bgm: 0.6, sfx: 0.8, voice: 0.8, muted: false };
    this.buffers = new Map(); // url → Promise<AudioBuffer|null> (insertion order = LRU)
    this.bufBytes = new Map(); // url → decoded PCM bytes (the byte budget of the LRU, see _buffer)
    this.warned = new Set();
    this.limiter = new SfxLimiter();
    this.poolVoices = new Map(); // official bank id → playing instances in start order
    this.poolRequests = new Set(); // decoding / delayed requests; no playing slots reserved
    this.poolLoads = new Map(); // url → coalesced decode requests (one subscriber per URL, even across fields)
    this.poolFieldToken = 0;
    // prep landings (deployCue): their own voices — a full pool hands the oldest one's voice to the newest (_playLanding);
    // no per-file gap (one landing per piece, the cap bounds the overlap), the per-piece cooldown of the battle sounds
    // ([CUSTOM 2026-12-06] the unit gap is 0 since the fixed limits went (UNIT_COOLDOWN_MS); a landing keeps its own 160 ms
    // per piece: not a limit on sounds but the guard that one landing reported twice (PR #416) never sounds twice)
    this.landLimiter = new SfxLimiter({ maxVoices: LAND_VOICES, maxPerUrl: LAND_VOICES, urlGapMs: 0, unitCooldownMs: LAND_DEDUP_MS });
    this.landVoices = [];      // the landing sounds holding a voice, oldest first: { url, src, gain, over, release }
    this.landStats = { started: 0, stolen: 0 }; // landing sounds started / taken over since the page opened (dev / tests)
    this.landWarm = false;     // the field view asked for the landing sounds ahead while they could not be fetched (warmLandings)
    this.voiceGate = new VoiceGate();
    this.voiceNode = null;    // { src, gain, url, token } of the line on air
    this.voiceToken = 0;
    this.bondCueNode = null;
    this.bondCueToken = 0;
    this.bondCueScope = null;
    this.voiceOverrides = {};
    this.voiceLang = 'cn';    // settings 语音语言: cn | jp | en | kr (VOICE_TREES; a missing line falls back to audio.voice)
    this.voiceNative = false; // settings 本土语言: an operator with an own-language dub speaks it unless their own pick wins
    this.startVoiceDone = false; // 行动出发 of this field (the first operator deployed says it)
    this.uiVoices = 0;
    this.wantBgm = null;      // desired key (kept while locked)
    this.lastBgmKey = null;   // the key the screen asked for last (refreshBgm)
    this.bgm = null;          // { key, loopUrl, nodes: [{src, gain}], gain }
    this.bgmToken = 0;
    this.bgmStarting = null;  // { url, token } of the loop _startBgm is loading (kept by _trimBuffers while the token holds)
    this.lobbyTrack = null;   // 自定义大厅音乐: { id, read } of the player's own file (setLobbyTrack), else null
    this.onLobbyTrackFailed = null; // called when that file would not decode (the official track plays instead)
    this.units = new Map();   // battle unit id → defId
    // [CUSTOM 2026-11-28] sound id | dub → the tables with the outfit's / the voiced sounds laid over (_sound)
    this.soundCache = new Map();
    /** [CUSTOM 2026-11-28] (charId, ownerId, sent skinId) → the outfit that unit is drawn in (installAudio `wornSkin`). */
    this.wornSkin = null;
    this.pendingSkill = new Map(); // unit id → the 'skill' tuple that arrived before the unit was known (see _track)
    this.lastAttacker = new Map(); // target id → Map(attacker id → { def, at, skillIndex, skillActive } of the hostile attack aimed at it (its impact sound,
    this.banks = null;        // official sound-bank settings by file URL (public/assets/audio/_banks.json, tools/assets/sfxbanks.py)
    this.banksReq = null;
    this.swingAt = new Map(); // unit id → time of its last attack sound (one per attack, however many targets)
    this.official = null;     // the operators' official combat sounds per skill (public/assets/audio/_unitsfx.json)
    this.officialReq = null;
    this.swung = new Map();   // unit id → its swing's start sound already played for the coming attack
    this.dollForm = new Set();     // [CUSTOM 2026-12-06] unit ids fighting as their 替身 (DOLL_ATTACK)
                                   // including the running skill's own `hits` — 赤刃明霄陈 S3's slash)
    this.consumed = new Set();     // summons used up by their own effect (香槟炸弹 exploded): no death sound
    this.installed = false;
    this._unlock = this._unlock.bind(this);
    this._onVis = this._onVis.bind(this);
  }

  /** Attach gesture unlock + visibility handling. Idempotent. */
  install() {
    if (this.installed || !this.win) return;
    this.installed = true;
    try {
      for (const ev of UNLOCK_EVENTS) this.win.addEventListener(ev, this._unlock, { capture: true, passive: true });
      this.win.document?.addEventListener?.('visibilitychange', this._onVis);
      // iOS / iPadOS: a phone call, Siri or another app puts the context into 'interrupted'; coming back to the page
      // (pageshow / focus) resumes it (plus the next gesture, below)
      this.win.addEventListener?.('pageshow', this._onVis);
      this.win.addEventListener?.('focus', this._onVis);
    } catch { /* ignore */ }
  }

  get unlocked() { return !!this.ctx; }

  /**
   * First user gesture: create the context. The gesture listeners stay until the context actually runs — iOS Safari
   * only counts touchend / click (not pointerdown / touchstart) as activation, so a context created on pointerdown can
   * stay 'suspended' until the finger lifts. A 1-sample silent buffer is played inside the gesture (older WebKit only
   * unlocks output after something was started in a gesture).
   */
  _unlock() {
    if (this.ctx) {
      const st = this.ctx.state;
      if (st === 'running') { this._dropUnlock(); return; }
      if (!this.win?.document?.hidden) {
        this._primeOutput();
        const p = this.ctx.resume?.();
        if (p && typeof p.then === 'function') p.then(() => { if (this.ctx?.state === 'running') this._dropUnlock(); }, () => {});
      }
      return;
    }
    try {
      const AC = this.win?.AudioContext || this.win?.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.voiceGain = this.ctx.createGain();
      this.bgmGain.connect(this.master);
      this.sfxGain.connect(this.master);
      this.voiceGain.connect(this.master);
      // [CUSTOM 2026-12-09] (owner: "Sound is clipping when it's busy, is it because there's too many sounds") a limiter
      // between the mix and the speakers: with no ceiling on the battle's voices (MAX_VOICES, the owner's 2026-11-23
      // "remove the sound cap") a crowded fight sums past full scale and the output clips (crackles). The limiter drops
      // nothing — every sound still plays — it only turns the whole mix down for the moments it would clip, and lets it
      // back at once. (A context without one — an old browser — plays as before.)
      this.mixLimiter = typeof this.ctx.createDynamicsCompressor === 'function' ? this.ctx.createDynamicsCompressor() : null;
      if (this.mixLimiter) {
        const set = (k, v) => { try { this.mixLimiter[k].value = v; } catch { /* ignore */ } };
        set('threshold', MIX_LIMIT.threshold); set('knee', MIX_LIMIT.knee); set('ratio', MIX_LIMIT.ratio);
        set('attack', MIX_LIMIT.attack); set('release', MIX_LIMIT.release);
        this.master.connect(this.mixLimiter);
        this.mixLimiter.connect(this.ctx.destination);
      } else this.master.connect(this.ctx.destination);
      // iOS / iPadOS: a call, Siri or another app's audio moves a running context to 'interrupted' (or 'suspended');
      // a resume without a gesture may then be refused — listen for the next gesture again (dropped once it runs)
      try {
        this.ctx.addEventListener?.('statechange', () => {
          const s = this.ctx?.state;
          if (s && s !== 'running' && s !== 'closed' && !this.win?.document?.hidden) this._armUnlock();
        });
      } catch { /* ignore */ }
      this._applyVolumes();
      this._primeOutput();
      if (this.landWarm) this.warmLandings();
      this.warmUi();
      if (this.ctx.state === 'running') this._dropUnlock();
      else {
        const p = this.ctx.resume?.();
        if (p && typeof p.then === 'function') p.then(() => { if (this.ctx?.state === 'running') this._dropUnlock(); }, () => {});
      }
      if (this.wantBgm) { const k = this.wantBgm; this.wantBgm = null; this.playBgm(k); }
    } catch (err) {
      this._warn('ctx', err);
      this.ctx = null;
    }
  }

  /** (Re-)attach the gesture listeners after the context stopped running while visible (see _unlock / _onVis). */
  _armUnlock() {
    if (!this._unlockDropped || !this.win) return;
    this._unlockDropped = false;
    try { for (const ev of UNLOCK_EVENTS) this.win.addEventListener(ev, this._unlock, { capture: true, passive: true }); } catch { /* ignore */ }
  }

  /** Remove the first-gesture listeners (the context runs). */
  _dropUnlock() {
    if (this._unlockDropped || !this.win) return;
    this._unlockDropped = true;
    try { for (const ev of UNLOCK_EVENTS) this.win.removeEventListener(ev, this._unlock, { capture: true }); } catch { /* ignore */ }
  }

  /** Start a silent 1-sample buffer (inside a user gesture: unlocks output on older WebKit). */
  _primeOutput() {
    try {
      const c = this.ctx;
      if (!c || typeof c.createBuffer !== 'function') return;
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, c.sampleRate || 44100);
      src.connect(c.destination);
      src.start ? src.start(0) : src.noteOn?.(0);
    } catch { /* ignore */ }
  }

  _onVis() {
    try {
      if (!this.ctx) return;
      if (this.win?.document?.hidden) this.ctx.suspend().catch(() => {});
      else if (this.ctx.state !== 'running') {
        // back on the page: resume, and keep a gesture ready in case the browser wants one first (iOS after a call)
        this._armUnlock();
        this.ctx.resume().then(() => { if (this.ctx?.state === 'running') this._dropUnlock(); }, () => {});
      }
    } catch { /* ignore */ }
  }

  _warn(key, err) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    try { console.warn(`[audio] ${key} unavailable`, err?.message || err || ''); } catch { /* ignore */ }
  }

  /**
   * Set channel volumes (0..1) and mute.
   * @param {{ bgm?: number, sfx?: number, voice?: number, muted?: boolean }} v
   */
  setVolumes(v) {
    const n = (x, d) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : d);
    const wasSilent = this.bgmSilent;
    this.volumes = {
      bgm: n(v?.bgm, this.volumes.bgm),
      sfx: n(v?.sfx, this.volumes.sfx),
      voice: n(v?.voice, this.volumes.voice),
      muted: typeof v?.muted === 'boolean' ? v.muted : this.volumes.muted,
    };
    this._applyVolumes();
    if (this.volumes.muted || this.volumes.sfx <= 0) this.stopBondCue();
    // the music became audible again: download and start the track the screen wants now (none was fetched meanwhile)
    if (wasSilent && !this.bgmSilent && this.ctx && this.wantBgm) { const k = this.wantBgm; this.wantBgm = null; this.playBgm(k); }
    if (this.landWarm && this.ctx && !this.volumes.muted && this.volumes.sfx > 0) this.warmLandings();
    this.warmUi();
  }

  /** Is the music silent — muted, or the BGM volume at 0? Then no BGM is downloaded (playBgm). */
  get bgmSilent() { return this.volumes.muted || this.volumes.bgm <= 0; }

  /**
   * The voice dub (settings 语音语言): a VOICE_LANGS value plays that tree (voiceLine), anything else `audio.voice`
   * (中文, the default). The line on air finishes in its own dub; the next one follows the setting. A per-operator
   * override (the second argument, settings.voiceOverrides) wins when this server has that tree (voiceLangFor).
   * Changing the global language does not clear those overrides.
   * @param {string} lang
   * @param {Record<string, string>} [overrides]
   */
  setVoiceLang(lang, overrides = this.voiceOverrides) {
    this.voiceLang = VOICE_LANGS.includes(lang) ? lang : 'cn';
    this.voiceOverrides = sanitizeVoiceOverrides(overrides);
  }

  /**
   * The settings' 本土语言 switch: an operator with an own-language dub (`audio.voiceNative`) speaks it instead of
   * the global dub; the operator's own pick still wins (voiceLangFor).
   * @param {boolean} on
   */
  setVoiceNative(on) {
    this.voiceNative = on === true;
  }

  /** The dub `charId` speaks now (voiceLangFor), given the manifest this manager reads. */
  _voiceLangOf(charId) {
    return voiceLangFor(charId, this.voiceLang, this.voiceOverrides, { native: this.voiceNative, audio: this.getManifest()?.audio });
  }

  /** [CUSTOM 2026-11-28] The dub the player asked for (the operator's own choice, else the global one) — before what this server has. */
  _voiceWish(charId) {
    const own = this.voiceOverrides?.[charId];
    return VOICE_PICKS.includes(own) ? own : this.voiceLang;
  }

  /**
   * [CUSTOM 2026-11-28] The outfit a unit is drawn in (the same choice the field view makes: ui/skins.js ownerSkin through
   * installAudio `wornSkin`), for an operator only. Without the resolver (tests) the id the snapshot sent.
   */
  _wornSkin(u) {
    if (!u || u.kind !== 'op') return null;
    const sent = typeof u.skin === 'string' && u.skin ? u.skin : null;
    if (typeof this.wornSkin !== 'function') return sent;
    try { const id = this.wornSkin(u.diy?.charId || u.spine || null, u.ownerId ?? null, sent); return typeof id === 'string' && id ? id : null; } catch { return null; }
  }

  /**
   * [CUSTOM 2026-11-28] What a sound id lays over its operator's tables — null for an id with nothing of its own (every
   * enemy and summon, most operators): { charId, units (the unit table: SFX_FIX, then the patches), official / named
   * (patches of _unitsfx.json), pools, generic (the class sounds swapped: born / die / withdraw → url | null) }.
   * Layers, in order: the outfit's own sounds (`skins[id].sfx`); the voiced sounds of the voice the unit speaks — its
   * outfit's own voice set in the dub that is heard in (`skins[id].voice.fx[dub]`), else the operator's
   * (`chars[charId].voiceFx[dub]`: 浊心斯卡蒂 sings in the dub she speaks; a dub without them rings the plain sound).
   */
  _sound(id) {
    if (typeof id !== 'string' || !id || typeof this.getManifest !== 'function') return null;
    const m = this.getManifest();
    const charId = soundChar(id);
    const rec = m?.chars?.[charId];
    const outfit = charId !== id && isObj(rec?.skins?.[id]) ? rec.skins[id] : null;
    if (!outfit && !isObj(rec?.voiceFx)) return null;
    const wish = this._voiceWish(charId), lang = this._voiceLangOf(charId);
    const key = `${id}|${wish}|${lang}`;
    if (!this.soundCache) this.soundCache = new Map();
    const hit = this.soundCache.get(key);
    if (hit && hit.m === m) return hit.none ? null : hit;
    const layers = [];
    if (isObj(outfit?.sfx)) layers.push(outfit.sfx);
    const dub = outfit ? outfitVoiceDub(outfit.voice, wish) : null;
    const fx = dub ? outfit.voice.fx?.[dub] : rec?.voiceFx?.[lang];
    if (isObj(fx)) layers.push(fx);
    let units = unitSfx(m, charId);
    const out = { m, none: !layers.length, charId, units, official: [], named: {}, pools: {}, generic: null, off: null, offOf: null };
    for (const l of layers) {
      if (isObj(l.units)) units = layered(units, l.units);
      if (isObj(l.official)) out.official.push(l.official);
      if (isObj(l.named)) Object.assign(out.named, l.named);
      if (isObj(l.pools)) Object.assign(out.pools, l.pools);
      if (isObj(l.generic)) out.generic = { ...out.generic, ...l.generic };
    }
    out.units = units;
    if (this.soundCache.size > 96) this.soundCache.clear();
    this.soundCache.set(key, out);
    return out.none ? null : out;
  }

  /** [CUSTOM 2026-11-28] A sound id's unit table (SFX_FIX applied; its outfit's sounds laid over). */
  _unitSfx(id) {
    const snd = this._sound(id);
    return snd ? snd.units : unitSfx(this.getManifest(), soundChar(id));
  }

  /** [CUSTOM 2026-11-28] An official bank by name as a sound id hears it (its outfit's swap; null there = silence). */
  _named(id, name) {
    const snd = id ? this._sound(id) : null;
    if (snd && Object.hasOwn(snd.named, name)) return snd.named[name];
    return this.namedBanks?.[name];
  }

  /**
   * [CUSTOM 2026-11-28] The bank settings the local manifest brings for the sounds it adds (skin_audio.py `banks`: the
   * same [max, pop, lo, hi, delay] as _banks.json), by URL — the files are the outfits' own, so one table serves all.
   */
  _extraBanks() {
    const m = typeof this.getManifest === 'function' ? this.getManifest() : null;
    if (this.extraBanksOf === m && this.extraBanks) return this.extraBanks;
    const out = {};
    const take = (l) => { if (isObj(l?.banks)) Object.assign(out, l.banks); };
    for (const c of Object.values(isObj(m?.chars) ? m.chars : {})) {
      if (!isObj(c)) continue;
      for (const l of Object.values(isObj(c.voiceFx) ? c.voiceFx : {})) take(l);
      for (const s of Object.values(isObj(c.skins) ? c.skins : {})) {
        if (!isObj(s)) continue;
        take(s.sfx);
        for (const l of Object.values(isObj(s.voice?.fx) ? s.voice.fx : {})) take(l);
      }
    }
    this.extraBanksOf = m;
    this.extraBanks = out;
    return out;
  }

  _applyVolumes() {
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.volumes.muted ? 0 : 1, t, 0.03);
      // perceptual curve
      this.bgmGain.gain.setTargetAtTime(this.volumes.bgm ** 2 * 0.55, t, 0.05);
      this.sfxGain.gain.setTargetAtTime(this.volumes.sfx ** 2 * 0.9, t, 0.03);
      // no 0.9: a voice line is already mastered as loud as the rest of the official mix (settings 干员语音 tunes it)
      this.voiceGain.gain.setTargetAtTime(this.volumes.voice ** 2, t, 0.03);
    } catch { /* ignore */ }
  }

  /** A sound did not load: tell `onFailed` (a cosmetic plugin's file falls back) and remember that it did. */
  _failed(url) {
    try { if (this.onFailed?.(url)) { this.fellBack.add(url); return true; } } catch { /* ignore */ }
    return false;
  }

  /** Fetch + decode (cached, LRU). Resolves null on failure. */
  _buffer(url) {
    if (!this.ctx || typeof url !== 'string' || !url) return Promise.resolve(null);
    const hit = this.buffers.get(url);
    if (hit) {
      this.buffers.delete(url);
      this.buffers.set(url, hit);
      return hit;
    }
    const p = (async () => {
      try {
        let ab;
        if (url.startsWith(LOCAL_BGM)) {
          // 自定义大厅音乐: the bytes of the player's own file (setLobbyTrack), never a request
          const own = this.lobbyTrack;
          if (!own || url !== LOCAL_BGM + own.id) return null;
          ab = await own.read();
        } else {
          // Extension-less URL first so download managers leave the BGM alone; a host without /media/ still works.
          const media = mediaUrl(url);
          let res = await fetch(media);
          if (media !== url && !isAudioResponse(res)) {
            // Drop the unusable response (404, or a 200 that is really index.html) before trying the original URL.
            try { await res.body?.cancel?.(); } catch { /* the fallback request matters more than draining this one */ }
            res = await fetch(url);
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          ab = await res.arrayBuffer();
        }
        const buf = await this.decodeBytes(ab);
        if (!buf && !url.startsWith(LOCAL_BGM)) this._failed(url);
        return buf;
      } catch (err) {
        this._warn(url, err);
        if (!url.startsWith(LOCAL_BGM)) this._failed(url);
        return null;
      }
    })();
    this.buffers.set(url, p);
    p.then((buf) => {
      // a decode that finishes after its entry left the cache (evicted while loading, or the player's own track
      // replaced or switched off meanwhile — setLobbyTrack) records nothing: bufBytes only ever counts entries of
      // `buffers`, so the budget of _trimBuffers can never keep a size it has no entry to evict (#814 review)
      if (!buf || this.buffers.get(url) !== p) return;
      try {
        this.bufBytes.set(url, pcmBytes(buf));
        this._trimBuffers();
      } catch { /* ignore */ }
    }, () => {});
    this._trimBuffers();
    return p;
  }

  /**
   * Decode audio bytes in this manager's context (null before the first gesture, or when the bytes do not decode).
   * ui/lobbyMedia.js checks the player's own music with it, and hands the result to setLobbyTrack (no second decode).
   * @param {ArrayBuffer} ab @returns {Promise<AudioBuffer|null>}
   */
  decodeBytes(ab) {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const r = ctx.decodeAudioData(ab, resolve, () => resolve(null));
        if (r && typeof r.then === 'function') r.then(resolve, () => resolve(null));
      } catch { resolve(null); }
    });
  }

  /** The loops the music needs now: the playing one, and the one being started (the latest playBgm's). */
  _bgmInUse() {
    const urls = new Set();
    if (this.bgm?.loopUrl) urls.add(this.bgm.loopUrl);
    if (this.bgmStarting && this.bgmStarting.token === this.bgmToken) urls.add(this.bgmStarting.url);
    return urls;
  }

  /**
   * Evict least-recently-used buffers until both the entry count and the decoded-PCM budget hold. The count alone is
   * not enough once voice lines are in the cache: 180 of them are ~100 MB of PCM (a voice decodes to 0.4–1.3 MB).
   * The loop that plays or is being started is never evicted. It counts, but the other sounds always keep at least half
   * the budget: one track alone can be past it (the official 190.9 s m_bat_kazimierz2_2_loop is ~73 MB of PCM at
   * 48 kHz stereo, the player's own lobby music up to ~140 MB), and before, such a track flushed every sound and then
   * itself on each start, as `bgm` is still null while it loads (#814 review) [ASSUMED: the half]. Over the budget,
   * idle tracks (BIG_BUFFER) leave first, then the LRU walk.
   */
  _trimBuffers() {
    const keep = this._bgmInUse();
    let bytes = 0;
    let kept = 0;
    for (const [url, n] of [...this.bufBytes]) {
      if (!this.buffers.has(url)) { this.bufBytes.delete(url); continue; } // never a size without its entry (see _buffer)
      if (keep.has(url)) kept += n; else bytes += n;
    }
    const limit = Math.max(BUFFER_BYTES - kept, BUFFER_BYTES / 2);
    if (this.buffers.size <= BUFFER_CACHE && bytes <= limit) return;
    const drop = (url) => {
      bytes -= this.bufBytes.get(url) || 0;
      this.buffers.delete(url);
      this.bufBytes.delete(url);
    };
    if (bytes > limit) {
      for (const url of [...this.buffers.keys()]) {
        if (bytes <= limit) break;
        if (!keep.has(url) && (this.bufBytes.get(url) || 0) > BIG_BUFFER) drop(url);
      }
    }
    for (const url of [...this.buffers.keys()]) {
      if (this.buffers.size <= BUFFER_CACHE && bytes <= limit) break;
      // never evict the music in use (a voice keeps its own reference to its buffer)
      if (!keep.has(url)) drop(url);
    }
  }

  /**
   * [CUSTOM] (owner's report 2026-11-20: menu sounds sometimes missing or late) fetch and decode every UI sound (sfx.ui,
   * ~55 short files, ~1.4 MB) as soon as the context exists, instead of each one at its first play: a first 你的回合 /
   * tab / countdown then sounds on time rather than after its download. Asked again when the manifest arrives later
   * (refreshBgm calls it); a sound already cached is not fetched twice (_buffer).
   */
  warmUi() {
    try {
      if (!this.ctx || this.volumes.muted || this.volumes.sfx <= 0) return;
      const ui = this.getManifest()?.audio?.sfx?.ui;
      if (!ui || typeof ui !== 'object' || this._uiWarmed === ui) return;
      this._uiWarmed = ui;
      // a moment after: the screen's music and the sound that unlocked the context go first
      const t = setTimeout(() => {
        if (!this.ctx || this.volumes.muted || this.volumes.sfx <= 0) { this._uiWarmed = null; return; }
        for (const u of new Set(Object.values(ui))) if (typeof u === 'string') this._buffer(u);
      }, WARM_UI_DELAY_MS);
      t?.unref?.();
    } catch { /* ignore */ }
  }

  /** Preload a list of URLs (e.g. UI SFX) once unlocked. */
  preload(urls) {
    if (!this.ctx) return;
    for (const u of Array.isArray(urls) ? urls : []) this._buffer(u);
  }

  // ---- BGM ------------------------------------------------------------------------------------------------

  /**
   * Switch BGM (null stops). Same loop URL ⇒ no restart. Before the first gesture, or while the music is silent
   * (`bgmSilent`), the key is only remembered (`wantBgm`) and nothing is downloaded; a different track that is still
   * playing stops. `_unlock` / `setVolumes` start the remembered track once it can be heard.
   * @param {string|null} key see bgmKeyFor
   */
  playBgm(key) {
    try {
      this.lastBgmKey = key;
      if (!this.ctx) { this.wantBgm = key; return; }
      if (this.bgmSilent) {
        this.wantBgm = key;
        const silentTrack = this._bgmTrack(key);
        if (this.bgm && silentTrack && this.bgm.loopUrl === silentTrack.loop) { this.bgm.key = key; return; }
        ++this.bgmToken; // a start still waiting for its download stays silent too
        this._fadeOutBgm();
        return;
      }
      this.wantBgm = null;
      const track = this._bgmTrack(key);
      if (this.bgm && track && this.bgm.loopUrl === track.loop) { this.bgm.key = key; return; }
      if (!track && !this.bgm) return;
      const token = ++this.bgmToken;
      this._fadeOutBgm();
      if (!track) return;
      this._startBgm(key, track, token);
    } catch (err) { this._warn('bgm', err); }
  }

  /**
   * The manifest changed under the music (a cosmetic plugin switched on or off, a room's set arriving, a file that fell
   * back — main.js): the screen's track again — playBgm keeps the same loop playing and starts another one.
   */
  refreshBgm() {
    if (this.lastBgmKey != null) this.playBgm(this.lastBgmKey);
    this.warmUi();
  }

  /**
   * 自定义大厅音乐 (ui/lobbyMedia.js): the player's own file in place of the lobby's track, wherever bgmKeyFor answers
   * 'lobby' (title, lobby, room, briefing, draft, 协议启动, result) — through the same BGM gain, fades and volume. `own` = { id, read }
   * (`read` resolves the file's bytes, decoded here: nothing is fetched), or null for the manifest's track again. The
   * screen's track changes at once. `decoded`: the AudioBuffer the file's check already made in this context
   * (decodeBytes), cached as the track instead of a second decode; like any idle track it leaves the cache first when
   * no lobby screen plays it (_trimBuffers).
   * @param {{ id: string, read: () => Promise<ArrayBuffer>, decoded?: AudioBuffer | null } | null} own
   */
  setLobbyTrack(own) {
    const prev = this.lobbyTrack;
    this.lobbyTrack = own && typeof own.read === 'function' && own.id ? { id: String(own.id), read: own.read } : null;
    if (prev && prev.id !== this.lobbyTrack?.id) { this.buffers.delete(LOCAL_BGM + prev.id); this.bufBytes.delete(LOCAL_BGM + prev.id); }
    const url = this.lobbyTrack ? LOCAL_BGM + this.lobbyTrack.id : null;
    if (url && own.decoded && this.ctx && !this.buffers.has(url) && pcmBytes(own.decoded) > 0) {
      this.buffers.set(url, Promise.resolve(own.decoded));
      this.bufBytes.set(url, pcmBytes(own.decoded));
    }
    this.refreshBgm();
    this._trimBuffers();
  }

  /** The track of a BGM key: the player's own lobby music (setLobbyTrack), else the manifest's (resolveBgm). */
  _bgmTrack(key) {
    if (key === 'lobby' && this.lobbyTrack) return { intro: null, loop: LOCAL_BGM + this.lobbyTrack.id };
    return resolveBgm(this.getManifest(), key);
  }

  async _startBgm(key, track, token) {
    // kept by _trimBuffers while it loads (before the first await: a cache miss below trims at once)
    this.bgmStarting = { url: track.loop, token };
    const [intro, loop] = await Promise.all([track.intro ? this._buffer(track.intro) : null, this._buffer(track.loop)]);
    if (token !== this.bgmToken || !this.ctx) return;
    // the player's own lobby track that would not load (its file gone or no longer decodable): the official track, and
    // ui/lobbyMedia.js is told (onLobbyTrackFailed) so the switch shows it off
    if (!loop && this.lobbyTrack && track.loop === LOCAL_BGM + this.lobbyTrack.id) {
      this.buffers.delete(track.loop);
      this.lobbyTrack = null;
      try { this.onLobbyTrackFailed?.(); } catch { /* ignore */ }
      const official = this._bgmTrack(key);
      if (official) this._startBgm(key, official, token);
      return;
    }
    // a cosmetic plugin's track that would not load: the track the manifest names now (its entry fell back)
    if ((!loop && this.fellBack.has(track.loop)) || (track.intro && !intro && this.fellBack.has(track.intro))) {
      const again = this._bgmTrack(key);
      if (again && (again.loop !== track.loop || again.intro !== track.intro)) { this._startBgm(key, again, token); return; }
    }
    if (!loop) return;
    try {
      const ctx = this.ctx;
      const gain = ctx.createGain();
      gain.connect(this.bgmGain);
      const t0 = ctx.currentTime + 0.05;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(1, t0 + FADE_S);
      const nodes = [];
      let loopAt = t0;
      if (intro) {
        const s = ctx.createBufferSource();
        s.buffer = intro;
        const g = ctx.createGain();
        s.connect(g); g.connect(gain);
        s.start(t0);
        const end = t0 + intro.duration;
        const xf = Math.min(XFADE_S, intro.duration / 2);
        g.gain.setValueAtTime(1, Math.max(t0, end - xf));
        g.gain.linearRampToValueAtTime(0, end);
        nodes.push({ src: s, gain: g });
        loopAt = end - xf;
      }
      const s = ctx.createBufferSource();
      s.buffer = loop;
      s.loop = true;
      const g = ctx.createGain();
      s.connect(g); g.connect(gain);
      if (intro) {
        g.gain.setValueAtTime(0, loopAt);
        g.gain.linearRampToValueAtTime(1, loopAt + Math.min(XFADE_S, intro.duration / 2));
      }
      s.start(loopAt);
      nodes.push({ src: s, gain: g });
      this.bgm = { key, loopUrl: track.loop, nodes, gain };
    } catch (err) { this._warn('bgm-start', err); }
  }

  _fadeOutBgm() {
    const cur = this.bgm;
    this.bgm = null;
    if (!cur || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      cur.gain.gain.cancelScheduledValues(t);
      cur.gain.gain.setValueAtTime(cur.gain.gain.value, t);
      cur.gain.gain.linearRampToValueAtTime(0, t + FADE_S);
      for (const n of cur.nodes) { try { n.src.stop(t + FADE_S + 0.05); } catch { /* ignore */ } }
      setTimeout(() => { try { cur.gain.disconnect(); } catch { /* ignore */ } }, (FADE_S + 0.3) * 1000);
    } catch { /* ignore */ }
  }

  // ---- SFX ------------------------------------------------------------------------------------------------

  /** The official ADD_BOND bank has maxSoundAllowed=1 / popOldest=true. No extra cooldown. */
  stopBondCue(scope = null) {
    if (scope && this.bondCueScope !== scope) return;
    this.bondCueToken++;
    this.bondCueScope = null;
    const cur = this.bondCueNode;
    this.bondCueNode = null;
    if (!cur) return;
    try { cur.src.stop(); } catch { /* already ended */ }
    cur.end();
  }

  /**
   * @param {string} url @param {number} volume @param {string} [scope]
   * @param {(() => unknown) | null} [again] the cue's URL picked from the manifest again — played instead once when this
   *   one was a cosmetic plugin's file that would not load (its entry fell back: see the header), like _play's
   */
  _playBondCue(url, volume, scope = 'prep', again = null) {
    this.stopBondCue();
    const token = this.bondCueToken, ctx = this.ctx;
    if (!ctx || !url || this.volumes.muted || this.volumes.sfx <= 0) return;
    this.bondCueScope = scope;
    this.bondCueAt = typeof performance !== 'undefined' ? performance.now() : 0;
    this._buffer(url).then((buf) => {
      if (!buf && again && this.fellBack.has(url) && token === this.bondCueToken && ctx === this.ctx) {
        const next = again();
        if (typeof next === 'string' && next !== url) this._playBondCue(next, volume, scope);
        return;
      }
      if (!buf || token !== this.bondCueToken || ctx !== this.ctx || this.volumes.muted || this.volumes.sfx <= 0) return;
      let src, gain;
      const end = () => {
        try { src?.disconnect(); gain?.disconnect(); } catch { /* ignore */ }
        if (this.bondCueNode?.src === src) this.bondCueNode = null;
      };
      try {
        src = ctx.createBufferSource(); gain = ctx.createGain();
        src.buffer = buf;
        gain.gain.value = Math.max(0, Math.min(1.5, volume));
        src.connect(gain); gain.connect(this.sfxGain);
        src.onended = end;
        this.bondCueNode = { src, gain, end };
        src.start();
      } catch { end(); }
    }, () => {});
  }

  /**
   * One cue per gain that comes with its ball (main.js m.layer → screens/game.js; a battle 'layer' with its tile), including
   * several layers at once or an inactive bond.
   */
  layerGain(bondId, add, scope = 'prep') {
    if (typeof bondId === 'string' && bondId && Number.isFinite(add) && add > 0) this.sfx('bondUp', { volume: 0.7, scope });
  }

  /**
   * @param {string} url
   * @param {{ volume?: number, rate?: number, limited?: boolean, unitKey?: string | null, again?: (() => unknown) | null, pool?: any }} [o]
   *   again: the sound's URL picked from the manifest again — played instead once when this one was a cosmetic plugin's
   *   file that would not load (its entry fell back: see the header)
   */
  /**
   * The official bank settings of a sound file: { max (maxSoundAllowed, 0 = no limit), pop (popOldest), lo / hi (its
   * pitch range: a random pitch per play), delay (s) } — null while the table loads or for a file no bank names.
   */
  _bankOf(url) {
    if (!this.banks && !this.banksReq && typeof fetch === 'function') {
      this.banksReq = fetch('/assets/audio/_banks.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
        .then((j) => { this.banks = j && typeof j === 'object' ? j : {}; });
    }
    // ([CUSTOM 2026-11-28] a sound the local manifest brought — an outfit's own — has its settings there, under its plain
    // URL: the served manifest content-hashes the URLs it names, not that table's keys — _extraBanks)
    const b = (this.banks && this.banks[url]) || (typeof url === 'string' && url ? this._extraBanks()[unhashedUrl(url)] : null);
    return Array.isArray(b) ? { max: b[0] | 0, pop: !!b[1], lo: +b[2] || 1, hi: +b[3] || 1, delay: +b[4] || 0 } : null;
  }

  /** [CUSTOM] (owner's report 2026-11-13) Is this 'atk' the strike of a melee swing (swing e[4] 1) of a unit with a ranged attack too? */
  _meleeStrike(e, now) {
    const at = this.meleeAt?.get(e[1]);
    return e[3] === 'none' && at != null && now - at < 4000;
  }

  /**
   * An operator's official combat sounds while skill `n` runs (0: none) — { start, on, hit, born, reach, proj } banks of
   * [url | null, weight, volume] (tools/assets/unitsfx.py: the game's battle.ON_ABILITY_* / ON_PROJECTILE_* banks of the
   * ability its mode uses). null while loading / for a unit without them (the manifest's attack / hit then).
   */
  _officialOf(id, n) {
    if (!this.official && !this.officialReq && typeof fetch === 'function') {
      this.officialReq = fetch('/assets/audio/_unitsfx.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
        .then((j) => { this.official = (j && j.chars) || {}; this.namedBanks = (j && j.named) || {}; this.enemyCasts = (j && j.casts) || {}; this.enemyProjs = (j && j.projs) || {}; });
    }
    // [CUSTOM 2026-11-28] `id` is a sound id: an outfit's (`<charId>@…`) lays its patch over the operator's table
    const defId = soundChar(id);
    let c = this.official && this.official[defId];
    const snd = this.official ? this._sound(id) : null;
    if (snd && snd.official.length) {
      if (snd.offOf !== this.official) { snd.off = snd.official.reduce((t, p) => layered(t, p), c || {}); snd.offOf = this.official; }
      c = snd.off;
    }
    let o = c ? c[String(n)] || c['0'] || null : null;
    const add = o && OFFICIAL_SKILL_ATTACK[defId]?.[n];
    if (add) {
      o = { ...o };
      for (const [k, name] of Object.entries(add)) {
        if (name == null) { delete o[k]; continue; }
        const b = this._named(id, name);
        if (b) o[k] = b;
      }
    }
    const drop = o && OFFICIAL_DROP[defId]?.[n];
    if (!drop) return o;
    const out = { ...o };
    for (const k of drop) delete out[k];
    return out;
  }

  /**
   * [CUSTOM] (user report: 宴's S2 made no sound the first time in a session) start loading the official sound tables
   * (_unitsfx.json, _banks.json) as a battle begins — they were first asked for by the first sound that needed them,
   * which then found nothing and stayed silent.
   */
  _warmTables() {
    try { this._officialOf('', 0); this._bankOf(''); } catch { /* ignore */ }
  }

  /**
   * [CUSTOM] Game seconds per real second of the battle on screen (the renderer's clock: interp rate, ~2 online, the
   * battle's speed locally) — set by the screen (setGameRate); 2 (the server's pace) until then.
   */
  _gameRate() { const r = Number(this.gameRate); return r > 0.05 && r < 20 ? r : 2; }

  /** [CUSTOM] The battle clock's game seconds per real second (see _gameRate). */
  setGameRate(r) { if (Number(r) > 0) this.gameRate = Number(r); }

  /**
   * [CUSTOM] (owner's report 2026-11-14: 杰斯顿·威廉姆斯's revive was silent) a sound an enemy's Spine clip rings through
   * one of its events — the game's battle.ON_SPINE_EVENT_TRIGGER.<enemy>.<event> bank (tools/assets/unitsfx.py
   * SPINE_EV; render/units.js onSpineEvent). False when there is none.
   */
  spineEventSfx(defId, event, unitKey = null) {
    if (!defId || !event) return false;
    if (!this.namedBanks) { try { this._warmTables(); } catch { /* ignore */ } return false; }
    return this._playBank(this.namedBanks[`battle.ON_SPINE_EVENT_TRIGGER.${defId}.${event}`], unitKey);
  }

  /** Play one official bank: a sound drawn by its weights (an empty one is a silent draw), at its volume. */
  _playBank(list, unitKey, rate = 1, after = 0, reserve = false) {
    if (!Array.isArray(list) || !list.length) return false;
    let total = 0;
    for (const x of list) total += x[1] > 0 ? x[1] : 0;
    let r = this.random() * total, pick = list[list.length - 1];
    for (const x of list) { r -= x[1] > 0 ? x[1] : 0; if (r < 0) { pick = x; break; } }
    if (pick && typeof pick[0] === 'string') {
      // this bank's own delay / pitch (entries 3…5) over the file's table defaults; the delay runs at the speed of the
      // clip that started it (`rate`: the swing's wind over the clip's strike time — the wind-up stays on the draw)
      // [CUSTOM] (user report 2026-10-23: 普罗旺斯's crossbow sound ~0.5 s after her shot) the delay is game time — the
      // clip it waits on plays at the battle's game speed (~2 game s per real s) — so it is scaled to real time here
      const def = this._bankOf(pick[0]);
      const g = this._gameRate();
      const bank = pick.length > 3 ? { ...(def || { max: 2, pop: true }), delay: (pick[3] > 0 ? pick[3] : 0) * rate / g, lo: pick[4] || 1, hi: pick[5] || 1 }
        : def && def.delay > 0 ? { ...def, delay: def.delay * rate / g } : def;
      // [CUSTOM] (owner's report 2026-11-03: 凛御银灰 S2 far too quiet) × the bank's mixer group gain (entry 6: the game's
      // MainMixer, over a normal operator attack — tools/assets/unitsfx.py MIX_DB): a skill's start rings 5.7 dB louder
      const mix = pick[6] > 0 ? pick[6] : 1;
      const go = () => this._play(pick[0], { volume: 0.55 * Math.min(1, pick[2] >= 0 ? pick[2] : 1) * mix, limited: true, bank, unitKey, noGap: true, reserve });
      // `after` (s): a later hit of the same volley — started by a timer, so it takes its bank's slot when it sounds (a
      // maxSoundAllowed-1 bank scheduled ahead would have its earlier hits popped before they began)
      if (after > 0) setTimeout(go, after * 1000); else go();
    }
    return true;
  }

  /**
   * How much slower (> 1) or faster than its own speed a unit's attack clip plays this swing: `wind` (s to the strike)
   * over the clip's strike time (manifest chars[id].spine.front.hits, the running skill's clip when it has one), as the
   * renderer plays it (spine.js swing(): clamped 0.2…6 × speed). 1 when unknown.
   */
  _swingRate(u, wind) {
    try {
      const sp = this.getManifest()?.chars?.[u.def]?.spine?.front;
      if (!sp || !(wind > 0)) return 1;
      const sk = u.skillActive && Number.isInteger(u.skillIndex) ? sp.anims?.skills?.[u.skillIndex] : null;
      const clip = (sk && sk.loop) || sp.anims?.attack?.loop;
      const hit = clip && sp.hits?.[clip]?.[0];
      return hit > 0.05 ? Math.max(1 / 6, Math.min(5, wind / hit)) : 1;
    } catch { return 1; }
  }

  /** The skill number a tracked unit's official sounds follow (its equipped skill while it runs, else 0). */
  _skillNo(u) { return u && u.skillActive && Number.isInteger(u.skillIndex) ? u.skillIndex + 1 : 0; }

  /**
   * [CUSTOM 2026-12-23] (owner: "gummy's normal hit still has no sound if her s1 is ready" — "sometimes") The skill
   * number of a strike ('atk'): the one its swing started under, not the one in force as it lands. 古米's pan swing
   * started, a hit on her turned 备用军粮 on (SKILL_RANGE: herself injured) and the pan landed 0.1 s later as a normal
   * attack (the sim cuts no committed swing) — rung as the skill's, whose heal ability has no pan impact (OFFICIAL_DROP),
   * so it was silent. A swing that carries an instant / charge skill's attack (sim 'swing' e[5] 1) is that skill's, even
   * before the skill's own event comes. The swing's strikes are the 'atk' of one batch; any later one, or a strike with
   * no swing, follows the skill in force (_skillNo).
   */
  _strikeSkillNo(u, now) {
    const sw = u?.swingSkill;
    if (!sw || now - sw.at > 4000 || (sw.used != null && sw.used !== now)) return this._skillNo(u);
    sw.used = now;
    return sw.n;
  }

  _play(url, { volume = 1, rate = 1, limited = false, unitKey = null, again = null, pool = null, priority = false, noGap = false, bank = null, reserve = false } = {}) {
    if (!this.ctx || !url || this.volumes.muted || this.volumes.sfx <= 0) return;
    if (limited && pool) { this._playPool(url, { volume, unitKey, again, pool }); return; }
    // [CUSTOM] (owner's report 2026-11-13: two 普罗旺斯 shooting together rang only every other shot) a bank sound with a
    // start delay takes its bank slot (maxSoundAllowed) when it starts sounding, not while it waits: her crossbow's
    // p_atk_crossbow_n waits 0.5 game s (bank max 2, no popOldest) — two copies waiting + playing outlasted her attack
    // interval, so the next pair found both slots taken and was dropped
    if (limited && bank && bank.delay > 0) {
      const later = { ...bank, delay: 0 };
      setTimeout(() => this._play(url, { volume, rate, limited, unitKey, again, pool, priority, noGap, bank: later, reserve }), bank.delay * 1000);
      return;
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const live = this.liveByUrl || (this.liveByUrl = new Map());   // url → started copies, oldest first (popOldest)
    const pop = () => { const l = live.get(url); const o = l && l.shift(); if (!o) return false; o(); return true; };
    // the bank's pitch: a random one in its range per play (official minPitch / maxPitch — 安洁莉娜's impact 0.8…1.2)
    if (bank && (bank.lo !== 1 || bank.hi !== 1)) rate *= bank.lo + (bank.hi - bank.lo) * this.random();
    if (limited) {
      const o = bank || priority || noGap ? { priority, popOldest: pop, skipGap: noGap, bank, reserve } : null;
      if (!this.limiter.tryAcquire(now, unitKey, url, this.limiter.maxPerUrl, o)) return;
    }
    else if (this.uiVoices >= 12) return;
    else this.uiVoices += 1;
    const release = () => { if (limited) this.limiter.release(url); else this.uiVoices = Math.max(0, this.uiVoices - 1); };
    this._buffer(url).then((buf) => {
      if (!buf && again && this.fellBack.has(url)) {
        release();
        const next = again();
        if (typeof next === 'string' && next !== url) this._play(next, { volume, rate, limited, unitKey });
        return;
      }
      if (!buf || !this.ctx) { release(); return; }
      try {
        const s = this.ctx.createBufferSource();
        s.buffer = buf;
        s.playbackRate.value = rate;
        const g = this.ctx.createGain();
        g.gain.value = Math.max(0, Math.min(1.5, volume));
        s.connect(g); g.connect(this.sfxGain);
        let done = false;
        const end = () => {
          if (done) return;
          done = true; release(); try { g.disconnect(); } catch { /* ignore */ }
          const l = live.get(url); if (l) { const i = l.indexOf(stop); if (i >= 0) l.splice(i, 1); if (!l.length) live.delete(url); }
        };
        // popped by a newer copy (popOldest): a 30 ms fade, then gone
        const stop = () => {
          if (done) return;
          try { const t = this.ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.03); s.stop(t + 0.035); } catch { /* ignore */ }
          end();
        };
        s.onended = end;
        const delay = bank && bank.delay > 0 ? bank.delay : 0;   // the bank's own start delay
        setTimeout(end, (buf.duration / rate + delay) * 1000 + 250); // safety if onended never fires
        s.start(delay ? this.ctx.currentTime + delay : 0);
        if (limited) { const l = live.get(url) || []; l.push(stop); live.set(url, l); }
      } catch { release(); }
    }, release);
  }

  /**
   * Official attack/hit pool (#680, audio_data.json soundFXBanks). Decode and delay are bounded separately from
   * playing voices: admission/takeover happens only when playback is due, so a sustained stream cannot keep
   * replacing sources before any start. [ASSUMED] Pending caps/coalescing/expiry, audio-clock due admission and
   * field-owned cancellation are web-client scheduling guards (review #680).
   */
  _playPool(url, { volume, unitKey, again, pool }) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let load = this.poolLoads.get(url);
    const key = `${pool.id}:${unitKey ?? ''}`;
    const previous = load?.get(key);
    if (previous) { this._dropPoolRequest(previous); load.delete(key); }
    if (this.poolRequests.size >= POOL_PENDING_MAX || (!load && this.poolLoads.size >= POOL_PENDING_MAX)) return;
    const req = { url, volume, unitKey, again, pool, ctx: this.ctx, token: this.poolFieldToken, at: now, timer: null };
    this.poolRequests.add(req);
    if (load) { load.set(key, req); return; }
    load = new Map([[key, req]]);
    this.poolLoads.set(url, load);
    try {
      this._buffer(url).then(buf => this._poolDecoded(url, load, buf), () => this._poolDecoded(url, load, null));
    } catch { this._poolDecoded(url, load, null); }
  }

  _poolRequestCurrent(req) {
    return this.poolRequests.has(req) && req.token === this.poolFieldToken && req.ctx === this.ctx
      && !this.volumes.muted && this.volumes.sfx > 0;
  }

  _dropPoolRequest(req) {
    clearTimeout(req.timer);
    this.poolRequests.delete(req);
  }

  _poolDecoded(url, load, buf) {
    this.poolLoads.delete(url);
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const req of load.values()) {
      if (!this._poolRequestCurrent(req) || now - req.at > POOL_DECODE_MAX_MS) { this._dropPoolRequest(req); continue; }
      if (!buf) {
        this._dropPoolRequest(req);
        const next = req.again && this.fellBack.has(url) ? req.again() : null;
        if (typeof next === 'string' && next !== url) this._play(next, { volume: req.volume, limited: true, unitKey: req.unitKey, pool: req.pool });
        continue;
      }
      // ([CUSTOM 2026-11-28] and a sound the local manifest brought: /assets/local/audio/sfx/<the same path>)
      const path = unhashedUrl(url).replace(/^\/assets\/(?:local\/)?audio\/sfx\//, '');
      const sound = req.pool.sounds?.[path];
      const delay = Math.max(0, sound?.delay || 0);
      const due = req.ctx.currentTime + delay;
      const ready = () => {
        if (!this._poolRequestCurrent(req)) { this._dropPoolRequest(req); return; }
        // Wall timers also run while AudioContext is suspended. Keep the file's delay on the audio clock.
        const remaining = due - req.ctx.currentTime;
        if (remaining > 1e-6) {
          req.timer = setTimeout(ready, Math.max(10, remaining * 1000));
          return;
        }
        this._dropPoolRequest(req);
        this._startPool(req, buf, sound);
      };
      ready();
    }
    load.clear();
  }

  /** Admit only playing instances. A zero official cap is unlimited within the remake's global budget. */
  _startPool({ ctx, url, volume, unitKey, pool }, buf, sound) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!this.limiter.gapsAllow(now, unitKey, url)) return;
    const voices = this.poolVoices.get(pool.id) || [];
    const limit = pool.maxSoundAllowed > 0 ? pool.maxSoundAllowed : Infinity;
    const oldest = voices.length >= limit ? voices[0] : null;
    if (oldest && !pool.popOldest) return;
    if (!oldest && this.limiter.active >= this.limiter.maxVoices) return;
    const lo = sound?.minPitch > 0 ? sound.minPitch : 1;
    const hi = sound?.maxPitch >= lo ? sound.maxPitch : lo;
    // [ASSUMED] Uniform draw within the played file's official range; absent cosmetic files use pitch 1 / delay 0.
    const rate = lo + (hi - lo) * Math.max(0, Math.min(1, this.random()));
    let src, gain, timer, acquired = false, done = false;
    const end = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (acquired) {
        this.limiter.release(url);
        const index = voices.indexOf(voice);
        if (index >= 0) voices.splice(index, 1);
        if (!voices.length) this.poolVoices.delete(pool.id);
      }
      try { src?.disconnect(); gain?.disconnect(); } catch { /* ignore */ }
    };
    const voice = { stop: () => { try { src?.stop(); } catch { /* already ended */ } end(); } };
    try {
      src = ctx.createBufferSource(); gain = ctx.createGain();
      src.buffer = buf; src.playbackRate.value = rate;
      gain.gain.value = Math.max(0, Math.min(1.5, volume));
      src.connect(gain); gain.connect(this.sfxGain);
      if (oldest) oldest.stop();
      acquired = this.limiter.tryAcquire(now, unitKey, url, Infinity);
      if (!acquired) { end(); return; }
      voices.push(voice); this.poolVoices.set(pool.id, voices);
      src.onended = end;
      src.start(ctx.currentTime);
      timer = setTimeout(end, buf.duration / rate * 1000 + 250);
    } catch { end(); }
  }

  /** Field replacement, battle exit and screen cleanup invalidate downloads/delays and stop every playing pool source. */
  stopPoolSounds() {
    this.poolFieldToken++;
    for (const req of this.poolRequests) this._dropPoolRequest(req);
    // Keep empty loads subscribed: clearing this map would attach more handlers to the same stalled promise next field.
    for (const load of this.poolLoads.values()) load.clear();
    for (const voices of this.poolVoices.values()) for (const voice of [...voices]) voice.stop();
  }

  /**
   * UI sound by name (sfx.ui keys). Unknown names are ignored.
   * @param {string} name
   * @param {{ volume?: number, scope?: string }} [o]
   */
  sfx(name, o = {}) {
    // [CUSTOM 2026-11-27] (owner: "make button presses have audio feedback in the menus") ui/buttonSfx.js listens: a UI
    // sound a press's own handler plays means that press gets no extra button click
    try { this.uiSfxHook?.(name); } catch { /* ignore */ }
    try {
      this.warmUi(); // (the manifest may have arrived after the context: the first UI sound asks for the rest)
      const pick = () => this.getManifest()?.audio?.sfx?.ui?.[name];
      const url = pick();
      if (typeof url === 'string') {
        if (name === 'bondUp') this._playBondCue(url, o.volume ?? 0.9, o.scope, pick);
        else this._play(url, { volume: o.volume ?? 0.9, again: pick });
      }
    } catch { /* ignore */ }
  }

  /** Battle sound by name (sfx.battle keys), limited like unit sounds. */
  battle(name, o = {}) {
    try {
      const pick = () => this.getManifest()?.audio?.sfx?.battle?.[name];
      const url = pick();
      if (typeof url === 'string') this._play(url, { volume: o.volume ?? 0.7, limited: true, unitKey: 'unitKey' in o ? o.unitKey : `b:${name}`, again: pick, bank: o.bank ?? null, priority: !!o.priority, noGap: !!o.noGap });
    } catch { /* ignore */ }
  }

  /**
   * Per-unit sound (attack/hit/skill/die/born), throttled.
   * @param {string} defId charId/tokenId/enemyId (or chess id — mapped via its spine/char id by the caller)
   * @param {'attack'|'hit'|'skill'|'die'|'born'} kind
   * @param {number|string} unitId battle unit id (cooldown key)
   * @param {number} [skillIndex] the unit's equipped skill slot (0-based)
   * @param {boolean} [skillActive] whether that skill runs right now (`attacks` / `hits` need it, see header)
   * @returns {boolean} whether a unit-specific sound exists
   */
  unit(id, kind, unitId, skillIndex, skillActive = false) {
    try {
      // [CUSTOM 2026-11-28] `id` is a sound id (the model id, or the outfit the unit wears): its table, its pools; a
      // sound of several takes (a voiced one) draws one per play
      const defId = soundChar(id);
      const snd = this._sound(id);
      const take = (v) => oneOf(v, () => this.random());
      const pick = () => {
        const u = snd ? snd.units : unitSfx(this.getManifest(), defId);   // [CUSTOM] SFX_FIX applied
        // DESIGN §16: the equipped skill's own ON_SKILL_START sound (`skills[index]`) when the manifest has it
        const own = take(kind === 'skill' && Number.isInteger(skillIndex) && u?.skills ? u.skills[skillIndex] : null);
        // the running skill's own swing / impact (header); only while it runs — otherwise 能天使 S2's file would ring
        // on every normal attack of hers (exactly what normalAttackSfx keeps out). 赤刃明霄陈 S3: `attacks[2]` = the S3
        // swing, `hits[2]` = the S3 slash's impact.
        const table = kind === 'attack' ? u?.attacks : kind === 'hit' ? u?.hits : null;
        const mode = skillActive && Number.isInteger(skillIndex) && table ? table[skillIndex] : null;
        return { u, mode, own, url: typeof own === 'string' ? own : typeof mode === 'string' ? mode : take(u?.[kind]) };
      };
      const { u, mode, own: ownSkill, url } = pick();
      if (kind === 'skill' && /^char_/.test(String(defId))) {
        const own = ownSkill;
        if (typeof own !== 'string') {
          // [CUSTOM] the unit's generic `skill` file is another skill's own when it carries that skill's mode suffix
          // (溯光星源's `skill` is her S3's p_skill_strbsvr_s: her S2 rang it every few attacks) — not this skill's.
          // (user report 2026-10-17) A skill with no ON_SKILL_START bank of its own (雷蛇 S1, 古米 S1) makes no activation
          // sound: the game has no generic one — the b_char_atkboost we played for them was our stand-in. Its own ability
          // sound (`act`, handleBattleEvents: 雷蛇 S1's b_char_addshield) still plays.
          const sfx = Number.isInteger(skillIndex) ? SKILL_MODE_SUFFIX[skillIndex] : null;
          const m = typeof url === 'string' ? /(_[dhs])\.mp3$/.exec(url) : null;
          if (typeof url !== 'string' || (m && sfx && m[1] !== sfx)) return false;
        }
      }
      if (typeof url !== 'string') return false;
      // a skill-mode file is fine here when it IS the running skill's (mode); the gate is for normal attacks
      if ((kind === 'attack' || kind === 'hit') && typeof mode !== 'string' && !normalAttackSfx(defId, url)) return false;
      // the official bank's mix (header): a silent roll still counts as the unit's own sound (no generic fallback)
      const mix = kind === 'skill' ? null : typeof mode === 'string'
        ? (kind === 'attack' ? u?.attackMix : u?.hitMix)?.[skillIndex] : u?.mix?.[kind];
      if (!unitSoundPlays(mix, this.random())) return true;
      const poolId = typeof mode === 'string'
        ? (kind === 'attack' ? u?.attackPools : u?.hitPools)?.[skillIndex] : u?.pools?.[kind];
      const params = (snd && poolId != null ? snd.pools[poolId] : null) || this.getManifest()?.audio?.sfx?.pools?.[poolId];
      const pool = params ? { ...params, id: poolId } : null;
      // the official pool of the manifest (#680: soundFXBanks limit / popOldest / pitch / delay) when it names one; else
      // [CUSTOM] the file's own official bank (_banks.json, tools/assets/sfxbanks.py) — the same parameters, for the
      // sounds the manifest has no pool for
      if (pool) {
        // [CUSTOM] (owner's report 2026-11-07: "something about sound effects sound off … match the game") × the bank's
        // mixer group (pool `mixer`, tools/assets/audio.mjs mixerGain: its gain over the operators' normal attack): an
        // ordinary enemy's hit 0.59, an elite's / boss's 0.94, an ordinary enemy's swing 0.47 — as the official
        // banks of _unitsfx.json already carry
        const mixer = Number(pool.mixer) > 0 ? Number(pool.mixer) : 1;
        this._play(url, { volume: unitGain(kind === 'attack' || kind === 'hit' ? 0.55 : 0.8, mix) * mixer, limited: true, unitKey: `${unitId}:${kind}`, again: () => pick().url, pool });
        return true;
      }
      const bank = this._bankOf(url);
      this._play(url, { volume: unitGain(kind === 'attack' || kind === 'hit' ? 0.55 : 0.8, mix), limited: true, again: () => pick().url,
        bank,
        // [CUSTOM] (user report 2026-10-14) no per-unit cooldown on attack / impact sounds: the official banks have none
        // (maxSoundAllowed 2 + popOldest, see SfxLimiter), and 160 ms dropped hits of a fast attacker, more so at 2×
        unitKey: kind === 'attack' || kind === 'hit' ? null : `${unitId}:${kind}`, priority: kind === 'skill',
        // [CUSTOM] (user request 2026-10-15) and no per-URL gap either: like the official bank every attack / impact
        // starts at once — never delayed, never dropped — and a third copy stops the oldest (maxSoundAllowed 2 +
        // popOldest), so a very fast attacker stays in time with her shots
        noGap: kind === 'attack' || kind === 'hit' });
      return true;
    } catch { return false; }
  }

  // ---- operator battle voice ----------------------------------------------------------------------------------

  /**
   * Play an operator's battle line (the tree voiceLangFor picks — voiceLine; a slot with several lines draws one
   * at random).
   * Every caller is a running battle's own event stream or its settlement, except 选中干员: the detail panel opening on
   * an operator the player tapped, in every phase (ui/detailPanel.js `voice`; the owner's request of 2026-10-08). The
   * line must pass VoiceGate: one at a time, a global gap, a per-unit cooldown, higher priority wins.
   * @param {string} charId e.g. 'char_263_skadi'
   * @param {'start'|'faceEnemy'|'select'|'place'|'skill1'|'skill2'|'skill3'|'skill4'|'squad'|'squadFirst'
   *   |'resultFour'|'resultThree'|'resultTwo'|'resultLose'|'gacha'} slot
   * @param {{ unitKey?: string|number|null, volume?: number }} [o] `unitKey` = the cooldown key (a battle unit id)
   * @returns {boolean} whether such a line exists and started
   */
  voice(charId, slot, o = {}) {
    try {
      if (!this.ctx || !this.voiceGain || this.volumes.muted || this.volumes.voice <= 0) return false;
      if (typeof charId !== 'string' || typeof slot !== 'string') return false;
      // the chosen dub's line (settings 语音语言), with the Chinese file of the same name as its fallback (voiceLine)
      // ([CUSTOM 2026-11-28] `o.skin`: the outfit the speaker wears — its own voice set when it has one, unitVoiceLine)
      const pick = () => this._voiceLine(charId, slot, o.skin);
      const line = pick();
      if (!line) return false;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const verdict = this.voiceGate.request(slot, o.unitKey ?? null, now);
      if (verdict === 'drop') return false;
      if (verdict === 'preempt') this._stopVoice();
      this.voiceGate.start(slot, o.unitKey ?? null, now);
      const token = ++this.voiceToken;
      this._playVoice(line.url, token, o.volume, line.fallback, pick);
      return true;
    } catch (err) { this._warn('voice', err); return false; }
  }

  /**
   * [CUSTOM 2026-11-23] (owner: "Something about interacting with an operator for the first time causes the camera
   * movement to feel stuttery") fetch and decode one voice line ahead (the buffer cache, _buffer), so the first 选中干员
   * line of an operator plays without loading then. Nothing plays; nothing happens without a running context.
   * @param {string} charId @param {string} slot
   */
  preloadVoice(charId, slot = 'select', skin = null) {
    try {
      if (!this.ctx || typeof charId !== 'string') return;
      const line = this._voiceLine(charId, slot, skin);
      if (line?.url) this._buffer(line.url);
    } catch { /* ahead of time only */ }
  }

  /** [CUSTOM 2026-11-28] The line `charId` says for `slot` — in its outfit's own voice when `skin` has one (unitVoiceLine). */
  _voiceLine(charId, slot, skin = null) {
    return unitVoiceLine(this.getManifest(), charId, slot, { skin: typeof skin === 'string' && skin ? skin : null,
      lang: this._voiceLangOf(charId), wish: this._voiceWish(charId) });
  }

  /** [CUSTOM 2026-11-28] The outfit a card's operator is drawn in (installAudio `wornSkin`), for its 选中 / result line. */
  skinFor(charId, ownerId, sent = null) {
    try { const id = typeof this.wornSkin === 'function' ? this.wornSkin(charId, ownerId, sent) : null; return typeof id === 'string' && id ? id : null; } catch { return null; }
  }

  /**
   * 试听 (the per-operator dropdown): one line of `charId` in `lang`, outside a battle — roster and DIY details are
   * no battle, so it skips VoiceGate's cooldowns and takes the voice channel over from whatever is on air.
   * An omitted `lang` (跟随全局, or a saved choice this server does not have) uses voiceLangFor. An explicit lang
   * plays that tree, with the Chinese file of the same name when the line is missing.
   * @param {string} charId
   * @param {string} [lang] cn | jp | en | kr | native
   * @returns {boolean} whether a line exists and started
   */
  previewVoice(charId, lang, skin = null) {
    try {
      if (!this.ctx || !this.voiceGain || this.volumes.muted || this.volumes.voice <= 0) return false;
      if (typeof charId !== 'string') return false;
      // [CUSTOM 2026-11-28] `skin`: an outfit with its own voice set is heard in it (the picker's 试听语音)
      const m = this.getManifest();
      const own = typeof skin === 'string' && soundChar(skin) === charId ? outfitOf(m, skin)?.voice : null;
      const wish = VOICE_PICKS.includes(lang) ? lang : this._voiceWish(charId);
      const dub = outfitVoiceDub(own, wish);
      const slots = dub ? own[dub] : m?.audio?.voice?.[charId];
      if (!slots || typeof slots !== 'object') return false;
      const slot = ['select', 'place', 'start'].find((s) => slots[s]) || Object.keys(slots)[0];
      if (!slot) return false;
      const resolved = VOICE_PICKS.includes(lang) ? lang : this._voiceLangOf(charId);
      const line = unitVoiceLine(m, charId, slot, { skin: dub ? skin : null, lang: resolved, wish });
      if (!line) return false;
      this._stopVoice();
      this.voiceGate.start(slot, null, typeof performance !== 'undefined' ? performance.now() : Date.now());
      const token = ++this.voiceToken;
      this._playVoice(line.url, token, 1, line.fallback);
      return true;
    } catch (err) { this._warn('voice-preview', err); return false; }
  }

  /**
   * Fetch/decode and start one voice line through the voice channel. `fallback`: the line to play instead when this one
   * cannot be loaded (a JP file the host lacks → the Chinese file of the same name; voiceLine) — same token, same gate.
   * `again`: the slot's line picked from the manifest again — played instead (once) when this one was a cosmetic plugin's
   * file that would not load (its entry fell back: see the header).
   */
  _playVoice(url, token, volume, fallback = null, again = null) {
    // `token` is the line's own `voiceToken`. Every deferred step below — the decode, a failed fetch, `onended` and the
    // safety timer — can land AFTER this line was taken over or stopped: `voiceToken` has moved on and the channel then
    // belongs to the line that replaced it. So each step re-checks its token and, when it is stale, touches NOTHING:
    // `_stopVoice` (takeover / stop) and `setFieldUnits` released the gate themselves. An unconditional release here let
    // a stale callback free the channel the NEW line had just taken, and the next line walked in on top of it (review
    // on #73).
    const failed = () => {
      if (token !== this.voiceToken) return;   // taken over / stopped meanwhile: not ours to release
      const next = again && this.fellBack.has(url) ? again() : null;
      if (next && next.url !== url && this.ctx && this.voiceGain) this._playVoice(next.url, token, volume, next.fallback);
      else if (fallback && fallback !== url && this.ctx && this.voiceGain) this._playVoice(fallback, token, volume);
      else this.voiceGate.release();
    };
    this._buffer(url).then((buf) => {
      if (token !== this.voiceToken) return;   // taken over / stopped while it decoded: not ours to release
      if (!buf) { failed(); return; }
      if (!this.ctx || !this.voiceGain) { this.voiceGate.release(); return; }
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const gain = this.ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1.5, Number.isFinite(volume) ? volume : 1));
        src.connect(gain); gain.connect(this.voiceGain);
        const node = { src, gain, url, token };
        let done = false;
        const end = () => {
          if (done) return;
          done = true;
          // this line's own end (natural, or the safety timer): only the line that still owns the channel may free it.
          // A stale end is the takeover's leftovers — `_stopVoice` already faded it out and released the gate.
          if (token === this.voiceToken) {
            if (this.voiceNode === node) this.voiceNode = null;
            this.voiceGate.release();
          }
          try { gain.disconnect(); } catch { /* ignore */ }
        };
        src.onended = end;
        setTimeout(end, (buf.duration + 0.3) * 1000); // safety if onended never fires
        src.start();
        this.voiceNode = node;
      } catch (err) {
        this._warn('voice-play', err);
        if (token === this.voiceToken) this.voiceGate.release();
      }
    }, failed);
  }

  /** Fade the line on air out (a higher priority line is taking the channel over). */
  _stopVoice() {
    const cur = this.voiceNode;
    this.voiceNode = null;
    this.voiceToken += 1;              // a line still decoding must not start afterwards
    this.voiceGate.release();
    if (!cur || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      cur.gain.gain.cancelScheduledValues(t);
      cur.gain.gain.setValueAtTime(cur.gain.gain.value, t);
      cur.gain.gain.linearRampToValueAtTime(0, t + VOICE_XFADE_S);
      cur.src.stop(t + VOICE_XFADE_S + 0.02);
    } catch { /* ignore */ }
  }

  // ---- battle events ------------------------------------------------------------------------------------------

  /** Reset the unit map for a new field (m.field.units = UnitInfo[]). */
  setFieldUnits(units) {
    this._warmTables();
    this.stopPoolSounds();
    this.stopBondCue();
    this.units.clear();
    this.soundCache?.clear();   // [CUSTOM 2026-11-28] (the outfits and the dubs of the field left)
    // unit ids belong to one battle: a cast still held for a unit of the field left must not sound for a unit of the new
    // one that happens to share its id
    this.pendingSkill.clear();
    this.lastAttacker.clear();
    this.consumed.clear();
    this.dollForm.clear();
    // a new field is a new battle: the first operator deployed says 行动出发 again and no cooldown carries over
    this.startVoiceDone = false;
    try { this.voiceGate.reset(); this._stopVoice(); } catch { /* ignore */ }
    for (const u of Array.isArray(units) ? units : []) this._track(u);
  }

  _track(u) {
    if (!u || typeof u !== 'object' || u.id == null) return;
    // UnitInfo.spine is the model id (charId / tokenId / enemyId) — the key of sfx.units; kind/defId pick the
    // official class sounds (operator vs summon vs device). `skillActive` follows the ['skill', id, 1] / 0 events.
    // [CUSTOM 2026-11-28] `snd`: the unit's sound id — the outfit it wears when that is one of its own model's (its own
    // sounds, _sound), else the model id; `skin`: that outfit, for its own voice set (voice `o.skin`)
    const def = u.spine || u.defId;
    const worn = this._wornSkin(u);
    const skin = worn && soundChar(worn) === def ? worn : null;
    this.units.set(u.id, { def, snd: skin || def, skin: worn, voice: u.voice || u.spine || u.defId, defId: u.defId ?? null, kind: u.kind ?? null, side: u.side, boss: !!u.boss,
      skillIndex: Number.isInteger(u.skillIndex) ? u.skillIndex : null, skillActive: !!u.skillActive,
      skillId: typeof u.skillPrefab === 'string' ? u.skillPrefab : null });
    // a cast that arrived before this unit was known (handleBattleEvents): it sounds now, once
    const held = this.pendingSkill.get(u.id);
    if (held) {
      this.pendingSkill.delete(u.id);
      this.handleBattleEvents([held]);
    }
  }

  /**
   * [CUSTOM 2026-11-28] A unit's deploy sound as its sound id hears it: { url, own (its own ON_UNIT_BORN sound, not the
   * class one), mix (that bank's mix) }.
   */
  _bornOf(m, u, sid) {
    const snd = this._sound(sid);
    const table = snd ? snd.units : m?.audio?.sfx?.units?.[u.def];
    const url = deploySfxUrl(m, u, { units: table ?? null, generic: snd?.generic ?? null, random: () => this.random() });
    const own = !!url && [].concat(table?.born ?? []).includes(url);
    return { url, own, mix: own ? table.mix?.born ?? null : null };
  }

  /** Play a resolved battle sound for a unit event, limited like unit sounds. */
  _playUnitUrl(url, unitKey, volume = 0.8, priority = false) {
    if (typeof url === 'string') this._play(url, { volume, limited: true, unitKey, priority });
  }

  /**
   * The landing sound of a prep piece that plays its Start clip again (render/units.js land(), PR #416: the round start's
   * replay of the own board, a purchase, a move onto or across the board): the sound its battle deployment makes
   * (deploySfxUrl — its own ON_UNIT_BORN sound with the bank's mix, else b_char_set / b_char_tokenset) at the same gains,
   * through the SFX channel (volume, mute) and the landing voices (_playLanding: at most LAND_VOICES at once, the oldest
   * taken over by the newest, a cooldown per piece) — every landing is heard, one after another.
   * @param {{ def?: string|null, defId?: string|null, kind?: string|null }} info the piece: its model id (the sfx.units
   *   key), its chess / token id and its kind ('op' | 'token' — the official sound class, unitSoundClass)
   * @param {string|number} key the piece (its cooldown key)
   * @returns {boolean} whether the piece has a landing sound (a silent roll of its bank still counts)
   */
  deployCue(info, key) {
    try {
      const m = this.getManifest();
      const u = { def: info?.def ?? null, defId: info?.defId ?? null, kind: info?.kind ?? null, side: 'ally' };
      // ([CUSTOM 2026-11-28] `info.skin`: the outfit the piece is drawn in — its own deploy sound, _sound)
      const sid = typeof info?.skin === 'string' && info.skin && soundChar(info.skin) === u.def ? info.skin : u.def;
      const t = this._bornOf(m, u, sid);
      const { url, own, mix } = t;
      if (!url) return false;
      if (unitSoundPlays(mix, this.random())) this._playLanding(url, `land:${key}`, own ? unitGain(0.8, mix) : 0.5);
      return true;
    } catch { return false; }
  }

  /**
   * Play a landing sound in the landing voices: never dropped for want of a voice — over LAND_VOICES (any file) the oldest
   * landing, playing or still loading, gives its voice up (_stealLanding) and the new one starts; only the per-piece
   * cooldown refuses one (the same piece twice within LAND_DEDUP_MS: one landing never sounds twice), checked before
   * anything is taken over. The battle limiter is not touched. Muted or at SFX volume 0, nothing happens.
   * @param {string} url
   * @param {string} unitKey the piece's cooldown key (`land:<view id>`)
   * @param {number} volume gain of this sound under the SFX channel
   */
  _playLanding(url, unitKey, volume) {
    if (!this.ctx || typeof url !== 'string' || !url || this.volumes.muted || this.volumes.sfx <= 0) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const pool = this.landLimiter;
    if (pool.cooling(now, unitKey)) return;
    while (!pool.tryAcquire(now, unitKey, url)) {
      if (!this.landVoices.length) return;   // (a full pool always holds voices; never loop on a refusal it cannot lift)
      this._stealLanding(this.landVoices[0]);
    }
    const v = { url, src: null, gain: null, over: false, release: null };
    v.release = () => {
      if (v.over) return;
      v.over = true;
      pool.release(url);
      const i = this.landVoices.indexOf(v);
      if (i >= 0) this.landVoices.splice(i, 1);
    };
    this.landVoices.push(v);
    this._buffer(url).then((buf) => {
      if (v.over || !buf || !this.ctx) { v.release(); return; }   // taken over while it loaded: it never starts
      try {
        const s = this.ctx.createBufferSource();
        s.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.value = Math.max(0, Math.min(1.5, volume));
        s.connect(g); g.connect(this.sfxGain);
        v.src = s; v.gain = g;
        let done = false;
        const end = () => { if (done) return; done = true; v.release(); try { g.disconnect(); } catch { /* ignore */ } };
        s.onended = end;
        setTimeout(end, (buf.duration || 0) * 1000 + 250); // safety if onended never fires
        s.start();
        this.landStats.started += 1;
      } catch { v.release(); }
    }, v.release);
  }

  /** A landing sound gives its voice to a newer one: the voice is free at once, the sound fades out over LAND_STEAL_S. */
  _stealLanding(v) {
    v.release();
    this.landStats.stolen += 1;
    if (!v.src || !v.gain || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const g = v.gain.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + LAND_STEAL_S);
      v.src.stop(t + LAND_STEAL_S + 0.005);
    } catch { /* ignore */ }
  }

  /**
   * Fetch the generic landing sounds ahead (b_char_set / b_char_tokenset, ~30 KB together), so the round start's first
   * landings never wait for a download (a wait would bunch the chain's first sounds together). The field view asks when a
   * match screen comes up (render/app.js createFieldView); before the first gesture, or while the SFX are silent, the wish
   * is kept (`landWarm`) and _unlock / setVolumes fetch then. An own deploy sound loads with the first landing that uses it.
   */
  warmLandings() {
    if (!this.ctx || this.volumes.muted || this.volumes.sfx <= 0) { this.landWarm = true; return; }
    this.landWarm = false;
    const b = this.getManifest()?.audio?.sfx?.battle;
    for (const url of [b?.deploy, b?.tokenDeploy]) if (typeof url === 'string') this._buffer(url);
  }

  /**
   * React to `b.ev` tuples (DESIGN §8.2).
   * @param {any[]} ev
   */
  handleBattleEvents(ev) {
    if (!this.ctx || !Array.isArray(ev)) return;
    this._warmTables();
    try {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      for (const e of ev) {
        if (!Array.isArray(e)) continue;
        const kind = e[0];
        if (kind === 'spawn') { this._track(e[1]); continue; }
        // [CUSTOM 2026-12-18] (owner: "do them all, then notify me") an enemy casts the skill in data slot e[2]: that
        // ability's own sound (_unitsfx.json `casts`: battle.ON_ABILITY_START.<enemy>.<skill key> — 锏's Blink,
        // “萨米的意志”'s Lasso …), which no table read before — every enemy skill was cast in silence
        if (kind === 'cast') {
          // ([CUSTOM 2026-12-18] (owner: "anything else that isn't wired properly?") a skill's four banks: `start` now;
          // `on` with its next strike (or now, a skill with no start: 萨科塔昂首's Roar); `hit` / `proj` as that strike's
          // hits land — in place of its normal attack's impact)
          const u = this.units.get(e[1]);
          if (u && u.side === 'enemy') {
            const at = now;
            const play = () => {
              let c = this.enemyCasts?.[u.defId || u.def]?.[e[2] | 0];
              if (typeof c === 'string') c = { start: c };
              if (!c) return;
              const nb = (n) => (n ? this._named(u.snd ?? null, n) : null);
              if (c.start) this._playBank(nb(c.start), null, 1, 0, true);
              else if (c.on) this._playBank(nb(c.on), null, 1, 0, true);
              if ((c.start && c.on) || c.hit || c.proj) (this.castPending || (this.castPending = new Map())).set(e[1], { c: { ...c, on: c.start ? c.on : null }, at, nb });
            };
            if (!this.official) { this._officialOf('', 0); this.officialReq?.then(play, () => {}); } else play();
          }
          continue;
        }
        if (kind === 'swing') {
          // [CUSTOM] a committed attack starts (sim 'swing'): the ability's ON_ABILITY_START bank (the wind-up)
          const src = this.units.get(e[1]);
          // [CUSTOM] (owner's report 2026-11-13: "lappland's melee attacks are playing the sfx of her ranged attack") a melee
          // swing of a unit with a ranged attack too (e[4] 1: a 领主 on the enemy she blocks) rings its melee ability's
          // banks (`melee`, tools/assets/unitsfx.py: 拉普兰德's Combat — p_atk_sword_n / p_imp_sword_n), and so does its strike
          // (the skill it is cast under — a swing of an instant / charge skill's attack, e[5] 1: that skill's, whether or
          // not its own event has come — _strikeSkillNo)
          const swingNo = src ? (Number(e[5]) === 1 && Number.isInteger(src.skillIndex) ? src.skillIndex + 1 : this._skillNo(src)) : 0;
          const o0 = src && this._officialOf(sndOf(src), swingNo);
          // ([CUSTOM] 2026-11-15 or e[6] 1: an enemy's melee swing of its own clip — sim ai.js ENEMY_ATTACK_SPLIT)
          const meleeSwing = (Number(e[4]) === 1 || Number(e[6]) === 1) && !!o0?.melee;
          if (meleeSwing) (this.meleeAt || (this.meleeAt = new Map())).set(e[1], now); else this.meleeAt?.delete(e[1]);
          const o = meleeSwing ? o0.melee : o0;
          if (src) src.swingRate = this._swingRate(src, Number(e[3]));   // (this swing's clip speed)
          // (the skill this swing's strike rings as — _strikeSkillNo)
          if (src) src.swingSkill = { at: now, used: null, n: swingNo };
          if (o && o.start && this._playBank(o.start, null, src.swingRate)) this.swung.set(e[1], now);
          // [CUSTOM] (owner's report 2026-11-03: 都柏林驱焰卫兵's swing rang after its slash) an enemy whose attack sound is
          // an ON_ABILITY_START bank (battle.ON_ABILITY_START.enemy_1292_duskld.combat: e_imp_blkswd_h, delay 0.2 s) rings
          // it as the swing starts, with the bank's delay — not at the strike ('atk', ~0.47 s later for this one)
          else if (!o && src && src.side === 'enemy' && enemySwingSound(this.getManifest(), src.def)
            && this.unit(sndOf(src), 'attack', e[1])) this.swung.set(e[1], now);
          continue;
        }
        if (kind === 'layer') {
          // [CUSTOM 2026-11-25] (owner) the game's sound comes with the ball from the gain's tile (render/app.js 'layer',
          // AutoChessEffectManager._EmmitBoundEffect): a gain without one (e[4] null) plays neither
          if (Array.isArray(e[4]) && Number.isFinite(e[4][0]) && Number.isFinite(e[4][1])) this.layerGain(e[2], e[3], 'battle');
        } else if (kind === 'atk') {
          // a chain bounce: its first id is the previous target, whose attack sound this is not (see header)
          if (CHAIN_KINDS.has(e[3])) { this.lastAttacker.delete(e[2]); continue; }
          const src = this.units.get(e[1]);
          if (!src) continue;
          // [CUSTOM] (user request 2026-10-17) a later round of an attack in rounds (e[5] ≥ 1: the sim lands each at its
          // official time — 空弦 S3's arrows 0.18 s apart, 风笛 S3's strikes on her clip's events): the ability's hit rings
          // again, nothing else (its start / shot sounds are the first round's; the impacts were counted with round 0)
          if (Number(e[5]) > 0) {
            // (once per round: a round on two targets — 空弦 S3 — is two 'atk' in one batch, the ability fires once)
            const rk = this.roundAt || (this.roundAt = new Map());
            if (rk.get(e[1]) === now) continue;
            rk.set(e[1], now);
            if (rk.size > 400) rk.clear();
            const o = this._officialOf(sndOf(src), this._skillNo(src));
            // [CUSTOM] (owner's report 2026-11-03: 伺夜 S3's shots all sounded alike) a mode whose rounds are separate
            // abilities with their own start banks (`starts`, round k → starts[k]: 伺夜 S3 Attack_A / B / C —
            // attack.1 / .2 / .3, p_atk_vwgun_h_1 … _3) rings each round's own
            if (o && Array.isArray(o.starts) && o.starts[Number(e[5])]) this._playBank(o.starts[Number(e[5])], null);
            if (o && o.hit) this._playBank(o.hit, null);
            continue;
          }
          // only a hostile attack authors the target's next impact (a heal — an ally aiming at an ally — never does)
          const tgt = this.units.get(e[2]);
          // [CUSTOM] (owner's report 2026-11-20: 预备干员-医疗 / Touch heals had no heal sound) a heal that flies — a healer whose
          // impact bank is its projectile's (ON_PROJECTILE_HIT: char_605_cmedic / char_613_acmedc projectile_chr_*, p_imp_heal_n)
          // — rings that bank when its heal lands on the ally (the target's next 'heal'), as the game rings the projectile
          // reaching it; before, only the quiet generic heal sound did (an ally target authors no impact)
          if (tgt && tgt.side === src.side) {
            const oh = this._officialOf(sndOf(src), this._skillNo(src));
            const bank = oh && (oh.proj || oh.reach);
            if (bank) { const hh = this.healHit || (this.healHit = new Map()); hh.set(e[2], { bank, at: now }); if (hh.size > 200) hh.clear(); }
          }
          // [CUSTOM] per target AND attacker: two operators on one enemy (刺玫 + 角峰) no longer take each other's impact
          // (the strike of an enemy skill just cast: its `on` once, its `hit` / `proj` for this strike's impacts)
          let castHit = null;
          const cp = src.side === 'enemy' ? this.castPending?.get(e[1]) : null;
          if (cp && cp.used != null && cp.used !== now) this.castPending.delete(e[1]);   // (its strike was an earlier batch)
          else if (cp && now - cp.at <= CAST_STRIKE_MS) {
            if (cp.c.on && !cp.rang) { this._playBank(cp.nb(cp.c.on), null); cp.rang = true; }
            castHit = [cp.c.hit, cp.c.proj].filter(Boolean).map((n) => cp.nb(n)).filter(Boolean);
            if (!castHit.length) castHit = null;
            cp.used = now;
          } else if (cp && now - cp.at > CAST_STRIKE_MS) this.castPending.delete(e[1]);
          // (the skill this strike rings as: its swing's — _strikeSkillNo)
          const strikeNo = this._strikeSkillNo(src, now);
          if (tgt && tgt.side !== src.side) {
            let per = this.lastAttacker.get(e[2]);
            if (!per) { per = new Map(); this.lastAttacker.set(e[2], per); }
            // [CUSTOM] (user report 2026-10-14) attacks still in flight are counted: an operator firing again before her
            // last projectile landed (安洁莉娜 S2) gave an impact for only every other hit
            const prev = per.get(e[1]);
            per.delete(e[1]);   // re-insert: the newest attacker last
            per.set(e[1], { def: src.def, defId: src.defId ?? null, side: src.side, castHit, snd: sndOf(src), at: now, skillIndex: src.skillIndex ?? null, skillActive: strikeNo > 0, melee: this._meleeStrike(e, now), n: Math.min(16, (prev && now - prev.at <= IMPACT_WINDOW_MS ? prev.n : 0) + (Number(e[4]) > 1 ? Math.floor(Number(e[4])) : 1)) });
          }
          // one attack sound per attack: an attack on several targets is one 'atk' per target in the same batch, but the
          // game casts the ability once (its ON_ABILITY_* bank plays once; 空弦 S3 on 2 targets rang twice, stacked)
          if (this.swingAt.get(e[1]) === now) continue;
          this.swingAt.set(e[1], now);
          if (this.swingAt.size > 400) this.swingAt.clear();
          // the official banks of the ability (operators): its start (unless the swing played it), the shot / spell going
          // off (ON_ABILITY_ON), its hit (ON_ABILITY_HIT) and the projectile's birth
          let o0 = this._officialOf(sndOf(src), strikeNo);
          // (as her 替身: the Stand mode's own bank — DOLL_ATTACK)
          const dollBank = this.dollForm.has(e[1]) ? this._named(sndOf(src), DOLL_ATTACK[soundChar(sndOf(src))]) : null;
          if (o0 && dollBank) o0 = { ...o0, start: null, on: dollBank };
          // (a melee strike after a melee swing: the melee ability's banks — see 'swing')
          const o = o0?.melee && this._meleeStrike(e, now) ? o0.melee : o0;
          this.meleeAt?.delete(e[1]);
          if (o) {
            const sw = this.swung.get(e[1]);
            this.swung.delete(e[1]);
            if (o.start && !(sw != null && now - sw < 4000)) this._playBank(o.start, null);
            if (o.on) this._playBank(o.on, null);
            // (an attack in rounds — e[5] = 0 — rings its hit per round, each with its own 'atk'; hits the game lands
            // together — 'atk' e[4] with no rounds — ring together)
            if (o.hit) { const nh = e[5] == null && Number(e[4]) > 1 ? Math.min(10, Math.floor(Number(e[4]))) : 1; for (let h = 0; h < nh; h++) this._playBank(o.hit, null); }
            if (o.born) this._playBank(o.born, null);
            continue;
          }
          // (an enemy whose swing already rang its ON_ABILITY_START sound: nothing more at the strike)
          if (src.side === 'enemy' && enemySwingSound(this.getManifest(), src.def)) {
            const sw = this.swung.get(e[1]);
            this.swung.delete(e[1]);
            // (an enemy with an ON_ABILITY_ON bank — SFX_FIX `fire` — rings it now: the shot leaves at the strike)
            if (sw != null && now - sw < 4000) { this.unit(sndOf(src), 'fire', e[1]); continue; }
          }
          if (!this.unit(sndOf(src), 'attack', e[1], src.skillIndex ?? undefined, src.skillActive) && src.side === 'enemy') this.battle('enemyHit', { unitKey: `${e[1]}:atk`, volume: 0.35 });
          else if (src.side === 'enemy') this.unit(sndOf(src), 'fire', e[1]);
        } else if (kind === 'dmg') {
          // [CUSTOM] (user report 2026-10-25: her drone hit was silent — her own hit, landing first, used up the attack's
          // impact count and the drone found none) a drone's hit (8th 'd') rings its drone bank on its own, from the
          // hitter's state; it counts no impact
          if (e[7] === 'd' && IMPACT_TYPES.has(e[3]) && e[5] != null) {
            const u = this.lastAttacker.get(e[1])?.get(e[5]) || this.units.get(e[5]);
            const od = u ? this._officialOf(sndOf(u), u.skillActive && Number.isInteger(u.skillIndex) ? u.skillIndex + 1 : 0) : null;
            if (od?.drone) { this._playBank(od.drone, null); continue; }
          }
          // [CUSTOM 2026-11-27] (owner: "fix the side bugs you found" — the 雪猎 audit's finding) damage that is no ability
          // hit (7th 2: a periodic tick, a zone, a kit's own projectile whose impact the sim names — 雪猎 S2's bullets,
          // 德克萨斯's swords, attack/health.js 'noHitFx') takes no attack's impact: it took that of a normal arrow still
          // in flight, which rang early while the arrow landed mute
          if (Number(e[6]) === 2) continue;
          const per = this.lastAttacker.get(e[1]);
          if (!per || !IMPACT_TYPES.has(e[3])) continue;
          // [CUSTOM] the damage names its hitter (e[5]): only that unit's own attack gives the impact — a hit with no
          // attack of its own (刺玫 S2's counter damage) no longer eats another attacker's impact; older tuples: the newest
          let srcId = e[5];
          if (srcId == null) for (const k of per.keys()) srcId = k;
          const by = per.get(srcId);
          if (!by) continue;
          if (--by.n <= 0) per.delete(srcId); // one impact per hit (an attack of several hits says how many: 'atk' e[4])
          if (!per.size) this.lastAttacker.delete(e[1]);
          if (now - by.at > IMPACT_WINDOW_MS) continue;
          // (each hit's impact rings as its damage lands: the sim lands an attack's rounds at their official times)
          // official: the projectile landing (ON_PROJECTILE_HIT / _REACH); an ability without a projectile already rang
          // its ON_ABILITY_HIT with the attack
          const sn = by.skillActive && Number.isInteger(by.skillIndex) ? by.skillIndex + 1 : 0;
          const o = this._officialOf(sndOf(by), sn);
          // (a melee strike's hit rang with it — its ON_ABILITY_HIT; no projectile of the ranged ability lands)
          if (o && by.melee) continue;
          if (o) {
            // (an attack whose bank is one projectile's: its first hit only — OFFICIAL_PROJ_ONCE)
            if (OFFICIAL_PROJ_ONCE[by.def]?.[sn]) { if (by.rung) continue; by.rung = true; }
            if (o.proj || o.reach) this._playBank(o.proj || o.reach, null);
            continue;
          }
          // [CUSTOM 2026-12-18] (owner: "the water splash caster bounty enemy has no splash sound on attack, same with
          // the water aoe crab") an enemy's projectile lands with its own bank (_unitsfx.json `projs`:
          // battle.ON_PROJECTILE_HIT.projectile_enemy_tidmag — 控潮术师's / 术师快艇's splash), as an operator's does
          // above; its ability's own hit bank, if it has one, as before
          if (by.castHit) { for (const b of by.castHit) this._playBank(b, null); continue; }
          // (its projectile's landing banks — HIT and REACH both when it has both, once per distinct sound)
          let pj = by.side === 'enemy' ? this.enemyProjs?.[by.defId || by.def] : null;
          if (typeof pj === 'string') pj = [pj];
          if (pj && pj.length) {
            const seen = new Set();
            let rang = false;
            for (const n of pj) { const b = this._named(sndOf(by), n); const k = b?.[0]?.[0]; if (!b || seen.has(k)) continue; seen.add(k); rang = this._playBank(b, null) || rang; }
            if (rang) continue;
          }
          this.unit(sndOf(by), 'hit', `h${srcId}:${e[1]}`, by.skillIndex ?? undefined, by.skillActive);
        } else if (kind === 'heal') {
          const hh = this.healHit?.get(e[1]);
          if (hh) this.healHit.delete(e[1]);
          if (hh && now - hh.at <= IMPACT_WINDOW_MS) { this._playBank(hh.bank, null); continue; }
          this.battle('heal', { unitKey: `heal:${e[1]}`, volume: 0.35 });
        } else if (kind === 'skill' && e[2]) {
          const u = this.units.get(e[1]);
          if (u) {
            // the running skill's own swing / impact (`attacks` / `hits`, header) follow this flag
            u.skillActive = true;
            // [CUSTOM 2026-12-09] (owner: "record keeper's s1 is not supposed to have the generic skill activation sound … find
            // the rule that determines whether the skill plays a generic activation sound") the game's rule (il2cpp:
            // BasicSkill.OnSkillStart / PlayBeginAudio → BattleController.PlayAudioAtPos("ON_SKILL_START", key) with key =
            // SkillData.skillId — its prefabKey when isPrefabKeyOverridden): the activation sound is the bank
            // battle.ON_SKILL_START.<skillId>, and a skill without one makes none — there is no generic fallback. 录武官 S1
            // skchr_reckpr_1 has none (her boosted heal's own ON_ABILITY_START / _HIT p_atk_rcdofc_d / p_imp_rcdofc_d are its
            // sound); the unit's one `skill` file is another skill's (her S2's b_char_healboost). A skill whose own start sound
            // is listed per skill (SFX_FIX `skills`: 德克萨斯 S2's ON_ABILITY_START.skchr_texas_2 p_skill_swordrain, rung as its
            // ability starts with the cast) keeps it; a common skill (skcom_*) and a table not yet loaded keep the old way.
            const sid = u.skillId;
            const ownStart = Number.isInteger(u.skillIndex) && this._unitSfx(sndOf(u))?.skills?.[u.skillIndex];
            const noStart = !ownStart && typeof sid === 'string' && /^skchr_/.test(sid) && /^char_/.test(soundChar(sndOf(u)))
              && this.namedBanks && !this.namedBanks[`battle.ON_SKILL_START.${sid}`];
            // [CUSTOM 2026-12-24] (owner: "Audit gummy") that bank itself when the unit's table has no file for it: 古米 S2's
            // ON_SKILL_START.skchr_sunbr_2 (b_char_healboost) rang nothing — the manifest keeps one generic `skill` file per
            // operator and she has none. Seven chess skills had a bank and no file (古米 S2, 地灵 S2, 莎草 S2, 灰毫 S2, 琳琅诗怀雅
            // S3, 泥岩 S3, 银灰 S2); for the 176 others the file is the bank's own
            const startBank = typeof sid === 'string' && this.namedBanks ? this.namedBanks[`battle.ON_SKILL_START.${sid}`] : null;
            const started = !noStart && this.unit(sndOf(u), 'skill', e[1], u.skillIndex ?? undefined);
            if (!noStart && !started && startBank) this._playBank(startBank, null);
            // the skill's own (non-attack) ability sound, once as it starts (小满 S2's flute) — unless it is the very
            // activation sound just played (伊芙利特 S1's both are b_char_atkboost)
            const playAct = () => {
              const act = this._officialOf(sndOf(u), this._skillNo(u))?.act;
              if (!act) return;
              const su = this._unitSfx(sndOf(u));
              // ([CUSTOM 2026-11-28] a voiced activation is several takes: any of them is "the sound just played")
              // ([CUSTOM 2026-12-21] (owner: "audit kjera's kit … can you check the sounds") compared without the content
              // hash a served url carries (/assets/~<hash>/…, shared/assetPaths.js): 耶拉 S1's b_char_atkboost rang twice at
              // once — the manifest's file is hashed, the official table's is not)
              const played = [].concat((Number.isInteger(u.skillIndex) && su?.skills ? su.skills[u.skillIndex] : su?.skill) ?? [],
                !started && startBank ? startBank.map((x) => x[0]) : []).map((x) => unhashedUrl(String(x)));
              if (!act.every((x) => !x[0] || played.includes(unhashedUrl(String(x[0]))))) this._playBank(act, null);
            };
            // (the official table still loading: the sound once it is in, if the skill still runs)
            if (!this.official && this.officialReq) this.officialReq.then(() => { if (u.skillActive && this.units.get(e[1]) === u) playAct(); }, () => {});
            else playAct();
            // 作战中N: the equipped skill's own slot (0-based; 作战中4 is the fallback of a 4th slot)
            if (unitSoundClass(u) === 'char') {
              const n = Number.isInteger(u.skillIndex) ? Math.min(4, u.skillIndex + 1) : 1;
              this.voice(u.voice, `skill${n}`, { unitKey: e[1], skin: u.skin });
            }
          } else {
            // The unit is not tracked yet. The sim emits the cast of a deployment that fires inside its own first tick
            // (`initSp` already at `spCost`, 宴's deploy-timed skill) BEFORE the unit's `['spawn', unitInfo]` — the same
            // batch or the next one — so the cue waits here and `_track` plays it when the spawn arrives. Only a skill
            // turning ON is a cast; a hold for a unit that never appears goes with the field (`setFieldUnits`).
            if (this.pendingSkill.size >= PENDING_SKILL_MAX) this.pendingSkill.delete(this.pendingSkill.keys().next().value);
            this.pendingSkill.set(e[1], e);
          }
        } else if (kind === 'skill') {
          // ['skill', id, 0] = the skill ENDED (the sim's skills.js: `b._ev(['skill', u.id, 0])`): back to the unit's own
          // attack / impact. The end carries no sound of its own (the activation sound belongs to the start).
          const u = this.units.get(e[1]);
          if (u) u.skillActive = false;
          this.pendingSkill.delete(e[1]);
        } else if (kind === 'engage') {
          // 行动开始: the first attack a unit makes on an enemy (the sim's ENGAGE, official ENCOUNTER_ENEMY, 3 s apart)
          const u = this.units.get(e[1]);
          if (u && unitSoundClass(u) === 'char') this.voice(u.voice, 'faceEnemy', { unitKey: e[1], skin: u.skin });
        } else if (kind === 'die') {
          this.dollForm.delete(e[1]);
          const u = this.units.get(e[1]);
          if (!u) continue;
          const consumed = this.consumed.delete(e[1]);
          const m = this.getManifest();
          // [CUSTOM] (owner's report 2026-11-15: 史尔特尔's death was silent) e[3] 1: a retreat with the death animation (her
          // 余烬 — PRTS counts it as a knock-out) sounds as one
          // ([CUSTOM 2026-11-28] its outfit's own death sound, or the class sounds the outfit swaps — _sound)
          const snd = this._sound(sndOf(u));
          const table = snd ? snd.units : m?.audio?.sfx?.units?.[u.def];
          const url = deathSfxUrl(m, u, { consumed, reason: Number(e[3]) === 1 ? 'killed' : typeof e[2] === 'string' ? e[2] : null, units: table ?? null, generic: snd?.generic ?? null });
          // [CUSTOM] (2026-11-15) an operator's plain withdraw (WITHDRAW_REASONS, not dying): the game's withdraw sound
          if (!url && Number(e[3]) !== 1 && WITHDRAW_REASONS.has(e[2])) {
            const w = withdrawSfxUrl(m, u, { generic: snd?.generic ?? null });
            if (w) this._play(w, { volume: 0.55, limited: true, bank: WITHDRAW_BANK });
            continue;
          }
          if (!url) continue;
          const own = url === table?.die;
          const mix = own ? table.mix?.die : null;
          if (!unitSoundPlays(mix, this.random())) continue;
          // [CUSTOM] an operator knocked out / a leader dying: a priority sound (PRIORITY_EXTRA)
          this._playUnitUrl(url, own ? `${e[1]}:die` : `die:${e[1]}`, own ? unitGain(0.8, mix) : 0.7, unitSoundClass(u) === 'char' || !!u.boss);
        } else if (kind === 'leak') {
          // 漏怪: an enemy reached its goal (Battle.leak emits the sim's own EV.LEAK — it is NOT a `die`, so until now a
          // leak was completely silent, for the player's own field and for a 联防 the helpers could not hold alike).
          // The cue is the ORIGINAL Arknights stage alarm — the one an enemy entering the exit plays in any normal
          // stage (manifest `sfx.battle.leak`, bank battle.ON_ENEMY_REACHED_EXIT, file b_ui_alarmenter).
          // [CUSTOM] (owner's report 2026-11-02: a leak's alarm only rang once the one before had finished) the official
          // bank as it is: maxSoundAllowed 1, popOldest — each leak rings at once, the alarm still ringing stops
          if (typeof this.getManifest()?.audio?.sfx?.battle?.leak !== 'string') continue;
          this.battle('leak', { unitKey: null, volume: 0.85, bank: LEAK_BANK, noGap: true });
        } else if (kind === 'deploy') {
          const u = this.units.get(e[1]);
          if (!u || u.side === 'enemy') continue;
          const m = this.getManifest();
          const { url, own, mix } = this._bornOf(m, u, sndOf(u));
          // 行动出发 / 部署: the first operator of the battle says the battle-start line, the others their deploy line
          // (a knocked-out operator redeploying in the same battle is one of the others; a summon says nothing).
          // Kept ahead of the deploy-SFX guards below: the voice channel is independent of the unit sound's roll.
          if (unitSoundClass(u) === 'char') {
            if (!this.startVoiceDone) {
              this.startVoiceDone = true;
              if (!this.voice(u.voice, 'start', { skin: u.skin })) this.voice(u.voice, 'place', { unitKey: e[1], skin: u.skin });
            } else this.voice(u.voice, 'place', { unitKey: e[1], skin: u.skin });
          }
          if (!url) continue;
          if (!unitSoundPlays(mix, this.random())) continue;
          // [CUSTOM] (owner's report 2026-11-06: the battle start should sound like eight thuds in a row) the official battle
          // start spawns the board one piece at a time, PREBUILT_INTERVAL = 0.2 s apart (MainGameInBattle._Prebuilt: per
          // ChessInst Deck.SpawnCharacterOrToken, then WaitForFixedSeconds(0.2)), each with its deploy sound. The sim deploys
          // at that pace too (battle/lifecycle.js start, flags.deployInterval), but the generic sound was a plain unit sound:
          // two copies of a file at most (MAX_PER_URL) and b_char_set rings 1.41 s, so the 3rd to 7th of a board stayed
          // silent. Now each deploy has its own key and is a priority sound (PRIORITY_PER_URL copies, the oldest one
          // stopped for a new one). Deploys of the same tick ring together: on a 联防 field with two helpers both sides
          // put their next operator down at the same moment (owner's report 2026-11-06), so nothing is queued here.
          this._playUnitUrl(url, own ? `${e[1]}:born` : `born:${e[1]}`, own ? unitGain(0.8, mix) : 0.5, true);
        } else if (kind === 'fx') {
          const ex = e[4];
          // [CUSTOM 2026-12-06] a 傀儡师's 替身 comes / goes (DOLL_ATTACK); a summon with an appearance bank (SUMMON_SFX)
          if (ex && typeof ex === 'object' && ex.id != null) {
            if (e[1] === 'substitute' && ex.form === 'doll') this.dollForm.add(ex.id);
            else if (e[1] === 'swap' || (e[1] === 'substitute' && ex.form !== 'doll')) this.dollForm.delete(ex.id);
          }
          if (e[1] === 'summon' && ex && typeof ex === 'object' && SUMMON_SFX[ex.token]) {
            const name = SUMMON_SFX[ex.token];
            const play = () => this._playBank(this._named(this.units.get(ex.id)?.snd ?? null, name), null, 1, 0, true);
            if (!this.official) { this._officialOf('', 0); this.officialReq?.then(play, () => {}); } else play();
          }
          // [CUSTOM] (user report 2026-10-24) an official sound bank the sim names for the event (`sfx`: a bank name or a
          // list — 蕾缪安 S3's lock, her shells landing: battle.ON_PROJECTILE_REACH.projectile_chr_lemuen_s3_attack)
          if (ex && typeof ex === 'object' && ex.sfx) {
            // [CUSTOM 2026-11-23] (owner: "the sfx of enemy dying and explodes … i couldn't hear it, although it was a busy
            // scene") a kit-named bank (焰影苇草 S3's kill blast p_aoe_fireexplo_h) is a moment of its own: past the voice cap
            // like a priority sound (PRIORITY_EXTRA), its bank's own maxSoundAllowed / popOldest unchanged — in a crowded
            // fight the 32 voices were all taken by hits and the blast was dropped
            // ([CUSTOM 2026-11-28] as the event's own unit hears it: an outfit that swaps that bank — _named)
            const who = [ex.src, ex.id, ex.from].map((k) => (k != null ? this.units.get(k)?.snd : null)).find((sid) => typeof sid === 'string' && sid.includes('@')) || null;
            const play = () => { for (const n of [].concat(ex.sfx)) this._playBank(this._named(who, n), null, 1, 0, true); };
            if (!this.official) { this._officialOf('', 0); this.officialReq?.then(play, () => {}); } else play();
          }
          // [CUSTOM] (owner's report 2026-11-15: 锏 S3's slashing loop rang on long after the slashes) `sfxStop`: the banks
          // whose sounds end now — the game's looping banks (battle.ON_ABILITY_START.skchr_blkkgt_3.1, loop) last as long as
          // their ability, not their file
          if (ex && typeof ex === 'object' && ex.sfxStop) {
            for (const n of [].concat(ex.sfxStop)) {
              for (const x of this.namedBanks?.[n] || []) {
                const l = typeof x[0] === 'string' ? this.liveByUrl?.get(x[0]) : null;
                if (l) for (const stop of l.slice()) { try { stop(); } catch { /* ignore */ } }
              }
            }
          }
          // a summon used up by its own effect (香槟炸弹 exploding: `consumed`): its impact sound now, no death sound
          if (!ex || typeof ex !== 'object' || !ex.consumed || ex.id == null) continue;
          const u = this.units.get(ex.id);
          if (!u || u.side === 'enemy') continue;
          this.consumed.add(ex.id);
          if (this.consumed.size > 200) this.consumed.delete(this.consumed.values().next().value);
          this.unit(sndOf(u), 'hit', `${ex.id}:boom`);
        } else if (kind === 'bounty') {
          this.battle('killCoin', { unitKey: 'coin' });
        }
      }
    } catch (err) { this._warn('events', err); }
  }
}

let manifestGetter = () => null;
/** App-wide audio manager. */
export const audio = new AudioManager({ getManifest: () => manifestGetter() });

/**
 * Wire the singleton to the app (called once by main.js): manifest source, settings and store-driven BGM.
 * @param {{ getManifest: () => any, subscribe: (fn: (s:any, prev:any) => void) => () => void, getState: () => any,
 *   selectRoute: (s:any) => string, settings?: { bgm:number, sfx:number, voice:number, muted:boolean, voiceLang?:string, voiceOverrides?:Record<string,string>, voiceNative?:boolean },
 *   onFailed?: (url: string) => boolean }} deps  onFailed: a sound did not load (the cosmetic layers: see the header)
 */
export function installAudio(deps) {
  try {
    manifestGetter = typeof deps?.getManifest === 'function' ? deps.getManifest : manifestGetter;
    if (typeof deps?.onFailed === 'function') audio.onFailed = deps.onFailed;
    // [CUSTOM 2026-11-28] wornSkin: (charId, ownerId, sent skinId) → the outfit that unit is drawn in (ui/skins.js ownerSkin)
    if (typeof deps?.wornSkin === 'function') audio.wornSkin = deps.wornSkin;
    audio.install();
    if (deps?.settings) { audio.setVolumes(deps.settings); audio.setVoiceLang(deps.settings.voiceLang, deps.settings.voiceOverrides); audio.setVoiceNative(deps.settings.voiceNative); }
    if (typeof deps?.subscribe === 'function' && typeof deps?.getState === 'function') {
      const sync = (s) => {
        try {
          const pub = s.match?.public ?? null;
          if (deps.selectRoute(s) !== 'game') audio.stopBondCue();
          else if (![PHASE.COMBAT, PHASE.UNITE, PHASE.FINAL_ASSAULT, PHASE.HIDDEN_CORE].includes(pub?.phase)) {
            // A new prep gain can precede its m.public phase update. Cancel only the previous battle's cue.
            audio.stopBondCue('battle');
          }
          // 开战 BGM: the round's own track out of bgm.combatAlts (骑士之日 / 无畏者 are fixed per round, not drawn),
          // so every client of a room hears the same one, a mid-fight re-render (or a teammate view) never switches,
          // and the next round moves on by the table. 联防 shares its round ⇒ same key ⇒ the loop keeps playing.
          audio.playBgm(bgmKeyFor(deps.selectRoute(s), pub, combatTrackFor(pub?.round)));
        } catch { /* ignore */ }
      };
      sync(deps.getState());
      return deps.subscribe((s, prev) => {
        if (s.match?.public?.phase !== prev?.match?.public?.phase || s.room !== prev?.room || s.session !== prev?.session
          || s.match?.public?.bossId !== prev?.match?.public?.bossId) sync(s);
      });
    }
  } catch (err) { console.warn('[audio] install failed', err); }
  return () => {};
}
