// render/ofx/battle.js — [CUSTOM] official operator effects in battle: picks each operator's effect prefabs by name
// (exported from the game, render/ofx/player.js plays them) and drives them from the battle events.
//
//   'atk'   the attack's start effect at the operator (its skill's while a skill runs), and — when the operator's attack
//           has one — its projectile ("trail") flying to the target; then render/fx.js draws no generic projectile
//   'dmg'   the hit effect of the hitter on the victim (instead of the generic glow / sparks / slash; numbers stay)
//   'skill' on: the skill's start effect, its range effect on the ground and its buff on the operator (looping until
//           the skill ends); off: the buff stops. The generic gold pillar / aura stay for skills without official ones
//
// Prefab names (official): <key>_<attack|skill_NN>_<start|hit|trail|buff|range|…>[_front|_back|_up|_down][_NN];
// <key> = the charId's last part (char_446_aroma → aroma; Exusiai's effects are filed as 'angle').

import { OfxLibrary, loadOfxHashes, ofxUrl, placedLike, skinDocOf } from './player.js';
import { makeOfxPlayer } from './remote.js';   // [CUSTOM 2026-12-02] the effects simulated in a worker where they can be
import { wallTiles, fxSpec } from '../fx/kinds.js';
import { UNIT, statusIconKey } from '../style.js';
import { UF } from '../../../../shared/constants.js';

// [CUSTOM] (user report 2026-10-17: 夕 S3's blade glow covered only the hilt half of her sword) the game draws a
// character's skeleton at 0.01 (Spine) × 0.27 (the standard battle prefab) = 1 / 370 of a world unit per skeleton unit;
// ours at UNIT.modelScale (1 / 320), 16 % larger. An effect held on a bone covers a part of the model (the glow is
// exactly her sword's length at the game's scale), so it grows with it; effects sized to the map stay as they are.
const OFFICIAL_MODEL_SCALE = 0.01 * 0.27;
const BONE_FX_SCALE = UNIT.modelScale / OFFICIAL_MODEL_SCALE;
/**
 * [CUSTOM 2026-12-02] Ground spawns drawn in the unit's camera-facing frame at its feet (_placeFx): effects the game lays
 * on the ground so that, under its fixed camera, they come out of the model — on the ground they slide off it as our
 * camera moves. 阿罗玛's attack and S1 bubble streams, each facing's prefab.
 */
const BODY_GROUND = new Set([
  'aroma_attack_start_01', 'aroma_attack_start_up_01', 'aroma_attack_start_down_01',
  'aroma_skill_01_start_01', 'aroma_skill_01_start_up_01', 'aroma_skill_01_start_down_01',
]);

const ROLES = ['start', 'hit', 'trail', 'bullet', 'buff', 'range', 'birth', 'end', 'begin', 'loop', 'ground', 'weapon'];
const DIRS = new Set(['up', 'down', 'front', 'back', 'left', 'right', 'f', 'b', 'l', 'r']);
/** Sub-professions whose official attack is drawn at the target (no projectile): splash / blast casters, spreadshooters… */
export const NO_PROJECTILE = new Set(['splashcaster', 'blastcaster', 'bombarder', 'reaperrange', 'physician', 'ringhealer', 'librator']);
const KEY_ALIAS = { angel: 'angle' };
/** [CUSTOM] Instant skills whose shot is the skill's own ability (no mode, no abilities in the bindings): the shot plays
 *  no normal-attack cast — 松果 S1 RMA长钉 (skchr_pinecn_1: Skill_1 with pinecn_skill_01_start(_01), not pinecn_attack_01_start). */
// ([CUSTOM 2026-12-19] (owner: "does gnosis s2 have a wind up?" → "yes") 灵知 S2 零度爆发 too: its burst is the skill's
// own attack (sim kit chess_char_4_13-gnosis.js), cast with Skill_2 and gnosis_skill_02_start — not his Attack flash)
const SKILL_SHOT_OWN_CAST = new Set(['skchr_pinecn_1', 'skchr_gnosis_2']);
/**
 * [CUSTOM 2026-12-07] (owner: "Audit operator mint fully") Skill abilities the game fires as the skill FINISHES, not as it
 * is cast: the buff templates whose ON_SKILL_FINISH runs TriggerAbility (gamedata battle/buff_template_data.json — the
 * whole list: mint_s_2 → 薄绿 S2's FinalAttack, its range_02 burst; gnosis_s_3 → 灵知 S3's, gnosis_skill_03_end). The
 * bindings' skill cast list is the union of its abilities' (bindings.py), so these played at the activation; they are
 * left out of it here, and the kits place them as the skill ends (sim fx 'ofx').
 */
// [CUSTOM 2026-12-08] (owner: "Degenbrechers s3 border at the skill end does not lineup with tiles") 锏 S3's EndAttack too:
// skchr_blkkgt_3 ([uc]skills.ab) is a sequence — MultiAttack (Damage + Pull, for the skill's duration), then EndAttack —
// so the finisher's casts (blkkgt_skill_03_end, _start_03, _start_04) come only once the slashes are over; her kit
// places them then (sim fx 'ofx')
export const SKILL_FINISH_ABILITIES = Object.freeze({ skchr_mint_2: 'FinalAttack', skchr_gnosis_3: 'FinalAttack', skchr_blkkgt_3: 'EndAttack' });
/** [CUSTOM 2026-12-08] The cast effect names of skill `id`'s finish ability (SKILL_FINISH_ABILITIES) — placed by its kit. */
export function finishCastNames(id, sr) {
  const fin = SKILL_FINISH_ABILITIES[id];
  const ab = fin ? (sr?.abilities || []).find((a) => a.name === fin) : null;
  return new Set((ab?.cast || []).flatMap((e) => e[1]));
}
/** The cast effects of skill `id` (its bindings record `sr`) played as it is cast: all but its finish ability's. */
export function activationCasts(id, sr) {
  const fin = SKILL_FINISH_ABILITIES[id];
  const ab = fin ? (sr?.abilities || []).find((a) => a.name === fin) : null;
  if (!ab) return sr?.cast || [];
  const own = new Set((ab.cast || []).flatMap((e) => e[1]));
  return (sr.cast || []).filter((e) => !e[1].some((n) => own.has(n)));
}
/** [CUSTOM 2026-11-27] (owner: "the heal arc looks like a fallback but i'm not sure") Instant skills with no mode of their
 *  own whose prefab ability fires another projectile than the one named after the skill: the ability's — 莎草 S1
 *  (skchr_papyrs_1: bindings abilities[0].proj projectile_chr_papyrs) flew projectile_chr_papyrs_s1, her S2 mode's (its
 *  hit papyrs_skill2_hit_01).
 *  [CUSTOM 2026-11-27] (owner: "same bug elsewhere, yes fix those too") the same for 光影 S1 (projectile_chr_lumen, not
 *  the attached range projectile_chr_lumen_s1 — the kit places that one itself), 至简 S2 (projectile_chr_malist_s1s2 with
 *  its _additionalProjectile projectile_chr_malist_s2_2, not his normal bolt), 信仰搅拌机 S1 (projectile_chr_rmixer_sk1)
 *  and 雪猎 S1 (projectile_chr_snhunt_01). The other skills of that check need nothing here: 苇草·焰影 S2's
 *  projectile_chr_reed2_fire is her fireball's (the kit's 'shot' from its carrier; her attacks keep her bolt), 雪猎 S2
 *  fires its bullets from the kit ('shot' projectile_chr_snhunt_02), and 德克萨斯 S2 / 老鲤 S2 / 艾丽妮 S3 are melee
 *  attackers whose skill projectiles their kits place ('ofx' / 'shot'). */
const SKILL_SHOT_OWN_PROJ = new Set(['skchr_papyrs_1', 'skchr_lumen_1', 'skchr_malist_2', 'skchr_rmixer_1', 'skchr_snhunt_1']);
/** [CUSTOM 2026-12-23] Game s after a skill's activation cast effect within which the attack its ability makes does not
 *  cast that effect again (_casts): the activation and that attack's swing are the same moment, or its strike within
 *  the clip [ASSUMED: 2 s, longer than the skill clips that do this]. */
const SKILL_CAST_DEDUPE_S = 2;
/** [CUSTOM 2026-11-27] Game s a chain shot's target stays open for the sim's bounces after the shot is fired (the sim
 *  bounces in the tick the shot lands: its flight, TRAIL_MAX at most) [ASSUMED]. */
const CHAIN_OPEN_S = 2;
/** [CUSTOM 2026-12-03] Game s a chain's lines stay after its latest bounce before they finish (chainBounce): the sim's bounces
 *  come in the tick its shot lands, the projectile stops right after — a little over one tick. */
const CHAIN_LINE_END = 0.1;
const KEY_REV = { angle: 'angel' };   // effect key → projectile key (Exusiai: effects 'angle', projectile 'angel')

function look2(T, key, suffix) {
  for (const pre of ['projectile_chr_', 'projectile_char_', 'projectile_']) {
    const base = T[pre + key + suffix], gfx = T[pre + key + suffix + '_graphic'];
    if (base || gfx) {
      return {
        name: pre + key + suffix,
        main: (gfx?.main || base?.main || [])[0] || null, hit: (base?.hit || base?.stop || gfx?.hit || [])[0] || null,
        reached: (base?.reached || gfx?.reached || [])[0] || null, rot: (gfx ?? base)?.rot ?? 1,
      };
    }
  }
  return null;
}
/** [CUSTOM] Game seconds a channel's line stays up after its last tick (节日爵士乐手: a tick every 0.5 s) [ASSUMED]. */
const CHANNEL_HOLD = 0.75;
const HIT_GAP = 0.06;          // s: one hit effect per (hitter, victim) at most this often
const TRAIL_MAX = 1.5;         // s: longest projectile flight
// [CUSTOM 2026-12-21] (owner: "remove the minimum and see if that is the cause" — 跃跃's boomerang looked slow at a close
// enemy) no shortest flight: the game's projectile moves speed × frame time and arrives the frame that step reaches
// its target (AdvancedMovement.OnTick); before, every flight lasted at least 0.1 real s
const TRAIL_MIN = 0;
/**
 * [CUSTOM] (user report 2026-10-31, against the official footage) Projectile effects built flying along their −x (the
 * game's ProjectileEffect _mainDir LEFT): 拉普兰德's thrown wave leads with its crescent (liang / andi at x −0.99, the
 * speed lines and blade light trailing at +x) and her S2 wolf heads are turned 180° about y. Flown along +x, the crescent
 * hung 1.5 tiles behind the wave — 1–2 tiles behind her on every attack. They fly turned round.
 */
const PROJ_MAIN_LEFT = new Set(['whitew_attack_02_trail', 'whitew_skill_02_trail']);
/**
 * [CUSTOM] (user report 2026-10-31: turned round, her crescent flew 1.5 tiles AHEAD of the shot — past the enemy) How far
 * a projectile effect's leading part sits ahead of its root along the flight (tiles): the effect is drawn that much
 * further back, so the part the eye follows leaves the muzzle and arrives on the enemy. 拉普兰德's crescent: its node
 * at 1.46 (static_offset −0.47 + liang −0.99) and its 1.3-tile mesh reaching on to ~2.75 — centred on the shot (2.1), it
 * starts at her and ends on the enemy (checked on the effect preview).
 */
// ([CUSTOM 2026-12-01] (owner: "Check Lappland (not alter), with her outfit, attack projectile is missing") keyed by the
// prefab drawn — its root node's name —, not by the name the projectile asks for: an outfit swaps its own effect in under
// that name (_skinDoc), and 拉普兰德's boc#1 wave has its streak at its root — drawn 2.1 tiles back it started behind her
// and faded out 2 tiles short of the enemy, unseen against the field)
const PROJ_LEAD = new Map([['whitew_attack_02_trail', 2.1], ['whitew_skill_02_trail', 0.09]]);
/** The PROJ_LEAD key of effect `name` as document `doc` draws it: its prefab's root node name (an outfit's own name). */
const leadKey = (doc, name) => doc?.prefabs?.[name]?.nodes?.[0]?.n || name;
/** The point a projectile effect is drawn at so that its lead part is at (x, y, z), flying along `d`. */
function leadBack(name, x, y, z, d) {
  const k = PROJ_LEAD.get(name);
  const l = k ? Math.hypot(d[0], d[1], d[2]) : 0;
  if (!(l > 1e-6)) return [x, y, z];
  return [x - d[0] / l * k, y - d[1] / l * k, z + d[2] / l * k];
}
const DRONE_Z = 0.55;
/** [CUSTOM] The longest a drone that struck stays away from home (game s; its strike effect normally ends first). */
const FUNNEL_AWAY = 1.5;
/** An effect group (playFx) that has played out: stopped, or every instance it started dead. */
const fxDone = (g) => !g || g.stopped || (g.insts.length > 0 && g.insts.every((i) => i.dead));
// [CUSTOM] an effect whose files (or held-on bone) are not ready yet waits for them (playFx): polled every FX_POLL game
// s, a one-shot at most FX_WAIT_ONESHOT late (later it would no longer belong to its moment), a running one FX_WAIT_LOOP
const FX_POLL = 0.1;
const FX_WAIT_ONESHOT = 1.5;
const FX_WAIT_LOOP = 30;          // tiles: flight height of sim-driven skill projectiles (drones())

// ---- the game's own bindings (tools/ofx/bindings.py → _bindings.json; tools/ofx/fxmeta.py → each prefab's `fx`) ----

/**
 * Where an effect spawns (its root script's SpawnLocation): 'foot' | 'hit' | 'muzzle' | 'head' | 'ground' | 'spN'
 * (MP_SPECIAL_N: the model's SpecialPointN bone). 0 NONE → null: the caster's choice (a cast effect: its ability's).
 */
/**
 * [CUSTOM] Abnormal states → the game's status effect (effects/buff.ab, exported as buff.json) shown while one lasts when
 * no buff of the source names its own (bindings target buffs come first): sim status key → prefab.
 */
/** [CUSTOM] 萨卡兹王庭军精锐术师's DeathEye effects (bindings enemies.enemy_1275_dwlock_2.skills.DeathEye; OfxBattle.deathEye). */
const DEATH_EYE = Object.freeze({ cast: 'enemy_dwlock_skill_start_01', line: 'enemy_dwlock_skill_line_01', hit: 'enemy_dwlock_skill_hit_01', burst: 'enemy_dwlock_skill_hit_02' });
/** [CUSTOM] 谢拉格's cold wind (map_snow_left_2_right) as the game shows it: unturned — its +y, the rows, is bottom to top on screen. */
export const COLD_WIND_ROT = 0;

/**
 * [CUSTOM] (owner's report 2026-11-03) A kit buff whose game effect comes from a buff its thrown token puts on (not the
 * skill's own buffs — bindings `others` has none): sim status key (a prefix match for the per-token keys) → the effect,
 * from the document of the unit that put it on. 引星棘刺's alchemy units: S1's DEF buff thorn2_skill_01_buff on the allies
 * in it, S3's 「我的海疆」 debuff thorn2_skill_03_buff on the enemies.
 */
export const KIT_STATUS_FX = Object.freeze([
  ['thorn2:bastion:', 'thorn2_skill_01_buff'],
  ['thorn2:sea', 'thorn2_skill_03_buff'],
  // (owner's request 2026-11-03: no fallbacks) 华法琳 S2's 血浆 on the ally (bldsk_s_2), 录武官 S2's guard on the ally it
  // hits (reckpr_02[heal_listener]), 遥's bubble (her talent haruka_t_1), 苇草·焰影 T1's scorch on the enemy (reed2_t_1)
  ['bldsk:plasma', 'bldsk_skill_02_buff'],
  ['reckpr:guard:', 'reckpr_skill2_hit_buff'],
  ['haruka:bubble', 'haruka_talent_01_buff'],
  ['reed2:scorch', 'reed2_debuff_01'],
  // 娜斯提 S2's barrier on herself and her 监工专员's on allies (nasti_s2 / nasti_nstchr_m2 [shield_core])
  ['nasti:shield:', 'common_shield_01_follow_hit'],
  ['nasti:s2shield', 'common_shield_01_follow_hit'],
]);

/** [CUSTOM] Procedural fx archetypes that are UI cues, not stand-ins for a game effect: always drawn (covers()). */
const FX_UI_ARCH = new Set(['none', 'dp', 'sp', 'coin', 'lp', 'crit', 'dodge', 'reticle', 'mark', 'down', 'crate']);

/**
 * [CUSTOM] The archetypes covers() leaves out on an operator whose skill has official effects: a skill's bursts, areas,
 * volleys, strikes, slashes, beams, waves and moves. Not the ones a kit also puts on ANOTHER unit under that unit's id
 * (a 'heal' / 'shield' / 'buff' on an ally — the ally's own skill says nothing about it), nor a token's arrival
 * ('summon': its own id).
 */
const FX_OWN_ARCH = new Set(['blast', 'zone', 'healAoe', 'wave', 'volley', 'strike', 'counter', 'beam', 'bolt', 'shell', 'qi',
  'chill', 'move', 'lift', 'blink', 'vanish', 'wall', 'flame', 'pillar']);

/** [CUSTOM] Archetypes of a unit's own motion or a summon's arrival (covers()). */
const FX_MOTION_ARCH = new Set(['move', 'lift', 'blink', 'summon']);

/**
 * [CUSTOM] Kinds a kit places on a tile or a sim object of its own (a strike, a tornado, a travelling blade, a drone's
 * blast), on its operator's spot only by chance: never left out by the at-the-operator rule of covers() — one of them
 * left out where it passes her and drawn everywhere else would be worse than either.
 */
const FX_PLACED = new Set(['lightning', 'tornado', 'tornadoPulse', 'chen3Wave', 'iceSpike', 'storm', 'airstrike', 'bombard',
  'rockfall', 'splash', 'explode', 'link', 'pulse', 'bounce', 'veenBounce', 'harpoon']);

/**
 * [CUSTOM] (owner's request 2026-11-03) Sim fx away from their operator that the game's own effects already draw there
 * (covers()): `kind` (+ the kit's `skill` tag), the operator — the fx's `id` ('own') or `src` — by its model id.
 *  - 妮芙 S2 ('aoe' skill 'nymph' at the landing spot): projectile_chr_nymph_s2's reached nymph_skill_02_hit /
 *    nymph_skill_02_hit_02 play there as her shot lands.
 *  - 烛煌 S3 ('splash' with `src`): her S3 mode's attack hits on the enemy hit.
 */
const FX_COVERED_AT = Object.freeze([
  { kind: 'aoe', skill: 'nymph', by: 'own', char: /nymph/ },
  { kind: 'splash', by: 'src', char: /blaze2/ },
]);

/** A skill bindings record with official effects of its own (cast, range, buff, aura, mode, stock). */
function skillHasFx(r) {
  if (!r) return false;
  return !!((r.cast && r.cast.length) || (r.buffs || []).some((b) => b && b[1]) || (r.aura && r.aura.length)
    || (r.abilities && r.abilities.length) || (r.modes && r.modes.length) || r.stock);
}

export const STATUS_FX = Object.freeze({
  stun: 'buff_stun', sleep: 'buff_sleep', cold: 'buff_cold', freeze: 'buff_frozen', silence: 'buff_silence',
  // [CUSTOM] (owner's request 2026-11-11 "the fear status should have an effect") 恐惧: the game's common_buff_fear
  // (effects/common.ab — the dark shadow at the feet and the looping fear mark over the head; exported into the buff
  // document beside the other status marks)
  fear: 'common_buff_fear',
  // [CUSTOM 2026-12-08] (owner: "vetochki applies frighten with skill, find the status icon and put it in") 战栗 (Frighten,
  // sim status 'tremble'): the game's buff_table disarmed_combat (DISARMED_COMBAT) overrideEffectKey common_buff_thrill
  // (effects/common.ab — the mark over the head, looped; exported into the buff document beside common_buff_fear)
  tremble: 'common_buff_thrill',
  // [CUSTOM] (owner's request 2026-11-15) 流星's 碎甲击 / 碎甲击·扩散 DEF shred (sim kit buff skill:shotst_shred): the game's
  // buff shotst_s_1 / shotst_s_2 (battle/prefabs/[uc]skills.ab skchr_shotst_1 / _2) overrideEffectKey buff_defdown
  'skill:shotst_shred': 'buff_defdown',
  // [CUSTOM 2026-11-22] (owner: "import the burning effect that pompei inflicts on operators, remove the stand in") “庞贝”'s
  // 灼烧 on the units it hits (sim leaders.js buff ab:burnDot): its prefab's Dot buff lslime_t_dot (periodic_magic_damage)
  // overrideEffectKey buff_burn (battle/enm_pfb_4.ab enemy_1050_lslime; effects/buff.ab, HIT point, looped) — drawn in
  // place of our flame icon
  'ab:burnDot': 'buff_burn',
  // [CUSTOM 2026-12-06] (owner: "check if expose has a red mark animation for the exposed operator, remove ours and use
  // theirs") 暴露 (sim helpers.js expose: 重装侦察兵 / 远眺's ab:exposed): their templates enemy_tgshd_t /
  // enemy_hummbd_t[expose] put the DB buff weak[limit] on the operator, overrideEffectKey buff_weak[limit] (effects/buff.ab,
  // HEAD point, looped) — in place of our red reticle (render/fx/kinds.js expose)
  'ab:exposed': 'buff_weak[limit]',
});

/**
 * [CUSTOM 2026-12-05] (owner: "does the game have an elemental damage burst effect that we don't have" — "go ahead") The
 * game's element bursts (buff templates ep_break_<element>_<char|enemy>, battle/[uc]buff_template_data; effects in
 * effects/common.ab and effects/buff.ab — exported into the common and buff documents):
 *   fire (灼燃)    enemy: common_firedamage_hit · operator: ep_fire_magic_res_down, overrideEffectKey buff_burn (looped)
 *   sanity (神经)  enemy: palsy[stack] (PALSY_FX) · operator: ep_break_sanity[epfree], common_nerve_injury_01_hit
 *   dark (凋亡)    both: common_darkdamage_hit + ep_break_dark[damage] (periodic_magic_damage) wearing
 *                  common_darkdamage_debuff
 *   water (侵蚀)   enemy: common_waterdamage_hit + ep_break_water_enemy[effect] wearing common_waterdamage_debuff ·
 *                  operator: common_waterElementExplosion + ep_water_def_down wearing buff_defdown
 * ELEM_BURST_HIT: the one-shot effects as a burst lands (sim fx 'burst' { element }); ELEM_STATUS_FX: the looped ones,
 * worn while the sim buff standing for that game buff holds — the burst's 爆发冷却 (`<el>Burst`: the game buffs last the
 * burst's time) or the 侵蚀 DEF cut (erosionDown) — by the side of the unit. The generic element burst is then left out.
 */
export const ELEM_BURST_HIT = Object.freeze({
  burn: Object.freeze({ enemy: Object.freeze(['common_firedamage_hit']) }),
  neural: Object.freeze({ ally: Object.freeze(['common_nerve_injury_01_hit']) }),
  apoptosis: Object.freeze({ ally: Object.freeze(['common_darkdamage_hit']), enemy: Object.freeze(['common_darkdamage_hit']) }),
  erosion: Object.freeze({ ally: Object.freeze(['common_waterelementexplosion']), enemy: Object.freeze(['common_waterdamage_hit']) }),
});
export const ELEM_STATUS_FX = Object.freeze({
  burnBurst: Object.freeze({ ally: 'buff_burn' }),
  apoptosisBurst: Object.freeze({ ally: 'common_darkdamage_debuff', enemy: 'common_darkdamage_debuff' }),
  erosionBurst: Object.freeze({ enemy: 'common_waterdamage_debuff' }),
  erosionDown: Object.freeze({ ally: 'buff_defdown' }),
});
/**
 * [CUSTOM 2026-12-05] 麻痹 (palsy[stack], sim 'tfx' with its stack count): the lightning mark over the head — its fill by
 * the stacks left, common_061_numb_01 (an outline: 1) / _02 (2) / _03 (full: 3) — and common_061_numb_hit_01 as a stack
 * stops an attack (sim fx 'palsy'). [ASSUMED] the stack ↔ prefab pairing (by the textures: numb_01 wears the empty bolt
 * common_numb03, numb_03 the full one common_numb01; the game picks them in code — PalsyController, global-metadata
 * palsyOverflowEffect — not in data); common_061_palsy_overflow_numb_01 (真言's overflow) is not drawn.
 */
export const PALSY_FX = Object.freeze(['common_061_numb_01', 'common_061_numb_02', 'common_061_numb_03']);
export const PALSY_HIT_FX = 'common_061_numb_hit_01';

/**
 * [CUSTOM 2026-12-05] (owner: "opfor: rebirth death effect also has generic ring") sim forms (setForm) that are one of the
 * enemy's battle-prefab modes under another name: a Revive[Trigger] knock-out (sim husk(): 深池逐火战士 / 护卫, 假想敌：再生)
 * enters the prefab's Prop mode — its revive_listener buff wears enemy_duskls_idle_2 / enemy_duskld_idle_2, the ember the
 * game shows — and its revival goes back to Default.
 */
export const FORM_MODE = Object.freeze({ husk: 'Prop', revived: 'Default' });
/** [CUSTOM 2026-12-05] …and by enemy: a reborn() rebirth's second form (sim form 'form2') is that prefab's mode — 杰斯顿's R
 *  (its jakill_enhance effects), 扎罗's M2, “巨大的丑东西”'s Bird (大祭司 fleeing). */
export const FORM_MODE_BY_ENEMY = Object.freeze({
  // [CUSTOM 2026-12-18] (owner: "do them all") 鸭爵's run (sim form 'run') is its Run mode: duckmi_speed_up's duckmi_buff_01_start
  enemy_2001_duckmi: Object.freeze({ run: 'Run' }), enemy_2001_duckmi_2: Object.freeze({ run: 'Run' }),
  enemy_1516_jakill: Object.freeze({ form2: 'R' }), enemy_1535_wlfmster: Object.freeze({ form2: 'M2' }), enemy_1512_mcmstr: Object.freeze({ form2: 'Bird' }),
  // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") their prefab's Reborn mode — its own attacks (“自在”'s
  // Attack_02 with enemy_xi_attack_01_start_02, 锏's B_Attack with enemy_blkswb_attack_B_*, “复仇者”'s Combat) and buffs;
  // the bindings had read their Talents/Reborn as that mode until tools/ofx/enemies_merge.py took the corrected run
  enemy_1517_xi: Object.freeze({ form2: 'Reborn' }), enemy_1525_blkswb: Object.freeze({ form2: 'Reborn' }), enemy_1539_reid: Object.freeze({ form2: 'Reborn' }),
  // 守墓石像's statue (sim statue(): 'stone', then 'fly') is its Stone mode (enemy_dugago_stone_heal → enemy_dugago _2_buff_01),
  // then its Fly mode (its Attack's enemy_dugago _2_attack_02_start)
  enemy_1172_dugago: Object.freeze({ stone: 'Stone', fly: 'Fly' }), enemy_1172_dugago_2: Object.freeze({ stone: 'Stone', fly: 'Fly' }),
  // 掠海漂移体's 爬行模式 (sim 'crawl') is its Normal mode: its Combat (enemy_syufo_attack_02_*) and syufo_effect
  // (enemy_syufo_C2_buff_01) — its hovering Fly mode's enemy_syufo[fly] (enemy_syufo_C1_buff_01) until then (ENEMY_MODE_FX)
  enemy_2025_syufo: Object.freeze({ crawl: 'Normal' }),
  // “余音”'s dark form (sim 'depression') is its Depression mode (its Combat's enemy_acdums_B_attack_hit); gold its base Passion
  enemy_9023_acdums: Object.freeze({ depression: 'Depression' }),
  // 转译基底·α's changes: 寻仇者 ModeB (its Combat's enemy_mpplai_attack_02_*), 幽灵 MoveC, 特战术师 ModeD (enemy_mpplai_attack_01_start)
  enemy_10081_mpplai: Object.freeze({ translator_fuchou: 'ModeB', translator_youling: 'MoveC', translator_shushi: 'ModeD' }),
  // 假想敌：镜膜 silenced for the first time (sim 'stopped'): its NoRef mode (its Combat's enemy_acrefr_attack_b_hit)
  enemy_9011_acrefr: Object.freeze({ stopped: 'NoRef' }),
});
/** [CUSTOM 2026-12-18] Enemies whose mode buffs the sim reports itself when they hold (their official keys): a mode it switches
 *  to (enemyForm) plays none of them by the mode alone — 转译基底·α's ModeB anger (below half HP only). */
const MODE_BUFFS_BY_SIM = new Set(['enemy_10081_mpplai']);

export function spawnMount(loc) {
  if (loc === 1) return 'foot';
  if (loc === 2) return 'hit';
  if (loc === 3 || loc === 6) return 'muzzle';
  if (loc === 4) return 'head';
  if (loc === 5 || loc === 7 || loc === 17 || loc === 26) return 'ground';
  if (loc >= 8 && loc <= 11) return 'sp' + (loc - 8);
  if (loc >= 13 && loc <= 16) return 'sp' + (loc - 9);
  if (loc >= 18 && loc <= 25) return 'sp' + (loc - 10);
  return null;
}

/**
 * [CUSTOM] The drone effects a mode's own buffs draw (bindings modes.<m>.buffs [buffKey, effect]) when its funnel
 * abilities (a `_funnel` projectile) have no _idleEffect: its buff effects named as a drone ([ASSUMED] the name tells:
 * 至简's malist_drone, whose prefab follows SPECIAL_0 — F_Fly — and loops; the bindings record no other mark).
 */
export function modeLooks(rec, mode) {
  if (!rec?.modes || !mode) return [];
  if (Object.values(rec.modes).some((m) => (m.abilities || []).some((a) => /_funnel/.test(a.proj || '')))) return [];
  return [...new Set((mode.buffs || []).filter((b) => b && b[1] && MODE_LOOK_KEY.test(String(b[0]))).map((b) => b[1]))];
}
/**
 * [CUSTOM] (owner's report 2026-11-06: 魔王's orbs were missing) the effect-only buffs of a mode: its buffs whose key names an
 * effect (cetsyr_common_effect → cetsyr_buff_01, her orbs; lin_trait_eff, billro_trait_eff, …[m0_effect], …[effect]) — the
 * game installs them with the mode, so their effects show for as long as the unit is in it. Buffs doing something
 * else (cetsyr_heal) are left to what they do. A drone caster's are its drones (funnelLooks / _updateFunnels), not these;
 * a skill's mode plays every buff effect of its own through skill() — these are drawn for the base mode (_updateLooks).
 */
/** [CUSTOM] Column attacks drawn from their official projectile (OfxBattle.columnStrike): enemy key → its hit effect, tiles/s. */
const COLUMN_STRIKE = Object.freeze({
  enemy_9033_acdeer: { hit: 'enemy_smdeer_attack_01_hit', speed: 5 },
});
/** [CUSTOM] Enemies whose skills' cast effects enemyCast plays (checked one by one: the others' may be drawn elsewhere). */
// [CUSTOM 2026-11-25] (owner: "lucian blood diamond is missing some attack or skill gfx") 卢西恩's Aoe wave
// (enemy_csphtm_skill_02_range) and Blink burst (enemy_csphtm_skill_01_start), 不祥幻影's Aoe wave (enemy_csphts_skill_02_range)
// [CUSTOM 2026-11-27] (owner approved: "add the official 爆炸箭 visuals for 凋零骑士") 凋零骑士's TripleAttack cast effects
// (dekght_2_skill_01_start / _02 / _03: the bow's charge and release); its 3 arrows are the sim's 'shot' fx (ofx shot)
// [CUSTOM 2026-12-02] (owner: "Audit withering collector disciple") 枯朽萃聚使徒's BornBugs (enemy_wdarft_skill_start_01)
// [CUSTOM 2026-12-05] (owner: "check where else has this generic ring …") + their skill casts in place of our telegraph:
// 腐败骑士's ChargeAttack, 鼠王's DriftSand / SandStorm, 高准度伦蒂尼姆城防自行炮's Cannon, 孽罪奇美拉's triggerAnim, 阿利斯泰尔's
// Suicide (斥退) — ENEMY_CAST_ANIM too where the skill has a clip of its own and deals its damage without an attack (sim hurt())
// [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies" → "start wiring") “自在”'s CrossAttack (anim Skill_01: its
// held enemy_xi_skill_01_buff / _03 and start burst) and ShieldBurst (enemy_xi_skill_02_buff_04, the rising barrier's
// enemy_xi_skill_02_hit) — bindings skills (tools/ofx/enemies_merge.py: its Skills under Modes/Default/Body); its cross
// deals its damage itself (sim hurt()), so ENEMY_CAST_ANIM too
// [CUSTOM 2026-12-18] 锏's Blink / Blink2 (enemy_blkswb_skill_01_start_01) and 【肆虐风雪】 CircleAttack / CircleAttack2 (anim
// A_Skill2 / B_Skill2: its _A / _B start and weapon effects, its hit enemy_blkswb_skill_02_hit_01 — castHits)
// 泥岩巨像's RefreshShield (anim Skill_2: enemy_mdrock_skill_buff_04), 墓碑's (anim Skill: the same effect, its document's)
// 盐风主教昆图斯's Tidewater / Rockfall / SummonTentac (+ their G1 / G2 copies) and Doom (anims Skill_01…04)
// 扎罗's 【溶血骇惧】 FearCage (enemy_wlfmster_A_Skill_End_start / _02, on its attack event)
// 杰斯顿's IronSandStorm / ArmorPiercing (anims C1_Skill / C2_Skill: their start / _02 / _03, the killer form's _reborn ones)
// 萨卡兹悖谬暴虐兵长's first-attack AOEAttack (its Attack clip: enemy_wdrrl_skill_start_01 / _02)
// “帝国的甲胄”'s Appear (anim Skill_1: enemy_vtsk_skill_01_trail_01) and MultiCombat (Skill_2: _02_start_01 / _02 / _03)
// their power / stun attacks and casts (the sim names the skill as it strikes — its hit then is the skill's, castHits):
// 迷路的巨像's / 纠缠藤蔓's StunAttack, 澪's / 无胄盟清扫小队's PowerAttack, 圣堂剑士's ForeverEnhance, 粉碎攻坚手's / 码头水手's
// StunCombat, 山海众头目's InvisibleCombat, 简饲源石虫's StartRun, 重弩突袭者's CrossAttack
// 碎铳之簧·b's every-nth bouncing shot (its skill 1, anim Skill_b: enemy_actrpb_skill_b_start)
// 假想敌：胄's 灭顶之灾 launch (its skill 1, anim Skill_1: enemy_acstmk_skill_01_start)
// 陷落雪祀's ChainBuff (anim Skill: enemy_smsha_skill_start_01)
const ENEMY_CAST_FX = new Set(['enemy_9022_acdumm', 'enemy_2050_smsha', 'enemy_9013_acstmk', 'enemy_9013_acstmk_2', 'enemy_9019_actrpb', 'enemy_2003_rockman', 'enemy_2052_smgia', 'enemy_10118_ymgprc', 'enemy_10087_hlchgr', 'enemy_1045_hammer', 'enemy_1045_hammer_2', 'enemy_1160_hvyslr', 'enemy_1160_hvyslr_2', 'enemy_1299_ymkilr', 'enemy_1299_ymkilr_2', 'enemy_10001_trslim', 'enemy_1183_mlasrt', 'enemy_1404_msnip', 'enemy_10027_vtsk', 'enemy_1320_wdrrl_2', 'enemy_1516_jakill', 'enemy_1535_wlfmster', 'enemy_1521_dslily', 'enemy_1511_mdrock', 'enemy_2008_flking', 'enemy_1525_blkswb', 'enemy_1517_xi', 'enemy_9033_acdeer', 'enemy_10085_hllevi_2', 'enemy_2016_csphtm', 'enemy_2017_csphts', 'enemy_1513_dekght_2', 'enemy_1321_wdarft',
  'enemy_1513_dekght', 'enemy_1509_mousek', 'enemy_1273_stmgun_2', 'enemy_1425_lrcmra', 'enemy_1425_lrcmra_2', 'enemy_9032_aclionk']);
// [CUSTOM 2026-11-20] (owner: "Pride of the Sankta missing his effects") enemies whose skill ability has a clip of its own
// but no attack turn to draw its casts: “萨科塔昂首”'s Roar (anim Skill, cast enemy_hllevi_skill_01_range) — enemyCast plays them
// (卢西恩 / 不祥幻影's Aoe: an attack-class skill whose clip (Skill_2 / Skill) the cast's turn plays in place of the attack)
// [CUSTOM 2026-12-01] (owner: "the icicle guy … has a map wide attack … missing the screen wide effect … white or light blue")
// “萨米的意志”'s Doom (anim Skill_02, cast enemy_smdeer_die_hit: the field-wide white-blue flash at its feet — its burst
// billboards 15 / 20 / 30 wide) — its turn draws no cast of its own, so it was never played
const ENEMY_CAST_ANIM = new Set(['enemy_9022_acdumm', 'enemy_2050_smsha', 'enemy_9013_acstmk', 'enemy_9013_acstmk_2', 'enemy_9019_actrpb', 'enemy_2003_rockman', 'enemy_2052_smgia', 'enemy_10118_ymgprc', 'enemy_10087_hlchgr', 'enemy_1045_hammer', 'enemy_1045_hammer_2', 'enemy_1160_hvyslr', 'enemy_1160_hvyslr_2', 'enemy_1299_ymkilr', 'enemy_1299_ymkilr_2', 'enemy_10001_trslim', 'enemy_1183_mlasrt', 'enemy_10027_vtsk', 'enemy_1320_wdrrl_2', 'enemy_1516_jakill', 'enemy_1521_dslily', 'enemy_1511_mdrock', 'enemy_2008_flking', 'enemy_1525_blkswb', 'enemy_1517_xi', 'enemy_10085_hllevi_2', 'enemy_2016_csphtm', 'enemy_2017_csphts', 'enemy_1513_dekght_2', 'enemy_9033_acdeer', 'enemy_1321_wdarft',
  'enemy_1509_mousek', 'enemy_1273_stmgun_2', 'enemy_1425_lrcmra', 'enemy_1425_lrcmra_2', 'enemy_9032_aclionk']);   // (+ 枯朽萃聚使徒's BornBugs, anim Skill — 2026-12-02)   // (+ 凋零骑士's TripleAttack, anim Skill — 2026-11-27)
// [CUSTOM] (owner's report 2026-11-15) enemies whose Default mode's buff effects loop from their spawn (ofx enemyMode):
// 卷心籽's enemy_ftsjc[can_burn] (enemy_ftzlc_buff_01) until it is lit
// [CUSTOM] (owner's report 2026-11-15: 盐风主教昆图斯's tentacle attack drew a red bolt besides its tentacle) enemies whose
// ranged attack fires no projectile at all — checked in their battle prefab (battle/enm_pfb_18.ab, its Attack abilities:
// no projectile field, only cast effects and the hit effect enemy_dslily_attack_01_hit at the target): no generic bolt
const ENEMY_NO_PROJECTILE = new Set(['enemy_1521_dslily', 'enemy_1521_dslily_2']);
// [CUSTOM] (owner's report 2026-11-15) the game's deploy effect of an operator without one of its own (ofx deploy)
const GENERIC_BIRTH = 'common_char_birth_01';
/** [CUSTOM 2026-12-18] s: how long after an enemy skill's cast its hits are that skill's (enemyCast castHits) — the sim deals
 *  an instant skill's damage with the cast (its strike); a skill with a duration holds them for that long. */
const CAST_HIT_HOLD = 0.3;
/** [CUSTOM 2026-12-18] Enemies whose kit plays its skill's hit effect itself, on the hit it belongs to (sim fx 'ofx'): no
 *  castHits for them — “帝国的甲胄”'s MultiCombat (its _onlyOnce hit lands with the attack after the cast). */
const CAST_HITS_BY_KIT = new Set(['enemy_10027_vtsk']);
// (+ “萨科塔昂首”'s hllevi_a[head_effect]: enemy_hllevi_buff_02 over its head, owner 2026-11-20)
// (+ [CUSTOM 2026-11-22] 咸鳞汁推荐者's base mode M1: wintun_m0_t[move_speed]'s enemy_wintun_move while it carries the barrel)
// [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") 杰斯顿's Default jakill_enhance (enemy_jakill_buff_01_start),
// until its killer form's R takes over (enemyForm)
// “巨大的丑东西”'s Default MachineFX / MachineMoveFX (mcmstr_buff_01_start, _02_start, _02_start_02, _03_start) until 大祭司's Bird
// (+ [CUSTOM 2026-12-18] (owner: "do them all") 自制投石机's enemy_mnctpt_fx (enemy_mnctpt_buff); 深池逐火 warriors' / guards'
// Talents/aura enemy_duskls_ep_damage / enemy_duskld_ep_damage (enemy_duskls_weapon_buff / enemy_duskld_shield) in their
// Default mode; 圆仔's Shield mode skzjxd_t[box_effect] (enemy_skzjxd_buff_02) until it walks backwards (Shield_Back))
const ENEMY_MODE_FX = new Set(['enemy_10162_mnctpt', 'enemy_10127_rkmbst_2', 'enemy_1288_duskls', 'enemy_1288_duskls_2', 'enemy_1292_duskld', 'enemy_2085_skzjxd', 'enemy_2085_skzjxd_2', 'enemy_2025_syufo', 'enemy_1512_mcmstr', 'enemy_1516_jakill', 'enemy_10065_ftzlc', 'enemy_10065_ftzlc_2', 'enemy_10085_hllevi_2', 'enemy_10044_wintun', 'enemy_10044_wintun_2']);
// [CUSTOM 2026-12-03] (owner: "Audit lappland alter s2", the owner's clip of the game) skill buffs the game puts on the
// skill's TARGETS, not on the caster: 荒芜拉普兰德 S2's whitw2_s_2[effect_1] (whitw2_skill_02_buff_01 — the outfit's dark
// cross — over each enemy a drone has locked; sim: 'tfx' with her as source → _talentHit). Left out of her skill loops
const TARGET_BUFF_FX = new Set(['whitw2_s_2[effect_1]']);
const MODE_LOOK_KEY = /(^|_|\[)(common_)?(m\d+_)?eff(ect)?(\]|$)/;

/** [CUSTOM 2026-11-22] Every buff effect of a mode a sim form puts the unit in (OfxBattle._formMode, _updateLooks). */
export function formLooks(mode) {
  return [...new Set((mode?.buffs || []).map((b) => b && b[1]).filter((n) => typeof n === 'string' && n))];
}

// [CUSTOM 2026-11-27] (owner: "audit kjera her drone missing") the look of a funnel shot's mode is its effect-only
// buff's effect, whatever its name: 耶拉's Default kjera_effect → kjera_token_default (back kjera_token_b_01), 洛洛's
// rockr_effect → rockr_token_01, 澄闪's gdglow_effect → gdglow_token_01 (docs/design/vfx-format.md, the funnel table:
// the PassiveBuffAbility `Effect` of those modes). Only names with drone / funnel counted, so only 至简's malist_drone
// showed and 耶拉 had no token beside her outside S2.
export function funnelLooks(mode) {
  if (!mode || !(mode.abilities || []).some((a) => /_funnel/.test(a.proj || '') && !a.idle?.length)) return [];
  return [...new Set((mode.buffs || []).filter((b) => b && typeof b[1] === 'string' && b[1]
    && (/drone|funnel/i.test(b[1]) || MODE_LOOK_KEY.test(String(b[0])))).map((b) => b[1]))];
}

/** The mount point an effect keeps following (its mount follower script's Entity.MountPointType: 0 FOOT, 1 HIT,
 *  2 MUZZLE, 3 HEAD, 4 UI, 5 SPECIAL_0, 6 SPECIAL_1, 7 GROUND, 8…21 SPECIAL_2…15 — GROUND sits between SPECIAL_1 and
 *  SPECIAL_2, il2cpp dump). */
export function followMount(t) {
  if (!Number.isInteger(t)) return null;
  if (t === 0) return 'foot';
  if (t === 1) return 'hit';
  if (t === 2) return 'muzzle';
  if (t === 3) return 'head';
  if (t === 5 || t === 6) return 'sp' + (t - 5);
  if (t >= 8 && t <= 21) return 'sp' + (t - 6);
  return null;
}

/**
 * The prefab of a cast / hit effect entry for the owner's facing `face` (Direction: 0 UP, 1 RIGHT, 2 DOWN, 3 LEFT):
 * its slots follow Direction; type 0 has one effect for every facing, type 2 one for left / right (slot 0) and one for
 * up / down (slot 2).
 */
export function castSlot(fx, dirType, face) {
  if (!fx || !fx.length) return '';
  if (!dirType) return fx[0] || '';
  const vertical = face === 0 || face === 2;
  if (dirType === 2) return (vertical && fx[2]) || fx[0] || '';
  return fx[face] || (vertical ? '' : fx[face === 3 ? 1 : 3]) || fx[1] || fx[0] || '';
}

/**
 * [CUSTOM] (owner's report 2026-11-06) was: skills whose cast effects were held to the throw (锡人 S1 0.6 s, S2 0.567 s).
 * [CUSTOM 2026-11-25] removed — audited against the install: skchr_tinman_1 / _2 `_castEffects` start on ON_CAST_START
 * (AbilityStandard.Event 2, the clip's start; il2cpp dump) and their spark carries its own delay (tinman_skill_01_start_03
 * 0.5 s, tinman_skill_02_start_03 0.6 s): held as well, it came out twice as late. The ring the owner saw "before the flask
 * was thrown" was the guessed end effect (NO_END_FX). Kept empty for callers that still read it.
 */
export const CAST_AT = Object.freeze({});

/** Seconds from a skill's activation to its clip's strike (the manifest's first hit of the skill's own clip, `sr.anims`
 *  from the bindings), 0 when unknown. */
/** A record's skill by its data prefabKey, matched without case ('aoe' → 'Aoe'). */
function skillRec(rec, key) {
  const sk = rec?.skills;
  if (!sk || key == null) return null;
  if (sk[key]) return sk[key];
  const k = String(key).toLowerCase();
  for (const n of Object.keys(sk)) if (n.toLowerCase() === k) return sk[n];
  return null;
}

/** s into `clip` of `view`'s model to its first strike (its spine hits), 0 when unknown. */
function strikeOf(view, clip) {
  const t = view?.actor?.entry?.hits?.[clip]?.[0];
  return Number.isFinite(t) && t > 0 ? Math.min(1.5, t) : 0;
}

export function skillStrikeAt(view, sr) {
  const clip = Array.isArray(sr?.anims) ? sr.anims[0] : null;
  const t = clip ? view?.actor?.entry?.hits?.[clip]?.[0] : null;
  return Number.isFinite(t) && t > 0 ? Math.min(1.5, t) : 0;
}

/**
 * [CUSTOM] (owner's report 2026-11-25: 锡人's S2 showed a ring before the flask landed, then the ring again where it landed)
 * End effects that skill() would pick by name (pickPrefab 'end') but the game never plays. Audited against the install
 * 2026-11-25: neither name is in battle/prefabs/[uc]skills.ab, [uc]projectiles.ab (projectile_chr_tinman_s1 / _s2 play
 * only their `_effectsWhenReached`: range_01, start_01, token_01, start_02), config/buff_template_holder.ab or the
 * character's own bundles. tinman_skill_02_end_01 is rings ('ring', 'ring black'): played at his feet when the instant
 * skill ended — at the cast, before the flask had even left his hand.
 */
export const NO_END_FX = Object.freeze(new Set(['tinman_skill_01_end_01', 'tinman_skill_02_end_01']));
/** [CUSTOM 2026-12-01] (owner: "Tin man had a visual bug where his s2 ring opens up during his throw … I'm using his outfit
 *  right now") whether `name` is a NO_END_FX effect — its outfit's copy too: an outfit that swaps effects names its own
 *  prefab `<base>_<outfit>#<n>` (sk_tinman: tinman_skill_02_end_01_sale#11), which the plain set missed, so the ring
 *  played at his feet as the skill ended — at the throw — again. */
export function noEndFx(name) {
  const n = String(name || '').toLowerCase();
  return NO_END_FX.has(n) || NO_END_FX.has(n.replace(/_[a-z0-9]+#\d+$/, ''));
}

/**
 * [CUSTOM] (owner's report 2026-11-07) FOUR_DIRECTION ground effects drawn facing another way than RIGHT: their _mainDir
 * (ParticleEffect, battle/prefabs/effects/<key>.ab; SharedConsts.Direction 0 UP, 1 RIGHT, 2 DOWN, 3 LEFT). Checked:
 * gvial2_skill_2_start_03 2 (DOWN); wildmn_skill_02_start 1 (RIGHT).
 */
export const MAIN_DIR = Object.freeze({ gvial2_skill_2_start_03: 'DOWN' });
/** The extra map turn (radians, rows run up the screen) that brings a prefab drawn facing that way to RIGHT. */
const MAIN_DIR_TURN = Object.freeze({ UP: -Math.PI / 2, DOWN: Math.PI / 2, LEFT: Math.PI });

/** [CUSTOM] (owner's report 2026-11-08) 魔王's 「微尘」 (moteFx): her talent mote's flying body, how many, a turn's time, radii. */
export const MOTE_FX = Object.freeze({ doc: 'cetsyr', name: 'cetsyr_trail_01',
  bySkill: Object.freeze({ 2: 'cetsyr_skill_02_trail_01', 3: 'cetsyr_skill_03_trail_01' }) });
const MOTE_MAX_FX = 9;
/** A turn: talents.bb.dynamic_spd 30°/s (render/motes.js). */
const MOTE_PERIOD_FX = 12;
/** T1 range_radius 1.15 tiles; S2's outside_radius 2 tiles [ASSUMED drawn at it] (render/motes.js). */
const MOTE_ORBIT_FX = Object.freeze({ normal: 1.15, wide: 2 });

/** [CUSTOM] The 沼泽 tile's own effect (mireTiles): the document and its prefab. */
export const MIRE_FX = Object.freeze({ doc: 'mapeff_mud', name: 'mapeff_mud_ground_01' });
/**
 * [CUSTOM 2026-11-26] (owner: "For wind effect keep looking in other areas") the blowers' airflow: the blower's skill
 * sktok_blower (battle/prefabs/[uc]skills.ab) — its Ally range ability, the one that gives blower_s_character[…] to the
 * operators in the lane — lists `_effects: ["tile_wind_01"]` (battle/prefabs/effects/tile.ab, exported as the document
 * 'tile_wind'): the ribbons, sand and gust sheets streaming out of the machine along its lane (blowerWind).
 */
export const BLOWER_FX = Object.freeze({ doc: 'tile_wind', name: 'tile_wind_01' });
/**
 * The turn (about the board's up axis) that points tile_wind_01 along a blower's direction: the prefab streams towards
 * its −x (its pieces sit at x −0.3 … −1.6), as the machine's outlet (board3d/scene.js DIR_TURNS: −x in the mesh).
 * [ASSUMED] the game turns it with the trap's facing (the effect follows its SPECIAL_0 mount, under the trap's Direction).
 */
/**
 * [CUSTOM 2026-11-30] (owner, of 源石流发生装置's airflow down a lane: "Take a look at the wind and orange light that emits
 * from the wind thing, I think placement is off. Camera perspective thing") tile_wind_01 is drawn for a lane across the
 * screen: under its `rotation_z` (a quarter turn about x) the ribbons / sand / gusts stream 0.05 … 0.3 to the lane's far
 * side and the orange glow `di` is a sheet standing up 0.39 on its near side — the camera's tilt lays that over the lane.
 * Turned down (or up) a lane, those offsets fall across it, where no tilt evens them out: the glow stood as a strip along
 * the lane's right edge, the streams by its left. Here every piece sits on the lane's middle line (each child of
 * rotation_z: its z — across the lane once turned — 0), the glow lying flat on the ground (its own −90° about x undoing the
 * parent's; 1.5 wide, 4 long, as drawn), a hair above it.
 *
 * [CUSTOM 2026-12-06] (owner: "the wind streaks on this map are more uniform and parallel, ours converges to a point at
 * the end … might be a simple perspective thing") the whole body is laid flat, not the glow alone: under the quarter turn
 * the ribbons' 0.7 spawn spread (caidai's box) and the curved gust sheet (mx_f, 0.9 of its mesh) stand up in height, and
 * along a lane running into the screen those heights fell along the lane, so the camera's perspective drew every streak
 * running into one point at its far end. With rotation_z's turn undone each piece keeps its height (its y under the turn,
 * now its z: the map frame's z is −height), sits 0 across the lane, and its tall spread lies across the lane — one band of
 * parallel streaks, as a lane across the screen shows them (the glow, flat as before, a hair above the ground).
 */
export function laneWind(inst) {
  const nodes = inst?.nodes;
  if (!Array.isArray(nodes)) return;
  const rz = nodes.findIndex((st) => st.src?.n === 'rotation_z');
  if (rz < 0) return;
  // (written element by element: the worker's facade (remote.js nodes) sends each write on)
  const q = nodes[rz].q;
  q[0] = 0; q[1] = 0; q[2] = 0; q[3] = 1;
  for (const st of nodes) {
    if (st.src?.p !== rz) continue;
    const h = st.src.n === 'di' ? -0.01 : st.t[1];
    st.t[1] = 0;
    st.t[2] = h;
  }
}

export function blowerWindRot(dir) {
  const d = dir === 'UP' ? [0, 1] : dir === 'DOWN' ? [0, -1] : dir === 'LEFT' ? [-1, 0] : [1, 0];
  return Math.atan2(-d[1], -d[0]);
}

/**
 * [CUSTOM] (owner's report 2026-11-07: the elite operators' golden shimmer in the preparation phase was missing) The game's
 * elite mark: battle_misc_table miscConfig.AUTOCHESS effectConfig.goldenEffectId (AutoChessBattleMiscConfig.EffectConfig,
 * il2cpp dump) = "trap_acgarm_buff_loop_01" (battle/prefabs/effects/trap.ab, exported as the document 'trap'), looped
 * on every elite piece while the board is in preparation — on the field and on the bench — and gone in battle (goldenFx).
 * [ASSUMED] the id is read from the EN game data repository's table (ArknightsGameData_YoStar, act1vautochess season);
 * the table the CN repository carries leaves the whole effectConfig null, and the current season keeps the same effect.
 */
export const GOLDEN_FX = Object.freeze({ doc: 'trap', name: 'trap_acgarm_buff_loop_01' });
/** [CUSTOM 2026-11-26] 气流's ATK up / down marks (battle/prefabs/effects/wind.ab → the document 'wind'; airflowFx). */
// (by their colours: wind_buff_02 is the golden one — ATK up, as the official recording shows it —, wind_buff_01 the red one)
export const AIRFLOW_FX = Object.freeze({ doc: 'wind', up: 'wind_buff_02', down: 'wind_buff_01' });

/** [CUSTOM] The game's default enemy death effect (Enemy.get_deadEffect's fallback, il2cpp RVA 0x730300; effects/common.ab,
 *  exported into the document 'common' with its root settings: FOOT, delayPlay 0.3 s) — enemyDeath. */
export const ENEMY_DEATH_FX = 'common_enemy_die_01';
/**
 * [CUSTOM 2026-11-22] (owner: "theres an animation missing for when something adds stacks to an alliance, a short
 * animation of a ball going up to the alliance bar") the game's: AutoChessBattlePlugin._EmmitBoundEffect(Tile), on
 * ON_ADD_BOND_COUNT, creates the mode's effectConfig.garrisonHintEffect at the tile's world position — EN
 * battle_misc_table act1autochess / act2autochess: "common_067_trail_01" (common.ab) — whose FlyToPredefinedLocation
 * (_location AUTOCHESS_BOUND_BAR, _duration 0.5, _easeType InQuad, _isIndependentUpdate) DOMoves it, once its
 * _delayToPlay 0.2 s is over, to AutoChessUIPlugin.HookPredefinedUILocation's point: the BoundBarAnchor's screen point
 * (act2autochess_battle_ui_plugin: the screen centre + 325 of the 1280×720 UI up) brought down to the map's height
 * (ScreenPointToWorldPositionAtMapHeight); on arrival the effect finishes (its trails and sparks fade out).
 */
export const BOND_FLY_FX = 'common_067_trail_01';
/** The BoundBarAnchor's height above the screen centre, as a share of the screen height (325 of 720). */
export const BOND_ANCHOR_UP = 325 / 720;

/**
 * [CUSTOM] (owner's report 2026-11-07: "an invincible effect on the boss's two arms when they are attached to him … the
 * yellow ribbon") Effects a unit wears while a snapshot flag holds (flagFx): 斩胄之剑 / 破胄之锤 in their resting modes
 * (Default / Back_End) carry acstma_passive[unmovable] / acstmb_passive[unmovable], whose effect is
 * enemy_acstma_invincible — our sim's 初始模式 is the invulnerable flag (UF.INVULN), gone in 出击模式.
 */
const ARM_FX = Object.freeze([
  Object.freeze({ flag: 'INVULN', name: 'enemy_acstma_invincible', icon: 'invuln' }),
  // 【瘫痪】: acstma_s_1 / acstmb_s_1's special stun plays enemy_acstma_dizzy_loop [ASSUMED: any stun of a blade shows it]
  Object.freeze({ flag: 'STUNNED', name: 'enemy_acstma_dizzy_loop' }),
]);
// (owner's report 2026-11-07: "the stand-in effect for other enemies with invincible effect as well") the enemies whose
// own invincibility buff names common_invincible_01 (in their effect documents): 主角阵营角色's enemy_crhro[invincible]
// (talent), “自在”'s reborn_invincible (Reborn mode), 扎罗's enemy_wlfmster_p2_invincible (M2 mode) — our sim's 重生
// invulnerability (archetypes reborn: `:inv`, and the rebirth itself [ASSUMED: the game shows its revive clip then]).
// Our 'invuln' status icon steps aside while the game's effect plays.
const INVINCIBLE_FX = Object.freeze([Object.freeze({ flag: 'INVULN', name: 'common_invincible_01', icon: 'invuln' })]);
export const FLAG_FX = Object.freeze({
  enemy_9014_acstma: ARM_FX, enemy_9015_acstmb: ARM_FX,
  enemy_10098_crhro: INVINCIBLE_FX, enemy_1517_xi: INVINCIBLE_FX, enemy_1535_wlfmster: INVINCIBLE_FX,
  // [CUSTOM 2026-12-18] 锏's and “复仇者”'s Talents/Reborn reborn_invincible wear it too (overrideEffectKey, battle/enm_pfb_18.ab)
  enemy_1525_blkswb: INVINCIBLE_FX, enemy_1539_reid: INVINCIBLE_FX,
});

/**
 * [CUSTOM] (owner's report 2026-11-07: "get rid of the stand ins") 假想敌：胄's arms thrown in 出击模式 (sim fx 'charge'
 * kind 'bladeDive'): their launch effect on the arm (enemy_acstma_launch / enemy_acstmb_launch) and the lock-on mark on the
 * tile they fly at (enemy_acstma_lockon) until the arm lands or falls — [ASSUMED: by their names; the buff templates do
 * not create them, the arms' own clips do]. 胄's attack ray (sim fx 'beam' kind 'helmRay') is its acstmk_line_effect line,
 * enemy_acstmk_attack_line (CreateLineEffect from 胄 to its target).
 */
export const ARM_LAUNCH = Object.freeze({ enemy_9014_acstma: 'enemy_acstma_launch', enemy_9015_acstmb: 'enemy_acstmb_launch' });
export const ARM_LOCKON = 'enemy_acstma_lockon';
export const HELM_LINE = 'enemy_acstmk_attack_line';

/**
 * [CUSTOM] (owner's report 2026-11-07: "opfor: armor's attack that sends a missle towards the highest atk operator is
 * missing, and using a stand-in") Units the game draws with an effect only: 刺胄之弹 (enemy_9016_acstmr — its battle prefab
 * holds an EmptyAnimator, no model) is 假想敌：胄's 灭顶之灾 missile, projectile_enemy_acstmr: its flight look
 * enemy_acstmr_move (turned toward where it flies: the projectile's rotation 1), its explosion enemy_acstmr_explode where
 * it lands, the zone it leaves (projectile_enemy_acstmr_s1) enemy_acstmr_explode_range, and each pulse's hit on the
 * units there enemy_acstmr_explode_range_hit — from the boss's effect document. (effectBodies; helmPulse)
 */
export const EFFECT_BODY = Object.freeze({
  enemy_9016_acstmr: Object.freeze({ doc: 'enemy_9013_acstmk', body: 'enemy_acstmr_move', land: 'enemy_acstmr_explode',
    zone: 'enemy_acstmr_explode_range', hit: 'enemy_acstmr_explode_range_hit' }),
});

/**
 * [CUSTOM 2026-12-09] (owner: "Entelechias candle didn't show. It's just a diamond") 隐德来希 S3's 心烛 and its effects, in
 * her document (candleFx): the candle itself (entlec_effect's overrideEffectKey), the line to the enemy it copies
 * (entlec_effect's CreateLineEffect), the candle's finish effect and the line's end effect.
 */
export const CANDLE_ENEMY = 'enemy_5601_entlec';
export const CANDLE_FX = Object.freeze({ doc: 'etlchi', body: 'etlchi_skill_03_ghosting_01', line: 'etlchi_skill_03_line_01',
  end: 'etlchi_skill_03_ghosting_01_end', out: 'etlchi_skill_03_ghosting_02' });

/**
 * [CUSTOM] (owner's report 2026-11-17: "army heavy artillery looks like it is playing a stand-in ring for where its
 * projectile lands") The field an enemy's shell leaves where it lands (sim fx 'zone' with its id), by effect document:
 * 集团军重型火炮's 【燃烧区域】 — its talent ProjectileBoomRange fires projectile_enemy_uacann_range, whose effect
 * enemy_uacann_range_01 (GROUND_CENTER, looping) burns there for the zone's life (boomZone).
 */
export const BOOM_ZONE = Object.freeze({
  enemy_10122_uacann: 'enemy_uacann_range_01',
  // [CUSTOM 2026-11-22] 咸鳞汁推荐者's barrel zone (sim fx 'zone' kind barrel): its BlockedBoom's projectile_enemy_wintun_range
  // arrives as enemy_wintun_range (GROUND_CENTER, looping) for the zone's life
  enemy_10044_wintun: 'enemy_wintun_range',
});
/** [CUSTOM 2026-11-22] The hit effect a boomZone's blow plays on the unit it struck (the zone fx's `tgt`), by enemy. */
export const BOOM_ZONE_HIT = Object.freeze({ enemy_10044_wintun: 'enemy_wintun_attack_1_hit' });
/**
 * [CUSTOM 2026-11-22] Cast effects of enemy abilities that are no skill slot in the bindings (enemyCast), by enemy and
 * prefabKey: 咸鳞汁推荐者's BlockedBoom (its M1 Combat's barrel blow: castEffects enemy_wintun_attack_1_start).
 */
export const ENEMY_CAST_EXTRA = Object.freeze({ enemy_10044_wintun: Object.freeze({ BlockedBoom: Object.freeze(['enemy_wintun_attack_1_start']) }),
  // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") “巨大的丑东西”'s self-destruct (CommonAbility
  // bomb[reborning]: mcmstr_buff_04_start, mcmstr_die_01_range, mcmstr_die_01_start — their own delays to the blast)
  enemy_1512_mcmstr: Object.freeze({ 'bomb[reborning]': Object.freeze(['mcmstr_buff_04_start', 'mcmstr_die_01_range', 'mcmstr_die_01_start']) }),
});
/**
 * [CUSTOM 2026-12-18] (owner: "do them all") A skill cast's effects that differ in one of the enemy's modes — the
 * prefab's mode keeps a skill of the same key with its own casts (the bindings keep the base one): “自在” in its Reborn
 * mode casts CrossAttack with enemy_xi_skill_01_start_02 too. document → mode → prefabKey → effects.
 */
export const ENEMY_CAST_MODE_EXTRA = Object.freeze({
  enemy_1517_xi: Object.freeze({ Reborn: Object.freeze({ CrossAttack: Object.freeze(['enemy_xi_skill_01_start_02']) }) }),
});
/** [CUSTOM 2026-11-22] Statuses whose effect lives in an enemy's document: key → [document, effect]. */
export const DOC_STATUS_FX = Object.freeze({
  'ab:barrelZone': Object.freeze(['enemy_10044_wintun', 'enemy_wintun_range_buff']),
  // [CUSTOM 2026-12-05] 绯红歌伶's 战歌 on every enemy: csdcr_t's CreateBuffToUnitInCurrentMapLayer csdcr_attack_speed_up,
  // overrideEffectKey enemy_csder_buff_01 (looped while it holds)
  'ab:songOfWar': Object.freeze(['enemy_2010_csdcr', 'enemy_csder_buff_01']),
  // [CUSTOM 2026-12-05] (owner: "Active originium tile give an atk and atk spd buff … This should have a status icon") 活性源石's
  // effect on a unit (sim devices.js touchInfection, buff terrain:infection): the game's common_acute_infection_buff_01
  // (effects/common.ab — its 'tubiao' node is the red three-streak mark, texture kuangre_01; exported into the common
  // document with tools/ofx/mergedoc.py), looped while the effect holds
  'terrain:infection': Object.freeze(['common', 'common_acute_infection_buff_01']),
});

/**
 * [CUSTOM 2026-12-05] (owner: "check where else has this generic ring, and find the proper effect, or if you confirmed the
 * game plays nothing there, remove it") The enemies' sim telegraphs ('telegraph' { kind }: our red ring / tiles) checked
 * against the game's buff templates (battle/[uc]buff_template_data) and the enemies' battle prefabs (bindings):
 *   fx      the game's own effects for that moment, from the enemy's document — `at` 'self' (default) or 'spot' (the
 *           event's tile: CreateTileEffect), `loop` while the sim's `dur` runs
 *   none    the game draws nothing there but what already plays: its skill's cast effects (ofx enemyCast — 腐败骑士's
 *           ChargeAttack, 鼠王's DriftSand, “萨科塔昂首”'s Roar, 城防自行炮's Cannon, 孽罪奇美拉's triggerAnim), its projectile
 *           (“自在”'s cross, 凋零骑士's arrows) or nothing at all (乌顶巨角卢鲁's charge, “巨大的丑东西”'s blast, 清明's veil —
 *           its common_invisible —, 假想敌：再生's shield aura). [2026-12-18] “自在”'s 破桎而出 is no longer "none": its three layers
 *           are their own buffs (enemy_xi_s2[shield][a|b|c], each its _buffs effect) — the sim reports them by official key
 * Every one listed draws no generic telegraph.
 */
/** [CUSTOM 2026-12-05] Enemies whose sim 'pulse' (our rings) the game draws as its own talent effect: 深溟巢涌者's dsubrl_buff
 *  (enemy_dsubrl_buff, bindings talentFx — its 神经 aura). */
export const PULSE_OFFICIAL = Object.freeze(new Set(['enemy_1234_dsubrl', 'enemy_1234_dsubrl_2']));
export const ENEMY_TELEGRAPH_FX = Object.freeze({
  // 喷气人's take-off: enemy_balloon_s[trigger] CreateEffect ×3 on itself (the _l / _r pair turns with it: FOUR_DIRECTION)
  takeoff: Object.freeze({ fx: Object.freeze(['enemy_balloon_take_off_01_start_l', 'enemy_balloon_take_off_01_start_r', 'enemy_balloon_take_off_01_start_02']) }),
  // [CUSTOM 2026-12-17] its landing (the sim's form back to Default: the model's Land clip): its effects come with the
  // flight's end (STATUS_MODE_FX 'ab:takeoff' end) — nothing more here
  land: Object.freeze({ none: true }),
  // 绯红歌伶's 战歌: csdcr_t CreateEffect enemy_csder_buff_01_range_01 on itself (the buffed enemies: DOC_STATUS_FX)
  songOfWar: Object.freeze({ fx: Object.freeze(['enemy_csder_buff_01_range_01']) }),
  // 水遁忍者's spin: ymgtop_m1_t[rotate_effect] → ymgtop_m1_t[rotate_effect_core] wearing enemy_ymgtop_skill_01_buff_01
  spin: Object.freeze({ fx: Object.freeze(['enemy_ymgtop_skill_01_buff_01']), loop: true }),
  // “帝国的甲胄”'s entrance barrage: enemy_vtsk_skillRange CreateTileEffect enemy_vtsk_skill_01_range_01 on the locked tile
  barrage: Object.freeze({ fx: Object.freeze(['enemy_vtsk_skill_01_range_01']), at: 'spot' }),
  // W's C4 (its skill ability's projectile_enemy_cqbw_s1): the charge on its target — tstart enemy_cqbw_skill_01_buff — and,
  // at the end of the fuse (sim 'explode' c4), its blast — reached enemy_cqbw_skill_02_hit
  c4: Object.freeze({ fx: Object.freeze(['enemy_cqbw_skill_01_buff']), at: 'spot' }),
  // 阿利斯泰尔's 【王权号令】: its projectile_enemy_vtlionk_s1 (tstart enemy_vtlionk_skill_01_hit_01) on the struck tile
  royalDecree: Object.freeze({ fx: Object.freeze(['enemy_vtlionk_skill_01_hit_01']), at: 'spot' }),
  // its 【斥退】: the Suicide skill's casts (enemyCast: enemy_vtlionk_skill_03_start_01 / _02)
  repel: Object.freeze({ none: true }),
  'explode:c4': Object.freeze({ fx: Object.freeze(['enemy_cqbw_skill_02_hit']), at: 'spot' }),
  chargeAttack: Object.freeze({ none: true }), blastArrow: Object.freeze({ none: true }), driftSand: Object.freeze({ none: true }),
  roar: Object.freeze({ none: true }), cannon: Object.freeze({ none: true }), chimera: Object.freeze({ none: true }),
  xiCross: Object.freeze({ none: true }), breakFree: Object.freeze({ none: true }), elkCharge: Object.freeze({ none: true }),
  mechBomb: Object.freeze({ none: true }), 'explode:mechBomb': Object.freeze({ none: true }), invisShield: Object.freeze({ none: true }), regenShield: Object.freeze({ none: true }),
  // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") 锏's 【肆虐风雪】 — its CircleAttack's casts and hits
  // (enemyCast) — and its 【瞬息杀机】: ClearSpAction's cast enemy_blkswb_skill_03_start_01 (the units caught wear
  // enemy_blkswb_skill_03_start_02: the sim's ofx)
  'explode:blizzard': Object.freeze({ none: true }),
  // 乌顶巨角卢鲁's clash: enemy_xdelk_skill_start_01 / _skill_hit_01 (the sim's ofx)
  'explode:elkClash': Object.freeze({ none: true }),
  // 昆图斯's 【物种爆发】: its Doom casts and enemy_dslily_skill_04_range (the sim's ofx)
  speciesBurst: Object.freeze({ none: true }),
  // “余音”'s pulse and 合奏: its AOE / PassionSkill / DepassionSkill casts (the sim's ofx)
  'explode:echoPulse': Object.freeze({ none: true }), 'explode:ensembleGold': Object.freeze({ none: true }), 'explode:ensembleDark': Object.freeze({ none: true }),
  'explode:clearSp': Object.freeze({ fx: Object.freeze(['enemy_blkswb_skill_03_start_01']) }),
  // “庞贝”'s blast while blocked: its RangeDamageAbility's cast lslime_skill_01_range
  'explode:selfBlast': Object.freeze({ fx: Object.freeze(['lslime_skill_01_range']) }),
  // 雪孩子 knocked into high ground: its enemy_xdsnow_t[wall]'s enemy_xdsnow_die_01
  'explode:wallHit': Object.freeze({ fx: Object.freeze(['enemy_xdsnow_die_01']) }),
  // 远眺 falling: its enemy_hummbd_t's enemy_hummbd_die_02
  'explode:expose': Object.freeze({ fx: Object.freeze(['enemy_hummbd_die_02']) }),
});
/**
 * [CUSTOM 2026-12-05] Sim statuses that are one of the enemy's prefab modes while they hold: 喷气人's 飞行模式 (sim
 * ab:takeoff — its Fly mode's balloon_effect[a] / [b], enemy_balloon_move_02_buff_l / _r) and, as it ends, its landing
 * (balloon_s[fly]'s effects enemy_balloon_land_01_start_l / _r / _02).
 */
export const STATUS_MODE_FX = Object.freeze({
  'ab:takeoff': Object.freeze({ mode: 'Fly', end: Object.freeze(['enemy_balloon_land_01_start_l', 'enemy_balloon_land_01_start_r', 'enemy_balloon_land_01_start_02']) }),
});

/**
 * [CUSTOM] (owner's report 2026-11-07: "thorns the lodestar's projectile s2 thrown is missing") Throws a kit sends at the
 * cast (sim fx 'lob') whose projectile leaves her hand only at the skill animation's OnAttack event: the game s from the
 * cast to the throw, by projectile. 引星棘刺 (char_1039_thorn2) Skill 0.6 s, Skill_2 0.567 s, Skill_3_Loop 0.7 s
 * (data/assets.json spine hits) — the alchemy unit flew and landed (0.27 s) before her arm came round, hidden by the
 * cast. The zone's landed effects wait for it (zoneLanded: the lob's flight includes this).
 */
export const LOB_AT = Object.freeze({
  projectile_chr_thorn2_s1: 0.6, projectile_chr_thorn2_s2: 0.567, projectile_chr_thorn2_s3: 0.7,
});

/**
 * [CUSTOM] (owner's report 2026-11-13: "Thorns the lodestar s2 … the projectile changes to like a spinning thing and also
 * has a large circle for range, this thing moves forward slowly … and its range slowly expands") the area effect of a
 * thrown skill projectile that stays where it lands: battle/prefabs/[uc]projectiles.ab projectile_chr_thorn2_s2's aura
 * hit behaviour `_effectKey` thorn2_skill_02_range (its `_effectsWhenReached` — thorn2_token_start, thorn2_skill_02_token —
 * are in _proj.json; `_setReachEffectOnProjectile`: they ride the projectile as it drifts). Played with them (zoneLanded),
 * it moves with the zone and grows with its radius: scaled by radius / the radius it landed with. [ASSUMED] that scale —
 * the client's aura behaviour has `_scalePerSecond` 0 and its own range object; the prefab's ring (4.0 × 0.5268 across:
 * 1.05 tiles' radius) matches the landing radius projectile_range 1.1.
 */
export const ZONE_AURA = Object.freeze({ projectile_chr_thorn2_s2: 'thorn2_skill_02_range' });
/** [CUSTOM] the sim re-sends a drifting keyed zone once a second (引星棘刺 S2): the client glides no further ahead. */
const ZONE_SEND_IV = 1;

/**
 * [CUSTOM] (owner's report 2026-11-07) Skills during which the base mode's look stays on (_updateLooks): 魔王 (cetsyr) S3
 * 编织重构现世 — 「微尘不再消失」: her orbs (cetsyr_common_effect → cetsyr_buff_01) keep circling while it runs. Her S3 mode
 * lists only cetsyr_heal, so by the mode rule they went off for the skill. Effect key → skill numbers (1-based).
 */
export const LOOKS_THROUGH_SKILL = Object.freeze({ cetsyr: Object.freeze([3]) });

/**
 * [CUSTOM] (owner's report 2026-11-06: "all invisible effects are a generic transparent effect") The effect each unit's
 * 隐匿 / 迷彩 wears while it holds (stealthFx, driven by the snapshot's UF.STEALTH), from the game's own buffs:
 * enemies — the 隐匿 buff in its battle prefab (battle/enm_pfb_*.ab, the buff's overrideEffectKey): the grey fog
 * common_invisible for most, their own for 灭迹人 / 山海众 / 骨刺, and the act38side pair's enemy_cnvsld_buff_01
 * (业余竞演者 and 节日爵士乐手: enemy_act38side_invisible).
 * Operators — 忍冬 (vulpis)'s 迷彩: vulpis_s_3[cam] → overrideEffectKey vulpis_buff_02 (buff_template_holder.ab).
 * [CUSTOM 2026-11-26] no fade with it any more (units.js STEALTH_ALPHA 1: the official recording shows them solid); a unit not
 * listed shows nothing, as in the game (the audit below).
 */
/** [CUSTOM] (owner's report 2026-11-25) the 排气格栅 (tile_smog) buff's effect on the ally it hides (stealthFx). */
export const SMOG_FX = 'common_invisible_02';
/**
 * [CUSTOM 2026-11-27] (owner: "Check if the newly implemented stealth effects from earlier are drawn correctly") the colour a
 * stealth effect gives its owner's model while it plays: the prefab's ColorModifier (Torappu.Battle.Effects.ColorModifier
 * `_color`, held in the owner Entity's m_colorModifiers — il2cpp dump), read from the bundles: common_invisible,
 * common_invisible_03, common_stealth_03 (effects/common.ab) and mantic_buff_01 (mantic.ab) are all [0.502, 0.502, 0.502,
 * 0.894] (alpha 228 / 255) — the model at half brightness and 89 % opacity under the grey fog, the "dark" Siracusa operators
 * of the official clip. units.js applies both (owner 2026-11-27: "if the game does 89% then do it"). common_buff_micai_01,
 * common_invisible_02 and zebra_buff_01 carry none (no ColorModifier in their prefabs).
 */
const CM_STEALTH = Object.freeze({ tint: 0x808080, alpha: 0.894 });   // (_color 0.502, 0.502, 0.502, 0.894 — read from each prefab)
export const STEALTH_TINT = Object.freeze({ common_invisible: CM_STEALTH, common_invisible_03: CM_STEALTH, common_stealth_03: CM_STEALTH, mantic_buff_01: CM_STEALTH });
const EMPTY_SET = new Set();

export const STEALTH_FX = Object.freeze({
  enemy_1009_lurker: 'common_invisible',
  enemy_1019_jshoot: 'common_invisible',
  enemy_1019_jshoot_2: 'common_invisible',
  enemy_1023_jmage: 'common_invisible',
  // [CUSTOM] (owner's report 2026-11-25: no invisible effect in the water) 潜水员's Swim mode talent Invisible:
  // common_t_invisible, overrideEffectKey common_invisible (battle/enm_pfb_7.ab enemy_1158_divman Modes/Swim/Talents)
  enemy_1158_divman: 'common_invisible',
  enemy_1283_sgkill: 'enemy_sgkill_buff',
  enemy_1283_sgkill_2: 'enemy_sgkill_buff',
  enemy_1299_ymkilr: 'enemy_ymkilr_buff_01',
  enemy_1299_ymkilr_2: 'enemy_ymkilr_buff_01',
  enemy_1389_winbab_2: 'common_invisible',
  enemy_1404_msnip: 'common_invisible',
  enemy_10031_cnvsld: 'enemy_cnvsld_buff_01',
  enemy_10034_cnvsax: 'enemy_cnvsld_buff_01',
  enemy_10042_prtrop: 'common_invisible',
  enemy_10042_prtrop_2: 'common_invisible',
  enemy_9008_acbunn: 'enemy_acbunn_buff',
  enemy_1175_dushdo_2: 'common_invisible',
  enemy_2034_sythef: 'common_invisible',
  enemy_2034_sythef_2: 'common_invisible',
  vulpis: 'vulpis_buff_02',
  // [CUSTOM 2026-11-26] (owner: "Check those stealth units for official effects") the audit of every other stealth source,
  // read from the game's bundles (EN client):
  //   Dublinn Flamechaser Soldier / Elite Soldier / Guard as embers — their Prop mode's common_t_invisible buff wears
  //     common_invisible (_bindings.json enemies, battle/enm_pfb_*.ab)
  enemy_1288_duskls: 'common_invisible',
  enemy_1288_duskls_2: 'common_invisible',
  enemy_1292_duskld: 'common_invisible',
  //   enemy_1525_blkswb's second form — its common_t_invisible buff's overrideEffectKey enemy_blkswb_buff_03
  //     (battle/enm_pfb_18.ab; the effect from pkgrps/btl_pfb_fx_enemy_0.ab, added to its document)
  enemy_1525_blkswb: 'enemy_blkswb_buff_03',
  //   Manticore's talent stealth — mantic_t_1[meld] wears mantic_buff_01 (charpack/char_215_mantic.ab; the effect from
  //     battle/prefabs/effects/mantic.ab, exported as the document 'mantic')
  mantic: 'mantic_buff_01',
  // Shown by an effect of their own already: Ines S2 (ines_s_2 → ines_skill_02_buff_01), Crownslayer S3 (crosly_s_3[mode] →
  // crosly_skill_03_buff), Kroos the Keen Glint S2 (kroos2_s_2[warming] → kroos2_skill_02_buff_01) — their skill buffs' own
  // effects (_bindings.json skills / modes), nothing more.
  // [CUSTOM 2026-11-26] (owner: "the clip I sent shows a dark fog over siracusa operators") corrected: the hiding buff is
  // often a derived buff INSIDE the source's template, and that one names the effect — the sim tags those buffs and the
  // snapshot carries the name (b.snap `sfx`, sim snapshot.js stealthFxView), which stealthFx plays before this table:
  //   the Siracusa bond (act2autochess_bond_eff_siracusa[invisible]) and the Disguise Outfit
  //   (act2autochess_equip_acarm055_global_buff[invisible]) — common_invisible; its older version (acarm055[invisible]) —
  //   common_buff_micai_01; Clarity / Magnificence's veil (enemy_sfden_invisible[real]) — common_invisible; Heavyrain's
  //   camouflage (zebra_s_1 / zebra_s_2[camouflage]) — zebra_buff_01; Saileach's module (sleach_e_003[tr][cam]) —
  //   common_buff_micai_01; Magallan's module — none found, [ASSUMED] common_invisible.
  // Played by the sim itself: Wiš'adel's host (wisdel_camouflage_buff_01), Magallan's drones (token_mgllan_skill_03_buff_02).
  // Tragodia's cage holds the sim's camou flag only to keep enemies off it — no stealth in the game, nothing shown.
});

/** Whether a view is an enemy's. */
/** [CUSTOM 2026-12-21] Whether the sim reports the unit silenced now (b.snap statuses 'silence'). */
function silencedView(view) { return !!view?.statuses?.has?.('silence'); }
function isEnemyView(view) { return !!view && (view.isEnemy === true || view.info?.side === 'enemy'); }
/**
 * [CUSTOM] (owner's report 2026-10-31) A view drawn as an enemy model: an enemy, or an ally summon built from an enemy
 * prefab (炎佑, enemy_9012_acloon) — its effects are its enemy prefab's bindings and document.
 */
function enemyModelView(view) { return isEnemyView(view) || (typeof view?.info?.spine === 'string' && view.info.spine.startsWith('enemy_')); }
/** A unit's stored charges as the game's CompareCharSkillAvailableCnt counts them: a charge skill's stored count (b.snap
 *  `charges`), else 1 while its skill is ready (SP full), 0 otherwise. */
export function stockCount(view) {
  if (Array.isArray(view?.charges)) return view.charges[0] | 0;
  return view?.spMax > 0 && view.sp >= view.spMax - 1e-6 && !view.statuses?.has?.('skill') ? 1 : 0;
}
const STOCK_CMP = { EQUALS: (n, k) => n === k, NE: (n, k) => n !== k, GE: (n, k) => n >= k, GT: (n, k) => n > k, LE: (n, k) => n <= k, LT: (n, k) => n < k };
/** Every [cmp, k] of a bindings `stock` entry holds for `n` stored charges. */
export function stockHolds(conds, n) { return (conds || []).every(([c, k]) => (STOCK_CMP[c] || STOCK_CMP.EQUALS)(n, k)); }

/**
 * [CUSTOM] (user request 2026-10-23) An enemy's bindings (_bindings.json `enemies`, from its battle prefab): by its id,
 * else its base enemy's (a variant without a prefab of its own: enemy_2001_duckmi_2 → enemy_2001_duckmi).
 */
export function enemyRec(bind, info) {
  const E = bind?.enemies;
  if (!E || !info) return null;
  for (const id of [info.defId, info.spine]) {
    if (typeof id !== 'string' || !id.startsWith('enemy_')) continue;
    if (E[id]) return E[id];
    const base = id.split('_').slice(0, 3).join('_');
    if (E[base]) return E[base];
  }
  return null;
}

/** char_446_aroma → aroma */
export function ofxKey(spine) {
  if (typeof spine !== 'string' || !spine.startsWith('char_')) return null;
  const k = spine.split('_').slice(2).join('_');
  return KEY_ALIAS[k] || k || null;
}

/** Parse an official prefab name into { grp: 'atk'|'sk', num, role, dirs, n } (null when not an attack / skill piece). */
export function parsePrefab(name, key) {
  let rest = name.startsWith(key + '_') ? name.slice(key.length + 1) : name;
  const t = rest.toLowerCase().split(/[_\s]+/).filter(Boolean);
  let grp = null, num = 0, role = null, n = 0;
  const dirs = new Set();
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    let m;
    if (w === 'attack' || w === 'atk') { grp = grp || 'atk'; const nx = t[i + 1]; if (nx && /^\d+$/.test(nx)) { num = +nx; i++; } continue; }
    if (w === 'skill') { grp = 'sk'; const nx = t[i + 1]; if (nx && /^\d+$/.test(nx)) { num = +nx; i++; } continue; }
    if ((m = /^skill(\d)$/.exec(w)) || (m = /^s(\d)$/.exec(w))) { grp = 'sk'; num = +m[1]; continue; }
    if (!role && ROLES.includes(w)) { role = w === 'bullet' ? 'trail' : w; continue; }
    if (DIRS.has(w)) { dirs.add(w.length === 1 ? { f: 'front', b: 'back', l: 'left', r: 'right' }[w] : w); continue; }
    if (/^\d+$/.test(w)) { n = +w; continue; }
  }
  if (!role) return null;
  if (!grp) grp = role === 'buff' || role === 'birth' ? 'any' : null;
  if (!grp) return null;
  return { name, grp, num, role, dirs, n };
}

function index(doc) {
  if (doc._idx) return doc._idx;
  const out = [];
  for (const [name, pf] of Object.entries(doc.prefabs || {})) {
    const p = parsePrefab(name, doc.key);
    if (!p) continue;
    p.loopy = pf.nodes.some((n) => n.ps && n.ps.looping) || pf.nodes.some((n) => n.an && n.an.length && doc.clips[n.an[0]]?.loop);
    out.push(p);
  }
  doc._idx = out;
  return out;
}

/**
 * Pick a prefab: the skill `skill`'s (1-based official number) piece of `role` when it has one, else the attack's.
 * `dir`: 'up' | 'down' | null (the target's side), `back`: the operator faces away (its Back model).
 */
export function pickPrefab(doc, role, { skill = 0, dir = null, back = false, rnd = Math.random } = {}) {
  const idx = index(doc);
  const ofRole = idx.filter((p) => p.role === role);
  if (!ofRole.length) return null;
  let set = skill ? ofRole.filter((p) => p.grp === 'sk' && p.num === skill) : [];
  if (!set.length) set = ofRole.filter((p) => p.grp === 'atk');
  if (!set.length && role === 'buff' && skill) set = ofRole.filter((p) => p.grp === 'any');
  if (!set.length) return null;
  // direction variants
  const wantDir = dir === 'up' || dir === 'down' ? dir : null;
  let d = wantDir ? set.filter((p) => p.dirs.has(wantDir)) : [];
  if (!d.length) d = set.filter((p) => !p.dirs.has('up') && !p.dirs.has('down'));
  if (!d.length) d = set;
  const fb = d.filter((p) => p.dirs.has(back ? 'back' : 'front'));
  if (fb.length) d = fb;
  else { const plain = d.filter((p) => !p.dirs.has('front') && !p.dirs.has('back')); if (plain.length) d = plain; }
  // left / right variants: keep the plain ones (the effect is mirrored instead)
  const lr = d.filter((p) => !p.dirs.has('left') && !p.dirs.has('right'));
  if (lr.length) d = lr;
  // the attack's own number (attack_01 over attack_02) for starts / trails; hits vary at random
  if (role !== 'hit' && d.length > 1) {
    const minNum = Math.min(...d.map((p) => p.num || 0));
    const first = d.filter((p) => (p.num || 0) === minNum);
    if (first.length) d = first;
    const minN = Math.min(...d.map((p) => p.n || 0));
    const firstN = d.filter((p) => (p.n || 0) === minN);
    if (firstN.length && role !== 'buff' && role !== 'range') d = firstN;
  }
  return d[Math.floor(rnd() * d.length) % d.length];
}

/** All buff (or range) pieces of a skill (several layers, e.g. Ch'en's left + right halves; every numbered buff layer). */
function pickAll(doc, role, skill, back = false) {
  const idx = index(doc);
  let set = idx.filter((p) => p.role === role && p.grp === 'sk' && p.num === skill);
  if (!set.length && role === 'buff') set = idx.filter((p) => p.role === role && p.grp === 'any' && /skill/.test(p.name));
  // one per base name (drop numbered alternates of the same piece and direction variants)
  const seen = new Map();
  for (const p of set) {
    if (p.dirs.has('up') || p.dirs.has('down')) continue;
    if (/equipment/.test(p.name)) continue;
    // [CUSTOM] (user report 2026-10-15) `<name>_b` is the Back model's version of `<name>` (空弦's S3 bow aura): one or
    // the other by the facing, never both
    const isB = /_b$/i.test(p.name);
    if (isB !== back && (isB || set.some((q) => q.name.toLowerCase() === p.name.toLowerCase() + '_b'))) continue;
    // [CUSTOM] (user report 2026-10-15) a skill's numbered buffs are layers that all run (空弦 S3: the bow aura
    // `_buff` and the golden streaks across her `_buff_02`); numbered range pieces are still alternates
    const base = role === 'buff' ? p.name.replace(/_b$/i, '') : p.name.replace(/_b$/i, '').replace(/_\d+$/, '');
    if (!seen.has(base)) seen.set(base, p);
  }
  return [...seen.values()];
}

/**
 * [CUSTOM] (owner's report 2026-11-17: 流星's arrows were white stand-in bolts) the projectiles the game draws as a plain
 * sprite (their prefab's Body / Sprite SpriteRenderer; _proj.json `sprite`, nothing in `main`): projectile name →
 * [its sprite (PROJ_SPRITE_ART), the Body's local scale, its local z rotation in degrees] — battle/prefabs/[uc]projectiles.ab.
 * The projectile's root faces its flight with its up axis (an arrow's sprite, its head at +x, turned 90°, flies head first).
 */
/**
 * [CUSTOM 2026-11-27] (owner: "When Hoshiguma gets stunned during s3, make sure her effect stops glowing") skills whose
 * running effects pause while their unit is stunned (OfxBattle._updateStunnedSkills): model id → skill slots (0-based) —
 * 星熊 S3 力之锯, whose shield glow (hsguma_skill_03_buff) spins with her Skill_Loop (render/spine.js CONTINUOUS_SKILL_LOOP).
 */
export const STUN_HIDES_SKILL_FX = Object.freeze({ char_136_hsguma: Object.freeze([2]) });

const PROJ_SPRITE = Object.freeze({"projectile_arrow":["projectile_arrow_new",0.4,90],"projectile_arrow_graphic":["projectile_arrow_new",0.4,90],"projectile_bluep":["projectile_crossbow_new",0.4,90],"projectile_bluep_graphic":["projectile_crossbow_new",0.4,90],"projectile_chr_jnight":["projectile_crossbow_new",0.4,90],"projectile_chr_jnight_graphic":["projectile_crossbow_new",0.4,90],"projectile_chr_jnight_logic":["projectile_crossbow_new",0.4,90],"projectile_crossbow":["projectile_crossbow_new",0.4,90],"projectile_crossbow_big":["projectile_crossbow_new",0.8,90],"projectile_crossbow_big_graphic":["projectile_crossbow_new",0.8,90],"projectile_crossbow_graphic":["projectile_crossbow_new",0.4,90],"projectile_enemy_dubow":["projectile_crossbow_new",0.4,90],"projectile_enemy_duflm":["projectile_crossbow_new",0.4,90],"projectile_enemy_durokt":["projectile_crossbow_new",0.4,90],"projectile_enemy_ltbow":["projectile_crossbow_new",0.4,90],"projectile_lslime":["projectile_crossbow_new",0.4,90],"projectile_milu":["projectile_crossbow_new",0.4,90],"projectile_milu_graphic":["projectile_crossbow_new",0.4,90],"projectile_milu_logic":["projectile_crossbow_new",0.4,90],"projectile_prove":["projectile_crossbow_new",0.4,90],"projectile_shotst_s2":["projectile_arrow_new",0.4,90],"projectile_shotst_s2_graphic":["projectile_arrow_new",0.4,90],"projectile_shotst_s2_logic":["projectile_arrow_new",0.4,90],"projectile_sotisp":["projectile_crossbow_new",0.4,90],"projectile_spear":["projectile_crossbow_new",0.8,90],"projectile_stun_rope":["projectile_arrow_new",0.4,90],"projectile_yuki_dart":["projectile_yuki",0.65,0],"projectile_yuki_dart_graphic":["projectile_yuki_boc#2",0.65,0]});

/** The sprites (battle/[pack]common.ab, 100 px a unit, pivot at the centre; tools/local-extract JOBS): file, size in tiles. */
const PROJ_SPRITE_ART = Object.freeze({
  projectile_arrow_new: ['/assets/local/projsprite/projectile_arrow_new.png', 1.28, 0.18],
  projectile_crossbow_new: ['/assets/local/projsprite/projectile_crossbow_new.png', 0.57, 0.2],
  projectile_yuki: ['/assets/local/projsprite/projectile_yuki.png', 1.08, 1.2],
  'projectile_yuki_boc#2': ['/assets/local/projsprite/projectile_yuki_boc_2.png', 1.12, 1.08],
});

/**
 * [CUSTOM 2026-11-28] (owner: "her s3 effect isn't correctly placed") an outfit's effect in place of the operator's: where
 * the operator's prefab root sits at its origin and the outfit's was saved off it (32 of the install's outfit effects —
 * 余 春日's S3 pieces 2–6 tiles along x and her S3 buff 2, 书 's teleport hit 4, 琴柳's flag 1), the outfit's root is put
 * at the operator's: the game sets the root's position as it places an effect, so the saved one never shows there, while
 * our player keeps a root's position (some base effects are built on it). A copy; the document's prefab is untouched.
 */
// ([CUSTOM 2026-12-02] the function itself: player.js — the effects' worker builds an outfit's document too)
export { placedLike };

export class OfxBattle {
  /**
   * @param P PIXI
   * @param renderer Pixi renderer
   * @param layers { char: Container above the units, ground: Container on the ground }
   * @param ctx { cam(): Camera, timeScale(): number, projSpeed(kind): tiles/s, subProf(view): string|null }
   */
  constructor(P, renderer, layers, ctx) {
    this.lib = new OfxLibrary(P, renderer);
    // ([CUSTOM 2026-12-01] `stream`: the effects' own renderer where WebGL 2 allows — render/ofx/stream.js)
    // ([CUSTOM 2026-12-02] simulated in a worker where the browser and 设置 特效后台模拟 allow — remote.js: a
    // RemotePlayer, used here exactly as the plain one)
    this.player = makeOfxPlayer(P, this.lib, layers);
    // (the board's height under a map point: a ground mesh's part under it is not drawn — player.js _drawMesh)
    if (typeof ctx?.heightAt === 'function') this.player.groundAt = (x, y) => ctx.heightAt(Math.round(y), Math.round(x));
    this.ctx = ctx;
    this.skills = new Map();     // unit id → { num, loops: [inst] }
    this.trails = [];            // { inst, src, tgt, t, dur, from, to }
    this.snow = new Map();       // 圣聆初雪's snow: unit id → tile → { name, inst } (snowTiles)
    this.mire = null;            // the 沼泽 tiles' own effect: { key, gen, insts } (mireTiles)
    this.lastHit = new Map();    // `${src}:${tgt}` → time
    // [CUSTOM] (user request 2026-10-14) weapon charge effects (<key>_*_gather) while the model rests on its charge
    // pose (spine.js IDLE_BY_SKILL: 安洁莉娜's Idle_Charge between her S2 / S3): unit id → { view, key, name, inst }
    this.charges = new Map();
    // [CUSTOM] (owner's report 2026-10-31: 灵知 S2 showed nothing) a skill's effects by its stored charges (bindings
    // `stock`): unit id → { view, key, held: [[conds, effect]], on: effect → inst } (_updateStock), and the kit's word on
    // whether a cast spent every charge (sim fx `charged`: stockCharged) → unit id → bool
    this.stock = new Map();
    this.stockFlag = new Map();
    this.startAt = new Map();    // unit id → this.time of its last attack start effects (one per volley)
    this.swung = new Map();      // unit id → its start effect already played at the 'swing' of the coming attack
    this.kinds = new Map();      // unit id → its last attack's projectile kind
    this.time = 0;
    this.enabled = true;
    this._mz = { x: 0, y: 0, z: 0 };
    // projectile table (battle/prefabs/[uc]projectiles: the effects each operator's projectile scripts name)
    this.proj = null;
    // ([CUSTOM 2026-11-26] content-hashed when the server knows the hash: kept as it is; else revalidated — ofx/player.js ofxUrl)
    // ([CUSTOM 2026-11-30] (owner: "Do 1" — files the phone has are used without waiting on the server) the server's cache policy decides (server/http/files.js SWR_ASSET_CACHE / SWR_LIST_CACHE) — was `cache: 'no-cache'` for a plain URL)
    const shared = (name) => loadOfxHashes().then(() => fetch(ofxUrl(this.lib.base, 'docs', name, '.json')));
    this.projReady = shared('_proj').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => { this.proj = j || {}; });
    // the game's effect bindings per operator / skill (tools/ofx/bindings.py); operators without one keep the name rules
    this.bind = null;
    this.bindReady = shared('_bindings').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => { this.bind = j || { chars: {}, skills: {} }; });
    this.pending = [];           // delayed plays: { t: game s left, fn }
    this.hitFx = new Map();      // unit id → its current ability's hit effect entries (bindings)
    this.turns = new Map();      // unit id → attacks made (alternating cast / hit groups)
    this.flyers = new Map();     // drone key → { inst } (sim-driven skill projectiles: drones())
    this.turned = new Map();     // unit id → its turn already advanced at the 'swing' of the coming attack
    this.lastBy = new Map();     // target id → { src, ab, t } its last attacker with bindings (on-hit target buffs)
    this._statusWait = new Set();   // `${unit}:${status}` waiting for the buff effects to load
    this.orbs = new Map();       // [CUSTOM] 秘术师 stored energies shown: view id → { view, list: [effect group | null per energy], gen }
    this.statusFx = new Map();   // `${target}:${status}` → the target buff's effect shown while the status lasts
    this.inputLive = new Map();  // unit id → its input-target effects that run until the strike
    this.marks = new Map();      // [CUSTOM] unit id → its lock marks' effects, kept while its skill runs (sim fx 'lock' + proj)
    this.bondFlies = [];         // [CUSTOM 2026-11-22] bond-stack balls (bondFly): { inst, from, to, t, dur }
    this.lobs = [];              // [CUSTOM] thrown projectiles (sim fx 'lob'): { src, x, y, reached, doc } until their zone
    this.shells = [];            // [CUSTOM] shells in the air (sim fx 'bombardShell' + proj): { src, x, y, reached, doc, t }
    this.held = new Map();       // unit id → { view, names, out, on } a 回环射手's weapon in hand (bindings heldSkin)
    this.funnels = new Map();    // [CUSTOM] unit id → { view, mode, slots: [{ ab, inst, away, back, hits }] } its drones at home
    this.looks = new Map();      // [CUSTOM] unit id → { view, mode, on: Map name → inst } its mode's effect-only buffs (modeLooks)
    this.funnelN = null;         // [CUSTOM] unit id → its drone count now (b.snap `funnels`; null: every drone)
    this.droneSeq = new Map();   // [CUSTOM] unit id → { t, n } drone hits of its current attack (b.ev 'dmg' 7th 'd')
    this.wolves = new Map();     // [CUSTOM] sim drone key → { phase, target, mark, ring } (drones(): a drone's buffs' effects)
    this.traced = new Map();     // [CUSTOM] target id → { n, inst } the trace mark over an enemy a drone chases
    this.ringed = new Map();     // [CUSTOM 2026-12-08] target id → { n, inst } the ring under an enemy drones sit on (_ring)
  }

  /** The bindings of an operator view — or an enemy's (tools/ofx/enemies.py) — (null: none exported). */
  _rec(view) {
    // [CUSTOM] (owner's report 2026-10-31) an ally drawn as an enemy model (炎佑, enemy_9012_acloon) has its enemy
    // prefab's bindings: its own projectile (projectile_enemy_acloon) and start effects, not the fallback bolt
    if (enemyModelView(view)) return enemyRec(this.bind, view.info);
    const id = view?.info?.spine;
    return (this.bind && typeof id === 'string' && this.bind.chars?.[id]) || null;
  }

  _skillRec(view, num) {
    const k = this._skillKey(view, num);
    return k ? this.bind.skills[k] : null;
  }

  /** The bindings key of the operator's skill `num` (_skillRec's record), or null. */
  _skillKey(view, num) {
    const id = view?.info?.spine;
    if (!this.bind || !num || typeof id !== 'string' || isEnemyView(view)) return null;
    // the equipped skill's own prefab (sim unitInfo skillPrefab: a common skill — 德克萨斯's 冲锋号令 skcom_charge_cost,
    // 赫默's skcom_heal_up — is no skchr_<operator>_<n>)
    const pf = view.info.skillPrefab;
    if (typeof pf === 'string' && this.bind.skills?.[pf] && this._skillNum(view) === num) return pf;
    const k = 'skchr_' + id.split('_').slice(2).join('_') + '_' + num;
    return this.bind.skills?.[k] ? k : null;
  }

  /**
   * The name of the mode skill `num` switches the operator to (null: none — it keeps its base mode): the one the skill
   * prefab names (its switch-mode buff / _modeIndex, counted in the operator's _modes: 水月's 2nd skill switches to
   * "S1"), its S<num> among several; with nothing named, S<num> by name when the prefab has one.
   */
  /**
   * [CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") The running skill of `view` reaches its 过载 (sim
   * fx 'overload'): its effects the game's buff holder starts at ON_OVERLOAD (bindings skills[…].over) loop on it from
   * now until the skill ends, with its other loops. → true when one plays.
   */
  overload(view) {
    if (!this.enabled || !view || view.destroyed) return false;
    const st = this.skills.get(view.id);
    if (!st || st.overOn || !st.over?.length) return false;
    st.overOn = true;
    const doc = this._doc(view);
    if (!doc) return false;
    let any = false;
    for (const n of st.over) {
      const play = (tries) => {
        if (this.skills.get(view.id) !== st || view.destroyed || view.alive === false) return;
        const g = this.playFx(view, doc, n, { def: 'foot', loop: true, track: true });
        if (g) { g._fxName = n; st.loops.push(g); any = true; } else if (tries < 40) this.pending.push({ t: 0.25, fn: () => play(tries + 1) });
      };
      play(0);
    }
    return any;
  }

  _modeKey(view, rec, num) {
    const fm = this._formMode(view, rec);
    if (fm) return fm;
    // [CUSTOM 2026-11-22] an enemy switched to another of its modes by a sim form (enemyForm: 咸鳞汁推荐者's M2)
    const em = isEnemyView(view) ? this.modeFx?.get(view.id)?.form : null;
    if (em && rec.modes?.[em]) return em;
    if (!num || !rec.modes) return null;
    const sn = 'S' + num;
    const sr = this._skillRec(view, num);
    const order = rec.modeOrder || [];
    const names = (sr?.modes || []).map((i) => order[i]).filter((n) => n && rec.modes[n]);
    // ([CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") a skill whose own template picks the mode by the
    // operator's default facing — 号角 S3's horn_s_3[switch_mode]: CheckCharacterDefaultDirection DOWN → S3(D), else S3 —
    // names none in the bindings: its `(D)` copy when she faces DOWN)
    if (!sr?.modes?.length) return view?.dir === 'DOWN' && rec.modes[sn + '(D)'] ? sn + '(D)' : rec.modes[sn] ? sn : null;
    return names.includes(sn) ? sn : names.find((n) => n !== 'Default' && n !== rec.baseMode) || null;
  }

  /**
   * [CUSTOM 2026-11-22] The mode a sim form puts the operator in (view.form: the sim fx `form`, units.js FORMS), or null:
   * a form named as one of its modes is that mode (乌尔比安's S3_Respawn_A — skchr_ulpia_3's RespawnEnd redeploys him in
   * it: its own attacks ulpia_skill_03_start_01 / _hit_01 and ulpia_s3_respawn_buff's ulpia_skill_03_buff_01); a 傀儡师's
   * 替身 ('doll') is its prefab's Stand mode (归溟幽灵鲨: ghost2_standin[switch] → ghost2_beidong_buff_01, ghost2_t_1[stand]
   * → ghost2_beidong_buff_02 — owner's report 2026-11-20: her 替身 had none of its effects; the r363 mapping went to the
   * render/vfx system, which this renderer does not run).
   */
  _formMode(view, rec) {
    const f = view?.form;
    if (typeof f !== 'string' || !f || !rec?.modes || isEnemyView(view)) return null;
    if (rec.modes[f]) return f;
    if (f === 'doll' && rec.modes.Stand) return 'Stand';
    return null;
  }

  /** The operator's mode while no skill switches it: a talent's (水月's T1) else Default. */
  _base(rec) { return (rec.baseMode && rec.modes?.[rec.baseMode]) || rec.modes?.Default || null; }

  /** The battle mode the operator is in: its skill's (_modeKey) while one runs, else its base mode. */
  _mode(rec, num, view) { const k = this._modeKey(view, rec, num); return (k && rec.modes[k]) || this._base(rec); }

  _ability(mode) {
    const ab = mode?.abilities || [];
    return ab.find((a) => a.cast || a.hit || a.proj) || ab[0] || null;
  }

  /** The owner's facing as a Direction (0 UP, 1 RIGHT, 2 DOWN, 3 LEFT). */
  _face(v) {
    const d = v?.dir || v?.info?.dir;
    if (d === 'UP') return 0;
    if (d === 'DOWN') return 2;
    return this._flip(v) ? 3 : 1;
  }

  /**
   * [CUSTOM 2026-11-28] (owner: "update all reference points to that skins") the battle record of the outfit a view's
   * model wears (data/local-assets.json chars[<charId>].skins[<skinId>] — tools/local-extract/skins.py: `mounts` the
   * outfit prefab's own mount bones and points, `fx` its effect swaps and shot mounts; a summon's is its record under the
   * summoner's outfit, `tokens[<tokenId>]`), or null. Read once per view and outfit.
   */
  _skin(view) {
    const info = view?.info;
    if (!info || typeof info.skin !== 'string' || !info.skin || isEnemyView(view)) return null;
    const c = view._ofxSkin;
    if (c && c.id === info.skin) return c.rec;
    const a = view.ctx?.assets;
    let rec = null;
    if (a && typeof a.skinRecord === 'function') {
      rec = info.skinOf ? a.tokenSkin?.(info.spine, info.skin, info.skinOf) : a.skinRecord(info.diy?.charId || info.spine, info.skin);
    }
    // [CUSTOM 2026-12-20] (owner: "vigil's s3 effects sometimes defaults back to default outfit with outfit equipped" —
    // "maybe it's first time the page is loaded") no record is kept as "none" only once the manifest is in: a view asked
    // before it arrived (a page just loaded) kept null for its whole life, and drew the default effects in its outfit
    if (rec || !a || a.loaded !== false) view._ofxSkin = { id: info.skin, rec: rec || null };
    return rec || null;
  }

  /** The mount bones and points of a view's model: its outfit's own over the operator's (bindings `mounts`). */
  _mounts(view) {
    const base = this._rec(view)?.mounts || null;
    const own = this._skin(view)?.mounts;
    if (!own) return base;
    const c = view._ofxMounts;
    if (c && c.own === own && c.base === base) return c.out;
    const out = { ...(base || {}) };
    for (const f of ['front', 'back']) if (own[f]) out[f] = { ...(base?.[f] || {}), ...own[f] };
    view._ofxMounts = { own, base, out };
    return out;
  }

  /**
   * [CUSTOM 2026-11-28] The mount an outfit's shots leave from: CharacterSkinHooker._fakeProjectileConfigs — the outfit
   * flies the shot's picture (graphicProjectileKey, the same effects) from _fakeMuzzlePoint, e.g. SPECIAL_0 where the
   * operator's own model shoots from MUZZLE. [ASSUMED] the first config's mount for every shot of the outfit (an outfit's
   * configs name one mount).
   */
  _shotMount(view, mount = null) {
    if (mount) return mount;
    const list = this._skin(view)?.fx?.projectiles;
    const c = Array.isArray(list) ? list.find((x) => x && x.on !== false && Number.isInteger(x.muzzle)) : null;
    return (c && followMount(c.muzzle)) || 'muzzle';
  }

  /** A function (out) → {x, y, z, rot} | null giving the world point of a mount ('muzzle' | 'spN') of `view`: the bone
   *  the game's mount point follows (bindings `mounts`), else the model's muzzle / weapon bone. */
  _boneFn(view, mount) {
    const m = this._mounts(view);
    return (out) => {
      const side = m && (view.isBackModel?.() ? m.back || m.front : m.front || m.back);
      const name = mount === 'muzzle' ? side?.muzzle : side?.sp?.[+mount.slice(2)];
      // rot: the bone's screen angle — the effect's +x lies along the bone (Unity BoneFollower followBoneRotation;
      // checked: 安洁莉娜's upright S2 staff, bone at −89° skeleton = +90° on screen, glow runs up the staff)
      return (name && view.bonePoint ? view.bonePoint(name, out) : null) || (view.muzzlePoint ? view.muzzlePoint(out, mount !== 'muzzle') : null);
    };
  }

  /** The prefab document holding `name`: the operator's own, else the one its name prefix files it under. */
  _docFor(name, own) {
    if (own?.prefabs?.[name]) return own;
    const k = this._docKey(name);
    const d = k && k !== own?.key ? this.lib.doc(k) : null;
    if (!d && k) this.lib.load(k);
    return d?.prefabs?.[name] ? d : null;
  }

  /** The effect document an effect's name points to: its first word — [CUSTOM] (2026-11-03) a summon's effect
   *  (token_<owner>_…) lives in that owner's token document (token_<owner>.json: tools/ofx/export.py token packs). */
  _docKey(name) {
    const parts = String(name).split('_');
    return parts[0] === 'token' && parts[1] ? 'token_' + parts[1] : parts[0];
  }

  /**
   * Play-options placing `name` on `view` from the prefab's official settings (fx): its spawn point, the mount point it
   * follows (turning with that bone unless it keeps its own rotation), mirrored / turned with the owner, aimed at `c.tgt`
   * when it points any way. `c.def`: the mount of a NONE spawn ('muzzle' for a ranged ability's cast, else 'foot').
   */
  _placeFx(view, doc, name, c = {}) {
    const fx = doc.prefabs[name]?.fx || {};
    // ([CUSTOM 2026-11-28] c.noFlip: never mirrored with the model — airflowFx's marks)
    const o = { frame: 'char', flip: c.noFlip ? false : this._flip(view), depth: this._before(view), loop: c.loop ?? !!fx.loop };
    // [CUSTOM] (owner's report 2026-11-07: "effects like pepe's s3 are rotated 90 degrees when she is placed facing down …
    // a thin strip") rotate type 1 is FLIP_TWO_SIDE (ParticleEffect.RotateType, il2cpp dump: 0 NONE, 1 FLIP_TWO_SIDE,
    // 2 FOUR_DIRECTION, 3 FIXED_DIRECTION, 4 ANY_DIR): only mirrored left / right with the model (`flip`), never turned
    // for up / down — turning its rotation_y child a quarter for those showed pepe_skill_03_buff_01's planes edge-on
    // (an effect at the attack's input target — _inputTargetEffects — stands where the target is: its mount-point
    // follower names the caster's bones, which the target has none of)
    const follow = c.input ? null : followMount(fx.mp);
    let mount = follow || spawnMount(fx.loc) || c.def || 'foot';
    const holds = follow != null || !!fx.hold || !!c.hold;   // (c.hold: kept on the unit whatever its prefab says)
    // [CUSTOM 2026-12-02] (owner: "Her bubble and stream has height I think, so camera movement drifts it. For comparison
    // Her s2 attack streams are grounded so it never drifts") BODY_GROUND: a ground spawn the game lays out to come out of
    // the model — 阿罗玛's bubble streams start 0.55 north of her feet, which under the game's fixed camera is her hands —
    // is drawn in her own camera-facing frame at her feet instead: the offset lands on our model's hands (0.55 up the screen
    // = the game's 0.476 × our 16 % larger model) and stays there however our camera moves, where on the ground it slid
    // off her as the view turned. Mirrored facing left (FLIP_TWO_SIDE), the up / down prefabs as authored.
    if (mount === 'ground' && BODY_GROUND.has(name)) {
      o.x = view.x + (view.hoverX || 0); o.y = view.y + (view.hoverY || 0); o.z = (view.z || 0) + (view.hover || 0);
      o.flip = fx.rot === 1 && this._flip(view);
      if (holds && view.alive !== false) { o.follow = view; o.lift = 0; if (fx.rot === 1) o.faceFollow = true; }
      return o;
    }
    if (mount === 'ground') {
      // [CUSTOM 2026-12-02] (owner: "aroma … check for perspective bug then. Check offset. As well as placement direction")
      // a ground spawn takes the unit root's rotation — none (Effect._InitLocationFromEntity, docs/design/vfx-format.md
      // ParticleEffect) — and its rotate type alone turns it: FOUR_DIRECTION (2) / ANY_DIR (4) to the facing (below),
      // FLIP_TWO_SIDE (1) only mirrored for a unit facing left, NONE (0) / FIXED_DIRECTION (3) never. Every ground spawn was
      // turned to the facing: 阿罗玛's bubble stream (FLIP_TWO_SIDE, laid along +x and 0.55 north of her) turned half
      // round facing left — the stream moved 1.1 tiles to the south side — and her up / down streams, prefabs of their own
      // already laid along ±y (NONE), turned a quarter more: facing up her bubbles flew off to the left
      const turns = fx.rot === 2 || fx.rot === 4;
      const rot = turns ? ({ RIGHT: 0, UP: Math.PI / 2, LEFT: Math.PI, DOWN: -Math.PI / 2 }[view.dir || view.info?.dir || 'RIGHT'] ?? 0) : 0;
      const mirror = fx.rot === 1 && this._flip(view);
      // (a ground spawn puts it on the ground: the prefab root's own height is not kept — dropRootZ)
      // [CUSTOM] (owner's report 2026-11-15: 寒霜's ring sat on the road under the drone, off where the drone is seen) the
      // game's GROUND_CENTER (5) is the unit's ground point at its own height — a flyer's at its hover — while
      // GROUND_CENTER_WITH_ZERO_HEIGHT (7) / _WITH_TILE_HEIGHT (26) / TILE_CENTER (17) stay on the ground
      // (Effect.SpawnLocation, il2cpp dump)
      const atHeight = fx.loc === 5;
      // ([CUSTOM 2026-12-19] (owner: "never cut, stay flat. however, the effects should stay flat on ground level, never raised or lowered based on tile height. The dashed lines range tiles should operator similarly. Never raised by the tile's height, always stay flat on ground level, and always visible over the tile")
      // on the ground level, z 0 — never the unit's tile height (an operator on a raised tile, 安洁莉娜's outfit S3 andi and
      // 铃兰 S3's range were laid on the tile top and cut by the taller tiles round it); a flyer's hover is no tile height:
      // GROUND_CENTER (5) keeps it. `groundLevel`: the player keeps it there as it follows)
      const g = { x: view.x + (atHeight ? view.hoverX || 0 : 0), y: view.y + (atHeight ? view.hoverY || 0 : 0), z: atHeight ? view.hover || 0 : 0, frame: 'map', rot, flip: mirror, loop: o.loop, rotY: o.rotY, dropRootZ: true, groundLevel: true };
      // [CUSTOM] (owner's report 2026-10-31: 野鬃's S2 thrust lay 90° off her facing) one that points any way (ANY_DIR) is
      // aimed by its `rotation_z` child in the game, the child's own rest turn replaced — as an aimed 'dir' effect's (the
      // player's `aimed`); the aim here is the root's `rot`
      // (rotate type 2 is FOUR_DIRECTION: its rotation_z child turned from the prefab's main direction to the facing)
      // [CUSTOM] (owner's report 2026-11-07: 百炼嘉维尔 (Gavial the Invincible)'s S2 dust lay 90° off) the turn starts from
      // the prefab's _mainDir (MAIN_DIR; RIGHT when not listed): gvial2_skill_2_start_03 is drawn facing DOWN
      if (fx.rot === 2) { g.aimed = true; g.rot += MAIN_DIR_TURN[MAIN_DIR[name]] || 0; }
      // [CUSTOM] (user report 2026-10-24) one the unit holds goes with it, on the ground under it (寒霜's ASPD-down ring
      // under the drone stayed where it entered); not on a fallen unit (its death cloud stays where it fell)
      if (holds && view.alive !== false) { g.follow = view; g.ground = !atHeight; if (c.keepOnDeath) g.keepOnDeath = true; if (fx.rot === 1) g.faceFollow = true; }
      else if (c.track) { g.follow = view; g.ground = !atHeight; g.followDown = true; }
      // [CUSTOM 2026-12-01] (owner: "check if the operator is supposed to be drawn behind the smoke? I do remember operator
      // looking kind of different when they are on the tile") c.stand: a ground-spawned effect that stands up in front of
      // its unit rather than lying under it sorts with the units, just in front of it (the player's `stand`, units layer) —
      // the 排气格栅's common_invisible_02: a camera-facing veil 1.1 × 1.5 tiles at 0.35 up (andi_01, sorting order 1) and its
      // smoke (order 2), over the operator in the game; in the ground layer every unit covered it and it went unseen
      if (c.stand) { g.stand = true; g.depth = this._before(view); }
      return g;
    }
    if (mount === 'muzzle' || mount.startsWith('sp')) {
      const bone = this._boneFn(view, mount);
      const p = bone(this._mz);
      if (p) {
        o.x = p.x; o.y = p.y; o.z = p.z;
        if (holds) { o.follow = view; o.bone = bone; o.scale = BONE_FX_SCALE; }   // (an enemy's own prefab factor scales ours and the game's alike)
        // [CUSTOM] (user report 2026-10-30: 星熊's attack glow sat off her shield, mirrored; her S3 glow, held, was right)
        // one spawned as the attack clip starts ('swing', c.rate) is placed by the bone's pose of the frame BEFORE the
        // clip — the idle pose — while the game spawns it on the clip's first pose: it follows the bone (and the model's
        // mirroring) for the clip's first frames, then stays where it was put as the game's does
        else if (c.rate != null) { o.follow = view; o.bone = bone; o.settle = 0.1; }
        // a mount point turns with its bone (BoneFollower followBoneRotation); MUZZLE_POINT_WITHOUT_ROTATION and a
        // follower keeping its own rotation do not
        if (!fx.keepRot && fx.loc !== 6) { o.roll = p.rot; if (holds || o.settle != null) o.boneRoll = true; }
        return o;
      }
      mount = 'foot';
    }
    const zf = mount === 'hit' ? 0.5 : mount === 'head' ? 1 : 0;
    const base = (view.z || 0) + (view.hover || 0);
    o.x = view.x + (view.hoverX || 0); o.y = view.y + (view.hoverY || 0);
    // [CUSTOM] (owner's report 2026-11-02: an enemy's status marks — 寒冷's snowflake, 沉默's seal — sat on its body) the
    // model's own HitPoint / HeadPoint (bindings mounts: the prefab's points) where it has them, else a share of its height
    const pz = zf ? this._pointZ(view, mount) : null;
    o.z = pz != null ? pz : zf ? this._bodyZ(view, zf) : base;
    // [CUSTOM] (user report 2026-10-17: 雷蛇 S1's shield did not cover her) an effect the unit holds at its feet / body /
    // head wraps the model, so it grows with our larger model as a bone-held one does (BONE_FX_SCALE)
    if (holds) { o.follow = view; o.lift = o.z - base; o.scale = BONE_FX_SCALE; if (fx.rot === 1 || fx.face) o.faceFollow = true; }
    // [CUSTOM] (owner's report 2026-11-02, with the official screenshot: 寒冷's snowflake floats over the head, a little
    // smaller than ours) an abnormal state's head mark (c.icon: 寒冷 / 沉默 / 晕眩 — effects/buff.ab, location HEAD) stands
    // where our status icons sit, over the HP bar (units.js statusIconLift), at the game's own size, and replaces the icon
    if (holds && c.icon && mount === 'head' && typeof view.statusIconLift === 'function') {
      const lift0 = o.lift;
      o.lift = () => { const l = view.statusIconLift(); return Number.isFinite(l) ? l : lift0; };
      o.z = base + o.lift();
      // the point the camera draws at the slot (a straight lift drifts sideways under the perspective camera)
      if (typeof view.statusIconPoint === 'function') {
        o.at = () => view.statusIconPoint();
        const p0 = view.statusIconPoint();
        if (p0) { o.x = p0.x; o.y = p0.y; o.z = p0.z; }
      }
      o.scale = 1;
    }
    // [CUSTOM] (user report 2026-10-25: 瑕光 S3's wings and 宴's skill effects stayed behind when 突袭 moved her to another
    // tile) a buff's effect is its owner's — the game attaches it to the unit — so it goes where the unit goes, at its
    // own size (c.track: a running skill's loops; the held ones above already follow)
    // (also while it is down: a 突袭 jump retreats and redeploys it, and the skill restarts before the view is up again)
    else if (c.track) { o.follow = view; o.lift = o.z - base; o.followDown = true; }
    // [CUSTOM] (owner's report 2026-11-05: 折射's shimmer sat off every such enemy) an effect at the body / head point
    // stands where that point is DRAWN on the model (units.js bodyPoint: the perspective drift of a straight lift
    // undone) — kept there while it follows the unit, placed there once otherwise
    // [CUSTOM] (owner's report 2026-11-07: the elite shimmer sat off the piece, more so the farther from the screen's
    // centre) an effect a caller pins to the feet (c.atFeet: the elite shimmer, a stealth effect) stands where the model's
    // feet are DRAWN, the same way
    if (!zf && c.atFeet && !o.at && typeof view.bodyPoint === 'function') {
      const pt = view.bodyPoint(0);
      if (pt) {
        o.x = pt.x; o.y = pt.y; o.z = pt.z;
        if (o.follow) { const mem = {}; o.at = () => view.bodyPoint(0, mem); }
      }
    }
    if (zf && !o.at && typeof view.bodyPoint === 'function') {
      const up = o.z - base;
      const pt = view.bodyPoint(up);
      if (pt) {
        o.x = pt.x; o.y = pt.y; o.z = pt.z;
        if (o.follow) { const mem = {}; o.at = () => view.bodyPoint(typeof o.lift === 'function' ? o.lift() : up, mem); }
      }
    }
    if (fx.rot === 2 && c.tgt && !holds) {
      o.frame = 'dir';
      o.dir = [(c.tgt.x + (c.tgt.hoverX || 0)) - o.x, (c.tgt.y + (c.tgt.hoverY || 0)) - o.y, -(this._bodyZ(c.tgt, 0.5) - o.z)];
    }
    return o;
  }

  /**
   * Play an official effect on `view` as the game does: its back version on a Back model, after its delay (the delayed-
   * activation script, at the clip's speed `c.rate`; `c.lead` game s already gone by: played late, advanced), with the
   * effects it spawns (sub-effect spawner). → { insts, stop() } (stop: ends it, or cancels it while still waiting).
   */
  playFx(view, own, name, c = {}) {
    name = this._swapFx(view, name, own);
    let doc = this._docFor(name, own);
    if (!doc) return null;
    let fx = doc.prefabs[name].fx || {};
    if (fx.back && view.isBackModel?.() && doc.prefabs[fx.back]) { name = fx.back; fx = doc.prefabs[name].fx || {}; }
    const g = { view, insts: [], stopped: false, stop() { this.stopped = true; for (const i of this.insts) i.stop(); } };
    const rate = c.rate > 0 ? c.rate : 1;
    const wait = c.now ? 0 : ((fx.delay || 0) + (fx.delayPlay || 0)) * rate - (c.lead || 0);
    const go = (late) => {
      if (g.stopped || view.destroyed) return;
      for (const n of [name, ...(fx.sub || [])]) {
        const d = n === name ? doc : this._docFor(n, doc);
        if (!d) continue;
        const o = this._placeFx(view, d, n, { ...c, loop: c.loop ?? (n === name ? undefined : !!fx.loop) });
        if (c.noAnims) o.noAnims = true;
        if (c.keepAlpha) o.keepAlpha = true;
        if (c.planar) o.planar = true;   // (the player drops every node's depth: ofx/player.js)
        // an effect that plays at its owner's clip speed (fx.pbs) runs as fast as the clip that started it
        if (rate !== 1 && (d.prefabs[n]?.fx || {}).pbs) o.speed = 1 / rate;
        const it = this.player.play(d.key, n, o);
        if (!it) continue;
        g.insts.push(it);
        if (late > 0) for (let t = late; t > 1e-6; t -= 1 / 30) it.update(Math.min(1 / 30, t));
      }
    };
    // [CUSTOM] (owner's report 2026-10-31: 星熊's attack flash sat where her shield was as the swing began, behind her)
    // an effect spawned on a bone it does not follow, whose first visible part starts later (its particle systems'
    // startDelay — hsguma_attack_01_start: 0.3 s, at her strike), takes the bone's position when that part appears:
    // the swing has carried the bone there by then. Nothing of it shows before, so it is advanced by the time waited.
    const quiet = this._quietLead(view, doc, name, fx, c) * (fx.pbs ? rate : 1);   // (game s: a pbs effect runs at the clip's speed)
    const start = () => {
      // placed once the effect is `quiet` s old (it starts `wait` from now; negative: it is already late)
      const d = Math.max(0, wait + quiet);
      if (d > 1e-3) this.pending.push({ t: d, fn: () => go(d - wait) }); else go(-wait);
    };
    // [CUSTOM] (user report: an operator's first effect of a round — 深靛's first energy and charge glow, a skill's
    // first activation — was missing, every later one shown) its files not loaded yet, or a bone it is held on not in
    // yet (the model still loading): it waits for them and plays then, instead of being dropped — a one-shot effect
    // at most FX_WAIT_ONESHOT game s late, one that runs on as long as it is still wanted
    const parts = [name, ...(fx.sub || [])];
    const mount = followMount(fx.mp) || spawnMount(fx.loc) || c.def || 'foot';
    const onBone = !c.input && (mount === 'muzzle' || mount.startsWith('sp'));
    const isReady = () => {
      for (const n of parts) {
        const d = n === name ? doc : this._docFor(n, doc);
        if (!d) { if (this.lib.docs.get(n.split('_')[0]) instanceof Promise) return false; continue; }   // (its document still loading)
        if (!this.lib.ready(d.key, n)) { this.lib.prepare(d.key, n); return false; }
      }
      return !(onBone && view.spineReady === false);
    };
    if (isReady()) { start(); return g; }
    const limit = (c.loop ?? !!fx.loop) ? FX_WAIT_LOOP : FX_WAIT_ONESHOT;
    let waited = 0;
    const poll = () => {
      if (g.stopped || view.destroyed || (view.alive === false && !c.keepOnDeath)) return;
      if (isReady()) { start(); return; }
      if ((waited += FX_POLL) < limit) this.pending.push({ t: FX_POLL, fn: poll });
    };
    this.pending.push({ t: FX_POLL, fn: poll });
    return g;
  }

  /**
   * [CUSTOM] Game s (at the effect's own speed) before anything of effect `name` shows, when it spawns on a bone of
   * `view` without following it (spawn location MUZZLE / SPECIAL_n, not held, no mount follower) and its every drawn
   * part is an emitting particle system with a start delay: the smallest delay. 0 otherwise (a mesh, trail, line or skinned part
   * shows from the start; sub-effects are not looked into).
   */
  _quietLead(view, doc, name, fx, c) {
    if (c.input || fx.hold || followMount(fx.mp) || (fx.sub && fx.sub.length)) return 0;
    const mount = spawnMount(fx.loc) || c.def || 'foot';
    if (!(mount === 'muzzle' || mount.startsWith('sp')) || !view?.muzzlePoint) return 0;
    const nodes = doc.prefabs[name]?.nodes || [];
    let min = Infinity;
    for (const n of nodes) {
      if (n.mr || n.tr || n.lr || n.skin) return 0;
      // (a particle system whose emission is off — exported without its EmissionModule — draws nothing)
      if (n.ps && n.ps.EmissionModule) min = Math.min(min, Number(n.ps.startDelay) || 0);
    }
    return Number.isFinite(min) && min > 0 ? min : 0;
  }

  /** The projectile entry named by an ability (`projectile_*` → its graphic / logic parts). */
  _projOf(name) {
    const T = this.proj;
    if (!T || !name) return null;
    // ([CUSTOM] the table's keys are lower case: 迷迭香's projectile_chr_rosmon_A, 麦哲伦's drone projectile_mgllan3_drone_3S)
    let base = T[name], gfx = T[name + '_graphic'];
    if (!base && !gfx) { const lc = String(name).toLowerCase(); base = T[lc]; gfx = T[lc + '_graphic']; }
    if (!base && !gfx) return null;
    return { main: (gfx?.main || base?.main || [])[0] || null, hit: (base?.hit || base?.stop || gfx?.hit || [])[0] || null, reached: (base?.reached || gfx?.reached || [])[0] || null, mv: gfx?.mv || base?.mv || null, arc: gfx?.arc || base?.arc || null,
      sprite: gfx?.sprite || base?.sprite || 0,
      spr: PROJ_SPRITE[name] || PROJ_SPRITE[String(name).toLowerCase()] || PROJ_SPRITE[String(name).toLowerCase() + '_graphic'] || null,
      // [CUSTOM] (user report 2026-10-27) AttachToTarget: [delay to start, follows the target, at its mount point]
      at: gfx?.at || base?.at || null, tstart: (base?.tstart || gfx?.tstart || [])[0] || null, rot: (gfx ?? base)?.rot ?? 1,
      // every effect played on the target as it is fired (EffectBehaviour _effectsToTargetWhenStart)
      tstarts: base?.tstart || gfx?.tstart || [],
      // [CUSTOM] (user report 2026-10-25) hit effects taken in turn (_effectGroups, from hitGroup0), the effects of the
      // buffs it leaves on what it reaches (endFx: their own; endTplFx: their templates' CreateEffect) and of the buff on
      // the enemy it traces (traceFx) — tools/ofx/projmap.py, projbuffs.py
      hitGroups: base?.hitGroups || gfx?.hitGroups || null, hitGroup0: base?.hitGroup0 || gfx?.hitGroup0 || 0,
      endFx: base?.endFx || gfx?.endFx || [], endTplFx: base?.endTplFx || gfx?.endTplFx || [], traceFx: base?.traceFx || gfx?.traceFx || null };
  }

  /**
   * The ability as used by the coming attack: its alternatives taken in turn (official cast groups, hit groups, clip
   * groups — 德克萨斯 the Omertosa's two hits, 推进之王 alter's two swings), one set per attack.
   */
  _turnOf(src, ab, advance = false) {
    if (!ab || !(ab.castGroups || ab.hitGroups || ab.replace)) return ab;
    let n = this.turns.get(src.id) || 0;
    if (advance) this.turns.set(src.id, ++n);
    const out = { ...ab };
    const pick = (g) => g[(Math.max(0, n - 1)) % g.length];
    if (ab.castGroups) out.cast = [...(ab.cast || []), ...pick(ab.castGroups)];
    if (ab.hitGroups) out.hit = pick(ab.hitGroups).length ? pick(ab.hitGroups) : ab.hit;
    if (ab.replace) {
      const anim = src.actor?.spine?.state?.tracks?.[0]?.animation?.name;
      const g = ab.replace.find((r) => r.anim && r.anim === anim) || pick(ab.replace);
      out.cast = [...(ab.cast || []), ...g.cast];
      if (g.hit.length) out.hit = g.hit;
    }
    return out;
  }

  /**
   * [CUSTOM] (user report 2026-10-30) The melee ability of a unit whose mode has a ranged one too (拉普兰德's Combat beside
   * her Attack: a 领主 hits the enemy she blocks with it — its own clip and effects, no projectile), else null.
   */
  meleeAbility(src, skill = null) {
    const rec = this._rec(src);
    if (!rec) return null;
    const sk = this.skills.get(src.id);
    const mode = this._mode(rec, skill ?? (sk ? sk.num : 0), src);
    const ab = mode?.abilities || [];
    if (!ab.some((a) => a.proj)) return null;
    // ([CUSTOM] 2026-11-15 one with no effects of its own too — 灰毫's BlockedMeleeAttack, Attack02: its clip)
    return ab.find((a) => !a.proj && (a.cast || a.hit || a.anim) && /combat|melee/i.test(`${a.name || ''} ${a.anim || ''}`)) || null;
  }

  /** [CUSTOM] The clip of meleeAbility (render/app.js plays it for a 'swing' the sim marks melee), else null. */
  meleeAnim(src) { return this._swapAnim(src, this.meleeAbility(src)?.anim); }

  /**
   * [CUSTOM 2026-12-22] (owner: "audit ines everything") `anim` as the operator's current mode plays it: its AnimatorHooker
   * _replaceAnimPairs (bindings modes[…].swap — 伊内丝 S2: Attack → Skill_2_Attack, Combat → Skill_2_Combat), else as is.
   */
  _swapAnim(src, anim) {
    if (!anim) return null;
    const rec = this._rec(src);
    const sk = rec && this.skills.get(src.id);
    const mode = rec && this._mode(rec, sk ? sk.num : 0, src);
    return mode?.swap?.[anim] || anim;
  }

  /**
   * [CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") The resting clip of the mode its skill puts the
   * operator in (bindings modes[…].swap.Idle — the charpack mode's AnimatorHooker _replaceAnimPairs Idle → …: 号角 S3(D)
   * facing down Skill_Down_3_Idle), else null. render/app.js skillFx sets it as the skill's idle.
   */
  modeIdle(view) {
    const rec = view && this._rec(view);
    if (!this.enabled || !rec || isEnemyView(view)) return null;
    const num = this._skillNum(view);
    const mk = num ? this._modeKey(view, rec, num) : null;
    return (mk && rec.modes[mk]?.swap?.Idle) || null;
  }

  /**
   * [CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") The clip of a ranged attack of a unit whose mode
   * has a melee ability too (meleeAbility): its mode's shooting ability's own `_animKey` — 号角's RangedAttack Attack_B
   * (S3: Skill_3_B_Loop, facing down Skill_Down_3_Loop) — else null. Before, her shells were fired with the melee clip
   * (Attack_A / Skill_3_A_Loop), the only attack clip her model's roles name.
   */
  shotAnim(src) {
    const rec = src && this._rec(src);
    if (!this.enabled || !rec || isEnemyView(src) || !this.meleeAbility(src)) return null;
    const sk = this.skills.get(src.id);
    const ab = this._shotAbility(src, rec, sk ? sk.num : 0, 'shot');
    return ab?.proj && ab.anim ? this._swapAnim(src, ab.anim) : null;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-02: 碎骨's grenade showed a red grid) the hit effect of the projectile a unit's ranged
   * attack fires (碎骨's projectile_skulsr → skulsr_attack_02_hit, the explosion), else null: its splash is that effect.
   */
  shotHitOf(src) {
    const rec = src && this._rec(src);
    if (!this.enabled || !rec) return null;
    const sk = this.skills.get(src.id);
    const ab = this._shotAbility(src, rec, sk ? sk.num : 0, 'enemy');
    const pj = ab?.proj ? this._projOf(ab.proj) : null;
    return pj?.hit && this._docFor(pj.hit, this._doc(src)) ? pj.hit : null;
  }

  /** The operator's ability for its current mode: the skill mode's, else the skill's own attack ability, else Default. */
  _abilityOf(src, rec, skill) {
    const byClip = this.clipAb?.get(src.id);   // (the ability of the clip its swing named: swing())
    if (byClip) return byClip;
    const mk = this._modeKey(src, rec, skill);
    if (mk) return this._ability(rec.modes[mk]);
    const sr = skill ? this._skillRec(src, skill) : null;
    const sa = sr?.abilities;
    const base = this._ability(this._base(rec));
    if (sa && sa.length) return { ...base, ...sa[0], cast: sa[0].cast || base?.cast, proj: sa[0].proj || base?.proj };
    // [CUSTOM] (owner's report 2026-11-18: "Pinecone doesn't look … right") an instant skill whose shot is its own ability:
    // that ability's cast effects are the skill's (played at the cast), not the normal attack's muzzle flash
    if (sr && SKILL_SHOT_OWN_CAST.has(src?.info?.skillPrefab || `skchr_${String(src?.info?.spine || '').split('_').slice(2).join('_')}_${skill}`)) return { ...base, cast: [] };
    return base;
  }

  /** [CUSTOM 2026-12-19] (owner: "then wire up the 6 effects?") Is a skill's play-on-event entry ([event, effect, …]) a
   *  one-shot (its prefab does not loop)? Such a one is not looped for the whole skill: its kit places it at its moment
   *  (煌 S3's huang_skill_03_range / _end, ON_ATTACK_CHECK_POINT, at her finish burst — op-huang.js). */
  _playOnce(doc, e) {
    const d = e && e[1] ? this._docFor(e[1], doc) : null;
    return d?.prefabs?.[e[1]]?.fx?.loop === 0;
  }

  /** Play the cast effects of the operator's current ability that start at `phase` ('swing': cast start, 'strike':
   *  spell on / attack check point). → how many. */
  _casts(src, tgt, doc, ab, phase, c = {}) {
    let n = 0;
    const face = this._face(src);
    for (const e of ab?.cast || []) {
      const at = e[2] === 2 ? 'swing' : e[2] === 4 || e[2] === 5 || e[2] === 7 ? 'strike' : null;
      if (at !== phase) continue;
      const name = castSlot(e[1], e[0], face);
      if (!name) continue;
      // [CUSTOM 2026-12-23] (owner: "audit passenger fully") a cast effect its skill's activation just played (skill():
      // `skillCast`) is not played again by the attack that skill's ability makes — 异客 S1 (skchr_pasngr_1: its ability,
      // the attack it replaces, casts pasngr_skill_01_start_01 / _02) drew each twice, once at the activation and once
      // with the swing. Once per effect, within the skill's own clip
      const sc = this.skillCast?.get(src.id);
      if (sc && sc.names.has(name) && (this.gtime || 0) <= sc.until) { sc.names.delete(name); continue; }
      // a one-shot cast effect (flag 1: the ability never stops it) plays once — a root marked looping included (深巡 S2's
      // spine, 0.5 s): looped, every attack left one running for the rest of the battle
      const once = (e[4] & 1) ? { loop: false } : null;
      const g = this.playFx(src, doc, name, { def: ab.proj ? 'muzzle' : 'foot', tgt, ...once, ...c });
      if (g) n++;
      // [CUSTOM] (user report 2026-10-25: 荒芜拉普兰德's S3 swing left its slash arc hanging) an effect the ability stops
      // stops at its end event (AbilityStandard.Event, il2cpp dump: 3 ON_CAST_END / 6 ON_ATTACK_FINISH — the attack
      // clip's end; 4 ON_SPELL_ON / 5 ON_SPELL_END — the strike); a one-shot one (flag 1) plays out
      if (g && !(e[4] & 1)) {
        const at = e[3] === 3 || e[3] === 6 ? this._clipLeft(src) : e[3] === 4 || e[3] === 5 ? (phase === 'swing' ? this._strike(src) : 0) : null;
        if (at != null) {
          this.pending.push({ t: Math.max(at, 0.05), fn: () => g.stop() });
          // [CUSTOM] (owner's report 2026-11-18, 松果's S1 cast cutting her normal attack) an effect its ability ends ends
          // with it: a swing cut short by the next one (a skill press drops an attack before its strike, sim
          // skills.js _interruptAttack) takes its delayed muzzle flash with it (swing() stops these)
          if (phase === 'swing') (this.swingFx || (this.swingFx = new Map())).set(src.id, [...(this.swingFx.get(src.id) || []), g]);
        }
      }
    }
    return n;
  }

  /**
   * The effects an attack plays at its input target (_inputTargetEffects: 夕's ink blot and the ink gathering under the
   * target, 莫斯提马's hit) that start at `phase`; those that end at the strike (end event 4) stop there.
   */
  _inputs(src, tgt, doc, ab, phase, c = {}) {
    const live = this.inputLive.get(src.id);
    if (phase === 'strike' && live) { for (const g of live) g.stop(); this.inputLive.delete(src.id); }
    if (!tgt || !ab?.input) return;
    for (const e of ab.input) {
      const at = e[2] === 2 ? 'swing' : e[2] === 4 || e[2] === 5 || e[2] === 7 ? 'strike' : null;
      if (at !== phase) continue;
      const name = castSlot(e[1], e[0], this._face(src));
      const g = name && this.playFx(tgt, doc, name, { def: 'ground', input: true, ...c });
      if (g && e[3] === 4 && phase === 'swing') {
        if (!this.inputLive.has(src.id)) this.inputLive.set(src.id, []);
        this.inputLive.get(src.id).push(g);
      }
    }
  }

  /** The official projectile of an operator (its skill's while one runs): { main, hit, rot } (null: none known). */
  /**
   * [CUSTOM] (user report 2026-10-23) The projectile filed under an operator's name for its skill (projectile()), when the
   * game fires it: one its battle prefab or its skill's prefab names (bindings projRefs). 深巡's projectile_chr_udflow_s2
   * is named by neither — her S2 spine is its cast effect alone — and drawing it put a second spine on screen, flying from
   * her gun on past the target. Bindings without the list (older exports) keep the name rule.
   */
  _namedProj(src, rec, doc, skill, mode = null) {
    // [CUSTOM] (user report 2026-10-31: 纯烬艾雅法拉 S3 flew her normal orb at every ally of her 5 heals) a skill mode
    // whose abilities fire no projectile at all (her Skill_3_Loop: only a hit effect on the target) takes a projectile by
    // name only when it is the skill's own (projectile_<key>_s<n>), never the normal attack's
    if (mode && rec && mode !== this._base(rec) && mode.abilities?.length && !mode.abilities.some((a) => a.proj)) {
      const own = skill ? look2(this.proj || {}, KEY_REV[doc.key] || doc.key, '_s' + skill) : null;
      return own && rec.projRefs && ![...rec.projRefs, ...(this._skillRec(src, skill)?.projRefs || [])].includes(own.name) ? null : own;
    }
    const pj = this.projectile(doc.key, skill);
    if (!pj || !rec?.projRefs) return pj;
    const refs = [...rec.projRefs, ...(this._skillRec(src, skill)?.projRefs || [])];
    return refs.includes(pj.name) ? pj : null;
  }

  projectile(key, skill) {
    const T = this.proj;
    if (!T || !key) return null;
    const k = KEY_REV[key] || key;
    const r = (skill ? look2(T, k, '_s' + skill) : null) || look2(T, k, '');
    // [CUSTOM 2026-11-24] (owner: 灰毫's shells flew straight "with her s1 active … every shot") the record by name carries
    // the projectile's whole movement too — its paracurve (arc), speed, AttachToTarget: during a skill with no mode of its
    // own (her S1, skcom_atk_up) her shot came through here with only main / hit / reached, so it lost its arc
    return r ? { ...(this._projOf(r.name) || {}), ...r } : null;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-02: 跃跃's weapon was missing on the bench) a prep view of a 回环射手: its held weapon
   * skin (bindings heldSkin) once its model is up — the battle's own views get it from prepare().
   */
  holdWeapon(view) {
    if (!view || enemyModelView(view)) return;
    Promise.resolve(this.bindReady).then(() => {
      const rec = this._rec(view);
      if (rec?.heldSkin && !view.destroyed && this.held.get(view.id)?.view !== view) this.held.set(view.id, { view, names: rec.heldSkin, out: 0, on: false });
    });
  }

  /** Start loading an operator's effects (call when its view appears). */
  // [CUSTOM 2026-12-20] (owner: "utage's effect also did not load on her first skill use when the round just started. I
  // think there is a game wide bug where effects are not being preloaded") `warm`: a prep piece's (app.js, board and
  // bench) — the same files loaded, nothing of the battle's set up (held weapons, charge glows, stored-charge marks,
  // idle talents). The battle's views were the only ones prepared: every operator's files were fetched as the battle
  // began, all at once, and an effect not in within FX_WAIT_ONESHOT of its first play was dropped
  prepare(view, warm = false) {
    // (an enemy's document is named by its bindings: once they are in)
    if (enemyModelView(view) && !this.bind) { Promise.resolve(this.bindReady).then(() => { if (this.bind && !view.destroyed) this.prepare(view, warm); }); return; }
    // [CUSTOM 2026-12-17] the effects' index first (lib.listed, _key): an operator whose own document the install has none
    // of plays from another's (盟约·辅助干员 → csuppo) — prepared from that one, not from the one it would wait 404 for
    if (!view._ofxListWait && this.lib.listed?.('') === undefined && this.lib.listReady) {
      view._ofxListWait = true;
      // (and the bindings: they name the projectile whose document it plays from)
      Promise.all([this.lib.listReady(), this.bindReady]).then(() => { if (!view.destroyed) this.prepare(view, warm); }, () => { if (!view.destroyed) this.prepare(view, warm); });
      return;
    }
    const key = this._key(view);
    if (!key) return;
    // [CUSTOM 2026-11-30] (owner: "are outfits covered by the preloads? sometimes i see effects fallback on first use") the
    // document the unit plays from (_docReady → _doc): for an outfit that swaps effects, the operator's with the outfit's
    // prefabs in (_skinDoc, after its sk_<key> has loaded) — was the operator's own, so everything below prepared the
    // operator's effects and the outfit's were first fetched and built at their first play
    Promise.all([this._docReady(view), this.projReady, this.bindReady]).then(([doc]) => {
      if (!doc) return;
      // [CUSTOM] an enemy's document holds exactly the effects it plays: all of them
      if (enemyModelView(view)) {
        for (const n of Object.keys(doc.prefabs)) this.lib.prepare(doc.key, n);
        // [CUSTOM] (owner's report 2026-11-02: 陷落雪祀's eye was missing) a talent whose effect is the model's own idle
        // effect (enemy_smsha_effects → enemy_smsha_idle_1_01: the eye on its head point, with its staff glow and mist;
        // enemy_wdarft_idle_01, enemy_dseed_idle_02 …) shows from the spawn — the sim reports no such visual-only buff
        const rec = this._rec(view);
        if (!warm) for (const [bk, eff] of rec?.talents || []) if (/_idle(?:_|$)/.test(String(eff || ''))) this.talent(view, bk, 1, 1);
        return;
      }
      const skill = this._skillNum(view);
      const rec = this._rec(view);
      if (rec) {
        // everything its bindings can play: the abilities' casts / hits / projectiles of the Default and skill modes,
        // the skill's own effects, the charge glow of a Disarmed mode — with their back versions and spawned effects
        const names = new Set();
        const add = (n) => {
          if (n) { const sw = this._swapFx(view, n, doc); if (sw !== n) add(sw); }   // (the art's own version too)
          const d = n && this._docFor(n, doc);
          if (!d) {
            // [CUSTOM] (user report 2026-10-17) an effect of another document not loaded yet (the shared common one: 雷蛇
            // S1's common_ignite_defense) is prepared once it has loaded — it was skipped, and missing at its first play
            const k = n && n.split('_')[0];
            if (k && k !== doc.key && !names.has(n)) {
              names.add(n);
              Promise.resolve(this.lib.load(k)).then((dd) => { if (dd?.prefabs?.[n]) { names.delete(n); add(n); } }, () => {});
            }
            return;
          }
          if (names.has(n)) return;
          names.add(n);
          const fx = d.prefabs[n].fx || {};
          this.lib.prepare(d.key, n);
          if (fx.back) add(fx.back);
          for (const s of fx.sub || []) add(s);
        };
        // the talents' own effects (夕's sword glows) show from the first kill / the deployment on; a summon's birth and
        // always-on effects
        for (const t of rec.talentFx || []) add(t[1]);
        for (const t of rec.talentHitFx || []) add(t[1]);   // what its talent shows on the enemies it hits
        // a 秘术师's charge action and the energies it holds (bindings `charge`)
        for (const g of [...(rec.charge?.orbs || []), ...Object.values(rec.charge?.acts || {}).flatMap((a) => a.cast || [])]) for (const e of g) for (const n of e[1]) add(n);
        for (const n of [rec.birth, ...(rec.aura || [])]) add(n);
        for (const t of rec.passiveFx || []) add(t[1]);   // [CUSTOM 2026-12-10] its passives' standing looks (_updateLooks)
        const keep = new Set(['Default', 'Disarmed', rec.baseMode, this._modeKey(view, rec, skill)]);
        for (const [mname, m] of Object.entries(rec.modes || {})) {
          if (!keep.has(mname)) continue;
          for (const n of [...(m.aura || []), ...(m.begin || [])]) add(n);
          for (const a of m.abilities || []) {
            const groups = [...(a.castGroups || []).flat(), ...(a.hitGroups || []).flat(), ...(a.replace || []).flatMap((r) => [...r.cast, ...r.hit])];
            for (const e of [...(a.cast || []), ...(a.hit || []), ...groups]) for (const n of e[1]) add(n);
            for (const b of a.tbuffs || []) { add(b[1]); add(b[3]); }
            for (const e of a.input || []) for (const n of e[1]) add(n);
            const pj = this._projOf(a.proj);
            if (pj) { add(pj.main); add(pj.hit); add(pj.reached); }
          }
          for (const b of m.buffs || []) add(b[1]);
        }
        const sr = this._skillRec(view, skill);
        for (const e of [...(sr?.cast || []), ...(sr?.attach || [])]) for (const n of e[1]) add(n);
        for (const b of sr?.buffs || []) add(b[1]);
        for (const n of sr?.others || []) add(n);
        // the effects by its stored charges (bindings `stock`: 灵知 S2's range and charge marks)
        for (const e of [...(sr?.stock?.cast || []), ...(sr?.stock?.held || [])]) add(e[1]);
        if (!warm && sr?.stock?.held?.length) this.stock.set(view.id, { view, key, held: sr.stock.held, on: new Map() });
        // a field effect the skill lays on tiles (余 S3's fire wall): its per-tile pieces
        for (const n of sr?.made || []) {
          const d = this._docFor(n, doc), g = d?.prefabs[n]?.fx?.grid, gd = g && this._docFor(g, d);
          for (const x of gd?.prefabs[g]?.fx?.gridp || []) if (typeof x === 'string') add(x);
        }
        const pj = this.projectile(key, skill);
        if (pj) { add(pj.main); add(pj.hit); add(pj.reached); }
        add(rec.birth);
        if (!rec.birth && doc.prefabs?.[GENERIC_BIRTH]) add(GENERIC_BIRTH);   // [CUSTOM 2026-12-10] an outfit's own landing (deploy)
        for (const e of [...(sr?.play || [])]) { add(e[1]); add(e[4]); }
        for (const n of [...(sr?.begin || []), ...(sr?.aura || [])]) add(n);
        for (const a of sr?.abilities || []) for (const e of [...(a.cast || []), ...(a.hit || [])]) for (const n of e[1]) add(n);
        // [CUSTOM] (owner's report 2026-11-18: 德克萨斯 剑雨's first swords all fell at once) every effect of the skill's
        // projectiles (bindings projRefs, _proj.json) — its target-start ones too (projectile_sword_rain's falling
        // texas_skill_01_hit, played by the sim's 'ofx'): loaded only at the first sword, the first cast's waited and fell
        // together
        for (const r of [...(sr?.projRefs || []), ...(sr?.abilities || []).map((a) => a.proj).filter(Boolean)]) {
          const p = this.proj?.[String(r).toLowerCase()] || this.proj?.[r];
          for (const f of ['main', 'hit', 'reached', 'start', 'tstart', 'stop', 'replace']) for (const n of [].concat(p?.[f] || [])) if (typeof n === 'string') add(n);
        }
        // [CUSTOM 2026-11-27] the chain lines of its projectiles (chainBounce: 莎草's papyrs_line_01 in every build)
        for (const r of rec.projRefs || []) add(this._chainLine(r));
        // [CUSTOM 2026-12-20] (owner: "there must be old stale code that points to old file names to preload, and the new
        // imported ones were not wired up to the preload") every effect of the unit's own document (with its outfit's,
        // _skinDoc), as an enemy's — the lists above name only what the bindings play, and the kits play effects of their
        // own by name (battle.fx 'ofx': 歌蕾蒂娅 S3's glady_skill_03_buff_to_enemy, 灵知's gnosis_beidong_buff, 伺夜 S3's
        // trails), which were first fetched at their first play; and the generic landing (common_char_birth_01) every
        // deployment without its own plays
        for (const n of Object.keys(doc.prefabs || {})) add(n);
        add(GENERIC_BIRTH);
        if (!warm && rec.heldSkin && !this.held.has(view.id)) this.held.set(view.id, { view, names: rec.heldSkin, out: 0, on: false });
        const dis = rec.modes?.Disarmed?.buffs?.find((b) => b[1]);
        const gather = dis ? dis[1] : Object.keys(doc.prefabs).find((n) => /_gather$/.test(n));
        if (!warm && gather && doc.prefabs[gather]) this.charges.set(view.id, { view, key, name: gather, inst: null });
        return;
      }
      for (const sk of [0, skill]) {
        const pj = this.projectile(key, sk);
        if (pj?.main && doc.prefabs[pj.main]) this.lib.prepare(doc.key, pj.main);
        if (pj?.hit && doc.prefabs[pj.hit]) this.lib.prepare(doc.key, pj.hit);
        if (pj?.reached && doc.prefabs[pj.reached]) this.lib.prepare(doc.key, pj.reached);
      }
      for (const role of ['start', 'hit', 'trail']) {
        for (const sk of [0, skill]) {
          const p = pickPrefab(doc, role, { skill: sk, rnd: () => 0 });
          if (p) this.lib.prepare(doc.key, p.name);
        }
      }
      if (skill) for (const role of ['buff', 'range']) for (const bk of [false, true]) for (const p of pickAll(doc, role, skill, bk)) this.lib.prepare(doc.key, p.name);
      const ss = pickPrefab(doc, 'start', { skill, rnd: () => 0 });
      if (ss) this.lib.prepare(doc.key, ss.name);
      const gather = Object.keys(doc.prefabs).find((n) => /_gather$/.test(n));
      if (gather) { this.lib.prepare(doc.key, gather); if (!warm) this.charges.set(view.id, { view, key, name: gather, inst: null }); }
    });
  }

  /**
   * [CUSTOM 2026-12-21] (owner: "when viewing teammates boards, the effects dont appear in time, stuff like frozen ice on
   * enemies or some operator effects" — "can the player's client just wait a little bit until the stuff is loaded before
   * viewing?") Load the effects of a field's units (UnitInfo list: m.field units — operators, summons, enemies) and the
   * shared status effects (the 'buff' document: frozen, stunned …) ahead of showing it; resolves once nothing is still
   * loading, or after `timeout` ms whatever is left. The units are prepared as prep pieces are (prepare `warm`): their files
   * only, none of the battle's per-unit state. screens/game.js holds a teammate's battle (前往查看) on screen until then.
   */
  preloadUnits(units, timeout = 4000) {
    const list = Array.isArray(units) ? units : [];
    list.forEach((info, i) => { if (info && typeof info === 'object') this.prepare({ id: `pre:${i}:${info.id ?? ''}`, info, destroyed: false }, true); });
    Promise.resolve(this.lib.load('buff')).then((d) => { for (const n of Object.keys(d?.prefabs || {})) this.lib.prepare('buff', n); }, () => {});
    const lib = this.lib;
    const busy = () => {
      for (const v of lib.docs?.values?.() || []) if (v instanceof Promise) return true;
      for (const e of lib.tex?.values?.() || []) if (e && !e.ready) return true;
      return false;
    };
    return new Promise((resolve) => {
      let calm = 0, looks = Math.ceil(timeout / 100);
      // (two quiet looks in a row: a document that has just come in starts its textures a moment later)
      const look = () => {
        calm = busy() ? 0 : calm + 1;
        if (calm >= 2 || --looks <= 0) resolve();
        else setTimeout(look, 100);
      };
      Promise.all([this.lib.listReady?.(), this.bindReady, this.projReady]).then(() => setTimeout(look, 100), () => setTimeout(look, 100));
    });
  }

  _key(view) {
    const info = view?.info;
    // [CUSTOM] an enemy: its own document (tools/ofx/enemies.py: exactly the effects its bindings play)
    if (enemyModelView(view)) return this._rec(view)?.fxDoc || null;
    if (!info) return null;
    // [CUSTOM] a summon (token): the document its bindings name (bindings.py token(): 夕's 小自在 → token_dusk)
    if (typeof info.spine === 'string' && info.spine.startsWith('token_')) return this.bind?.chars?.[info.spine]?.fxDoc || null;
    const own = ofxKey(info.spine) || ofxKey(info.avatar) || null;
    // [CUSTOM] (owner's audit 2026-11-20: 盟约·辅助干员 Pith, char_616_pithst, drew the generic effects) an operator with no
    // effect document of its own (a 404 — the game ships no pithst bundle) whose projectile plays another operator's
    // prefabs (_proj.json projectile_chr_pithst → csuppo_attack_01_trail / _hit: the reserve supporter's) reads that document
    // [CUSTOM 2026-12-17] (owner: "Pith strategy gives an operator, this operator always plays a standin effect on his
    // first attack … subsequent attacks are properly loaded") known missing from the start by the effects' index
    // (lib.listed: the documents the install's effects were built into), not only once its own fetch has come back 404 —
    // until then its first attack looked for its effects in a document that was never there and drew the stand-in
    if (own && (this.lib.docs?.get(own) === null || this.lib.listed?.(own) === false) && typeof info.spine === 'string') {
      const ref = this.bind?.chars?.[info.spine]?.projRefs?.[0];
      const main = ref ? this._projOf(ref)?.main : null;
      const alt = typeof main === 'string' ? main.split('_')[0] : null;
      if (alt && alt !== own) return alt;
    }
    return own;
  }

  /** [CUSTOM] The effect the art a unit wears plays for `name` (bindings fxSwap: 小自在's nian#12 art → …_nian#12). */
  _swapFx(view, name, doc = null) {
    const sw = this._rec(view)?.fxSwap?.[name];
    return sw && (!doc || this._docFor(sw, doc)) ? sw : name;
  }

  _skillNum(view) {
    const i = view?.info?.skillIndex;
    return Number.isInteger(i) ? i + 1 : 0;
  }

  _doc(view) {
    const key = this._key(view);
    if (!key) return null;
    const doc = this.lib.doc(key);
    if (!doc) { this.lib.load(key); return null; }
    const map = this._skin(view)?.fx?.effects;
    return map ? this._skinDoc(view, doc, map) : doc;
  }

  /**
   * [CUSTOM 2026-11-28] (owner: "game froze, browser tab became irresponsive … at the start of battle start", caught in the
   * debugger: skill ↔ known.burst at the `lib.load(this._key(view))` retry) a promise of the unit's effect document once
   * EVERYTHING _doc needs is in — the operator's document and, for an outfit that swaps effects, its sk_<key> (_skinDoc
   * returns null while that one loads). Waiting on the operator's document alone, which was already in, resolved at once
   * while sk_<key> was still being fetched: the retry ran again in the same microtask checkpoint, found no document again
   * and queued itself again — an endless chain of microtasks, so the fetch never completed and the page never drew
   * again (an outfit seen for the first time — just bought, or after a reload — whose skill starts with the battle).
   * Resolves to _doc(view) — null when a document could not be had (a 404 / failed request): the callers retry only on a
   * document, so a retry can never queue itself again without a fetch in between.
   */
  _docReady(view) {
    const key = this._key(view);
    if (!key) return Promise.resolve(null);
    return Promise.resolve(this.lib.load(key)).then((d) => {
      if (!d || view.destroyed) return null;
      if (!this._skin(view)?.fx?.effects) return this._doc(view);
      return Promise.resolve(this.lib.load(this._skKey(view))).then(() => (view.destroyed ? null : this._doc(view)));
    }, () => null);
  }

  /** [CUSTOM 2026-11-28] The swapped-effects document of a unit's operator, sk_<key> (_skinDoc). */
  _skKey(view) {
    const info = view.info || {};
    return 'sk_' + (ofxKey(info.skinOf || info.diy?.charId || info.spine) || '');
  }

  /**
   * [CUSTOM 2026-11-28] (owner: "for the skins that you suspect would look or sound different from base skin, do a audit
   * against game install code") the effect document of a model in an outfit: the outfit's prefab swaps effects by name
   * (CharacterSkinHooker._replaceEffectPairs — `map`: texas2_attack_01_hit → texas2_attack_01_hit_epoque#36, a common one
   * for its own: common_hit_01 → liskam_attack_01_hit_striker#1), and the swapped effects of every outfit of an operator
   * are the document sk_<key> (tools/ofx/skins.py). This builds — once per operator document and outfit — the operator's
   * document with each swapped name pointing at the outfit's prefab (and the outfit's prefabs under their own names: their
   * sub-effects), so every lookup through the unit's document (casts, hits on its targets, projectiles, buffs) gets the
   * outfit's effect. null while sk_<key> loads (as while the operator's does); the operator's own document when the
   * install has no sk_<key> or none of the outfit's effects.
   */
  _skinDoc(view, base, map) {
    const info = view.info;
    // [CUSTOM 2026-12-20] (owner: "the vigil with outfit is using the default outfit's red lanterns instead of the blue
    // orbs" — "the issue persists through rounds") one document per record its swaps come from: a summon's record (its
    // own swaps under the summoner's outfit — 伺夜's wolf: only the vigil_token_* ones) made a document under the same
    // name as its summoner's, and whichever came first was kept for the page: the wolf's heads started before his first
    // effect, so his S3 lanterns read the wolf's document — none of his own swapped
    const ck = info.skinOf ? `${base.key}@${info.skin}@${info.spine}` : `${base.key}@${info.skin}`;
    const made = this.lib.docs.get(ck);
    const sk = 'sk_' + (ofxKey(info.skinOf || info.diy?.charId || info.spine) || '');   // (as _skKey)
    // (made in an earlier battle view — the documents are the page's: this view's worker has not heard of it)
    if (made && !(made instanceof Promise)) { if (made !== base) this.player?.docRecipe?.(ck, base.key, sk, map); return made; }
    const sd = this.lib.docs.get(sk);
    if (sd === undefined || sd instanceof Promise) { this.lib.load(sk); return null; }
    const out = skinDocOf(base, sd, map, ck);
    this.lib.docs.set(ck, out);
    // [CUSTOM 2026-12-02] (owner: "i'm not seeing any effects from thorns atler, civilight eterna, suzuran, vigil. all
    // have outfit") a document made HERE, not loaded: the effects' worker cannot fetch it — it is told how it is made
    // (remote.js docRecipe) and builds its own
    if (out !== base) this.player?.docRecipe?.(ck, base.key, sk, map);
    return out;
  }

  _ts() { const r = this.ctx.timeScale ? Number(this.ctx.timeScale()) : 1; return r > 0.25 ? r : 0.25; }

  /**
   * [CUSTOM] Height of a model's HitPoint / HeadPoint (`which` 'hit' | 'head'): its bindings mounts (an operator's art,
   * an enemy's battle prefab — tools/ofx/bindings.py chararts / enemy_points) — local height × the model's Graphic scale
   * (`gs`, an operator's 0.27) × our larger model (BONE_FX_SCALE), the enemy's own size factor included in both — or null.
   */
  _pointZ(v, which) {
    const m = this._mounts(v);
    const side = m && (v.isBackModel?.() ? m.back || m.front : m.front || m.back);
    const p = side?.[which];
    if (!Array.isArray(p) || !Number.isFinite(Number(p[1]))) return null;
    const gs = Number.isFinite(Number(side.gs)) ? Number(side.gs) : 0.27;
    return (v.z || 0) + (v.hover || 0) + Number(p[1]) * gs * BONE_FX_SCALE;
  }

  _bodyZ(v, frac = 0.5) { return (v.z || 0) + (v.hover || 0) + (v._headTiles ? v._headTiles * frac * 0.9 : frac); }

  _flip(v) { return (v._flipNow || v.visFacing || v.facing || 1) < 0; }   // [CUSTOM] the model's mirroring as drawn

  /** Units-layer depth just behind / in front of a unit's model (its effects draw over it, as in the game; units in
   *  front of it still cover them). */
  _behind(v) { return () => (Number.isFinite(v.root?.zIndex) ? v.root.zIndex - 0.01 : 0); }
  _before(v) { return () => (Number.isFinite(v.root?.zIndex) ? v.root.zIndex + 0.01 : 0); }

  _depthAt(x, y, bias = 0) {
    const cam = this.ctx.cam ? this.ctx.cam() : null;
    return cam ? -cam.depthOf(x, y, 0) * 100 + x * 0.001 + bias : 0;
  }

  /**
   * Whether an attack start effect is built to begin with the attack clip rather than at the strike: every part that
   * draws waits ≥ 0.15 s (安洁莉娜's staff flash 0.3 / 0.4 s, 德克萨斯 0.3 s — 12 of 138). The others open with an
   * instant flash (空弦's 0 s muzzle burst) and still play at the strike.
   */
  _clipStart(doc, name) {
    const c = this._clipStartCache || (this._clipStartCache = new Map());
    const k = doc.key + '/' + name;
    if (c.has(k)) return c.get(k);
    const ds = (doc.prefabs[name]?.nodes || []).filter((n) => n.ps && n.pr?.m_Enabled).map((n) => n.ps.startDelay || 0);
    const v = ds.length > 0 && Math.min(...ds) >= 0.15;
    c.set(k, v);
    return v;
  }

  /** The start effects of one attack (operators without bindings: by name). */
  _attackStarts(doc, skill, dir, back) {
    const out = [];
    const main = pickPrefab(doc, 'start', { skill, dir, back });
    if (main) out.push(main);
    return out;
  }

  /**
   * [CUSTOM 2026-12-08] (owner: "ulpianus s3 leaves a trail of tiles? check with game") A looping skill cast effect the
   * ability stops (not flag 1) stops at its end event (AbilityStandard.Event: 3 ON_CAST_END / 6 ON_ATTACK_FINISH — the
   * end of the ability's clip; 4 / 5 — its strike), as _casts does for attacks: 乌尔比安 S3's ground strip
   * ulpia_skill_03_range_02 (2 → 3, ability AOEAttack, clip Skill_3_Begin) runs while he throws, and stayed on his old
   * tiles until the skill ended once he moved to the anchor. Waits (≤ 1 game s) for the ability's own clip to play; an
   * ability with no clip of its own, or whose clip never shows, keeps the effect until the skill ends (as before).
   */
  _castEnd(view, state, sr, e, n, g, phase) {
    const stop = () => { g.stop(); state.loops = state.loops.filter((it) => it !== g); };
    if (e[3] === 4 || e[3] === 5) { const t = phase === 'swing' ? this._strike(view) : 0; this.pending.push({ t: Math.max(t, 0.05), fn: stop }); return; }
    if (e[3] !== 3 && e[3] !== 6) return;
    const ab = (sr?.abilities || []).find((a) => a.anim && (a.cast || []).some((c) => c[1].includes(n)));
    if (!ab) return;
    let waited = 0;
    // [CUSTOM 2026-12-21] (owner: "exusai (non alter) 's gun spray effect keeps playing on death" — S1, in an outfit) the
    // clip's end is waited for whether or not the skill still runs: an instant skill (能天使 S1, its loop
    // angle_skill_01_start cast on the strike of the attack it charges) has ended before its strike, so the poll gave up
    // at once — the loop, left in a skill state already gone, was never stopped; one more stayed at her muzzle on every
    // activation, and after her death. A unit down or gone ends it now; a skill already over with no clip of its own
    // showing ends it after the wait (nothing else will)
    const poll = () => {
      if (view.destroyed || view.alive === false) { stop(); return; }
      const tr = view?.actor?.spine?.state?.tracks?.[0];
      if (tr?.animation?.name === ab.anim) { this.pending.push({ t: Math.max(this._clipLeft(view) ?? 0, 0.05), fn: stop }); return; }
      if ((waited += 0.05) < 1) this.pending.push({ t: 0.05, fn: poll });
      else if (this.skills.get(view.id) !== state) stop();
    };
    this.pending.push({ t: 0.05, fn: poll });
  }

  /** Seconds from the start of the shooter's attack clip to its strike (game time at the clip's own speed). */
  /** [CUSTOM] Game s left of the clip the unit plays now (its attack clip at the attack's start), else null. */
  _clipLeft(src) {
    const tr = src?.actor?.spine?.state?.tracks?.[0];
    if (!tr || !tr.animation) return null;
    const len = (tr.animationEnd ?? tr.animation.duration) - (tr.animationStart ?? 0);
    if (!(len > 0)) return null;
    const ts = tr.timeScale > 0 ? tr.timeScale : 1;
    const t = tr.loop ? tr.trackTime % len : Math.min(tr.trackTime, len);
    return Math.max(0, len - t) / ts;
  }

  _strike(src) {
    const t = src?.actor?.strikeTime?.();
    return Number.isFinite(t) ? Math.max(0, Math.min(1.5, t)) : 0;
  }

  /**
   * [CUSTOM] b.ev 'swing' (a committed operator attack starts; its strike lands `wind` game s later): the official start
   * effect starts with the clip, advanced so its strike-time parts land on the strike when the clip runs faster than
   * its own speed. attack() then plays no second one.
   */
  /** [CUSTOM] b.ev 'swingCut' (the swing was cancelled before its strike): its next 'atk' is not this swing's. */
  swingCut(src) {
    if (!src) return;
    this.swung.delete(src.id);
    this.turned.delete(src.id);
  }

  swing(src, tgt, wind, melee = false, clip = null) {
    if (!this.enabled || !src || !tgt) return;
    const rec = this._rec(src);
    // [CUSTOM] (owner's report 2026-11-15) a swing naming its clip (an enemy with a melee and a ranged ability — sim ai.js
    // ENEMY_ATTACK_SPLIT: 萨卡兹骸骨拷打者's Combat on Attack, Attack on Attack_2): that clip's ability for this attack —
    // its cast and hit effects (_abilityOf), until the next swing
    const byClip = clip && rec ? (this._base(rec)?.abilities || []).find((a) => a.anim === clip) : null;
    if (byClip) (this.clipAb || (this.clipAb = new Map())).set(src.id, byClip); else this.clipAb?.delete(src.id);
    if (rec) {
      // the game's cast effects that start with the attack (ON_CAST_START) — their own delays run at the clip's speed
      const doc = this._doc(src);
      if (!doc) return;
      const sk = this.skills.get(src.id);
      // [CUSTOM] a swing the sim marks melee (a 领主 on the enemy she blocks): its melee ability's effects
      // [CUSTOM] (owner's report 2026-11-03: 伊内丝 S2's shot cast never showed) a unit with a ranged and a melee ability
      // (伊内丝: Combat + Attack with its projectile) swings the one its attacks use — the ranged one while its shots fly
      // (the last 'atk' kind) —, not the first one listed: her S2 swings played Combat's ines_skill_02_start_02 and the
      // shot's own ines_skill_02_start_01 never came
      const kind0 = this.kinds.get(src.id);
      const shot = !melee && kind0 && kind0 !== 'none' && this.meleeAbility(src, sk ? sk.num : 0) ? this._shotAbility(src, rec, sk ? sk.num : 0, kind0) : null;
      const ab = this._turnOf(src, (melee && this.meleeAbility(src)) || shot || this._abilityOf(src, rec, sk ? sk.num : 0), true);
      this.turned.set(src.id, true);
      const S = this._strike(src);
      // (the previous swing's casts its ability would end: cut with it — see _casts)
      const prevFx = this.swingFx?.get(src.id);
      if (prevFx) { for (const g of prevFx) g.stop(); this.swingFx.delete(src.id); }
      // the clip runs at S / wind (units.js onSwing → spine swing(), clamped to 0.2…6): its effects with it
      const rate = S > 0.05 && wind > 0 ? Math.max(1 / 6, Math.min(5, wind / S)) : 1;
      this._casts(src, tgt, doc, ab, 'swing', { rate });
      this._inputs(src, tgt, doc, ab, 'swing', { rate });
      this.swung.set(src.id, true);
      return;
    }
    const kind = this.kinds.get(src.id);
    if (!kind || kind === 'none') return;   // the first attack (kind not known yet) or melee: attack() plays it
    const doc = this._doc(src);
    if (!doc) return;
    const sk = this.skills.get(src.id);
    const skill = sk ? sk.num : 0;
    const dx = tgt.x - src.x, dy = tgt.y - src.y;
    const dir = Math.abs(dy) > Math.abs(dx) * 1.2 ? (dy > 0 ? 'up' : 'down') : null;
    const back = src.dir === 'UP' || src.info?.dir === 'UP';
    const starts = this._attackStarts(doc, skill, dir, back).filter((p) => this._clipStart(doc, p.name));
    if (!starts.length) return;
    const flip = dx < 0 || (Math.abs(dx) < 1e-6 && this._flip(src));
    const muzzle = src.muzzlePoint ? src.muzzlePoint(this._mz) : null;
    const lead = Math.max(0, this._strike(src) - Math.max(0, wind));   // game seconds, like the effect clock
    for (const start of starts) this._start(src, tgt, kind, doc, start, flip, true, muzzle, lead);
    this.swung.set(src.id, new Set(starts.map((p) => p.name)));
  }

  _start(src, tgt, kind, doc, start, flip, ranged, muzzle, advance = 0) {
    const key = doc.key;
    // the official start effects sit on the weapon: at the model's muzzle bone (ranged; the feet without one) — unless
    // the prefab's root already holds the hand's offset from the feet (阿罗玛's bubbles at (0.48, 0.77))
    // a skill's looping start effect (85 of them: a charged weapon, a stance glow) runs for the whole skill — skill()
    // plays it once — and is not restarted by every attack
    if (start && !(start.grp === 'sk' && start.loopy)) {
      const r0 = doc.prefabs[start.name]?.nodes?.[0]?.t;
      const ownOffset = !!r0 && r0[1] > 0.3;
      const at = (!ownOffset && muzzle) || { x: src.x + (src.hoverX || 0), y: src.y + (src.hoverY || 0), z: (src.z || 0) + (src.hover || 0) };
      const vertical = start.dirs.has('up') || start.dirs.has('down');
      const o = { x: at.x, y: at.y, z: at.z, frame: 'char', flip: vertical ? this._flip(src) : flip, depth: this._before(src) };
      const onBone = !ownOffset && !!muzzle && this._clipStart(doc, start.name);
      if (onBone) {
        // [CUSTOM] (user report 2026-10-15) an effect that runs with the attack clip rides the weapon: it follows the
        // muzzle bone and turns with it through the swing (安洁莉娜's staff flash), mirrored with the model
        // (anchored on the weapon bone, the muzzle's parent: the prefab lays its parts out along the weapon from there)
        o.follow = src; o.muzzle = 'weapon'; o.boneRoll = true; o.flip = this._flip(src);
        const w = src.muzzlePoint(this._mz2 || (this._mz2 = { x: 0, y: 0, z: 0 }), true);
        if (w) { o.x = w.x; o.y = w.y; o.z = w.z; if (Number.isFinite(w.rot)) o.roll = w.rot; }
      } else if (ranged && tgt && !vertical) {
        // a ranged attack's start effect is aimed at the target (it shoots towards it), a melee one faces its side
        o.frame = 'dir';
        o.dir = [(tgt.x + (tgt.hoverX || 0)) - at.x, (tgt.y + (tgt.hoverY || 0)) - at.y, -(this._bodyZ(tgt, 0.5) - at.z)];
      }
      const inst = this.player.play(key, start.name, o);
      if (inst && advance > 0) for (let t = advance; t > 1e-6; t -= 1 / 30) inst.update(Math.min(1 / 30, t));
    }
  }

  /** b.ev 'atk' → true when the official effects replace the generic projectile. */
  attack(src, tgt, kind, round = 0, forced = false) {
    if (!this.enabled || !src) return false;
    const doc = this._doc(src);
    if (!doc) return false;
    const key = doc.key;
    const sk = this.skills.get(src.id);
    const skill = sk ? sk.num : 0;
    const rec = this._rec(src);
    if (rec) return this._attackBound(src, tgt, kind, doc, rec, skill, round, forced);
    const dx = tgt ? tgt.x - src.x : 0, dy = tgt ? tgt.y - src.y : 0;
    const dir = Math.abs(dy) > Math.abs(dx) * 1.2 ? (dy > 0 ? 'up' : 'down') : null;
    const back = src.dir === 'UP' || src.info?.dir === 'UP';
    const starts = this._attackStarts(doc, skill, dir, back);
    const flip = dx < 0 || (Math.abs(dx) < 1e-6 && this._flip(src));
    const ranged = !!kind && kind !== 'none';
    if (kind) this.kinds.set(src.id, kind);
    const muzzle = ranged && src.muzzlePoint ? src.muzzlePoint(this._mz) : null;
    // [CUSTOM] (user report 2026-10-15) a start effect built to begin with the attack clip (_clipStart) is played at the
    // 'swing' that started this attack (swing()), else now, advanced to the strike frame — its delayed parts (安洁莉娜's
    // staff flash, 0.3–0.4 s in) were shown 0.3 s after the shot, hanging mid-way along its path. Others: at the strike
    const done = this.swung.get(src.id);
    this.swung.delete(src.id);
    // [CUSTOM] (user report 2026-10-15) one attack on several targets sends an 'atk' per target in the same frame
    // (空弦's S3 volley): its start effects play once, each target still gets its own projectile
    const again = this.startAt.get(src.id) === this.time;
    this.startAt.set(src.id, this.time);
    if (again) starts.length = 0;
    for (const start of starts) {
      if (done && done.has(start.name)) continue;
      this._start(src, tgt, kind, doc, start, flip, ranged, muzzle, this._clipStart(doc, start.name) ? this._strike(src) : 0);
    }
    if (!tgt || kind === 'none' || !kind) return false;
    const pj = this.projectile(key, skill);
    let trail = pj?.main && doc.prefabs[pj.main] ? { name: pj.main } : null;
    if (!trail && !pj) trail = pickPrefab(doc, 'trail', { skill, dir, back });
    if (trail) {
      const z1 = this._bodyZ(tgt, 0.5);
      const from = muzzle ? [muzzle.x, muzzle.y, muzzle.z] : [(src.x + (src.hoverX || 0)), (src.y + (src.hoverY || 0)), this._bodyZ(src, 0.45)], to = [tgt.x + (tgt.hoverX || 0), tgt.y + (tgt.hoverY || 0), z1];
      const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const sp = this.ctx.projSpeed ? this.ctx.projSpeed(kind) : 12;
      // [CUSTOM] (user report 2026-10-14) at least TRAIL_MIN on screen: a shot at an enemy she blocks (安洁莉娜 on the road)
      // flew ~0.25 tiles — gone within the frame it was fired, so no projectile showed at all
      const dur = Math.min(TRAIL_MAX, Math.max(TRAIL_MIN, dist / (sp || 12) / this._ts()));
      const inst = this.player.play(key, trail.name, {
        x: from[0], y: from[1], z: from[2], frame: 'dir', dir: [to[0] - from[0], to[1] - from[1], -(to[2] - from[2])], loop: true,
        depth: 0, dropRoot: true,
      });
      if (this.debug) this.debug.push({ src: src.id, view: src, feet: [src.x, src.y, src.z || 0], from: from.slice(), muzzle: !!muzzle });
      if (inst) { const tr = { inst, tgt, t: 0, dur, from, to, key, reached: pj?.reached && doc.prefabs[pj.reached] ? pj.reached : null }; inst.opts.depth = () => {
        // [CUSTOM] (user report 2026-10-14) depth from the units, not the muzzle point: the muzzle point sits a
        // tile "behind" her in board y (its height is lifted along the camera's up), so the board-y depth put the shot
        // under 安洁莉娜 and the enemy she blocks — no projectile was seen at all
        const za = src.root?.zIndex, zb = tgt.root?.zIndex;
        if (!Number.isFinite(za) || !Number.isFinite(zb)) return this._depthAt(tr.x ?? from[0], tr.y ?? from[1], 0.02);
        // from just in front of the shooter to the target's depth: in front of a target farther from the camera (or on
        // her own tile: one she blocks), behind one clearly nearer (the shot reaches its back — user report: 安洁莉娜 on
        // row 12 shooting a 萨卡兹大剑手 on row 9 drew the shot over him; on row 9 shooting him on row 10, under him)
        const u = (tr.dur > 0 ? Math.min(1, tr.t / tr.dur) : 1);
        const nearer = tgt.y < src.y - 0.5;
        return za + (zb - za) * u + (nearer ? 0.02 - 0.04 * u : 0.02);
      }; this.trails.push(tr); return true; }
      return false;
    }
    // no projectile in the official attack (splash / blast casters …): the hit effects are drawn at the targets
    const sub = this.ctx.subProf ? this.ctx.subProf(src) : null;
    if (sub && NO_PROJECTILE.has(sub) && (pickPrefab(doc, 'hit', { skill }) || starts.length)) return true;
    return false;
  }

  /** 'atk' for an operator with bindings: its ability's cast effects (those of the cast start when no 'swing' played
   *  them — late, advanced to the strike), the strike's, then its projectile. */
  /** The ability an attack of `kind` uses: the current one — but for a ranged shot of a unit with a melee and a ranged
   *  ability (号角, 灰毫, 仇白, 伊内丝: BlockedMeleeAttack / Combat first, RangedAttack / Attack with the projectile after;
   *  user report 2026-10-17), its mode's ability that fires a projectile. */
  _shotAbility(src, rec, skill, kind) {
    // [CUSTOM] a melee attack ('atk' kind 'none') of a unit with a ranged and a melee ability: the melee one
    if (kind === 'none') { const m = this.meleeAbility(src, skill); if (m) return m; }
    const pick = this._abilityOf(src, rec, skill);
    if (!kind || kind === 'none' || (pick && pick.proj)) return pick;
    const mk = this._modeKey(src, rec, skill);
    const own = ((mk ? rec.modes[mk] : this._base(rec))?.abilities || []).find((a) => a.proj);
    if (own || !isEnemyView(src)) return own || pick;
    // [CUSTOM] an enemy whose mode's attack fires nothing (暴鸰's MockCombat): its ranged attack is the ability that does
    // (its Boomb skill's projectile_bombd) — its skills', then its common abilities'
    const all = [...Object.values(rec.skills || {}).flatMap((s) => s.abilities || []), ...(rec.common || [])];
    return all.find((a) => a.proj) || pick;
  }

  /**
   * [CUSTOM] (user report 2026-10-24) The effects a projectile plays on its target the moment it is fired (EffectBehaviour
   * _effectsToTargetWhenStart — 溯光星源 S3's star falling onto the enemy, halo2_skill_03_trail_01, whose projectile has
   * no flight effect of its own), each once. → how many.
   */
  _targetStart(src, tgt, doc, pj) {
    let n = 0;
    if (!tgt || tgt.destroyed || !pj?.tstarts?.length) return 0;
    for (const name of pj.tstarts) {
      const d = this._docFor(name, doc);
      // [CUSTOM 2026-11-22] (owner: 帝国炮火先兆者's lock beam swung with the operator's facing — up, down, left — instead of
      // its light straight down onto the operator) a projectile that does not turn (its rot 0) leaves its start effect
      // unturned too: on an operator (who turns: Back model, mirrored) placed at the target's spot, neither mirrored nor swapped to a Back version by the target's facing
      const fx0 = d?.prefabs?.[name]?.fx || {};
      const host = pj.rot === 0 && !fx0.rot && !isEnemyView(tgt) ? this._spot(tgt.x + (tgt.hoverX || 0), tgt.y + (tgt.hoverY || 0)) : tgt;
      if (d && this.playFx(host, d, name, { def: 'hit', loop: false })) n++;
    }
    return n;
  }

  /**
   * [CUSTOM] (user report 2026-10-31: 纯烬艾雅法拉 S3's streak falling onto the healed operator never showed) The hit
   * effects of an ally's heal ability that fires nothing (her Skill_3_Loop ability: agoat2_skill_03_hit_01) on the ally it
   * heals, with each 'atk' (each round of her 5-heal burst). A heal lands as a 'heal' event, which draws no official hit
   * (damage() is for 'dmg'), so the ability's hit effects are drawn here. Hostile targets keep theirs from damage().
   */
  _healHits(src, tgt, doc, ab) {
    if (!tgt || tgt.destroyed || isEnemyView(src) || isEnemyView(tgt) || !ab?.hit?.length) return 0;
    let n = 0;
    for (const e of ab.hit) {
      const name = castSlot(e[1], e[0], this._face(src));
      const d = name && this._docFor(name, doc);
      if (d && this.playFx(tgt, d, name, { def: 'hit', loop: false })) n++;
    }
    return n;
  }

  _attackBound(src, tgt, kind, doc, rec, skill, round = 0, forced = false) {
    if (kind) this.kinds.set(src.id, kind);
    const mode = this._mode(rec, skill, src);
    // [CUSTOM] (user request 2026-10-17) a later round of an attack in rounds ('atk' e[5] ≥ 1, sent by the sim at the
    // round's official time): its own projectile, the ability's cast effects being the first round's
    if (round > 0) {
      const ab = this._shotAbility(src, rec, skill, kind);
      if (!tgt || !kind || kind === 'none') return true;
      // ([CUSTOM 2026-11-27] SKILL_SHOT_OWN_PROJ: a later round of such a skill's attack flies its projectile too)
      const own = mode !== this._base(rec) || !skill || this._skillOwnProj(src, skill) ? this._projOf(ab?.proj) : null;
      const pj = own || this._namedProj(src, rec, doc, skill, mode) || this._projOf(ab?.proj);
      const ts = this._targetStart(src, tgt, doc, pj);
      if (pj?.at && !/funnel/.test(ab?.proj || '')) return this._attach(tgt, kind, doc, pj);
      if (pj && !pj.main && !pj.sprite && !pj.reached && (!pj.tstart || ts) && !/funnel/.test(ab?.proj || '')) return true;
      if (!pj && ab && !ab.proj) { this._healHits(src, tgt, doc, ab); return !isEnemyView(src) || ENEMY_NO_PROJECTILE.has(src.info?.defId); }
      if (!(pj?.main && this._docFor(pj.main, doc))) return false;
      const okR = this._launch(src, tgt, kind, this._docFor(pj.main, doc), pj.main, pj.reached, pj.mv, pj.arc);
      if (okR && !isEnemyView(tgt)) this._healShotHit(src, tgt, doc, pj);
      return okR;
    }
    // one attack on several targets sends an 'atk' per target in the same frame: its cast effects play once
    const again = this.startAt.get(src.id) === this.time;
    const ab = this._turnOf(src, this._shotAbility(src, rec, skill, kind), !again && !this.turned.get(src.id));
    this.turned.delete(src.id);
    this.hitFx.set(src.id, ab?.hit || null);
    if (tgt) this.lastBy.set(tgt.id, { src, ab, t: this.time });
    const swung = this.swung.get(src.id);
    this.swung.delete(src.id);
    this.startAt.set(src.id, this.time);
    if (!again) {
      // (late by the clip's strike time — the attack's wind-up already went by; [CUSTOM] (user report 2026-10-24) not an
      // attack the sim made at once, with no wind-up ('atk' e[6]: 信仰搅拌机 S3's counter): its cast effects play from their
      // start — advanced by his attack clip's strike time, its 0.25 s range flash had ended before it appeared)
      if (!swung) this._casts(src, tgt, doc, ab, 'swing', forced ? {} : { lead: this._strike(src) });
      this._casts(src, tgt, doc, ab, 'strike');
      this._inputs(src, tgt, doc, ab, 'strike');
    }
    if (!tgt || !kind || kind === 'none') { if (!again) this._releaseOrbs(src, null); return false; }
    if (!again) this._funnelShot(src, tgt, kind, doc, mode);   // [CUSTOM 2026-11-27] the drone's own shot beside hers
    // the projectile: the ability's (its mode's), else the skill's by name (skills that fire their own: 空弦 S1 / S2)
    // ([CUSTOM 2026-11-27] SKILL_SHOT_OWN_PROJ: the skill prefab ability's own — 莎草 S1)
    const own = mode !== this._base(rec) || !skill || this._skillOwnProj(src, skill) ? this._projOf(ab?.proj) : null;
    const named = own ? null : this._namedProj(src, rec, doc, skill, mode);
    const pj = own || named || this._projOf(ab?.proj);
    // [CUSTOM 2026-11-27] (owner: "the heal arc looks like a fallback but i'm not sure") a chain shot opens its chain on
    // its target: the sim's bounces from there draw the projectile's chain line (chainBounce)
    const chainHeal = tgt ? this._openChain(src, tgt, doc, own || !named ? ab?.proj : named.name) : false;
    if (!again && !(pj?.main && this._docFor(pj.main, doc))) this._releaseOrbs(src, null);   // (nothing of its own flies)
    // an official projectile with nothing to draw (no flight effect, sprite, start or arrival effect: 炽焰… blaze2 S3,
    // whose flare falls from the sky in its hit effect) flies unseen — no generic bolt in its place
    // (the drones' funnel shots are drawn from the funnels themselves: left as they were)
    // (its effects on the target as it is fired play first: then, with nothing that flies, the attack is drawn)
    const ts = this._targetStart(src, tgt, doc, pj);
    // [CUSTOM] (user report 2026-10-27) a projectile placed on its target (AttachToTarget: 帝国炮火先兆者's shell) never
    // flies from the shooter
    if (pj?.at && !/funnel/.test(ab?.proj || '')) { if (!again) this._releaseOrbs(src, null); return this._attach(tgt, kind, doc, pj); }
    if (pj && !pj.main && !pj.sprite && !pj.reached && (!pj.tstart || ts) && !/funnel/.test(ab?.proj || '')) return true;
    // [CUSTOM] (user report 2026-10-17) an official ability with no projectile at all (阿罗玛, 圣聆初雪 S3, 送葬人 — their
    // ability names no _projectileKey and the game has none under their name): nothing flies — its cast and hit effects
    // are the attack. The generic bolt drawn instead was a "weird beam" to every target
    // (an enemy's ranged attack none of its abilities fires a projectile for keeps the generic one: its prefab may name
    // it in a field the bindings do not read — _duoProjectileKey, _projectileKeys)
    if (!pj && ab && !ab.proj) { this._healHits(src, tgt, doc, ab); return !isEnemyView(src) || ENEMY_NO_PROJECTILE.has(src.info?.defId); }
    // [CUSTOM] (owner's report 2026-11-17) a projectile the game draws as a sprite: that sprite flies (_launchSprite)
    if (!pj?.main && pj?.spr && this._launchSprite(src, tgt, kind, pj.spr, pj.arc)) return true;
    if (!(pj?.main && this._docFor(pj.main, doc))) return false;
    const ok = this._launch(src, tgt, kind, this._docFor(pj.main, doc), pj.main, pj.reached, pj.mv, pj.arc);
    if (ok && !chainHeal && tgt && !tgt.isEnemy && !isEnemyView(tgt)) this._healShotHit(src, tgt, doc, pj);
    // [CUSTOM] a 秘术师's stored energies leave with this attack, each from where it was held, at its main target
    if (!again) this._releaseOrbs(src, ok && tgt ? (m) => this._launch(src, tgt, kind, this._docFor(pj.main, doc), pj.main, pj.reached, pj.mv, pj.arc, m) : null);
    // the projectiles fired with it (_additionalProjectile: 跃跃 S2's second glaive, on the mirrored curve)
    if (ok && pj === own) {
      for (const n of ab?.proj2 || []) {
        const p2 = this._projOf(n), d2 = p2?.main && this._docFor(p2.main, doc);
        if (d2) this._launch(src, tgt, kind, d2, p2.main, p2.reached, p2.mv, p2.arc);
      }
    }
    return ok;
  }

  /**
   * [CUSTOM] (user report 2026-10-27: 帝国炮火先兆者 drew a generic mortar) A projectile whose movement is AttachToTarget
   * (_proj `at`: tools/ofx/projmap.py) — GameAssembly AttachToTarget.OnInit sets its position to its target's (or that
   * target's mount point's) and it reaches after _delayToStart: its flight effect plays there (on the target when it
   * follows it, else where the target stood) and its arrival effect when it reaches, the delay later. A shell the sim
   * places itself (attack kind 'mortar': fx 'bombardShell' with `proj`, then 'bombard' where it lands — the sim's own
   * timing, the hit being its) is drawn by shell() / landed() instead. → true (nothing flies from the shooter).
   */
  _attach(tgt, kind, doc, pj) {
    if (kind === 'mortar' || !tgt || tgt.destroyed) return true;
    const [delay = 0, follow = 0] = pj.at;
    const at = follow ? tgt : this._spot(tgt.x, tgt.y);
    const md = pj.main && this._docFor(pj.main, doc);
    const g = md ? this.playFx(at, md, pj.main, { def: follow ? 'hit' : 'foot', loop: true }) : null;   // (until it reaches)
    const rd = pj.reached && this._docFor(pj.reached, doc);
    const reach = () => {
      g?.stop?.();
      if (rd && !(follow && (tgt.destroyed || tgt.alive === false))) this.playFx(follow ? tgt : at, rd, pj.reached, { def: follow ? 'hit' : 'ground', loop: false });
    };
    if (delay > 1e-3) this.pending.push({ t: delay, fn: reach }); else reach();
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-02: “碎铳之簧”'s bouncing bullet was the generic beam) a projectile the sim names by
   * its fx (`proj`: the official key — the 碎铳之簧 B's projectile_enemy_actrpb) flown from `src` to `tgt` with the
   * shooter's own document, its hit effect on the target as it arrives. → false when it has none or is not ready.
   */
  namedShot(src, tgt, projName) {
    if (!this.enabled || !src || !tgt || src === tgt) return false;
    const doc = this._doc(src), pj = this._projOf(projName);
    if (!doc || !pj?.main || !doc.prefabs[pj.main]) return false;
    if (!this.lib.ready(doc.key, pj.main)) { this.lib.prepare(doc.key, pj.main); return false; }
    if (!this._launch(src, tgt, 'enemy', doc, pj.main, pj.reached, pj.mv, pj.arc)) return false;
    const tr = this.trails[this.trails.length - 1];
    if (pj.hit && doc.prefabs[pj.hit] && tr) this.pending.push({ t: tr.dur * this._ts(), fn: () => { if (!tgt.destroyed && tgt.alive !== false) this.playFx(tgt, doc, pj.hit, { def: 'hit', loop: false }); } });
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-02: 节日爵士乐手's fire channel was the generic beam) one tick of a channel the sim
   * draws as a 'beam' fx (its official projectile `projName`: projectile_enemy_cnvsax — main enemy_cnvsax_skill_line_01,
   * a world-space line the game stretches from the caster's muzzle to its target, hit enemy_cnvsax_hit_02): the line is
   * held while ticks keep coming (CHANNEL_HOLD s after the last), its hit plays on the target each tick.
   */
  channelTick(src, tgt, projName) {
    if (!this.enabled || !src || !tgt || src === tgt) return false;
    const doc = this._doc(src), pj = this._projOf(projName);
    if (!doc || !pj?.main || !doc.prefabs[pj.main]) return false;
    if (!this.lib.ready(doc.key, pj.main)) { this.lib.prepare(doc.key, pj.main); if (pj.hit) this.lib.prepare(doc.key, pj.hit); return false; }
    const ch = this.channels || (this.channels = new Map());
    let c = ch.get(src.id);
    if (c && (c.tgt !== tgt || c.inst.dead)) { c.inst.stop?.(); ch.delete(src.id); c = null; }
    if (!c) {
      const mz = this._boneFn(src, 'muzzle');
      const a = [0, 0, 0], b = [0, 0, 0];
      const line = () => {
        const m = mz(this._mz);
        if (m) { a[0] = m.x; a[1] = m.y; a[2] = -m.z; } else { a[0] = (src.x + (src.hoverX || 0)); a[1] = (src.y + (src.hoverY || 0)); a[2] = -this._bodyZ(src, 0.6); }
        b[0] = (tgt.x + (tgt.hoverX || 0)); b[1] = (tgt.y + (tgt.hoverY || 0)); b[2] = -this._bodyZ(tgt, 0.5);
        return [a, b];
      };
      const o = this._placeFx(src, doc, pj.main, { def: 'muzzle', loop: true });
      const inst = this.player.play(doc.key, pj.main, { ...o, loop: true, line });
      if (!inst) return false;
      c = { inst, tgt, last: this.gtime || 0 };
      ch.set(src.id, c);
    }
    c.last = this.gtime || 0;
    if (pj.hit && doc.prefabs[pj.hit]) this.playFx(tgt, doc, pj.hit, { def: 'hit', loop: false });
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-15: 萨卡兹王庭军精锐术师's 死亡之眼 drew the generic beam / burst) its DeathEye channel
   * with the game's own effects (bindings skills.DeathEye: LineAttack — cast enemy_dwlock_skill_start_01 looping on its
   * weapon point, projectile_enemy_dwlock_line's enemy_dwlock_skill_line_01 stretched from its muzzle to the target, hit
   * enemy_dwlock_skill_hit_01 looping on the target; ChargeAttack — projectile_enemy_dwlock_charge, placed on the target,
   * reached enemy_dwlock_skill_hit_02 as the channel bursts). `phase`: 'start' | 'tick' | 'end' (interrupted) | 'burst'.
   * → true when the official effects were found (none of the generic ones are drawn then).
   */
  deathEye(src, tgt, phase) {
    if (!this.enabled || !src) return false;
    const doc = this._doc(src);
    if (!doc || !doc.prefabs[DEATH_EYE.line]) return false;
    const eyes = this.eyes || (this.eyes = new Map());
    const cur = eyes.get(src.id);
    if (phase === 'tick') return true;   // (a damage tick: its sound only — the channel's effects already run)
    if (phase !== 'start') {
      this._eyeGen(src.id, true);
      if (cur) { for (const g of cur.gs) g?.stop?.(); eyes.delete(src.id); }
      if (phase === 'burst' && tgt && !tgt.destroyed && doc.prefabs[DEATH_EYE.burst]) this.playFx(tgt, doc, DEATH_EYE.burst, { def: 'hit', loop: false });
      return true;
    }
    if (!tgt || tgt === src) return false;
    const names = [DEATH_EYE.cast, DEATH_EYE.line, DEATH_EYE.hit, DEATH_EYE.burst];
    if (names.some((n) => doc.prefabs[n] && !this.lib.ready(doc.key, n))) {
      for (const n of names) if (doc.prefabs[n]) this.lib.prepare(doc.key, n);
      // ([CUSTOM] (owner's report 2026-11-17: a beam that never went away) not when the channel ended meanwhile)
      const gen = this._eyeGen(src.id);
      this.pending.push({ t: 0.1, fn: () => { if (this._eyeGen(src.id) === gen && !src.destroyed && src.alive !== false && !tgt.destroyed && tgt.alive !== false) this.deathEye(src, tgt, 'start'); } });
      return true;
    }
    if (cur) for (const g of cur.gs) g?.stop?.();
    const mz = this._boneFn(src, 'muzzle');
    const a = [0, 0, 0], b = [0, 0, 0];
    const line = () => {
      const m = mz(this._mz);
      if (m) { a[0] = m.x; a[1] = m.y; a[2] = -m.z; } else { a[0] = (src.x + (src.hoverX || 0)); a[1] = (src.y + (src.hoverY || 0)); a[2] = -this._bodyZ(src, 0.6); }
      b[0] = (tgt.x + (tgt.hoverX || 0)); b[1] = (tgt.y + (tgt.hoverY || 0)); b[2] = -this._bodyZ(tgt, 0.5);
      return [a, b];
    };
    const o = this._placeFx(src, doc, DEATH_EYE.line, { def: 'muzzle', loop: true });
    const gs = [
      doc.prefabs[DEATH_EYE.cast] ? this.playFx(src, doc, DEATH_EYE.cast, { def: 'muzzle', loop: true }) : null,
      this.player.play(doc.key, DEATH_EYE.line, { ...o, loop: true, line }),
      doc.prefabs[DEATH_EYE.hit] ? this.playFx(tgt, doc, DEATH_EYE.hit, { def: 'hit', loop: true }) : null,
    ].filter(Boolean);
    eyes.set(src.id, { gs, tgt, src });
    return gs.length > 0;
  }

  /** [CUSTOM] Stop the 死亡之眼 effects of caster `id` (its channel ended), whether or not its view is still there. */
  deathEyeStop(id) {
    this._eyeGen(id, true);
    const c = this.eyes?.get(id);
    if (!c) return;
    for (const g of c.gs) g?.stop?.();
    this.eyes.delete(id);
  }

  /** The count of 死亡之眼 channels of caster `id` ended so far (`bump`: one more ended). */
  _eyeGen(id, bump = false) {
    const m = this.eyeGens || (this.eyeGens = new Map());
    const n = (m.get(id) || 0) + (bump ? 1 : 0);
    if (bump) m.set(id, n);
    return n;
  }

  _updateChannels() {
    // (a 死亡之眼 whose caster or target went away: its effects too — [CUSTOM] (owner's report 2026-11-17) the caster's
    // death too: its beam stayed drawn)
    if (this.eyes) for (const [id, c] of this.eyes) if (!c.tgt || c.tgt.destroyed || c.tgt.alive === false || !c.src || c.src.destroyed || c.src.alive === false || c.src.down || c.gs.every((g) => g.dead)) { for (const g of c.gs) g?.stop?.(); this.eyes.delete(id); }
    if (!this.channels) return;
    for (const [id, c] of this.channels) {
      const v = c.tgt;
      if ((this.gtime || 0) - c.last > CHANNEL_HOLD || c.inst.dead || !v || v.destroyed || v.alive === false) { c.inst.stop?.(); this.channels.delete(id); }
    }
  }

  /** Fly a projectile effect from the shooter's muzzle to the target. → true when it plays. */
  _launch(src, tgt, kind, doc, name, reached, mv = null, arc = null, mount = null) {
    // from the game's muzzle point (its bone from the bindings; else the model's muzzle bone) — or `mount` ('spN': a
    // 秘术师's stored energy leaves from the mount point it was held at, _mountPointForProjectiles)
    const muzzle = this._rec(src) ? this._boneFn(src, this._shotMount(src, mount))(this._mz) : src.muzzlePoint ? src.muzzlePoint(this._mz) : null;
    const z1 = this._bodyZ(tgt, 0.5);
    const from = muzzle ? [muzzle.x, muzzle.y, muzzle.z] : [(src.x + (src.hoverX || 0)), (src.y + (src.hoverY || 0)), this._bodyZ(src, 0.45)], to = [tgt.x + (tgt.hoverX || 0), tgt.y + (tgt.hoverY || 0), z1];
    const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const sp = this.ctx.projSpeed ? this.ctx.projSpeed(kind) : 12;
    const dur = Math.min(TRAIL_MAX, Math.max(TRAIL_MIN, dist / (sp || 12) / this._ts()));
    const rev = PROJ_MAIN_LEFT.has(name) ? -1 : 1;
    const lk = leadKey(doc, name);
    const p0 = leadBack(lk, from[0], from[1], from[2], [to[0] - from[0], to[1] - from[1], -(to[2] - from[2])]);
    const inst = this.player.play(doc.key, name, {
      x: p0[0], y: p0[1], z: p0[2], frame: 'dir', dir: [(to[0] - from[0]) * rev, (to[1] - from[1]) * rev, -(to[2] - from[2]) * rev], loop: true,
      depth: 0, dropRoot: true,
    });
    if (!inst) return false;
    // mv[1]: the official projectile comes back to its shooter after reaching (卡涅利安's… 跃跃's boomerang): it flies
    // back to the shooter's muzzle at its return speed (backSp)
    // the way back at the official speed × _comeBackSpeedScale (跃跃: 15 × 0.25 = 3.75 tiles/s — the sim's
    // BOOMERANG_RETURN_SPEED, so the catch shows when the sim catches it)
    const backSp = mv && mv[1] ? (mv[0] > 0 && mv[2] > 0 ? mv[0] * mv[2] : (this.ctx.projSpeed ? this.ctx.projSpeed('boomerangReturn') : 3.75)) : 0;
    // arc: a curved flight (official paracurve: raise height, the other way round, none under the threshold distance)
    const bend = arc && arc[0] && dist >= (arc[2] || 0) ? (arc[1] ? -arc[0] : arc[0]) : 0;
    const tr = { inst, tgt, t: 0, dur, from, to, bend, key: doc.key, reached: reached && doc.prefabs[reached] ? reached : null, back: mv && mv[1] ? src : null, backSp, rev, name, lead: lk };
    // the weapon leaves her hand (the art's held skin hides) until it is caught
    const hh = tr.back && this.held.get(src.id);
    if (hh) { hh.out++; tr.held = hh; this._setHeld(hh, false); }
    inst.opts.depth = () => {
      // (see attack()) from just in front of the shooter to the target's depth; behind a target clearly nearer
      const za = src.root?.zIndex, zb = tgt.root?.zIndex;
      if (!Number.isFinite(za) || !Number.isFinite(zb)) return this._depthAt(tr.x ?? from[0], tr.y ?? from[1], 0.02);
      const u0 = (tr.dur > 0 ? Math.min(1, tr.t / tr.dur) : 1), u = tr.returning ? 1 - u0 : u0;   // on its way back: target → shooter
      const nearer = tgt.y < src.y - 0.5;
      return za + (zb - za) * u + (nearer ? 0.02 - 0.04 * u : 0.02);
    };
    this.trails.push(tr);
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-17: 流星's arrows were white stand-ins) a sprite projectile (PROJ_SPRITE): its sprite
   * flies like an official one (this.trails: from the muzzle, homing, the paracurve), drawn by _drawSprites. False when
   * its art is not extracted (the generic bolt then).
   */
  _launchSprite(src, tgt, kind, spr, arc = null) {
    const art = PROJ_SPRITE_ART[spr[0]];
    const P = this.player.P;
    if (!art || !tgt || !P?.Sprite) return false;
    const tex = this._spriteTex(art[0]);
    if (!tex) return false;
    const muzzle = this._rec(src) ? this._boneFn(src, this._shotMount(src))(this._mz) : src.muzzlePoint ? src.muzzlePoint(this._mz) : null;
    const from = muzzle ? [muzzle.x, muzzle.y, muzzle.z] : [src.x + (src.hoverX || 0), src.y + (src.hoverY || 0), this._bodyZ(src, 0.45)];
    const to = [tgt.x + (tgt.hoverX || 0), tgt.y + (tgt.hoverY || 0), this._bodyZ(tgt, 0.5)];
    const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const sp = this.ctx.projSpeed ? this.ctx.projSpeed(kind) : 12;
    const dur = Math.min(TRAIL_MAX, Math.max(TRAIL_MIN, dist / (sp || 12) / this._ts()));
    const bend = arc && arc[0] && dist >= (arc[2] || 0) ? (arc[1] ? -arc[0] : arc[0]) : 0;
    const sprite = new P.Sprite(tex);
    sprite.anchor.set(0.5);
    sprite.visible = false;
    (this.player.units || this.player.char).addChild(sprite);   // (sorted with the units by its depth, as the player's)
    const inst = {
      opts: { dir: [to[0] - from[0], to[1] - from[1], -(to[2] - from[2])], depth: 0 },
      dead: false, pos: from.slice(), sprite, w: art[1] * spr[1], h: art[2] * spr[1], rot: spr[2],
      move(x, y, z) { this.pos[0] = x; this.pos[1] = y; this.pos[2] = z; },
      kill() { if (this.dead) return; this.dead = true; this.sprite.destroy(); },
      release() { this.kill(); },
    };
    const tr = { inst, tgt, t: 0, dur, from, to, bend, key: null, reached: null, back: null, backSp: 0, rev: 1, name: spr[0] };
    inst.opts.depth = () => {
      const za = src.root?.zIndex, zb = tgt.root?.zIndex;
      if (!Number.isFinite(za) || !Number.isFinite(zb)) return this._depthAt(tr.x ?? from[0], tr.y ?? from[1], 0.02);
      const u = (tr.dur > 0 ? Math.min(1, tr.t / tr.dur) : 1);
      return za + (zb - za) * u + 0.02;
    };
    (this.spriteShots || (this.spriteShots = new Set())).add(inst);
    this.trails.push(tr);
    return true;
  }

  /** The texture of a sprite projectile's art (loaded once). */
  _spriteTex(url) {
    const m = this.spriteTex || (this.spriteTex = new Map());
    if (!m.has(url)) { try { m.set(url, this.player.P.Texture.from(encodeURI(url))); } catch { m.set(url, null); } }
    return m.get(url);
  }

  /**
   * The sprite projectiles this frame: at their point, the sprite's up (its z rotation: the arrow's +x) along the flight
   * as seen, its length along it foreshortened like the flight, its size in tiles at that point's scale.
   */
  _drawSprites(cam) {
    if (!this.spriteShots?.size) return;
    for (const it of this.spriteShots) {
      if (it.dead) { this.spriteShots.delete(it); continue; }
      const [x, y, z] = it.pos, d = it.opts.dir;
      const n = Math.hypot(d[0], d[1], d[2]) || 1, k = 0.25 / n;
      const p = cam.project(x, y, z), q = cam.project(x + d[0] * k, y + d[1] * k, z - d[2] * k);
      const s = p.s || 1, a = Math.atan2(q.y - p.y, q.x - p.x);
      const fore = Math.min(1, Math.hypot(q.x - p.x, q.y - p.y) / (0.25 * s));
      const sp = it.sprite, tw = sp.texture.width || 1, th = sp.texture.height || 1;
      sp.position.set(p.x, p.y);
      sp.rotation = a + ((90 - it.rot) * Math.PI) / 180;
      if (it.rot === 90) sp.scale.set((it.w * s * fore) / tw, (it.h * s) / th);
      else sp.scale.set((it.w * s) / tw, (it.h * s * fore) / th);
      const dz = it.opts.depth;
      sp.zIndex = typeof dz === 'function' ? dz() : dz;
      sp.visible = true;
    }
  }

  /**
   * [CUSTOM] (owner's report 2026-11-17: 黑云 eating the smaller drones had no effect) its 延迟吞噬 (sim fx beam 'devour',
   * enemies/fly.js kitBlackCloud), as its prefab plays it (battle/enm_pfb_28 enemy_9009_acfort Skills/KillOthers): its
   * enemy_acfort_skill_01 on itself from the skill's start to its end (_playOnEvent 2 → _stopOnEvent 3: the skill's `dur`
   * s), and, `delay` s on, the buff it puts on each prey (template enemy_acfort[kill_other]: overrideEffectKey
   * enemy_acfort_trapped) for the buff's time — each stopped early when its unit goes. → whether its effects played.
   */
  devour(src, prey, dur, delay = 0) {
    if (!this.enabled || !src) return false;
    const doc = this._doc(src);
    if (!doc?.prefabs?.enemy_acfort_skill_01) return false;
    const self = this.playFx(src, doc, 'enemy_acfort_skill_01', { def: 'foot', loop: true });
    if (self) { this._timed(src, self, dur); }
    const trap = () => {
      for (const v of prey) {
        if (!v || v.destroyed || v.alive === false) continue;
        const g = this.playFx(v, doc, 'enemy_acfort_trapped', { def: 'foot', loop: true });
        if (g) this._timed(v, g, dur);
      }
    };
    if (delay > 1e-3) this.pending.push({ t: delay, fn: trap }); else trap();
    return !!self;
  }

  /** An effect `g` on `view` stopped after `dur` game s, or as `view` goes (the status-effect sweep, _update). */
  _timed(view, g, dur) {
    const k = `${view.id}:timed:${++this._timedSeq || (this._timedSeq = 1)}`;
    this.statusFx.set(k, g);
    this.pending.push({ t: Math.max(0.05, dur), fn: () => { g.stop(); this.statusFx.delete(k); } });
  }

  /**
   * [CUSTOM] (owner's report 2026-11-17: 黑云's salvo had no effect) one shot of its 全弹发射 (sim fx beam 'fireWeapon':
   * Skills/FireWeapon/Fire, projectile_enemy_acfort_skill): its enemy_acfort_skill_02_start with the first shot, the
   * shot's enemy_acfort_skill_02_trail from its muzzle to the target in `fly` s, its enemy_acfort_skill_02_hit there on
   * arrival (when the sim's damage lands). → whether it was drawn.
   */
  acfortShot(src, tgt, shot = 0, fly = 0) {
    if (!this.enabled || !src || !tgt) return false;
    const doc = this._doc(src);
    if (!doc?.prefabs?.enemy_acfort_skill_02_trail) return false;
    if (shot === 0 && doc.prefabs.enemy_acfort_skill_02_start) this.playFx(src, doc, 'enemy_acfort_skill_02_start', { def: 'muzzle', loop: false, tgt });
    const ok = this._launch(src, tgt, 'acfortShot', doc, 'enemy_acfort_skill_02_trail', null, null, null);
    if (ok) {
      const tr = this.trails[this.trails.length - 1];
      if (tr && fly > 0) tr.dur = Math.max(TRAIL_MIN, fly / this._ts());
      const t = tr ? tr.dur : Math.max(TRAIL_MIN, fly / this._ts());
      this.pending.push({ t, fn: () => { if (!tgt.destroyed && tgt.alive !== false && doc.prefabs.enemy_acfort_skill_02_hit) this.playFx(tgt, doc, 'enemy_acfort_skill_02_hit', { def: 'foot', loop: false }); } });
    }
    return ok;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-17) 黑云's ammo held (sim fx 'acfortAmmo' on: it has SP — template enemy_acfort_vfx:
   * its enemy_acfort_vfx[core] buff with overrideEffectKey enemy_acfort_skill_01_end while SP > 0), looped on it until
   * the salvo empties it (off) or it goes.
   */
  acfortAmmo(view, on) {
    const m = this.ammoFx || (this.ammoFx = new Map());
    const id = view?.id;
    if (id == null) return;
    const cur = m.get(id);
    if (!on || !this.enabled) { if (cur) { cur.stop(); m.delete(id); this.statusFx.delete(`${id}:ammo`); } return; }
    if (cur && !cur.stopped) return;
    const doc = this._doc(view);
    if (!doc?.prefabs?.enemy_acfort_skill_01_end) return;
    const g = this.playFx(view, doc, 'enemy_acfort_skill_01_end', { def: 'foot', loop: true });
    if (!g) return;
    m.set(id, g);
    this.statusFx.set(`${id}:ammo`, g);   // (stopped as it goes: the status-effect sweep)
  }

  /** Show / hide a 回环射手's weapon in hand (its cached model image redrawn). */
  _setHeld(h, on) {
    h.view.actor?.setHeld?.(on);
    h.redraw = 12;  // the next frames' cached model images (render/impostor.js) redrawn: the skeleton shows it next update
  }

  /**
   * [CUSTOM] (user report 2026-10-17) 圣聆初雪's snow (sim fx 'snowTiles': [[row, col, layers], …], the whole field each
   * time): on each tile the game's SnowAccumulation effect for its layers (her charpack: castedTimeThreshold 1 →
   * sbell2_ground_01, 2–4 → _02, 5 → _03), on the ground at the tile's centre, kept until the layers change or the snow
   * goes. `view` may be gone (withdrawn): the snow stays drawn from its own document.
   */
  /**
   * [CUSTOM] (owner's report 2026-11-07) FLAG_FX: a unit's own effect looped while its snapshot flag holds (the arms'
   * invincible ribbon), stopped when it clears or the unit goes. Called every frame.
   * @param {Iterable<object>} views the field's views
   */
  flagFx(views) {
    for (const v of views) {
      const list = FLAG_FX[String(v.info?.defId ?? '')];
      if (!list) continue;
      for (const ff of list) this._flagFx(v, ff);
    }
  }

  _flagFx(v, ff) {
    {
      const k = `${v.id}:flag:${ff.name}`;
      const cur = this.statusFx.get(k);
      const on = this.enabled && !v.destroyed && v.alive !== false && !!(v.flags & UF[ff.flag]);
      if (!on) { if (cur) { cur.stop(); this.statusFx.delete(k); if (ff.icon) this._markIcon(v, ff.icon, false); } return; }
      if (cur) return;
      const doc = this._doc(v);
      if (!doc || !doc.prefabs[ff.name]) return;
      if (!this.lib.ready(doc.key, ff.name)) {
        const rk = `${doc.key}/${ff.name}`;
        const req = this._flagReq || (this._flagReq = new Set());
        if (!req.has(rk)) { req.add(rk); Promise.resolve(this.lib.prepare(doc.key, ff.name)).finally(() => req.delete(rk)); }
        return;
      }
      const g = this.playFx(v, doc, ff.name, { def: 'hit', loop: true, track: true });
      if (g) { this.statusFx.set(k, g); if (ff.icon) this._markIcon(v, ff.icon, true); }
    }
  }

  /** [CUSTOM] (owner's report 2026-11-07) An arm thrown at tile (tx, ty) (ARM_LAUNCH, ARM_LOCKON). → true when drawn. */
  armLaunch(view, tx, ty) {
    if (!this.enabled || !view) return false;
    const name = ARM_LAUNCH[String(view.info?.defId ?? '')];
    const doc = name && this._doc(view);
    if (!doc || !doc.prefabs[name]) return false;
    this.playFx(view, doc, name, { def: 'hit', loop: false });
    if (doc.prefabs[ARM_LOCKON]) {
      const g = this.playFx(this._spot(tx, ty), doc, ARM_LOCKON, { def: 'ground', loop: true });
      if (g) (this.armMarks ||= new Map()).set(view.id, { view, g });
    }
    return true;
  }

  /** The lock-on marks of arms no longer flying (the arm landed, fell or went): ended. Called every frame. */
  _updateArmMarks() {
    if (!this.armMarks) return;
    for (const [id, m] of this.armMarks) if (m.view.destroyed || m.view.alive === false) { m.g.stop(); this.armMarks.delete(id); }
  }

  /** [CUSTOM] (owner's report 2026-11-07) 胄's attack ray: its line effect from 胄's muzzle to the target. → true when drawn. */
  /**
   * [CUSTOM 2026-12-18] (owner: "do them all") A CreateLineEffect of an enemy kit (sim fx 'ofx' with `line`): the effect
   * `name` of `src`'s document drawn from `src`'s muzzle to `tgt`, both followed while it lasts (`dur` s: looped and
   * ended then; else once) — 炎佑's 祛恶之焰 enemy_acloon_skill_loop_1_line. → true when it plays.
   */
  lineFx(src, tgt, name, dur = 0) {
    if (!this.enabled || !src || !tgt || src === tgt || !name) return false;
    const doc = this._doc(src);
    if (!doc || !doc.prefabs[name]) return false;
    if (!this.lib.ready(doc.key, name)) {
      this.lib.prepare(doc.key, name);
      this.pending.push({ t: 0.25, fn: () => { if (!src.destroyed && !tgt.destroyed && this.lib.ready(doc.key, name)) this.lineFx(src, tgt, name, dur); } });
      return true;
    }
    const mz = this._boneFn(src, 'muzzle');
    const a = [0, 0, 0], b = [0, 0, 0];
    const line = () => {
      const m = mz(this._mz);
      if (m) { a[0] = m.x; a[1] = m.y; a[2] = -m.z; } else { a[0] = (src.x + (src.hoverX || 0)); a[1] = (src.y + (src.hoverY || 0)); a[2] = -this._bodyZ(src, 0.6); }
      b[0] = (tgt.x + (tgt.hoverX || 0)); b[1] = (tgt.y + (tgt.hoverY || 0)); b[2] = -this._bodyZ(tgt, 0.5);
      return [a, b];
    };
    const loop = dur > 0;
    const o = this._placeFx(src, doc, name, { def: 'muzzle', loop });
    const g = this.player.play(doc.key, name, { ...o, loop, line });
    if (g && loop) this.pending.push({ t: dur, fn: () => g.stop() });
    return g || false;
  }

  helmLine(src, tgt) {
    if (!this.enabled || !src || !tgt || src === tgt) return false;
    const doc = this._doc(src);
    if (!doc || !doc.prefabs[HELM_LINE]) return false;
    if (!this.lib.ready(doc.key, HELM_LINE)) { this.lib.prepare(doc.key, HELM_LINE); return false; }
    const mz = this._boneFn(src, 'muzzle');
    const a = [0, 0, 0], b = [0, 0, 0];
    const line = () => {
      const m = mz(this._mz);
      if (m) { a[0] = m.x; a[1] = m.y; a[2] = -m.z; } else { a[0] = (src.x + (src.hoverX || 0)); a[1] = (src.y + (src.hoverY || 0)); a[2] = -this._bodyZ(src, 0.6); }
      b[0] = (tgt.x + (tgt.hoverX || 0)); b[1] = (tgt.y + (tgt.hoverY || 0)); b[2] = -this._bodyZ(tgt, 0.5);
      return [a, b];
    };
    const o = this._placeFx(src, doc, HELM_LINE, { def: 'muzzle', loop: false });
    return !!this.player.play(doc.key, HELM_LINE, { ...o, loop: false, line });
  }

  /**
   * [CUSTOM] (owner's report 2026-11-07) Units drawn as an effect only (EFFECT_BODY): while such a unit is up its body
   * effect loops on it, following it and turned toward where it moves (view.ofxBody keeps the diamond away); when it
   * goes, its landing effect plays where it was. Called every frame.
   * @param {Iterable<object>} views the field's views
   */
  /**
   * [CUSTOM] (owner's report 2026-11-15: "the missile … flies to the space above [the operator] and explodes once it is
   * above") a 刺胄之弹's launch point and target tile (sim fx 'shell'): the flying body (a FLY unit, drawn at its hover)
   * comes down along its flight onto the target — its height eased from the hover at the launch to the ground at the
   * tile, where the sim lands it (effectBodies: the body's `lift`).
   */
  shellAim(id, x0, y0, tx, ty) {
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    (this.aims || (this.aims = new Map())).set(id, { x0: Number.isFinite(x0) ? x0 : null, y0: Number.isFinite(y0) ? y0 : null, tx, ty });
  }

  effectBodies(views) {
    const on = this.bodies || (this.bodies = new Map());
    const seen = new Set();
    for (const v of views) {
      const eb = EFFECT_BODY[String(v.info?.defId ?? '')];
      if (!eb) continue;
      const live = this.enabled && !v.destroyed && v.alive !== false;
      let b = on.get(v.id);
      if (live) {
        seen.add(v.id);
        if (!b) {
          const doc = this.lib.doc(eb.doc);
          if (!doc || !this.lib.ready(eb.doc, eb.body)) { if (!doc) this.lib.load(eb.doc); else this.lib.prepare(eb.doc, eb.body); continue; }
          b = { v, eb, x: v.x, y: v.y, x0: v.x, y0: v.y, g: null, dir: null };
          const g = this.playFx(v, doc, eb.body, { def: 'hit', loop: true, track: true });
          if (!g) continue;
          b.g = g;
          on.set(v.id, b);
          v.ofxBody = true;
        }
        // (its aim: the hover comes off over the flight — at the target it is at the ground, where it lands; set once the
        // aim is known, which may come a frame after the body)
        const aim = !b.aimed && this.aims?.get(v.id);
        if (aim) {
          b.aimed = true;
          const sx = aim.x0 ?? v.x, sy = aim.y0 ?? v.y;
          const total = Math.hypot(aim.tx - sx, aim.ty - sy);
          const lift = () => {
            const left = Math.hypot(aim.tx - v.x, aim.ty - v.y);
            const k = total > 1e-6 ? Math.max(0, Math.min(1, left / total)) : 0;
            return -(v.hover || 0) * (1 - k);
          };
          for (const it of b.g.insts || []) if (it.opts) { const l0 = typeof it.opts.lift === 'number' ? it.opts.lift : 0; it.opts.lift = () => l0 + lift(); }
        }
        // (turned toward its travel.) [CUSTOM] (owner's report 2026-11-11 "opfor: armor's missle attack is jittering, and
        // not aiming at the operator its heading for correctly") the missile flies a straight line to the tile it was
        // fired at (sim kitShell stepToward), so its heading is the line from where it appeared to where it is now — the
        // frame-to-frame step of a 0.45-tile/s flight is a few thousandths of a tile, mostly the interpolation's noise,
        // and turned it every frame. Set once it has moved a little, then only when the heading really changes: by more
        // than 2°, and more than a 0.02-tile wobble can tilt the line this long (so it settles as it flies).
        const dx = v.x - b.x0, dy = v.y - b.y0, d = Math.hypot(dx, dy);
        if (d > 0.05) {
          const a = Math.atan2(dy, dx);
          if (b.dir == null || Math.abs(Math.atan2(Math.sin(a - b.dir), Math.cos(a - b.dir))) > Math.max(0.035, 0.02 / d)) {
            b.dir = a;
            for (const it of b.g.insts || []) { if (it.opts) it.opts.frame = 'dir'; it.setDir?.([Math.cos(a), Math.sin(a), 0]); }
          }
        }
        b.x = v.x; b.y = v.y;
      }
    }
    for (const [id, b] of on) {
      if (seen.has(id)) continue;
      b.g?.stop();
      on.delete(id);
      this.aims?.delete(id);
      b.v.ofxBody = false;
      const doc = this.lib.doc(b.eb.doc);
      if (doc && b.eb.land && doc.prefabs[b.eb.land] && this.enabled) this.playFx(this._spot(b.x, b.y), doc, b.eb.land, { def: 'ground', loop: false });
    }
  }

  /** [CUSTOM 2026-12-09] A 心烛 the sim lit (fx 'candle': `id` the candle, `of` the enemy it copies, `by` 隐德来希). */
  candleLink(id, of, by) {
    if (id == null) return;
    (this.candleLinks || (this.candleLinks = new Map())).set(id, { of: of ?? null, by: by ?? null });
  }

  /**
   * [CUSTOM 2026-12-09] (owner: "Entelechias candle didn't show. It's just a diamond") 隐德来希 S3's 心烛 (enemy_5601_entlec:
   * its battle prefab, enm_pfb_23, holds an EmptyAnimator — no model of its own) is drawn by effects alone, from her
   * document (her outfit's swaps included: _doc of her view): etlchi_s3[to_enemy] gives it entlec_effect, whose
   * overrideEffectKey etlchi_skill_03_ghosting_01 (the candle and its flame) loops on it, and whose CreateLineEffect draws
   * etlchi_skill_03_line_01 between it and the enemy it copies. When it goes, the ghosting effect's finish spawner plays
   * etlchi_skill_03_ghosting_01_end, and the line's (_finishIfEitherOfOwnersNotAliveOrReborn) its _endEffect
   * etlchi_skill_03_ghosting_02 — both where the candle stood (the line's end mount: CreateLineEffect _useHostAsTarget, the
   * host being the candle). No diamond while the candle shows. Called every frame.
   */
  candleFx(views) {
    const on = this.candles || (this.candles = new Map());
    const seen = new Set();
    const list = views instanceof Map ? views : null;
    const all = list ? [...list.values()] : [...views];
    const byId = (id) => (id == null ? null : (list ? list.get(id) : all.find((x) => x.id === id)) || null);
    for (const v of all) {
      if (String(v.info?.defId ?? '') !== CANDLE_ENEMY) continue;
      if (!this.enabled || v.destroyed || v.alive === false) continue;
      seen.add(v.id);
      let c = on.get(v.id);
      const link = this.candleLinks?.get(v.id) || null;
      if (!c) {
        const owner = byId(link?.by);
        const doc = owner && !owner.destroyed ? this._doc(owner) : this.lib.doc(CANDLE_FX.doc);
        if (!doc) { if (!owner) this.lib.load(CANDLE_FX.doc); continue; }
        const names = [CANDLE_FX.body, CANDLE_FX.line, CANDLE_FX.end, CANDLE_FX.out].filter((n) => doc.prefabs[n]);
        if (!doc.prefabs[CANDLE_FX.body]) continue;
        if (names.some((n) => !this.lib.ready(doc.key, n))) { for (const n of names) this.lib.prepare(doc.key, n); continue; }
        const g = this.playFx(v, doc, CANDLE_FX.body, { def: 'ground', loop: true, hold: true });
        if (!g) continue;
        c = { v, doc, g, line: null, tgt: null, x: v.x, y: v.y };
        on.set(v.id, c);
        v.ofxBody = true;
      }
      c.x = v.x; c.y = v.y;
      // the line to the enemy it copies, while that enemy is up (the line finishes with either of its ends)
      const tgt = byId(link?.of);
      const up = tgt && !tgt.destroyed && tgt.alive !== false;
      if (c.line && (!up || c.tgt !== tgt)) { c.line.stop(); c.line = null; c.tgt = null; }
      if (!c.line && up && c.doc.prefabs[CANDLE_FX.line]) {
        const a = [0, 0, 0], b = [0, 0, 0];
        const line = () => {
          a[0] = tgt.x + (tgt.hoverX || 0); a[1] = tgt.y + (tgt.hoverY || 0); a[2] = -this._bodyZ(tgt, 0.5);
          b[0] = v.x + (v.hoverX || 0); b[1] = v.y + (v.hoverY || 0); b[2] = -this._bodyZ(v, 0.5);
          return [a, b];
        };
        const o = this._placeFx(v, c.doc, CANDLE_FX.line, { def: 'hit', loop: true });
        c.line = this.player.play(c.doc.key, CANDLE_FX.line, { ...o, loop: true, line }) || null;
        c.tgt = c.line ? tgt : null;
      }
    }
    for (const [id, c] of on) {
      if (seen.has(id)) continue;
      c.g?.stop();
      c.line?.stop();
      on.delete(id);
      this.candleLinks?.delete(id);
      c.v.ofxBody = false;
      if (!this.enabled) continue;
      const spot = this._spot(c.x, c.y);
      for (const n of [CANDLE_FX.end, CANDLE_FX.out]) if (c.doc.prefabs[n]) this.playFx(spot, c.doc, n, { def: 'ground', loop: false });
    }
  }

  /**
   * [CUSTOM] (owner's report 2026-11-08: "civilight eterna orbs are not showing … I see a smudgy white thing, this thing
   * orbits around her even after death. the real orbs should be ball shapes orbiting around her when she's alive, and
   * gone when she dies") 魔王's 「微尘」 (b.snap `motes` → view.motes { n, wide }): each one her talent's own mote
   * projectile (projectile_chr_cetsyr_talent → its flying body cetsyr_trail_01, the glowing ball), looped and circling
   * her — n evenly spread, MOTE_PERIOD s a turn, MOTE_ORBIT_TILES (S2: the wide one) — while she lives; none once she
   * is down. (The ring drew her model's C_Eff_Moire_B region before: a moiré shading patch, not a mote.)
   */
  moteFx(views) {
    const on = this.motes || (this.motes = new Map());
    const seen = new Set();
    for (const v of views) {
      const st = v.motes;
      if (!st || !(st.n > 0)) continue;
      const live = this.enabled && !v.destroyed && v.alive !== false && !v.remove;
      if (!live) continue;
      // [CUSTOM 2026-12-10] (owner: "theres three little somthings flying around her, i think that is the orb for this
      // outfit, ours still uses default outfit's orbs during s3") the mote of the skill she is running — her talent's
      // projectile_chr_cetsyr_talent_s2 / _s3 fly cetsyr_skill_02_trail_01 / cetsyr_skill_03_trail_01 (_proj.json), the
      // others cetsyr_trail_01 — through her own document (_doc: an outfit's swapped copy, 「悼词」's _epoque#50 balls)
      const sn = this.skills?.get(v.id)?.num;
      const name = MOTE_FX.bySkill[sn] || MOTE_FX.name;
      const own = this._doc ? this._doc(v) : null;
      const doc = own && own.prefabs?.[name] ? own : this.lib.doc(MOTE_FX.doc);
      const dk = doc ? doc.key || MOTE_FX.doc : MOTE_FX.doc;
      if (!doc || !this.lib.ready(dk, name)) { if (!doc) this.lib.load(MOTE_FX.doc); else this.lib.prepare(dk, name); continue; }
      seen.add(v.id);
      let m = on.get(v.id);
      if (m && m.v === v && m.name && m.name !== `${dk}/${name}`) { for (const g of m.gs) g?.stop(); m.gs = []; }
      if (!m || m.v !== v) { if (m) for (const g of m.gs) g?.stop(); m = { v, gs: [], phase: 0, t: this.time }; on.set(v.id, m); }
      m.name = `${dk}/${name}`;
      // [CUSTOM] (owner's report 2026-11-14: one orb that went through operators) one orb per slot of her orbit that the sim
      // has out (b.snap `motes` total / mask / ang), at the sim's angle: an orb vanishes where it touched an operator
      const total = st.total > 0 ? Math.min(MOTE_MAX_FX, st.total) : Math.min(MOTE_MAX_FX, Math.floor(st.n));
      const mask = st.total > 0 ? st.mask : (1 << total) - 1;
      if (m.gs.length !== total) { for (const g of m.gs) g?.stop(); m.gs = new Array(total).fill(null); }
      for (let k = 0; k < total; k++) {
        const want = !!(mask & (1 << k));
        if (!want && m.gs[k]) { m.gs[k].stop(); m.gs[k] = null; }
        if (want && !m.gs[k]) m.gs[k] = this.playFx(v, doc, name, { def: 'hit', loop: true, track: true }) || null;
      }
      const gnow = this.gtime || 0;
      if (st.total > 0 && m.src !== st) { m.src = st; m.phase = st.ang; }   // (a new snapshot: the sim's angle)
      else m.phase = (m.phase + (gnow - (m.gt ?? gnow)) * (Math.PI * 2) / MOTE_PERIOD_FX) % (Math.PI * 2);
      m.gt = gnow;
      const r = st.wide ? MOTE_ORBIT_FX.wide : MOTE_ORBIT_FX.normal;
      // [CUSTOM] (owner's report 2026-11-14: the orbs did not orbit right) each orb in front of her model on the near half
      // of its ring and behind it on the far half (by the camera's depth of its spot against hers) — all drawn in front
      // before, the ring read as a flat circle on her
      const cam = this.ctx.cam ? this.ctx.cam() : null;
      const herD = cam?.depthOf ? cam.depthOf(v.x, v.y, 0) : 0;
      // [CUSTOM 2026-11-23] (owner's report: "the orbs are not centered on her … a perspective offset bug") the ring centred
      // where her body is DRAWN at the orbs' height (units.js bodyPoint: the perspective drift of a straight lift undone,
      // as the effects at her hit point are) — the ring's centre was her feet's spot lifted straight up, which the
      // perspective camera drew off to the side of her model, more so the farther she stood from the screen's centre
      let drift = null;
      // (moved here each frame, at the height it was placed at above her: her hit point)
      m.gs.forEach((g, i) => {
        if (!g) return;
        const a = m.phase + (i * Math.PI * 2) / total;
        for (const it of g.insts || []) {
          if (!it.opts) continue;
          if (it.moteLift == null) it.moteLift = -(it.anchor?.[2] ?? 0) - (v.z || 0);
          it.follow = null;
          it.opts.dx = Math.cos(a) * r; it.opts.dy = Math.sin(a) * r;
          // [CUSTOM 2026-12-10] (owner: "default the crystal is always upright, but outfit orbits spin, the same side always
          // faces her, like the moon orbits the earth. they also have different angles when they spawn in") an orb is her
          // talent's projectile flying her ring, turned to its travel as a projectile is (frame 'dir': the ring's tangent,
          // the way the angle grows) — 「悼词」's rose and its trail keep one side to her and come in at the angle of their
          // spot on the ring; the default crystal is drawn facing the camera whichever way it flies, so it stays upright
          if (it.opts.frame !== 'dir') it.opts.frame = 'dir';
          if (it.moteA !== a) { it.moteA = a; it.setDir?.([-Math.sin(a), Math.cos(a), 0]); }
          if (drift === null) {
            // (her hit point's height as _placeFx takes it — the model's HitPoint, else a share of its height — then drawn)
            let bp = null;
            if (typeof v.bodyPoint === 'function') {
              const base = (v.z || 0) + (v.hover || 0), pz = this._pointZ(v, 'hit');
              bp = v.bodyPoint((pz != null ? pz : this._bodyZ(v, 0.5)) - base, m.bp || (m.bp = {}));
            }
            drift = bp ? { x: bp.x - (v.x + (v.hoverX || 0)), z: bp.z - ((v.z || 0) + it.moteLift) } : { x: 0, z: 0 };
          }
          const ox = v.x + it.opts.dx, oy = v.y + it.opts.dy;
          it.moteBehind = cam?.depthOf ? cam.depthOf(ox, oy, 0) > herD : it.opts.dy < 0;
          if (!it.moteDepth) it.opts.depth = it.moteDepth = () => (Number.isFinite(v.root?.zIndex) ? v.root.zIndex + (it.moteBehind ? -0.01 : 0.01) : 0);
          it.move?.(ox + drift.x, oy, (v.z || 0) + it.moteLift + drift.z);
        }
      });
    }
    for (const [id, m] of on) {
      if (seen.has(id)) continue;
      for (const g of m.gs) g?.stop();
      on.delete(id);
    }
  }

  /**
   * [CUSTOM] (owner's report 2026-11-07) A pulse of 刺胄之弹's zone (sim fx 'explode' kind 'helmShell' on the 3×3 at
   * (x, y)): the zone's ground effect once at its first pulse, kept for the pulses' span (`span` game s), and the pulse's
   * hit on each unit standing in it (`units`). → true when drawn (the generic blast is left out).
   */
  helmPulse(x, y, span, units) {
    if (!this.enabled) return false;
    const eb = EFFECT_BODY.enemy_9016_acstmr;
    const doc = this.lib.doc(eb.doc);
    if (!doc || !doc.prefabs[eb.zone]) { this.lib.load(eb.doc); return false; }
    this.helmZones ||= new Map();
    const key = `${Math.round(x)},${Math.round(y)}`;
    const z = this.helmZones.get(key);
    if (!z || this.time > z.until) {
      const g = this.playFx(this._spot(x, y), doc, eb.zone, { def: 'ground', loop: true });
      if (g) {
        const until = this.time + Math.max(1, span) / this._ts();
        this.helmZones.set(key, { until, g });
        this.pending.push({ t: Math.max(1, span), fn: () => { g.stop(); if (this.helmZones.get(key)?.g === g) this.helmZones.delete(key); } });
      }
    }
    if (doc.prefabs[eb.hit]) for (const u of units || []) if (u && !u.destroyed) this.playFx(u, doc, eb.hit, { def: 'hit', loop: false });
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-07) Each elite piece of the preparation board (a prep view: `prep`, `golden`) loops the
   * game's elite mark GOLDEN_FX at its feet; it stops once the piece is not one any more (sold, merged away, the battle's
   * views) or effects are off. view.ofxGolden tells units.js to leave out our own gold glow meanwhile. Called every frame.
   * @param {Iterable<object>} views the field's views
   */
  goldenFx(views) {
    const doc = this.lib.doc(GOLDEN_FX.doc);
    const ready = doc && this.lib.ready(GOLDEN_FX.doc, GOLDEN_FX.name);
    let want = false;
    for (const v of views) {
      const k = v.id + ':golden';
      const cur = this.statusFx.get(k);
      const on = this.enabled && v.prep && v.golden && !v.isEnemy && !v.destroyed && v.alive !== false;
      if (!on) { if (cur) { cur.stop(); this.statusFx.delete(k); } if (v.ofxGolden) v.ofxGolden = false; continue; }
      want = true;
      if (cur) continue;
      if (!ready) continue;
      // [CUSTOM] (owner's decision 2026-11-22, a deliberate deviation: "make the effect stick to the operator") `planar`:
      // the prefab stands 0.43 tiles in front of the model (towards the camera), so in the game too it slides outwards
      // from the screen centre the farther the piece is from it; drawn in the model's own plane it stays on the piece
      const g = this.playFx(v, doc, GOLDEN_FX.name, { def: 'foot', loop: true, atFeet: true, planar: true });
      if (g) { this.statusFx.set(k, g); v.ofxGolden = true; }
    }
    // (its document and textures: asked for once an elite piece is up, then tried again each frame until in)
    if (want && !ready && !this._goldenReq) {
      this._goldenReq = true;
      Promise.resolve(doc ? this.lib.prepare(GOLDEN_FX.doc, GOLDEN_FX.name) : this.lib.load(GOLDEN_FX.doc)).finally(() => { this._goldenReq = false; });
    }
  }

  /**
   * [CUSTOM] (owner's report 2026-11-06) 隐匿 / 迷彩: each unit whose snapshot carries UF.STEALTH loops its own effect
   * (STEALTH_FX: an enemy by its id or base id, an operator by its effect key) at its feet while the bit holds; it ends
   * when the bit clears or the unit goes. Our 'stealth' status icon steps aside while it plays. Called every frame.
   * @param {Iterable<object>} views the field's unit views
   */
  stealthFx(views, stage = null) {
    const wait = this._stealthWait || (this._stealthWait = new Set());
    const smog = this._smogTiles(stage);
    for (const v of views) {
      const k = v.id + ':stealth';
      const cur = this.statusFx.get(k);
      const on = this.enabled && !v.destroyed && v.alive !== false && !!(v.flags & UF.STEALTH);
      if (!on) { if (cur) { cur.stop(); this.statusFx.delete(k); this._markIcon(v, 'stealth', false); } continue; }
      // [CUSTOM 2026-11-26] (owner: "the clip I sent shows a dark fog over siracusa operators … every unit and token that
      // has stealth plays a stealth effect") the effect the buff hiding it names comes first (b.snap `sfx`: the Siracusa
      // bond, 伪装服, the 清明 / 堂皇 veil, 暴雨, 归溟幽灵鲨's BEA-Y, …); a different one replaces the playing one
      const named = typeof v.sfx === 'string' && v.sfx ? v.sfx : null;
      // ([CUSTOM 2026-11-27] compared with the one playing, also when that one came from the table below)
      if (cur && named && (cur._stealthFx || cur._stealthName) && (cur._stealthFx || cur._stealthName) !== named) {
        cur.stop(); this.statusFx.delete(k); continue;   // (the new one starts next frame)
      }
      if (cur || wait.has(k)) continue;
      let name = named;
      if (name) { /* named by its buff */ } else if (enemyModelView(v)) {
        for (const id of [v.info?.defId, v.info?.spine]) {
          if (typeof id !== 'string') continue;
          name = STEALTH_FX[id] || STEALTH_FX[id.split('_').slice(0, 3).join('_')] || null;
          if (name) break;
        }
      } else {
        const key = this._key(v);
        name = key && !key.startsWith('enemy_') ? STEALTH_FX[key] || null : null;
        // [CUSTOM] (owner's report 2026-11-25: the 排气格栅's effect on the operators it hides was missing) an ally on a
        // tile_smog: the tile's buff tile_smog (abnormal flag 9 隐匿) wears overrideEffectKey common_invisible_02 (the
        // stage scene's (r,c)#tile_smog Tile._buffs, level_act2autochess_m03.ab; the tile's targetSide 1 = allies)
        if (!name && smog.size && smog.has(`${Math.round(v.y)},${Math.round(v.x)}`)) name = SMOG_FX;
      }
      // [CUSTOM 2026-11-26] (owner: "Check those stealth units for official effects") a unit whose stealth buff names no
      // effect shows none, as in the game (STEALTH_FX: the audit of every source)
      if (!name) continue;
      const own = this._doc(v);
      const d = this._docFor(name, own);
      if (!d || !this.lib.ready(d.key, name)) {
        // (its documents loading: tried again in a quarter second)
        if (d) this.lib.prepare(d.key, name);
        wait.add(k);
        this.pending.push({ t: 0.25, fn: () => wait.delete(k) });
        continue;
      }
      // [CUSTOM 2026-11-27] (owner: "Check if the newly implemented stealth effects from earlier are drawn correctly. Remember
      // our models are drawn slightly larger") held on the unit (c.hold) whatever the installed prefab says: every stealth
      // prefab's _holdByOwner is 1 in the bundles (common_invisible, common_buff_micai_01, zebra_buff_01), and held it follows
      // the unit and wraps our larger model as the game's wraps its own (BONE_FX_SCALE, ×1.16 — _placeFx). common_buff_micai_01
      // and zebra_buff_01 had been installed without their settings (no `fx`): drawn at the game's size, at the feet, left
      // behind by a moving unit. Its ColorModifier tints the model meanwhile (STEALTH_TINT → view.ofxTint, units.js).
      // ([CUSTOM 2026-12-01] `stand`: a ground-spawned one — the 排气格栅's veil — is drawn over its unit, not under: _placeFx)
      const g = this.playFx(v, d, name, { def: 'foot', loop: true, atFeet: true, keepAlpha: true, hold: true, stand: true });
      if (g) {
        g._stealthName = named; g._stealthFx = name;
        v.ofxTint = STEALTH_TINT[name]?.tint ?? null;
        v.ofxModelAlpha = STEALTH_TINT[name]?.alpha ?? null;   // ([CUSTOM 2026-11-27] its alpha too, owner: "if the game does 89% then do it")
        this.statusFx.set(k, g); this._markIcon(v, 'stealth', true);
      }
    }
  }

  /**
   * [CUSTOM 2026-12-01] (owner, with a video of the game: "The wolf token also has heads based on how many lives it has …
   * outfit and default, we only have fallback dots") 伺夜's 狼群: one spectral wolf head beside the wolf for every 狼影
   * beyond the wolf itself (b.snap `wolves` [left, max]: the view's `wolves`; render/vfx/wiring.js WOLF_BUFFS — the
   * client's holders are the pack's wolves less one) — head i (1, 2) is the looping vigil_token_sub_start_<i> (head_birth
   * with its eye, flow and glow; fx loop 1) while left ≥ i + 1, and when that 狼影 is lost the head goes and
   * vigil_token_sub_die_<i> plays once. An outfit's own heads through _swapFx (sk_vigil …_epoque#27). Held on the wolf, so
   * they follow it. Called every frame; the heads end with the wolf. The diamonds under the bars stay (units.js).
   * @param {Iterable<object>} views the field's unit views
   */
  wolfHeadsFx(views) {
    for (const v of views) {
      const w = v.wolves;
      const has = Array.isArray(w) && w.length >= 2 && !v.isEnemy;
      if (!has && !v._wolfHeads) continue;
      const alive = this.enabled && has && !v.destroyed && v.alive !== false;
      const heads = alive ? Math.max(0, Math.min(2, (Number(w[0]) | 0) - 1)) : 0;
      const cur = v._wolfHeads || (v._wolfHeads = [null, null]);
      for (let i = 0; i < 2; i++) {
        const want = i < heads;
        const k = `${v.id}:wolfhead${i + 1}`;
        const g = this.statusFx.get(k);
        if (!want) {
          if (g) {
            g.stop(); this.statusFx.delete(k);
            // a 狼影 lost (not the wolf gone, nor the effects switched off): its head's death
            if (alive && cur[i]) this.playFx(v, this._wolfDoc(v), `vigil_token_sub_die_${i + 1}`, { def: 'foot', loop: false, hold: true });
          }
          cur[i] = false;
          continue;
        }
        if (g && !g.stopped) { cur[i] = true; continue; }
        const own = this._wolfDoc(v);
        const name = `vigil_token_sub_start_${i + 1}`;
        if (!own || !this._docFor(name, own)) continue;   // (its document still loading: tried next frame)
        const ng = this.playFx(v, own, name, { def: 'foot', loop: true, hold: true });
        if (ng) { this.statusFx.set(k, ng); cur[i] = true; }
      }
      if (!has) v._wolfHeads = null;
    }
  }

  /**
   * [CUSTOM 2026-12-02] (owner: "theres no heads just the placeholder dots") the document the 狼群's heads are played
   * from: the wolf's own (_doc), else 伺夜's — the bindings name no document for token_10028_vigil_wolf (its effects are
   * vigil_token_* in vigil.json), so _doc gave null and wolfHeadsFx never started a head — with the outfit's swaps when
   * the wolf wears one (its skin record's fx.effects: 叙拉古的彼面's pixel heads, …_epoque#27). null while loading.
   */
  _wolfDoc(v) {
    const own = this._doc(v);
    if (own) return own;
    const doc = this.lib.doc('vigil');
    if (!doc) { this.lib.load('vigil'); return null; }
    const map = this._skin(v)?.fx?.effects;
    return map ? this._skinDoc(v, doc, map) : doc;
  }

  /**
   * [CUSTOM 2026-11-26] (owner: "the operator facing away from wind has a atk up symbol on top of them, also one for facing
   * wind decreasing") 气流 (act2 m01's blowers): an operator whose ATK the airflow raises (snapshot UF.AIR_UP: deployed facing
   * the way it blows) loops the game's golden wind_buff_02 over its head — crossed swords and a rising arrow —, one it lowers
   * (UF.AIR_DOWN: facing into it) the red wind_buff_01 — crossed swords and a falling arrow (battle/prefabs/effects/wind.ab, exported
   * as the document 'wind'; their spawn point HEAD_POINT). A sideways operator gets neither, as its ATK is untouched. Each
   * ends with its bit or the unit. Called every frame.
   * @param {Iterable<object>} views the field's unit views
   */
  airflowFx(views) {
    const doc = this.lib.doc(AIRFLOW_FX.doc);
    let want = null;
    for (const v of views) {
      const k = v.id + ':airflow';
      const cur = this.statusFx.get(k);
      const f = v.flags | 0;
      const name = this.enabled && !v.isEnemy && !v.destroyed && v.alive !== false && !v.down
        ? (f & UF.AIR_UP ? AIRFLOW_FX.up : f & UF.AIR_DOWN ? AIRFLOW_FX.down : null) : null;
      if (cur && cur.fxName !== name) { cur.stop(); this.statusFx.delete(k); this._markIcon(v, 'airflow', false); }
      if (!name || this.statusFx.has(k)) continue;
      if (!doc || !this.lib.ready(AIRFLOW_FX.doc, name)) { want = name; continue; }
      // [CUSTOM 2026-11-28] (owner: "atk up status on operators … seems kind of offset randomly") held on the unit in the
      // status mark slot over its bars as the other head marks are (_placeFx `hold` + `icon`: statusIconPoint, solved each
      // frame) — the prefab's own hold 0 left it at the world point solved once as it spawned, which drifted off the model
      // as soon as the camera moved (the prep → battle framing, a zoom) or the model settled after its landing; and never
      // mirrored with the model (`noFlip`: its rotate type is NONE — mirrored, a facing-left operator's arrow and swords
      // swapped sides)
      const g = this.playFx(v, doc, name, { def: 'head', loop: true, icon: true, hold: true, noFlip: true });
      if (g) { g.fxName = name; this.statusFx.set(k, g); this._markIcon(v, 'airflow', true); }
    }
    // (its document and textures: asked for once an operator stands in the airflow, then tried again each frame until in)
    if (want && !this._airflowReq) {
      this._airflowReq = true;
      Promise.resolve(doc ? this.lib.prepare(AIRFLOW_FX.doc, want) : this.lib.load(AIRFLOW_FX.doc)).finally(() => { this._airflowReq = false; });
    }
  }

  /** The stage's tile_smog tiles ('r,c'), kept per stage record. */
  _smogTiles(stage) {
    if (!stage || !Array.isArray(stage.rows)) return this._smog?.set || EMPTY_SET;
    if (this._smog?.stage === stage) return this._smog.set;
    const keys = new Set(Object.entries(stage.tiles || {}).filter(([, t]) => t?.tileKey === 'tile_smog').map(([ch]) => ch));
    const set = new Set();
    if (keys.size) stage.rows.forEach((line, r) => { for (let c = 0; c < (line?.length || 0); c++) if (keys.has(line[c])) set.add(`${r},${c}`); });
    this._smog = { stage, set };
    return set;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-06: the swamp tiles lacked the game's effect) every tile_mire of the stage plays its
   * own effect, as the game's tile does (the scene's (r,c)#tile_mire objects: Tile._effect "mapeff_mud_ground_01",
   * pkgrps/btl_pfb_fx_mapeff_4.ab, exported as the document mapeff_mud): the rippling mud sheet (reed_mud_ground_02,
   * Disturb(CustomData)) and its bubbles, looping on the tile for as long as the board is up. Called every frame:
   * placed once per stage and clear() (the board's tiles do not change within a battle or a prep).
   * @param {{ id?: string, rows?: string[], tiles?: object }|null} stage data/stages.json entry
   */
  mireTiles(stage) {
    const gen = this.gen || 0;
    const key = stage?.id || null;
    if (this.mire && this.mire.key === key && this.mire.gen === gen && this.mire.done) return;
    if (this.mire && (this.mire.key !== key || this.mire.gen !== gen)) { for (const i of this.mire.insts) i?.stop?.(); this.mire = null; }
    if (!this.enabled || !key || !Array.isArray(stage.rows)) return;
    const st = this.mire || (this.mire = { key, gen, insts: [], done: false, wait: 0 });
    if (st.wait > 0) return;
    const mire = new Set(Object.entries(stage.tiles || {}).filter(([, t]) => t?.tileKey === 'tile_mire').map(([ch]) => ch));
    const at = [];
    stage.rows.forEach((line, r) => { for (let c = 0; c < (line?.length || 0); c++) if (mire.has(line[c])) at.push([r, c]); });
    if (!at.length) { st.done = true; return; }
    const doc = this.lib.doc(MIRE_FX.doc);
    if (!doc || !this.lib.ready(MIRE_FX.doc, MIRE_FX.name)) {
      if (!doc) this.lib.load(MIRE_FX.doc); else this.lib.prepare(MIRE_FX.doc, MIRE_FX.name);
      st.wait = 1; this.pending.push({ t: 0.25, fn: () => { st.wait = 0; } });
      return;
    }
    if (!doc.prefabs[MIRE_FX.name]) { st.done = true; return; }
    for (const [r, c] of at) {
      const inst = this.player.play(MIRE_FX.doc, MIRE_FX.name, { x: c, y: r, z: this._groundZ(c, r), frame: 'map', loop: true, dropRoot: true, depth: this._depthAt(c, r, 0.004) });
      if (inst) st.insts.push(inst);
    }
    st.done = true;
  }

  /**
   * [CUSTOM 2026-11-26] Each drawn blower (render/tiles.js blowers: { row, col, dir }) loops the game's airflow BLOWER_FX on
   * its tile, turned along its lane (blowerWindRot); it ends when the blower is no longer drawn or effects are off.
   * Called every frame. → whether the official airflow is playing (the field's own streaks then step aside).
   * @param {Array<{row:number,col:number,dir:string}>} blowers
   */
  blowerWind(blowers) {
    const gen = this.gen || 0;
    const st = this.wind && this.wind.gen === gen ? this.wind : (this.wind = { gen, insts: new Map(), wait: 0 });
    const want = new Map();
    if (this.enabled) for (const b of blowers || []) if (b && Number.isInteger(b.row) && Number.isInteger(b.col)) want.set(`${b.row},${b.col},${b.dir}`, b);
    for (const [k, inst] of st.insts) if (!want.has(k)) { inst?.stop?.(); st.insts.delete(k); }
    if (!want.size) return false;
    const doc = this.lib.doc(BLOWER_FX.doc);
    if (!doc || !this.lib.ready(BLOWER_FX.doc, BLOWER_FX.name)) {
      if (st.wait <= 0) {
        if (!doc) this.lib.load(BLOWER_FX.doc); else this.lib.prepare(BLOWER_FX.doc, BLOWER_FX.name);
        st.wait = 1; this.pending.push({ t: 0.25, fn: () => { st.wait = 0; } });
      }
      return st.insts.size > 0;
    }
    if (!doc.prefabs[BLOWER_FX.name]) return false;
    for (const [k, b] of want) {
      if (st.insts.has(k)) continue;
      const inst = this.player.play(BLOWER_FX.doc, BLOWER_FX.name, { x: b.col, y: b.row, z: this._groundZ(b.col, b.row), frame: 'map',
        rot: blowerWindRot(b.dir), loop: true, dropRoot: true, depth: this._depthAt(b.col, b.row, 0.004) });
      if (inst) { if (b.dir === 'UP' || b.dir === 'DOWN') laneWind(inst); st.insts.set(k, inst); }
    }
    return st.insts.size > 0;
  }

  snowTiles(view, id, tiles) {
    this.snowLast = { view, id, tiles };
    const cur = this.snow.get(id) || new Map();
    this.snow.set(id, cur);
    const want = new Map();
    for (const t of Array.isArray(tiles) ? tiles : []) {
      const [r, c, L] = t.map(Number);
      if (!(L > 0) || !Number.isFinite(r) || !Number.isFinite(c)) continue;
      want.set(r * 100 + c, { r, c, name: L >= 5 ? 'sbell2_ground_03' : L >= 2 ? 'sbell2_ground_02' : 'sbell2_ground_01' });
    }
    for (const [k, s] of cur) {
      const w = want.get(k);
      if (!w || w.name !== s.name) { s.inst?.stop(); cur.delete(k); }
    }
    if (!this.enabled) return;
    const doc = this.lib.doc('sbell2');
    if (!doc) { this.lib.load('sbell2'); this.pending.push({ t: 0.25, fn: () => this.snowTiles(view, id, tiles) }); return; }
    let later = false;
    for (const [k, w] of want) {
      if (cur.has(k) || !doc.prefabs[w.name]) continue;
      if (!this.lib.ready('sbell2', w.name)) { this.lib.prepare('sbell2', w.name); later = true; continue; }
      const inst = this.player.play('sbell2', w.name, { x: w.c, y: w.r, z: this._groundZ(w.c, w.r), frame: 'map', loop: true, depth: this._depthAt(w.c, w.r, 0.004) });
      if (inst) cur.set(k, { name: w.name, inst }); else later = true;
    }
    // (textures still loading: again shortly, with the newest tiles)
    if (later) { this.snowLast = { view, id, tiles }; this.pending.push({ t: 0.25, fn: () => { const l = this.snowLast; if (l && l.id === id) this.snowTiles(l.view, l.id, l.tiles); } }); }
  }

  /**
   * The board's height at tile (c, r) (its top in the map frame, 0 on a flat map): the ground a tile effect lies on.
   * [CUSTOM] (owner's report 2026-11-17: 余 S3's fire wall drew under some tiles on one map, further off on the far rows
   * than the near ones) the tile effects were laid at height 0 — under a raised tile's top, hidden by it (the board's depth
   * test) and drifted by the perspective camera — instead of on it.
   */
  _groundZ(c, r) {
    const h = this.ctx?.heightAt ? this.ctx.heightAt(Math.round(r), Math.round(c)) : 0;
    return Number.isFinite(h) ? h : 0;
  }

  /**
   * [CUSTOM] sim fx 'firewall' (余 S3: a line of tiles through his tile — axis 'col' | 'row' — across the field): the
   * official field effect his skill's buff creates (bindings `made`, a source prefab with fx.grid) laid on each tile of
   * the line — its piece by the line's direction (vertical: the world-right / -left look by his facing; horizontal),
   * the ends' pieces at the field's edges, shifted by the official offset toward his facing — for as long as the skill
   * runs. → true when drawn (the generic wall is skipped then).
   */
  firewall(view, x, y, axis, rect) {
    if (!this.enabled || !view) return false;
    const doc = this._doc(view);
    const sr = doc && this._skillRec(view, this._skillNum(view));
    let root = null, rdoc = null;
    for (const n of sr?.made || []) {
      const d = this._docFor(n, doc), g = d?.prefabs[n]?.fx?.grid;
      const gd = g && this._docFor(g, d);
      if (gd?.prefabs[g]?.fx?.gridp) { root = gd.prefabs[g].fx.gridp; rdoc = gd; break; }
    }
    if (!root) return false;
    const tiles = wallTiles(x, y, axis === 'row' ? 'row' : 'col', rect);
    if (!tiles.length) return false;
    const [hz, vr, vl, hlEnd, hrEnd, vluEnd, vldEnd, vruEnd, vrdEnd, , , off] = root;
    const f = this._face(view);   // 0 UP 1 RIGHT 2 DOWN 3 LEFT
    const vertical = axis !== 'row';
    // the official offset toward his facing (YuS3EffectWithEdgeBehaviour: LEFT −, else +; a row: DOWN −, UP +)
    const dx = vertical ? (f === 3 ? -off : off) : 0;
    const dy = vertical ? 0 : (f === 0 ? off : f === 2 ? -off : 0);
    // [CUSTOM] (owner's report 2026-11-18: "Yu's firewall is split at the top") as the official controller lays it
    // (YuS3EffectBehaviour / WithEdgeBehaviour, render/vfx/yuwall.js): the vertical art by the wall's side of the camera
    // (_effectVerticalWhenAtWorldRight / Left: x > the camera's x — each piece leans with the perspective on its side),
    // not his facing — the other side's art leaned against it and the flames parted from their glow at the top; the
    // line's own piece on every tile of it, and the end caps on the tiles just past its ends (Down before the first row,
    // Up after the last; Left / Right for a row), not in place of its end tiles
    const cam = this.ctx.cam ? this.ctx.cam() : null;
    const camX = cam?.position?.().x;
    const lineC = tiles[0][1];
    const right = (lineC + dx) > (Number.isFinite(camX) ? camX : 10);
    const rs = tiles.map((t) => t[0]), cs = tiles.map((t) => t[1]);
    const r0 = Math.min(...rs), r1 = Math.max(...rs), c0 = Math.min(...cs), c1 = Math.max(...cs);
    const insts = [];
    const put = (name, r, c) => {
      if (!name || !rdoc.prefabs[name]) return;
      // the pieces are built in the map's own axes (x col, y row, −z up: the ground glow flat on the tile, the flames
      // standing 2.2 tiles tall), sorted with the units at their tile; a cap past the field's edge stands at the height of
      // the end tile beside it
      const zr = Math.max(r0, Math.min(r1, r)), zc = Math.max(c0, Math.min(c1, c));
      // ([CUSTOM 2026-11-28] (owner: "her s3 effect isn't correctly placed") dropRoot: the controller sets each piece's
      // position (YuS3EffectBehaviour), so a piece's own root position is not kept — 春日's pieces were saved off their
      // origin, yu_skill3_range_01_r_nian#12 6 tiles along x, yu_skill3_range_01_nian#12 2: her wall stood that far aside;
      // the base pieces' roots are at 0)
      const it = this.player.play(rdoc.key, name, { x: c + dx, y: r + dy, z: this._groundZ(zc, zr), frame: 'map', stand: true, loop: true, dropRoot: true, depth: this._depthAt(c + dx, r + dy, 0.005) });
      if (it) insts.push(it);
    };
    const main = vertical ? (right ? vr : vl) : hz;
    for (const [r, c] of tiles) put(main, r, c);
    if (vertical) {
      put(right ? vrdEnd : vldEnd, r0 - 1, lineC);
      put(right ? vruEnd : vluEnd, r1 + 1, lineC);
    } else {
      put(hlEnd, tiles[0][0], c0 - 1);
      put(hrEnd, tiles[0][0], c1 + 1);
    }
    if (!insts.length) return false;
    const st = this.skills.get(view.id);
    const g = { insts, stop() { for (const i of insts) i.stop(); } };
    if (st?.loops) st.loops.push(g); else (this.walls || (this.walls = new Map())).set(view.id, g);
    return true;
  }

  /** The hit effects of an ability's on-hit target buffs (a buff with none of its own takes the one the same buff
   *  carries in another mode, its base mode first — 水月's talent names it in his T1 mode). */
  _tbuffHits(rec, ab) {
    const out = [];
    for (const b of ab?.tbuffs || []) {
      let n = b[3];
      if (!n) {
        const base = this._base(rec);
        for (const m of [base, ...Object.values(rec.modes || {})]) {
          for (const a of m?.abilities || []) {
            const o = (a.tbuffs || []).find((x) => x[0] === b[0] && x[3]);
            if (o) { n = o[3]; break; }
          }
          if (n) break;
        }
      }
      if (n) out.push(n);
    }
    return out;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-02) the game's own mark of an abnormal state is drawn (STATUS_FX): our status icon
   * for it is hidden (units.js _iconKeys, view.ofxIcons) — the game shows no other.
   */
  _markIcon(view, key, on) {
    const s = view.ofxIcons || (view.ofxIcons = new Set());
    if (on) s.add(key); else s.delete(key);
  }

  /**
   * [CUSTOM] b.ev 'status' (a status starts / ends on a unit): the effect of the on-hit target buff that reports it
   * (水月 S2's binding tentacles: mizuki_s_2[unmovable] → bind) shows on the unit while it lasts — the buff of its last
   * attacker's ability that hit it; else the effect the skill of the unit that put it on (`src`) gives other units.
   */
  /**
   * [CUSTOM 2026-12-05] An enemy's sim telegraph `d` ({ kind, id, dur }) at (x, y): the game's own effects for it
   * (ENEMY_TELEGRAPH_FX). → true when the table lists it (the generic telegraph is then left out), effects or none.
   */
  enemyTelegraph(view, d, x, y, type = 'telegraph') {
    const rule = d && ENEMY_TELEGRAPH_FX[type === 'telegraph' ? d.kind : type + ':' + d.kind];
    if (!rule || !this.enabled) return false;
    if (rule.none || !view || view.destroyed) return true;
    const doc = this._doc(view);
    if (!doc) { this._docReady(view).then((dd) => { if (dd && !view.destroyed && view.alive !== false) this.enemyTelegraph(view, d, x, y, type); }); return true; }
    const at = rule.at === 'spot' && Number.isFinite(x) && Number.isFinite(y) ? this._spot(x, y) : view;
    for (const nm of rule.fx) {
      const dd = this._docFor(nm, doc);
      if (!dd) continue;
      const g = this.playFx(at, dd, nm, { def: rule.at === 'spot' ? 'ground' : 'foot', loop: !!rule.loop });
      if (g && rule.loop) this.pending.push({ t: Math.max(0.1, Number(d.dur) || 0), fn: () => g.stop() });
    }
    return true;
  }

  /**
   * [CUSTOM 2026-12-05] A sim status standing for an enemy mode (STATUS_MODE_FX): the mode's effects while it holds, the
   * listed ones as it ends. → true when it is one.
   */
  statusMode(view, key, on) {
    const rule = STATUS_MODE_FX[key];
    if (!rule || !view || !isEnemyView(view) || !this._rec(view)?.modes?.[rule.mode]) return false;
    if (on) { this.enemyMode(view, rule.mode); return true; }
    const base = this._rec(view)?.baseMode || this._rec(view)?.modeOrder?.[0] || 'Default';
    this.enemyMode(view, base);
    const doc = this._doc(view);
    if (doc && this.enabled && !view.destroyed && view.alive !== false) for (const nm of rule.end || []) { const dd = this._docFor(nm, doc); if (dd) this.playFx(view, dd, nm, { def: 'foot', loop: false }); }
    return true;
  }

  /**
   * [CUSTOM 2026-12-05] A burst landed on `view` (sim fx 'burst' { element }): the game's one-shot effects of that element
   * on that side (ELEM_BURST_HIT). → true when the game draws this burst (its hit, its looped effect or 麻痹's mark):
   * the generic element burst is then left out.
   */
  elemBurst(view, element) {
    if (!this.enabled || !view || view.destroyed) return false;
    const side = isEnemyView(view) ? 'enemy' : 'ally';
    const hits = ELEM_BURST_HIT[element]?.[side] || [];
    for (const nm of hits) this._oneShot(view, nm);
    if (hits.length) return true;
    return element === 'burn' || element === 'neural';   // (an operator's burn: buff_burn on burnBurst; an enemy's neural: 麻痹)
  }

  /**
   * [CUSTOM 2026-12-05] (owner: "does s1 have a projectile when she heals ally") An ability of the unit's own bindings that
   * the sim plays outside an attack — 琳琅诗怀雅 S1's HealAlly (mode S1: cast swire2_skill_01_start at her, hit
   * swire2_skill_01_hit on the ally; no projectile — the bindings give her none but S3's): `part` 'cast' plays its cast
   * effects on `view` as the heal starts (sim fx 'coinHeal'), 'hit' its hit effects on `tgt` as it lands (sim fx 'coin',
   * the heal) — that heal's generic glow then stays off (_healOwn). → true when something was played.
   */
  abilityFx(view, modeName, abilityName, part, tgt = null) {
    if (!this.enabled || !view || view.destroyed) return false;
    const rec = this._rec(view), doc = this._doc(view);
    const ab = rec?.modes?.[modeName]?.abilities?.find((a) => a.name === abilityName);
    if (!ab || !doc) return false;
    if (part === 'hit') {
      const n = this._healHits(view, tgt, doc, ab);
      if (n) this._healOwn(tgt, 0.5);
      return n > 0;
    }
    return this._casts(view, tgt, doc, ab, 'swing') > 0;
  }

  /** A one-shot effect of the common / buff documents on `view` at its own spawn point, waiting for its file if need be. */
  _oneShot(view, nm, tries = 0) {
    const dk = this._docKey(nm), d = this.lib.doc(dk);
    if (d && this.lib.ready(dk, nm)) { if (d.prefabs?.[nm]) this.playFx(view, d, nm, { def: 'hit', loop: false }); return; }
    if (!d) this.lib.load(dk); else this.lib.prepare(dk, nm);
    if (tries * FX_POLL < FX_WAIT_ONESHOT) this.pending.push({ t: FX_POLL, fn: () => { if (!view.destroyed && view.alive !== false) this._oneShot(view, nm, tries + 1); } });
  }

  /**
   * [CUSTOM 2026-12-05] 麻痹's stacks on `view` (sim 'tfx' palsy[stack]): its lightning mark (PALSY_FX) for that many,
   * none at 0. → true (the game draws it).
   */
  palsy(view, stacks) {
    if (!view) return false;
    const k = view.id + ':palsy[stack]', cur = this.statusFx.get(k);
    const n = Math.max(0, Math.min(PALSY_FX.length, Math.floor(Number(stacks) || 0)));
    if (cur && cur.palsyN === n) return true;
    if (cur) { cur.stop(); this.statusFx.delete(k); }
    if (!n || !this.enabled) { this._markIcon(view, 'palsy', false); return true; }
    const nm = PALSY_FX[n - 1], dk = this._docKey(nm), d = this.lib.doc(dk);
    if (!d || !this.lib.ready(dk, nm)) {
      if (!d) this.lib.load(dk); else this.lib.prepare(dk, nm);
      this.pending.push({ t: 0.25, fn: () => { if (!view.destroyed && view.alive !== false && (this._palsyWant?.get(view.id) ?? 0) === n) this.palsy(view, n); } });
      (this._palsyWant || (this._palsyWant = new Map())).set(view.id, n);
      return true;
    }
    (this._palsyWant || (this._palsyWant = new Map())).set(view.id, n);
    const g = d.prefabs?.[nm] ? this.playFx(view, d, nm, { def: 'head', loop: true }) : null;
    if (g) { g.palsyN = n; this.statusFx.set(k, g); this._markIcon(view, 'palsy', true); }
    return true;
  }

  /** [CUSTOM 2026-12-05] A 麻痹 stack stopped `view`'s attack (sim fx 'palsy'): PALSY_HIT_FX. → whether it plays. */
  palsyHit(view) {
    if (!this.enabled || !view || view.destroyed) return false;
    this._oneShot(view, PALSY_HIT_FX);
    return true;
  }

  status(view, key, on, src = null, bySkill = false) {
    if (!view || !key) return;
    if (STATUS_MODE_FX[key] && this.statusMode(view, key, on)) return;
    const k = view.id + ':' + key;
    const cur = this.statusFx.get(k);
    if (!on) { if (cur) { cur.stop(); this.statusFx.delete(k); this._markIcon(view, key, false); } return; }
    if (!this.enabled || cur || view.down) return;   // ([CUSTOM 2026-12-20] none on a downed operator: update)
    let name = null, by = null;
    const last = this.lastBy.get(view.id);
    if (last && this.time - last.t <= 1 && last.src && !last.src.destroyed) {
      const b = (last.ab?.tbuffs || []).find((x) => x[2] === key && x[1]);
      if (b) { name = b[1]; by = last.src; }
    }
    // a buff an operator's running skill puts on another unit (sim: the status's source): the effect the skill's buffs
    // give other units (bindings `others`, from the buff templates — 刺玫 S2's thorns on the ally she protects)
    // (on its caster too when it is a buff of that skill — sim status 6th field: 刺玫 S2 picking herself)
    if (!name && src && (src !== view || bySkill) && !src.destroyed) {
      const o = this._skillRec(src, this._skillNum(src))?.others;
      if (o && o.length) { name = o[0]; by = src; }
    }
    if (!name && src && !src.destroyed) {
      const m = KIT_STATUS_FX.find(([p]) => key === p || (p.endsWith(':') && key.startsWith(p)));
      if (m) { name = m[1]; by = src; }
    }
    // [CUSTOM 2026-12-05] an element burst's looped effect (ELEM_STATUS_FX), by the unit's side
    if (!name && ELEM_STATUS_FX[key]) {
      const nm = ELEM_STATUS_FX[key][isEnemyView(view) ? 'enemy' : 'ally'];
      if (!nm) return;
      const dk = this._docKey(nm), d = this.lib.doc(dk);
      if (!d || !this.lib.ready(dk, nm)) {
        if (!d) this.lib.load(dk); else this.lib.prepare(dk, nm);
        if (!this._statusWait.has(k)) {
          this._statusWait.add(k);
          this.pending.push({ t: 0.25, fn: () => { this._statusWait.delete(k); if (view.statuses?.has(key) && !view.destroyed && view.alive !== false) this.status(view, key, true, src, bySkill); } });
        }
        return;
      }
      const g = d.prefabs?.[nm] ? this.playFx(view, d, nm, { def: 'hit', loop: true }) : null;
      if (g) { this.statusFx.set(k, g); this._markIcon(view, key, true); }
      return;
    }
    // [CUSTOM 2026-11-22] a status whose effect is in an enemy's document (DOC_STATUS_FX: 咸鳞汁推荐者's zone buff)
    if (!name && DOC_STATUS_FX[key]) {
      const [dk, nm] = DOC_STATUS_FX[key];
      const d = this.lib.doc(dk);
      if (!d || !this.lib.ready(dk, nm)) {
        if (!d) this.lib.load(dk); else this.lib.prepare(dk, nm);
        if (!this._statusWait.has(k)) {
          this._statusWait.add(k);
          this.pending.push({ t: 0.25, fn: () => { this._statusWait.delete(k); if (view.statuses?.has(key) && !view.destroyed && view.alive !== false) this.status(view, key, true, src, bySkill); } });
        }
        return;
      }
      // [CUSTOM 2026-12-05] (owner: "its placed wrong positions on some units") a HEAD mark (活性源石's
      // common_acute_infection_buff_01, _spawnLocation 4) stands over the HP bar as the buff.ab head marks do (c.icon):
      // the model's own head point sat it on the face or chest of some units
      const pf = d.prefabs?.[nm];
      const g = pf ? this.playFx(view, d, nm, { def: 'foot', loop: true, icon: pf.fx?.loc === 4 }) : null;
      if (g) { this.statusFx.set(k, g); this._markIcon(view, key, true); }
      return;
    }
    // the game's own status effect (effects/buff.ab) for an abnormal state no buff names one for: the stars of a stun,
    // the sleep bubble, the frost of 寒冷, the ice of 冻结, the seal of 沉默
    if (!name && STATUS_FX[key]) {
      name = STATUS_FX[key];
      const d = this.lib.doc('buff');
      if (!d || !this.lib.ready('buff', name)) {
        if (!d) this.lib.load('buff'); else this.lib.prepare('buff', name);
        if (!this._statusWait.has(k)) {
          this._statusWait.add(k);
          this.pending.push({ t: 0.25, fn: () => { this._statusWait.delete(k); if (view.statuses?.has(key) && !view.destroyed && view.alive !== false) this.status(view, key, true, src, bySkill); } });
        }
        return;
      }
      const g = this.playFx(view, d, name, { def: 'foot', loop: true, icon: true });
      if (g) { this.statusFx.set(k, g); this._markIcon(view, key, true); }
      return;
    }
    const doc = name && this._doc(by);
    const d = doc && this._docFor(name, doc);
    if (!d) return;
    const g = this.playFx(view, d, name, { def: 'foot', loop: true });
    if (g) this.statusFx.set(k, g);
  }

  /**
   * [CUSTOM] (user report 2026-10-23) A talent buff another unit's attack put on this one ('tfx' with its source): the
   * effect the source's talent gives what it hits (bindings `talentHitFx` [buffKey, effect]) loops on it while it holds —
   * 深巡's 细胞活性抑制剂 udflow_t_1, the electric haze udflow_debuff_01 at the poisoned enemy's feet. Read from the
   * source's own effects (it may have left the field since: then nothing new starts, a running one still stops).
   */
  _talentHit(view, key, stacks, src) {
    const k = view.id + ':h:' + key;
    const cur = this.statusFx.get(k);
    if (!(stacks > 0)) { if (cur) { cur.stop(); this.statusFx.delete(k); } return; }
    if (cur || !this.enabled || src.destroyed) return;
    const rec = this._rec(src), doc = rec && this._doc(src);
    if (!doc) {
      const dk = this._key(src);
      if (dk && !this._statusWait.has(k)) {
        this._statusWait.add(k);
        Promise.all([this.lib.load(dk), this.bindReady]).then(() => {
          this._statusWait.delete(k);
          if (!view.destroyed && view.alive !== false && this._rec(src) && this._doc(src)) this._talentHit(view, key, stacks, src);
        });
      }
      return;
    }
    // [CUSTOM] (owner's report 2026-11-13: 御4's boosted enemies showed nothing) an enemy's aura talent buff on the units it
    // reaches (sim enemyAura / allyAura `official`): the effect its own talent names (bindings talentFx — 御4's
    // defdrn_t_defup → defdrn_buff_01_self, 寒霜's frostd_t_attack_speed_down → firstar_skill_01_buff)
    const eff = (rec.talentHitFx || []).find((x) => x[0] === key)?.[1]
      ?? (isEnemyView(src) ? (rec.talentFx || []).find((x) => x[0] === key)?.[1] : null)
      // ([CUSTOM 2026-12-03] a skill buff the game puts on the skill's targets, TARGET_BUFF_FX: its mode's buff effect)
      ?? (TARGET_BUFF_FX.has(key) ? Object.values(rec.modes || {}).flatMap((m) => m.buffs || []).find((x) => x[0] === key)?.[1] : null);
    const d = eff && this._docFor(eff, doc);
    if (!d) return;
    if (!this.lib.ready(d.key, eff)) {
      this.lib.prepare(d.key, eff);
      if (!this._statusWait.has(k)) {
        this._statusWait.add(k);
        this.pending.push({ t: 0.25, fn: () => { this._statusWait.delete(k); if (!view.destroyed && view.alive !== false) this._talentHit(view, key, stacks, src); } });
      }
      return;
    }
    const g = this.playFx(view, d, eff, { def: 'foot', loop: true });
    if (g) this.statusFx.set(k, g);
  }

  /**
   * [CUSTOM] (user report 2026-10-17) A talent buff the sim reports by its official key (b.ev 'tfx': unit, key, stacks,
   * maxStacks; 0 stacks = gone): the effects the game's talent shows on its owner (bindings `talentFx` [buffKey, effect,
   * cond]) loop while it holds — those of the buff itself, and those its template adds once the stack count is at the cap
   * (cond 'max': 夕's 化境 sword glow dusk_buff_03_start from the first stack, the glow with its trail dusk_buff_03_start_02
   * at the cap; her 点睛 summon still to come: dusk_buff_04_start).
   */
  talent(view, key, stacks, max, src = null) {
    if (!view || !key) return;
    if (src && src !== view) return this._talentHit(view, key, stacks, src);
    // [CUSTOM] (2026-11-13) the end of a buff another unit's talent put on this one, its source gone meanwhile (御4 killed:
    // its DEF buff runs out on the enemies it boosted, 'tfx' 0 naming a source no longer on the field) — its effect too
    if (!(stacks > 0)) { const hk = view.id + ':h:' + key, g = this.statusFx.get(hk); if (g) { g.stop(); this.statusFx.delete(hk); } }
    // the latest state per talent: a report that comes before the operator's effects are loaded (her deployment) is
    // applied once they are
    const sk = view.id + ':' + String(key).split('[')[0];
    (this.talentState || (this.talentState = new Map())).set(sk, [key, stacks, max]);
    // (her model must be in: an effect held on a bone — 夕's sword — placed before it would stay at her feet; user report)
    if (view.spineReady === false && stacks > 0) {
      if (!this._talentWait?.has(sk + ':m')) {
        (this._talentWait || (this._talentWait = new Set())).add(sk + ':m');
        const retry = () => {
          if (view.destroyed || view.alive === false) { this._talentWait.delete(sk + ':m'); return; }
          if (view.spineReady === false) { this.pending.push({ t: 0.25, fn: retry }); return; }
          this._talentWait.delete(sk + ':m');
          const st = this.talentState.get(sk);
          if (st) this.talent(view, ...st);
        };
        this.pending.push({ t: 0.25, fn: retry });
      }
      return;
    }
    if (!this._rec(view) || !this._doc(view)) {
      const k = this._key(view);
      if (k && !this._talentWait?.has(sk)) {
        (this._talentWait || (this._talentWait = new Set())).add(sk);
        Promise.all([this.lib.load(k), this.bindReady]).then(() => {
          this._talentWait.delete(sk);
          const st = this.talentState.get(sk);
          if (st && !view.destroyed && this._rec(view) && this._doc(view)) this.talent(view, ...st);
        });
      }
      return;
    }
    const rec = this._rec(view);
    const list = rec?.talentFx || [];
    const base = String(key).split('[')[0];
    const want = new Set();
    if (stacks > 0 && this.enabled) {
      for (const [bk, eff, cond] of list) {
        if (!eff) continue;
        if (bk === key && !cond) want.add(eff);
        else if (String(bk).split('[')[0] === base && bk !== key && cond === 'max' && max > 0 && stacks >= max) want.add(eff);
      }
      // [CUSTOM] (owner's request 2026-11-04) a talent buff only its modes name (守墓石像's enemy_refracting: in the buffs
      // of its Walk / Stone / Fly modes, not in talentFx) — that buff's effect
      if (!want.size) {
        for (const m of Object.values(rec?.modes || {})) {
          const b = (m.buffs || []).find((x) => x[0] === key && x[1]);
          if (b) { want.add(b[1]); break; }
        }
      }
      // [CUSTOM 2026-12-02] (owner: "audit hateful avenger bounty enemy") or only its skills name (“复仇者”'s 【冲锋】:
      // skills.Rush.buffs enemy_reid_switch_mode → enemy_reid_skill_01, looped while the charge lasts)
      if (!want.size && isEnemyView(view)) {
        for (const sk of Object.values(rec?.skills || {})) {
          const b = (sk.buffs || []).find((x) => x[0] === key && x[1]);
          if (b) { want.add(b[1]); break; }
        }
      }
    }
    const pre = view.id + ':t:' + base + ':';
    for (const [k, g] of this.statusFx) {
      if (!k.startsWith(pre)) continue;
      if (!want.has(k.slice(pre.length))) { g.stop(); this.statusFx.delete(k); this._wornEnded(view); }
    }
    if (!want.size) return;
    const doc = this._doc(view);
    if (!doc) return;
    let later = false;
    for (const eff of want) {
      const k = pre + eff;
      if (this.statusFx.has(k)) continue;
      const sw = this._swapFx(view, eff, doc), d = this._docFor(sw, doc);
      if (!d) continue;
      if (!this.lib.ready(d.key, sw)) { this.lib.prepare(d.key, sw); later = true; continue; }   // its textures still loading
      // ([CUSTOM] owner's request 2026-11-04: a talent buff's effect stays on its unit as it walks — 深池's 折射 shimmer,
      // a hit-spawned prefab that does not hold on its own)
      const g = this.playFx(view, d, eff, { def: 'foot', loop: true, track: true });
      if (g) this.statusFx.set(k, g);
    }
    if (later) this.pending.push({ t: 0.25, fn: () => { const st = this.talentState.get(view.id + ':' + base); if (st && !view.destroyed) this.talent(view, ...st); } });
  }

  /** b.ev 'dmg' → true when an official hit effect is drawn (the generic hit glow / sparks / slash are skipped). */
  damage(view, src, opts = {}) {
    if (!this.enabled || !view || !src) return false;
    // a unit's own HP loss (blaze2 S3 burns 3 % a second) or a hit on its own side is no attack of its: no hit effect
    if (view === src || (view.isEnemy != null && view.isEnemy === src.isEnemy)) return false;
    const doc = this._doc(src);
    if (!doc) return false;
    const sk = this.skills.get(src.id);
    const rec = this._rec(src);
    let hit = null;
    if (rec) {
      // the projectile's hit effect, else the ability's (a melee attack's hit effect entries)
      const skill = sk ? sk.num : 0;
      const mode = this._mode(rec, skill, src);
      const ab = this._abilityOf(src, rec, skill);
      this.lastBy.set(view.id, { src, ab, t: this.time });
      // the effects of the buffs the attack puts on its target as it hits (水月's talent: its hit effect)
      // (once per attack: its extra damage — the talent's own — comes as a second 'dmg')
      const tk = 'tb:' + src.id + ':' + view.id, tl = this.lastHit.get(tk);
      if (tl == null || this.time - tl >= HIT_GAP) {
        this.lastHit.set(tk, this.time);
        for (const n of this._tbuffHits(rec, ab)) {
          const d = this._docFor(n, doc);
          if (d) this.playFx(view, d, n, { def: 'hit' });
        }
      }
      const pj = (mode !== this._base(rec) || !skill ? this._projOf(ab?.proj) : null) || this._namedProj(src, rec, doc, skill, mode) || this._projOf(ab?.proj);
      const kind = this.kinds.get(src.id);
      const ranged = kind && kind !== 'none';
      const play = skill ? this.skills.get(src.id)?.playHit : null;
      const castOn = isEnemyView(src) && this.castHits?.get(src.id) && this.time <= this.castHits.get(src.id).until;
      // [CUSTOM 2026-12-23] (owner: "audit passenger fully") a target of a chain shot (_openChain / chainBounce) takes
      // that shot's projectile's hit, whatever runs now: 异客 S1's shot (projectile_chr_pasngr_s1, hit pasngr_skill_01_hit)
      // landed after the instant skill had ended, and its hits were her normal attack's pasngr_attack_hit
      const chain = this.chainOf?.get(view.id);
      const chainHit = chain && chain.src === src && (this.gtime || 0) <= chain.until && chain.hit && this._docFor(chain.hit, doc) ? chain.hit : null;
      // (异客 S3's storm strikes: their hits are drawn by pasngrStorm)
      const storm = this.stormHit?.get(view.id);
      if (storm && storm.src === src && (this.gtime || 0) - storm.at <= 0.2) return true;
      if (play && doc.prefabs[play]) hit = { name: play };
      else if (chainHit) hit = { name: chainHit };
      else if (ranged && !castOn && pj?.hit && doc.prefabs[pj.hit]) hit = { name: pj.hit };
      else {
        // every hit effect of the ability (char_1040_blaze2 S3: the falling flare, then its burst 0.4 s later on the ground)
        // ([CUSTOM 2026-12-18] an enemy skill's while it acts: enemyCast castHits)
        const ch = this.castHits?.get(src.id);
        const castHit = ch && this.time <= ch.until ? ch.hit : null;
        const names = (castHit || this.hitFx.get(src.id) || ab?.hit || []).map((e) => castSlot(e[1], e[0], this._face(src))).filter((n) => n && this._docFor(n, doc));
        if (names.length) hit = { name: names[0], more: names.slice(1) };
        else if (pj?.hit && doc.prefabs[pj.hit]) hit = { name: pj.hit };
      }
    } else {
      const pj = this.projectile(doc.key, sk ? sk.num : 0);
      hit = pj?.hit && doc.prefabs[pj.hit] ? { name: pj.hit } : pickPrefab(doc, 'hit', { skill: sk ? sk.num : 0 });
    }
    // (an attack whose official hit is drawn at its input target — 夕's ink blot — has no other: no generic one either)
    if (!hit) return !!(rec && this._abilityOf(src, rec, sk ? sk.num : 0)?.input?.length);
    // a splash victim (b.ev 'dmg' 6th = 1): the attack's hit effect lands on its main target only (烛煌 S3's falling
    // flare: one, on the target — the game's splash damage is a separate damage node with no hit effect); none here,
    // and no generic one either
    if (opts.splash) return true;
    const k = src.id + ':' + view.id;
    const last = this.lastHit.get(k);
    if (last != null && this.time - last < HIT_GAP) return true;
    this.lastHit.set(k, this.time);
    if (this.lastHit.size > 400) this.lastHit.clear();
    hit.name = this._swapFx(src, hit.name, doc);
    const inst = this.player.play(this._docFor(hit.name, doc)?.key || doc.key, hit.name, {
      x: (view.x + (view.hoverX || 0)), y: (view.y + (view.hoverY || 0)), z: this._bodyZ(view, 0.5), flip: src.x > (view.x + (view.hoverX || 0)), frame: 'char', depth: this._before(view),
    });
    // the ability's other hit effects, each at its own spawn point and delay (a ground burst at the target's feet)
    for (const n of hit.more || []) this.playFx(view, this._docFor(n, doc), n, { def: 'hit' });
    return !!inst;
  }

  /**
   * [CUSTOM] (user report 2026-10-16) Sim-driven travelling projectiles of an operator's skill (b.snap `drones` kind
   * 'dragon': 赤刃明霄陈 S3's 龙剑气) as the official projectile effect (its skill's `projectile_*` main: chen3_skill_03_trail_01 —
   * the 3D dragon head, its body the trail ribbons that follow the head's own path, the clip's looping sway), moved to
   * the drone's position every frame. `list`: render/interp.js dronesAt; `byId(id)`: the owner's view.
   * → the keys drawn here (render/drones.js leaves those out).
   */
  drones(list, byId) {
    const done = new Set();
    const seen = new Set();
    const wolvesSeen = new Set();
    for (const d of list || []) {
      if (!this.enabled) continue;
      if (d.kind !== 'dragon') { if (this._wolf(d, byId, wolvesSeen)) { done.add(d.key); seen.add(d.key); } continue; }
      const v = byId(d.owner);
      const doc = v && this._rec(v) ? this._doc(v) : null;
      if (!doc) continue;
      const sk = this.skills.get(v.id)?.num || this._skillNum(v);
      const pj = this.projectile(doc.key, sk);
      const d2 = pj?.main && this._docFor(pj.main, doc);
      if (!d2) continue;
      let w = this.flyers.get(d.key);
      const z = DRONE_Z;
      if (!w) {
        const inst = this.player.play(d2.key, pj.main, { x: d.x, y: d.y, z, frame: 'dir', dir: [d.hx || 1, d.hy || 0, 0], loop: true, depth: 0, dropRoot: true });
        if (!inst) continue;
        inst.holdTrail = true;   // (the only trail held at its length after the battle: player.js _trailStep)
        w = { inst, hit: pj.hit && d2.prefabs[pj.hit] ? { key: d2.key, name: pj.hit } : null };
        this.flyers.set(d.key, w);
      }
      const hl = Math.hypot(d.hx, d.hy);
      if (hl > 1e-6) w.inst.opts.dir = [d.hx, d.hy, 0];
      w.inst.opts.depth = this._depthAt(d.x, d.y, 0.02);
      w.inst.move(d.x, d.y, z);
      seen.add(d.key); done.add(d.key);
    }
    for (const [k, w] of this.flyers) if (!seen.has(k)) { w.inst.stop(); this.flyers.delete(k); }
    for (const k of [...this.wolves.keys()]) if (!wolvesSeen.has(k)) this._dropWolf(k);
    return done;
  }

  /**
   * [CUSTOM] (user report 2026-10-25) The official projectiles of a sim drone (荒芜拉普兰德 S3: drone `index` flies
   * projectile_chr_whitw2_funnel_s3_<index+1>, and sits on its target as …_attach — the projectiles her battle prefab
   * names, bindings projRefs; the game's Whitw2Skill3EmitFunnelProjectile picks them by number) → { fly, attach } | null.
   */
  _droneProj(view, rec, index) {
    const num = this.skills.get(view.id)?.num || this._skillNum(view);
    const re = new RegExp(`_funnel_s${num}_${(index | 0) + 1}$`);
    const name = (rec?.projRefs || []).find((r) => re.test(r));
    const fly = name ? this._projOf(name) : null;
    return fly ? { fly, attach: this._projOf(name + '_attach') } : null;
  }

  /**
   * [CUSTOM] (user report 2026-10-25: S3's drones stuck on their targets; no mark, no ring) One sim drone drawn from its
   * official projectiles: flying (spread / seek / chase) its flight effect (whitw2_skill_03_token_trail_01, with the
   * wolf's red eyes); while it chases an enemy the trace buff's mark over it (_traceTargetBuff whitw2_skill_03_mark_01,
   * one per enemy however many chase it); on reaching it the burst of the buff its flight leaves there (template
   * whitw2_s3_p[create_projectile]: whitw2_skill_03_token_hit_01) — and then nothing of the drone itself (its attach
   * projectile has no main effect), only the ring of the buff the attach projectile keeps on its target
   * (whitw2_s3_p[aura_effect]: whitw2_skill_03_mark_02) until it leaves. → whether the drone is drawn here.
   */
  _wolf(d, byId, seenSet) {
    const v = byId(d.owner);
    const rec = v && this._rec(v);
    const doc = rec ? this._doc(v) : null;
    if (!doc) return false;
    const dp = this._droneProj(v, rec, d.index);
    const main = dp?.fly?.main, d2 = main && this._docFor(main, doc);
    if (!d2) return false;
    seenSet.add(d.key);
    let w = this.wolves.get(d.key);
    if (!w) { w = { phase: null, target: null, ring: null, inst: null }; this.wolves.set(d.key, w); }
    if (w.phase !== d.phase || w.target !== d.target) {
      if (w.phase === 'c' && w.target != null) this._untrace(w.target);
      if (w.ring != null) { this._unring(w.ring); w.ring = null; }
      const tgt = d.target != null ? byId(d.target) : null;
      if (tgt && !tgt.destroyed && tgt.alive !== false) {
        if (d.phase === 'c' && dp.fly.traceFx) this._trace(tgt, doc, dp.fly.traceFx);
        if (d.phase === 'l') {
          if (w.phase === 'c') for (const n of dp.fly.endTplFx) if (this._docFor(n, doc)) this.playFx(tgt, doc, n, { def: 'hit' });
          // ([CUSTOM 2026-12-08] (owner: "When the wolf goes onto an enemy. The ring or aura on that enemy seems fainter?
          // Or flickers?") one ring per enemy however many wolves sit on it, as the game's: the attach projectile's
          // buff whitw2_s3_p[aura_effect] has maxStackCnt 1 ([uc]projectiles.ab …_funnel_s3_N_attach
          // _extraBuffsInTheEnd) — a ring a wolf, they stacked darker and stepped lighter as each wolf came and went)
          const n0 = (dp.attach?.endFx || []).find((n) => this._docFor(n, doc));
          if (n0 && this._ring(tgt, doc, n0)) w.ring = tgt.id;
        }
      }
      w.phase = d.phase; w.target = d.target;
    }
    if (d.phase === 'l') { if (w.inst) { w.inst.stop(); w.inst = null; } return true; }
    if (!w.inst || w.inst.dead) {
      w.inst = this.player.play(d2.key, main, { x: d.x, y: d.y, z: DRONE_Z, frame: 'dir', dir: [d.hx || 1, d.hy || 0, 0], loop: true, depth: 0, dropRoot: true });
      if (!w.inst) return true;
    }
    if (Math.hypot(d.hx, d.hy) > 1e-6) w.inst.opts.dir = [d.hx, d.hy, 0];
    w.inst.opts.depth = this._depthAt(d.x, d.y, 0.02);
    w.inst.move(d.x, d.y, DRONE_Z);
    return true;
  }

  _dropWolf(key) {
    const w = this.wolves.get(key);
    if (!w) return;
    if (w.phase === 'c' && w.target != null) this._untrace(w.target);
    if (w.ring != null) this._unring(w.ring);
    if (w.inst) w.inst.stop();
    this.wolves.delete(key);
  }

  /** [CUSTOM] The trace mark over an enemy one more drone chases (one effect, kept while any does). */
  _trace(tgt, doc, name) {
    let t = this.traced.get(tgt.id);
    if (!t) { t = { n: 0, inst: null, view: tgt }; this.traced.set(tgt.id, t); }
    t.n++;
    if (!t.inst && this._docFor(name, doc)) t.inst = this.playFx(tgt, doc, name, { def: 'hit', loop: true });
  }

  _untrace(id) {
    const t = this.traced.get(id);
    if (!t) return;
    if (--t.n > 0) return;
    if (t.inst) t.inst.stop();
    this.traced.delete(id);
  }

  /** [CUSTOM 2026-12-08] The ring under an enemy one more drone sits on (one effect, kept while any does) → whether it is
   *  counted (the effect played, or already there). */
  _ring(tgt, doc, name) {
    let r = this.ringed.get(tgt.id);
    if (!r) {
      const inst = this.playFx(tgt, doc, name, { def: 'ground', loop: true });
      if (!inst) return false;
      r = { n: 0, inst };
      this.ringed.set(tgt.id, r);
    }
    r.n++;
    return true;
  }

  _unring(id) {
    const r = this.ringed.get(id);
    if (!r) return;
    if (--r.n > 0) return;
    r.inst?.stop?.();
    this.ringed.delete(id);
  }

  /**
   * [CUSTOM] (user report 2026-10-25: S3's drone attacks showed no wolf) A sim drone's attack (fx 'drone' with `k`, the
   * drone, and `t`, its target): the strike of its attach projectile (_effectGroups: whitw2_token_hit_0N, the wolf
   * lunging at the enemy) taken in turn. Its area pulse (an fx 'drone' with no `k`) has no official effect. → true when
   * the owner's drones are drawn from their official projectiles (nothing generic in their place).
   */
  wolfStrike(owner, e, byId) {
    if (!this.enabled || !owner || !e) return false;
    const rec = this._rec(owner);
    const doc = rec ? this._doc(owner) : null;
    if (!doc) return false;
    const k = Number.isInteger(e.k) && e.k >= 0 ? e.k : 0;
    const dp = this._droneProj(owner, rec, k);
    if (!(dp?.fly?.main && this._docFor(dp.fly.main, doc))) return false;
    if (!Number.isInteger(e.k) || e.k < 0) return true;
    const tgt = e.t != null ? byId(e.t) : null;
    const pj = dp.attach;
    if (!tgt || !pj) return true;
    const name = this._groupHit(pj, owner.id + ':w' + k);
    if (name && this._docFor(name, doc)) this.playFx(tgt, doc, name, { def: 'hit' });
    return true;
  }

  /** [CUSTOM] A projectile's hit effect: its own, else its effect groups' in turn (`key`: whose turns). */
  _groupHit(pj, key) {
    if (pj.hit) return pj.hit;
    const G = pj.hitGroups;
    if (!G?.length) return null;
    const n = this.turns.get(key) || 0;
    this.turns.set(key, n + 1);
    return (G[(pj.hitGroup0 + n) % G.length] || [])[0] || null;
  }

  /**
   * [CUSTOM 2026-11-27] (owner: "audit kjera her drone missing") The funnel shot of a mode whose drone is a passive look
   * (funnelLooks): its general funnel ability (MultiFunnelNormalAttack, cast at the owner's ON_ABILITY_CAST_ON_TARGET —
   * docs/design/vfx-format.md "The funnel shot") plays its cast rows (耶拉's kjera_token_attack_start_01 on the token) and
   * flies its projectile (projectile_chr_kjera_funnel: kjera_token_attack_trail_01) from the look's mount point (its
   * prefab's FollowMountPoint: SPECIAL_0 = F_Rock_1) with each attack; its hit is the sim's drone 'dmg' (droneHit).
   * [ASSUMED] It leaves with the body's shot (the sim lands both together). → true when it flies.
   */
  _funnelShot(src, tgt, kind, doc, mode) {
    if (!tgt || tgt.destroyed || !doc || isEnemyView(src)) return false;
    const looks = funnelLooks(mode);
    const fa = looks.length ? (mode.abilities || []).find((a) => /_funnel/.test(a.proj || '') && !a.idle?.length) : null;
    const pj = fa ? this._projOf(fa.proj) : null;
    const d = pj?.main ? this._docFor(pj.main, doc) : null;
    if (!d) return false;
    this._casts(src, tgt, doc, fa, 'swing');
    const m = followMount(this._docFor(looks[0], doc)?.prefabs?.[looks[0]]?.fx?.mp);
    return this._launch(src, tgt, kind, d, pj.main, pj.reached, pj.mv, pj.arc, m && /^sp\d+$/.test(m) ? m : null);
  }

  /** [CUSTOM] The drone abilities of the mode `view` is in: its abilities firing a funnel projectile (bindings). */
  _funnelAbs(view) {
    const rec = this._rec(view);
    if (!rec) return [];
    const mode = this._mode(rec, this.skills.get(view.id)?.num || 0, view);
    return (mode?.abilities || []).filter((a) => /_funnel/.test(a.proj || ''));
  }

  /**
   * [CUSTOM] (user report 2026-10-25: 荒芜拉普兰德's normal attacks showed no wolf) b.ev 'dmg' of a drone (7th 'd': a
   * 驭械术师's drone hit, sim ai.js): the hit effect of that drone's projectile (its mode's funnel abilities in order,
   * the attack's n-th drone hit → its n-th drone; the projectile's own hit or its effect groups in turn — 荒芜拉普兰德's
   * whitw2_token_hit_0N, 澄闪's, 寒檀's …) on the target. A drone shown at home (_idleEffect) leaves as it strikes — its
   * _disappearEffect — and comes back with its _appearEffect once its strike has played. → true when drawn.
   */
  droneHit(view, src) {
    if (!this.enabled || !view || !src) return false;
    const abs = this._funnelAbs(src);
    const doc = abs.length ? this._doc(src) : null;
    if (!doc) return false;
    let q = this.droneSeq.get(src.id);
    if (!q || q.t !== this.time) { q = { t: this.time, n: 0 }; this.droneSeq.set(src.id, q); }
    const i = q.n++ % abs.length, ab = abs[i];
    const pj = this._projOf(ab.proj);
    const name = pj && this._groupHit(pj, src.id + ':f' + i);
    if (!name || !this._docFor(name, doc)) return false;
    // ([CUSTOM 2026-12-21] a looping one — the drone itself, below — held on the enemy: it goes where the enemy goes and ends
    // with it; placed, it stayed on the spot where the enemy fell)
    const loop0 = !!this._docFor(name, doc)?.prefabs?.[name]?.fx?.loop;
    const g = this.playFx(view, doc, name, loop0 ? { def: 'hit', hold: true } : { def: 'hit' });
    const slot = this.funnels.get(src.id)?.slots?.[i];
    // [CUSTOM 2026-12-21] (owner: "audit kjera's kit … client side all effects") a hit that loops is the drone itself,
    // staying on the enemy it locked (耶拉 S2's attached projectiles projectile_chr_kjera_funnel_s2_1 / _2 — no flight,
    // their hit groups kjera_token_skill_02_hit_f_l_01 / _02 … looping, one after the other): each strike takes over from
    // the drone's last (that one stops — every strike's loop stayed on, 2 more each volley), and the drone is away for as
    // long as it plays — it came home after FUNNEL_AWAY between strikes and left again with the next, flickering at her
    // side all skill. It ends with the enemy (it follows it), or with the mode (the skill's end: _updateFunnels)
    const loop = !!g && loop0;
    if (slot && !slot.look && slot.awayLoop && slot.away && slot.away !== g) slot.away.stop();
    // ([CUSTOM 2026-11-27] a passive look — 耶拉's kjera_token_default — stays home: only its shot reached the target)
    if (slot && !slot.away && !slot.look) {
      if (slot.inst) { slot.inst.stop(); slot.inst = null; }
      for (const n of slot.ab.disappear || []) this.playFx(src, doc, n);
      slot.away = g || { insts: [], stopped: true }; slot.awayAt = this.time; slot.awayLoop = loop;
    } else if (slot && !slot.look && loop) { slot.away = g; slot.awayAt = this.time; slot.awayLoop = true; }
    return !!g;
  }

  /** [CUSTOM] Start keeping `view`'s drones at home (its modes' funnel abilities with an _idleEffect: bindings — or
   *  a drone its mode's buff draws, funnelLooks). */
  _trackFunnels(view) {
    const rec = this._rec(view);
    if (!rec?.modes || !Object.values(rec.modes).some((m) => (m.abilities || []).some((a) => a.idle?.length) || funnelLooks(m).length)) return;
    const st = this.funnels.get(view.id);
    if (st && st.view === view) return;
    if (st) this._dropFunnels(view.id);
    this.funnels.set(view.id, { view, mode: undefined, slots: [] });
  }

  _dropFunnels(id) {
    const st = this.funnels.get(id);
    if (!st) return;
    for (const sl of st.slots) { if (sl?.inst) sl.inst.stop(); if (sl?.awayLoop && sl.away) sl.away.stop(); }
    this.funnels.delete(id);
  }

  /**
   * [CUSTOM] (user report 2026-10-25: her wolves were not beside her) Each frame: a drone caster's drones at home — the
   * _idleEffect of every funnel ability of the mode it is in, looped at the drone's mount point (whitw2_token_0N at
   * F_Funnel_Muzzle_N); none in a mode without (荒芜拉普兰德's S2 / S3: every drone out). One that left with a strike
   * comes back once that strike has played ([ASSUMED] at most FUNNEL_AWAY s later), with its _appearEffect.
   */
  /** [CUSTOM] (user report 2026-10-25) The drone count of each 驭械术师 now (b.snap `funnels`: Map id → n). */
  funnelCounts(m) { this.funnelN = m || null; }

  _updateFunnels() {
    for (const [id, st] of this.funnels) {
      const v = st.view;
      if (!v || v.destroyed || v.remove) { this._dropFunnels(id); continue; }
      const rec = this._rec(v);
      const on = this.enabled && v.alive !== false && !!rec;
      const mode = on ? this._mode(rec, this.skills.get(v.id)?.num || 0, v) : null;
      if (mode !== st.mode) {
        for (const sl of st.slots) { if (sl?.inst) sl.inst.stop(); if (sl?.awayLoop && sl.away) sl.away.stop(); }
        st.mode = mode;
        st.slots = (mode?.abilities || []).filter((a) => /_funnel/.test(a.proj || '')).map((ab) => (ab.idle?.length ? { ab, inst: null, away: null, awayAt: 0 } : null));
        // [CUSTOM] (owner's report 2026-11-05: 至简's drone was missing) a mode whose funnel abilities have no
        // _idleEffect draws its drone with a buff of its own instead (至简: Default's malist_effect → malist_drone, held
        // at its follow mount F_Fly): that effect is the first drone at home
        if (mode && !st.slots.some(Boolean)) {
          const looks = funnelLooks(mode);
          // ([CUSTOM 2026-11-27] `look`: such a drone never leaves — its funnel shot flies from it, _funnelShot)
          if (looks.length) st.slots = looks.map((n) => ({ ab: { idle: [n] }, inst: null, away: null, awayAt: 0, look: true }));
        }
      }
      if (!mode) continue;
      const doc = this._doc(v);
      if (!doc) continue;
      // only the drones it has (b.snap `funnels`: her one at deployment, two with S1's 浮游单元+1 or 头狼's third stage)
      // — the mode's first n funnels; one more joining comes in with its _appearEffect, one less goes with its
      // _disappearEffect
      const n = this.funnelN?.get(id);
      for (let i = 0; i < st.slots.length; i++) {
        const sl = st.slots[i];
        if (!sl) continue;
        const has = n == null || i < n;
        if (sl.has !== undefined && sl.has !== has) for (const nm of (has ? sl.ab.appear : sl.ab.disappear) || []) this.playFx(v, doc, nm);
        sl.has = has;
        if (!has) { if (sl.inst) { sl.inst.stop(); sl.inst = null; } if (sl.awayLoop && sl.away) sl.away.stop(); sl.away = null; continue; }
        if (sl.away) {
          // ([CUSTOM 2026-12-21] a drone that stays on its enemy — its looping strike, droneHit — is away while that plays)
          if (!fxDone(sl.away) && (sl.awayLoop || this.time - sl.awayAt < FUNNEL_AWAY)) continue;
          sl.away = null;
          for (const n of sl.ab.appear || []) this.playFx(v, doc, n);
        }
        // ([CUSTOM 2026-12-21] the Back model's drone where the game has one: bindings idleBack — the ability's
        // _idleBackEffect under _useIdleBackEffect, 耶拉 S2's kjera_token_b_01 / _02 — or the effect's own back version
        // (playFx: her Default look kjera_token_default → kjera_token_b_01), switched as the model is: one started before
        // her Back model was in stayed the front one)
        const back = !!((sl.ab.idleBack?.length || doc.prefabs[sl.ab.idle[0]]?.fx?.back) && v.isBackModel?.());
        if (sl.inst && sl.back !== back) { sl.inst.stop(); sl.inst = null; }
        if (!sl.inst || fxDone(sl.inst)) { sl.inst = this.playFx(v, doc, back && sl.ab.idleBack?.length ? sl.ab.idleBack[0] : sl.ab.idle[0], { loop: true }); sl.back = back; }
      }
    }
  }

  /** [CUSTOM] An enemy a skill projectile of `ownerId` cut (b.ev fx 'slash' of 赤刃明霄陈's wave): its official hit effect. */
  flyerHit(owner, x, y) {
    const doc = owner && this._rec(owner) ? this._doc(owner) : null;
    if (!doc) return false;
    const pj = this.projectile(doc.key, this.skills.get(owner.id)?.num || this._skillNum(owner));
    const d2 = pj?.hit && this._docFor(pj.hit, doc);
    if (!d2) return false;
    return !!this.player.play(d2.key, pj.hit, { x, y, z: 0.5, frame: 'char', depth: this._depthAt(x, y, 0.03) });
  }

  /** b.ev 'deploy': the operator's own deploy effect (official _startEffect: 浊心斯卡蒂's, 玛恩纳's …). */
  /**
   * [CUSTOM] A 秘术师's charge action (the game's Trait chargeable group, bindings `charge`): the action of the operator's
   * current mode (ChargeAttackDefault / S1 / …: `acts`) and the energies the group shows (`orbs`, by stored count).
   */
  _chargeAct(view) {
    const rec = this._rec(view), ch = rec?.charge;
    if (!ch?.orbs?.length || !ch.acts) return null;
    const k = this._modeKey(view, rec, this.skills.get(view.id)?.num || 0);
    const kk = k ? k.replace(/_T\d+$/, '') : null;
    return { ch, act: (kk && ch.acts[kk]) || ch.acts.Default || null };
  }

  /** The clip the charge action plays now (its _animKey; '' in the skill modes: none of its own), or null. */
  chargeAnim(view) {
    if (!view) return null;
    return this._chargeAct(view)?.act?.anim || null;
  }

  /**
   * b.ev 'chg' (sim professions.js mystic: `n` energies stored now): the charge action's cast effects play as it starts
   * (MultiChargeUberEffectEmitter _chargeEffectGroups[n−1], ON_CAST_START — 深靛's spark at the staff's stone); at its
   * spell (ON_SPELL_ON: the clip's strike frame `lead` game s on, else the action's _preDelay) the group's energy n
   * appears at its mount point (_chargeEffectGroups[n−1] of the group: 深靛's orbs at F_Charge_1…3, the 4th at the
   * stone) and stays until the energies are fired (_releaseOrbs) or the unit leaves the field.
   */
  charge(view, n, lead = null) {
    if (!this.enabled || !view || !(n >= 1)) return false;
    const ca = this._chargeAct(view), doc = ca ? this._doc(view) : null;
    if (!ca) return false;
    if (!doc) {   // (its effect document still loading: shown once it is in — playFx waits for the textures)
      const t0 = this.time;
      this._docReady(view).then((d) => { if (d && !view.destroyed) this.charge(view, n, lead != null ? Math.max(0, lead - (this.time - t0)) : null); }, () => {});
      return true;
    }
    const i = n - 1;
    const rate = (() => { const ts = view.actor?.spine?.state?.tracks?.[0]?.timeScale; return lead != null && ts > 0 ? 1 / ts : 1; })();
    for (const c of ca.act?.cast?.[i] || []) for (const name of c[1] || []) if (name) this.playFx(view, doc, name, { def: 'muzzle', rate });
    let o = this.orbs.get(view.id);
    if (!o) { o = { view, list: [], gen: 0 }; this.orbs.set(view.id, o); }
    const gen = o.gen;
    const show = () => {
      const cur = this.orbs.get(view.id);
      if (cur !== o || o.gen !== gen || view.destroyed || view.alive === false) return;
      if (o.list[i]) o.list[i].stop();
      const gs = [];
      for (const c of ca.ch.orbs[i] || []) for (const name of c[1] || []) {
        const g = name ? this.playFx(view, doc, name, { def: 'muzzle', loop: true }) : null;
        if (g) gs.push(g);
      }
      o.list[i] = gs.length ? { stop() { for (const g of gs) g.stop(); } } : null;
    };
    const wait = lead != null ? lead : (ca.act?.pre || 0);
    if (wait > 1e-3) this.pending.push({ t: wait, fn: show }); else show();
    return true;
  }

  /** The stored energies are fired (the next attack): each held one ends; `fire(mount)` launches its projectile from
   *  its mount point (the action's _mountPointForProjectiles, in storing order). */
  _releaseOrbs(view, fire) {
    const o = view && this.orbs.get(view.id);
    if (!o) return;
    const mp = this._chargeAct(view)?.act?.mp || [];
    o.list.forEach((g, i) => {
      if (!g) return;
      g.stop();
      o.list[i] = null;
      const m = followMount(mp[i]);
      if (fire) fire(m && m !== 'foot' && m !== 'hit' && m !== 'head' ? m : null);
    });
    this._clearOrbs(view.id);
  }

  _clearOrbs(id) {
    const o = this.orbs.get(id);
    if (!o) return;
    o.gen++;
    for (const g of o.list) if (g) g.stop();
    this.orbs.delete(id);
  }

  /**
   * [CUSTOM] (owner's report 2026-11-06: “萨米的意志” is to drop icicles on the column it attacks — two columns below half
   * HP) A column attack (sim fx 'column' { c, id }) drawn as the game does (COLUMN_STRIKE): its attack's projectile
   * (projectile_enemy_smdeer, [uc]projectiles.ab) runs down at `speed` tiles/s (_moveType 4, _constDirection 2 = DOWN,
   * _speed 5) spawning at every tile a sub-projectile (_projectileKey projectile_enemy_smdeer_2, _immediatelyReach) whose
   * reached effect (_effectsWhenReached) is the icicle strike — here the strike on each tile of column `c`, from the top
   * row of the field (`rows` [r0, r1]) down [ASSUMED: the run covers the whole column, top to bottom]. → true when drawn.
   */
  columnStrike(src, c, rows) {
    if (!this.enabled || !src || !Number.isFinite(c)) return false;
    const cs = COLUMN_STRIKE[String(src.info?.defId ?? '')] || COLUMN_STRIKE[String(src.info?.spine ?? '')];
    const doc = cs ? this._doc(src) : null;
    const d = doc && this._docFor(cs.hit, doc);
    if (!d) return false;
    const [r0, r1] = rows && Number.isFinite(rows[0]) && Number.isFinite(rows[1]) ? rows : [0, 8];
    // [CUSTOM] (owner's report 2026-11-07 with the game's video: the icicles fall from high above each tile, top row
    // first) the strike is a projectile's reached effect, spawned on the map: played in the map frame, where its
    // prefab's -90° X turn stands the icicle's fall (control 9.81 → 0.38 over 1 s) upright — in our camera-facing frame
    // it came up from below the field. The run starts at the field's top row and goes down (_constDirection DOWN).
    for (let r = r0, i = 0; r <= r1; r++, i++) {
      const play = () => {
        if (!this.enabled) return;
        this.player.play(d.key, cs.hit, { x: c, y: r, z: this._groundZ(c, r), frame: 'map', loop: false, dropRoot: true, depth: this._depthAt(c, r, 0.004) });
      };
      if (i === 0) play(); else this.pending.push({ t: i / cs.speed, fn: play });
    }
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-06: “萨米的意志”'s 自然涌动 drew nothing of its own) The cast effects of enemy skill
   * `prefabKey` (bindings enemies.<key>.skills.<prefabKey>.abilities[].cast) as the 'cast' event comes in — each once,
   * at its prefab's spawn point; one spawned at the CAMERA (SpawnLocation 12: 萨米的意志's enemy_smdeer_skill_01_start_04,
   * the screen-wide burst) at the field's centre `center` [ASSUMED: the camera looks at the field's centre]. Its own
   * prefab delays (fx.delay) apply as for every effect. Skills whose effects another path already plays (a projectile's,
   * an attack-turn ability's cast through 'atk') are not doubled: only abilities without a projectile or anim key here.
   * → how many played.
   */
  enemyCast(view, prefabKey, center = null, opt = {}) {
    const extra = view && isEnemyView(view) ? ENEMY_CAST_EXTRA[this._key(view)]?.[prefabKey] : null;
    if (this.enabled && extra) {
      const doc = this._doc(view);
      let n = 0;
      for (const name of extra) { const d = doc && this._docFor(name, doc); if (d && this.playFx(view, d, name, { def: 'foot', loop: false })) n++; }
      return n;
    }
    if (!this.enabled || !view || !isEnemyView(view) || !ENEMY_CAST_FX.has(String(view.info?.defId ?? ''))) return 0;
    const rec = this._rec(view), doc = this._doc(view);
    // (the data's prefabKey and the prefab's skill key differ in case: 卢西恩's 'aoe' / 'blink' — bindings 'Aoe' / 'Blink')
    const abs = skillRec(rec, prefabKey)?.abilities;
    if (!abs?.length || !doc) return 0;
    let n = 0;
    const face = this._face(view);
    const anims = ENEMY_CAST_ANIM.has(String(view.info?.defId ?? ''));
    for (const ab of abs) {
      if (ab.anim && !anims) continue;   // (an ability with a clip of its own is drawn through its attack path)
      // [CUSTOM 2026-11-25] a cast that came on its clip's strike (`opt.strike`: an attack-class skill's turn — the sim
      // sends it at the blast, the clip wound up to it): an effect of its cast start (event 2) is that strike late, so
      // advanced by it (enemy_csphtm_skill_02_range: delay 0.4 from Skill_2's start, the strike at 0.5 — shown at once)
      const lead = opt.strike && ab.anim ? strikeOf(view, ab.anim) : 0;
      for (const e of ab.cast || []) {
        const name = castSlot(e[1], e[0], face);
        const d = name && this._docFor(name, doc);
        if (!d) continue;
        const cam = d.prefabs[name]?.fx?.loc === 12;
        const at = cam && center ? this._spot(center.x, center.y) : view;
        if (this.playFx(at, d, name, { def: cam ? 'ground' : 'foot', loop: false, lead: e[2] === 2 ? lead : 0 })) n++;
      }
    }
    // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") the skill's own hit effects (its _hitEffects: 锏's
    // enemy_blkswb_skill_02_hit_01 on each unit 【肆虐风雪】 strikes) on what it hits — the 'dmg' of this enemy while the
    // skill acts (`opt.dur`, else its strike: the sim's damage comes with the cast) — not its normal attack's
    const mx = ENEMY_CAST_MODE_EXTRA[this._key(view)]?.[this.modeFx?.get(view.id)?.form]?.[prefabKey];
    for (const name of mx || []) { const d = this._docFor(name, doc); if (d && this.playFx(view, d, name, { def: 'foot', loop: false })) n++; }
    const hits = CAST_HITS_BY_KIT.has(String(view.info?.defId ?? '')) ? [] : abs.flatMap((ab) => (ab.anim && !anims ? [] : ab.hit || []));
    if (hits.length) (this.castHits || (this.castHits = new Map())).set(view.id, { hit: hits, until: this.time + Math.max(CAST_HIT_HOLD, Number(opt.dur) || 0) });
    else this.castHits?.delete(view.id);
    return n;
  }

  /** [CUSTOM 2026-12-18] Whether `src` is an enemy whose skill's hit effects stand for its hits right now (enemyCast castHits). */
  castHitOn(src) {
    const ch = src && this.enabled ? this.castHits?.get(src.id) : null;
    return !!ch && this.time <= ch.until;
  }

  /** Each frame: the effects of the mode's effect-only buffs (modeLooks), looped on the unit while it is in that mode. */
  _updateLooks() {
    if (!this.looks) return;
    for (const [id, st] of this.looks) {
      const v = st.view;
      const gone = !v || v.destroyed || v.remove;
      const rec = gone ? null : this._rec(v);
      // (the base mode only: a skill's mode has all its buffs' effects played by skill() while it runs)
      const num = this.skills.get(v.id)?.num || 0;
      const cur = !gone && this.enabled && v.alive !== false && !v.down && rec ? this._mode(rec, num, v) : null;
      // (a skill that keeps the base mode's look: LOOKS_THROUGH_SKILL)
      const keep = cur && num && LOOKS_THROUGH_SKILL[this._key(v)]?.includes(num);
      // [CUSTOM 2026-11-22] a form's mode (_formMode) loops every buff effect of that mode: the game installs those buffs
      // with the mode (a 替身's ghost2_standin[switch] / ghost2_t_1[stand], 乌尔比安's ulpia_s3_respawn_buff)
      const fm = cur ? this._formMode(v, rec) : null;
      const mode = fm ? rec.modes[fm] : cur && (cur === this._base(rec) || keep) ? this._base(rec) : null;
      // [CUSTOM 2026-12-10] (owner: "i think we are missing her aura when she isn't using skills, is it tied to her talent
      // or something?") the looks of the buffs its passives keep on it whatever its mode (bindings passiveFx: a prefab's
      // CommonAbilities — 魔王's cetsyr_buff_effect_2 → cetsyr_buff_range_01, her standing range look, 「悼词」's lace
      // haze and petals; 荒芜拉普兰德's weapon glows, 新约能天使's wings and halo, 寒檀's …), on while it stands
      const live = !gone && this.enabled && v.alive !== false && !v.down && rec?.passiveFx?.length;
      if (!st.pass) st.pass = new Map();
      if (!live && st.pass.size) { for (const it of st.pass.values()) it?.stop?.(); st.pass.clear(); }
      if (live) {
        const doc = this._doc(v);
        for (const [, n] of doc ? rec.passiveFx : []) {
          const it = st.pass.get(n);
          if (it && !fxDone(it)) continue;
          const sw = this._swapFx(v, n, doc), d = this._docFor(sw, doc);
          if (!d) continue;
          if (!this.lib.ready(d.key, sw)) { this.lib.prepare(d.key, sw); continue; }
          const g = this.playFx(v, doc, n, { def: 'foot', loop: true });
          if (g) st.pass.set(n, g);
        }
      }
      if (gone || mode !== st.mode) {
        for (const it of st.on.values()) it?.stop?.();
        st.on.clear();
        st.mode = mode;
        if (gone) { this.looks.delete(id); continue; }
      }
      if (!mode) continue;
      const doc = this._doc(v);
      if (!doc) continue;
      const busy = fm ? this.skills.get(v.id)?.names : null;
      // [CUSTOM 2026-12-04] (owner: "Not just server side, client vfx sfx timings" — the 浊心斯卡蒂 audit) and the effects
      // of the mode's passive effect buffs (bindings modes[…].aura: _passiveBuffs with an overrideEffectKey — her
      // skadi2_heal[effect] → skadi2_buff_01_range, her 海嗣's token_skadi2_buff_01_range, 薄绿's, 濯尘芙蓉's, 夜莺's,
      // 塑心's range looks): a skill's mode already loops its own (skill() sm.aura), the base mode's were preloaded and
      // never shown
      for (const n of new Set([...(fm ? formLooks(mode) : modeLooks(rec, mode)), ...(mode.aura || [])])) {
        // (a form's buff effect the running skill already loops: 乌尔比安's ulpia_skill_03_buff_01 is both his S3 buff's
        // and his S3_Respawn_A buff's — one effect: RespawnEnd's RespawnCharacter makes a new deployment that carries only
        // its _respawnBlackboardKeys (position, skill progress, HP ratio …), not the old one's ulpia_s3_buff[self])
        if (busy?.has(n)) continue;
        const it = st.on.get(n);
        if (it && !fxDone(it)) continue;
        // (textures still loading: tried again next frame)
        const sw = this._swapFx(v, n, doc), d = this._docFor(sw, doc);
        if (!d) continue;
        if (!this.lib.ready(d.key, sw)) { this.lib.prepare(d.key, sw); continue; }
        const g = this.playFx(v, doc, n, { def: 'foot', loop: true });
        if (g) st.on.set(n, g);
      }
    }
  }

  /**
   * [CUSTOM] (owner's report 2026-11-10: 缄默德克萨斯's deployment left a streak) the deploy clip of an operator deployed
   * with its skill already running (a passive that starts with the deployment): the official animation swap of the
   * skill's mode (bindings chars[…].modes[mode].swap.Born — 缄默德克萨斯 S3: Start_3, S2: Start_2; their OnAttack event
   * is the deploy burst), so the model throws the sword its start effect (texas2_skill_03_start) sends up. Null: the
   * model's own Start.
   */
  deployClip(view, skillOn) {
    if (!view || isEnemyView(view)) return null;
    const rec = this._rec(view);
    // [CUSTOM 2026-11-22] a form's mode swaps its Born too, skill or not (乌尔比安's S3_Restore: Skill_3_Back)
    if (!skillOn && !this._formMode(view, rec)) return null;
    const num = this._skillNum(view);
    const mk = rec?.modes ? this._modeKey(view, rec, num) : null;
    const born = mk ? rec.modes[mk]?.swap?.Born : null;
    return typeof born === 'string' && born ? born : null;
  }

  deploy(view) {
    if (!view) return false;
    this._clearOrbs(view.id);   // a (re)deployment holds no energy (sim professions.js installMystic)
    if (!this.enabled) return false;
    const rec0 = this._rec(view);
    // (`common_empty`: the game's placeholder for no effect)
    const rec = rec0?.birth === 'common_empty' ? { ...rec0, birth: null } : rec0;
    const doc = rec?.birth ? this._doc(view) : null;
    this._always(view);
    this._trackFunnels(view);
    if (ENEMY_MODE_FX.has(view?.info?.defId)) this.enemyMode(view, this._rec(view)?.baseMode || 'Default');   // [CUSTOM] (enemyMode; 咸鳞汁推荐者: M1)
    if (this.looks && (this._rec(view)?.modes || this._rec(view)?.passiveFx)) this.looks.set(view.id, { view, mode: undefined, on: new Map(), pass: new Map() });
    // [CUSTOM] (owner's report 2026-11-15: 砾's drop from the sky had no streaks) an operator with no _startEffect of its
    // own lands in the game's generic one, common_char_birth_01 (its falling light: shuxian / xialuo), from the common
    // document — the generic pillar (fx deploy) is left out once it plays
    if (!rec?.birth && view.info?.kind === 'op' && !enemyModelView(view) && rec0?.birth !== 'common_empty') {
      // [CUSTOM 2026-12-10] (owner: "i've recorded a small clip of her on deploy … ours is clearly missing many effects")
      // an outfit that swaps that generic landing for its own (fx.effects common_char_birth_01 → 「悼词」's
      // cetsyr_brith_01_epoque#50: the glowing orb over her, the smoke and the petal swirl at her feet) lands in that one:
      // its document (_skinDoc) carries it under the generic name — the common document's pillar played for every outfit
      if (this._skin(view)?.fx?.effects?.[GENERIC_BIRTH]) {
        const own = this._doc(view);
        if (own?.prefabs?.[GENERIC_BIRTH]) return !!this.playFx(view, own, GENERIC_BIRTH, { def: 'foot' });
        if (!own && this._key(view)) {
          const t0 = this.time;
          this._docReady(view).then(() => {
            const d = this._doc(view);
            if (d?.prefabs?.[GENERIC_BIRTH] && !view.destroyed && this.time - t0 < 1) this.playFx(view, d, GENERIC_BIRTH, { def: 'foot' });
          });
          return false;
        }
      }
      const cd = this._docFor(GENERIC_BIRTH, null);
      if (cd) return !!this.playFx(view, cd, GENERIC_BIRTH, { def: 'foot' });
      this.lib.load('common');
      return false;
    }
    // (a summon appears with its effects not yet loaded: its birth effect plays as soon as they are, if still fresh)
    if (rec?.birth && !doc && this._key(view)) {
      const t0 = this.time;
      this._docReady(view).then(() => {
        const d = this._doc(view);
        if (d && !view.destroyed && this.time - t0 < 1) this.playFx(view, d, rec.birth, { def: 'foot' });
      });
    }
    return !!(doc && this.playFx(view, doc, rec.birth, { def: 'foot' }));
  }

  /**
   * A bond gained layers from something standing at board point `from` ({ x, y, z }: its tile): the game's ball
   * (BOND_FLY_FX) appears there after its delay and flies to `target()` (the bond bar's point on the map, asked when it
   * sets off, as FlyToPredefinedLocation.OnPlay does; null: it does not fly). → false when effects are off.
   * [CUSTOM 2026-11-26] (owner: "when you buy an operator and gives you alliance stacks, the timing of the effect is off")
   * `onEmit` runs once, when the effect is created — AutoChessEffectManager._EmmitBoundEffect (RVA 0x82AB30) calls
   * TorappuAudio.PlayBattle and then BattleController.CreateEffectAtWorldPos back to back, so the caller's sound goes
   * with it (the effect's own _delayToPlay 0.2 s and its flight follow); if its file is still not in after the wait,
   * the sound plays then without it.
   */
  bondFly(from, target, onEmit = null) {
    if (!this.enabled || !from || !Number.isFinite(from.x) || !Number.isFinite(from.y) || typeof target !== 'function') return false;
    const name = BOND_FLY_FX;
    let emitted = false;
    const emit = () => { if (emitted) return; emitted = true; try { onEmit?.(); } catch { /* cosmetic */ } };
    const go = (doc) => {
      const to = target();
      if (!to || !Number.isFinite(to.x) || !Number.isFinite(to.y)) return;
      const fly = doc.prefabs[name].fx?.fly || {};
      const f = [from.x, from.y, Number(from.z) || 0], t = [to.x, to.y, Number(to.z) || 0];
      const fl = { inst: null, from: f, to: t, t: 0, dur: fly.dur > 0 ? fly.dur : 0.5, x: f[0], y: f[1] };
      fl.inst = this.player.play(doc.key, name, { x: f[0], y: f[1], z: f[2], frame: 'char', loop: true, depth: () => this._depthAt(fl.x, fl.y, 0.05) });
      if (fl.inst) (this.bondFlies ||= []).push(fl);
    };
    let waited = 0;
    const poll = () => {
      const doc = this._docFor(name, null);
      if (doc && this.lib.ready(doc.key, name)) {
        emit();
        const d = Number(doc.prefabs[name].fx?.delayPlay) || 0;
        if (d > 0) this.pending.push({ t: d, fn: () => go(doc) }); else go(doc);
        return;
      }
      if (doc) this.lib.prepare(doc.key, name);
      if ((waited += FX_POLL) < FX_WAIT_ONESHOT) this.pending.push({ t: FX_POLL, fn: poll });
      else emit();
    };
    poll();
    return true;
  }

  /**
   * [CUSTOM 2026-11-26] The stack ball's files ahead (common.json, 594 KB, and its textures): the game has them loaded,
   * so its ball and sound start the moment the gain comes — here the first gain of a page used to wait for the download.
   */
  preloadBondFly() { if (this.enabled) this.lib.prepare(this._docKey(BOND_FLY_FX), BOND_FLY_FX); }

  /**
   * [CUSTOM] (user request 2026-10-23) b.ev 'die' of an enemy killed on the field: its official death effect (its battle
   * prefab's _deadEffect: W's enemy_cqbw_die_01_start, 拳手囚犯's …; `common_empty` is none) where it falls.
   * [CUSTOM] (owner's question 2026-11-22: "is the enemy death effect … from the game's?") an enemy without one plays the
   * game's default, ENEMY_DEATH_FX: Enemy.get_deadEffect (il2cpp, RVA 0x730300) returns its current mode's
   * _overrideDeadEffect when set, else its _deadEffect, else "common_enemy_die_01" — never nothing; only an explicit
   * `common_empty` draws none. (The mode override is not in the bindings: of the EN client's 2704 enemy modes
   * (battle/enm_pfb_*.ab) only enemy_tjgxb's mode 2 sets one, and no piece of this mode fights as it.)
   * → true when one plays (the generic death burst — ours, not the game's — is then left out).
   */
  /**
   * [CUSTOM 2026-12-02] (owner: "audit hateful avenger bounty enemy") An enemy's 重生 (sim reborn(): the 'telegraph' of form
   * 'reborn', `dur` s): the cast effects of its rebirth's abilities (bindings talentAbilities Reborn since 2026-12-18 — “复仇者”'s
   * enemy_reid_revive_01 (looped) and enemy_reid_revive_02; 黑骑士's reborn_start / _loop / weapon effects), each at its
   * prefab's spawn point, the looped ones until the rebirth ends (rebornEnd, or `dur` s). → true when one played (the
   * generic telegraph is then left out).
   */
  enemyReborn(view, dur = 0) {
    if (!this.enabled || !view || !isEnemyView(view)) return false;
    const rec = this._rec(view), doc = this._doc(view);
    // [CUSTOM 2026-12-18] the rebirth's own: its Talents/Reborn ability (bindings talentAbilities — 锏's
    // enemy_blkswb_reborn_*, “复仇者”'s enemy_reid_revive_*) and the buffs it gives (talentFx reborn_* / *[reborn]); the
    // Reborn *mode* is the second form's attack set (FORM_MODE_BY_ENEMY), no longer read as the rebirth
    const abs = (rec?.talentAbilities || []).filter((ab) => /^reborn$/i.test(String(ab.name)));
    // [CUSTOM 2026-12-05] (owner: "free revive also has the generic ring during his revive") the Reborn mode's buffs that
    // wear an effect count too: “自在”'s reborn_up (skulsr_buff_01_start) and reborn_invincible (common_invincible_01)
    // (an effect FLAG_FX already wears by the snapshot's flag — reborn_invincible's common_invincible_01 on the 无敌 — is
    // left to it). Its effects not loaded yet (no attack of it drew them): loaded now, played if the rebirth still runs
    // [CUSTOM 2026-12-05] (owner: "check where else has this generic ring …") also a rebirth the prefab gives an ability
    // named Reborn in another mode (扎罗's M1 Reborn: enemy_wlfmster_a_revive_*) and a talent buff of the rebirth
    // (主角阵营角色's enemy_crhro[reborn]: enemy_sgactr_die_01_end); and an enemy whose prefab has none of them plays
    // nothing for it — it is the game's (“巨大的丑东西”, 杰斯顿 …: the model's clips only), so ours is left out too
    for (const m of Object.values(rec?.modes || {})) for (const ab of m.abilities || []) if (ab.name === 'Reborn' && !abs.includes(ab)) abs.push(ab);
    const flagged = new Set((FLAG_FX[String(view.info?.defId ?? '')] || []).map((f) => f.name));
    const worn = (rec?.talentFx || []).filter((x) => /^reborn_|\[reborn\]/.test(String(x?.[0])))
      .map((x) => x && x[1]).filter((n) => n && !flagged.has(n));
    if (!rec) return false;
    if (!abs.length && !worn.length) { (this._reborn || (this._reborn = new Set())).add(view.id); return true; }
    if (!doc) {
      const k = this._key(view), t0 = this.time;
      if (!k) return false;
      (this._reborn || (this._reborn = new Set())).add(view.id);   // (its 'revive' meanwhile: rebornEnd still owns it)
      this.lib.load(k);
      const poll = () => {
        if (view.destroyed || !this._reborn?.has(view.id)) return;
        const left = dur > 0 ? dur - (this.time - t0) : FX_WAIT_ONESHOT - (this.time - t0);
        if (left <= 0.2) return;
        if (this._doc(view)) this.enemyReborn(view, dur > 0 ? left : 0);
        else this.pending.push({ t: FX_POLL, fn: poll });
      };
      this.pending.push({ t: FX_POLL, fn: poll });
      return true;
    }
    this.rebornEnd(view);
    const face = this._face(view), on = [];
    for (const name of worn) {
      const d = this._docFor(name, doc);
      if (!d) continue;
      const loop = !!d.prefabs[name]?.fx?.loop;
      const g = this.playFx(view, d, name, { def: 'foot', loop, keepOnDeath: false });
      if (g && loop) on.push(g);
      else if (g) on.push(null);
    }
    // ([CUSTOM 2026-12-18] a cast its ability starts at its end — event 3: “复仇者”'s enemy_reid_revive_02, 主角阵营角色's
    // enemy_crhro_2_revive_loop_end — waits for the rebirth's end: rebornEnd)
    const ends = [];
    for (const ab of abs) {
      for (const e of ab.cast || []) {
        const name = castSlot(e[1], e[0], face);
        const d = name && this._docFor(name, doc);
        if (!d) continue;
        if (e[2] === 3) { ends.push([d, name]); continue; }
        const loop = !!d.prefabs[name]?.fx?.loop;
        const g = this.playFx(view, d, name, { def: 'foot', loop, keepOnDeath: false });
        if (g && loop) on.push(g);
        else if (g) on.push(null);
      }
    }
    if (ends.length) (this._rebornEnds || (this._rebornEnds = new Map())).set(view.id, { view, ends });
    if (!on.length) { (this._reborn || (this._reborn = new Set())).add(view.id); return true; }
    const k = view.id + ':reborn';
    const live = on.filter(Boolean);
    if (live.length) {
      // ([CUSTOM 2026-12-05] `view`: the frame's sweep of statusFx drops an entry without a live view — it cut these loops on
      // the next frame)
      const h = { view, stop: () => { for (const g of live) g.stop?.(); } };
      this.statusFx.set(k, h);
      if (dur > 0) this.pending.push({ t: dur, fn: () => { if (this.statusFx.get(k) === h) { h.stop(); this.statusFx.delete(k); } } });
    }
    (this._reborn || (this._reborn = new Set())).add(view.id);
    return true;
  }

  /** [CUSTOM 2026-12-02] The end of an enemy's 重生 (the 'revive' fx): its looped Reborn effects stop. → whether enemyReborn drew it. */
  rebornEnd(view) {
    const k = view?.id + ':reborn', g = this.statusFx.get(k);
    if (g) { g.stop(); this.statusFx.delete(k); }
    const late = this._rebornEnds?.get(view?.id);
    if (late) {
      this._rebornEnds.delete(view.id);
      if (this.enabled && !view.destroyed && view.alive !== false) for (const [d, name] of late.ends) this.playFx(view, d, name, { def: 'foot', loop: false });
    }
    return !!this._reborn?.delete(view?.id);
  }

  enemyDeath(view) {
    if (!this.enabled || !isEnemyView(view)) return false;
    const rec = this._rec(view);
    const name = rec?.dead || ENEMY_DEATH_FX;
    if (name === 'common_empty') return true;   // (the game's empty effect: nothing, and no burst of ours either)
    const doc = this._docFor(name, rec?.dead ? this._doc(view) : null);   // (the default: the document 'common')
    if (!doc) return false;
    return !!this.playFx(view, doc, name, { def: 'foot', loop: false, keepOnDeath: true });
  }

  /**
   * [CUSTOM] (user request 2026-10-23) A sim death blast of an enemy (fx 'explode' kind deathBoom / teaBoom with its id:
   * 高能源石虫, 冰爆源石虫, 烹泉): the effects of the projectiles its battle prefab fires as it is killed (bindings
   * `deathProj` — talent template projectile_on_killed: projectile_bslime → bslime_die_01_start, its blast at its own
   * spot), played once. The sim decides whether it fires (silenced: none), so this follows its event.
   * `dur` (game s): the zone it leaves lasts this long (萨卡兹枯朽战士's 【污染秽蚀】, sim fx 'zone' kind pollution: its
   * projectile_enemy_nhpbr_polluted's enemy_nhpbr_attack_range loops on the ground for the projectile's life) — a
   * looping effect runs that long, then stops; without one, everything plays once.
   * → true when one plays (the generic explosion / zone is then left out).
   */
  deathBlast(view, dur = 0) {
    if (!this.enabled || !isEnemyView(view)) return false;
    const rec = this._rec(view);
    const doc = rec?.deathProj?.length ? this._doc(view) : null;
    if (!doc) return false;
    let n = 0;
    for (const k of rec.deathProj) {
      const pj = this._projOf(k);
      for (const name of [pj?.tstart, pj?.main, pj?.hit, pj?.reached]) {
        if (!name || !this._docFor(name, doc)) continue;
        const loop = dur > 0 && !!this._docFor(name, doc).prefabs[name].fx?.loop;
        const g = this.playFx(view, doc, name, { def: 'foot', loop, keepOnDeath: true });
        if (!g) continue;
        n++;
        if (loop) this.pending.push({ t: dur, fn: () => g.stop() });
      }
    }
    return n > 0;
  }

  /** BOOM_ZONE: the official field of an enemy's landed shell at (x, y), looped for `dur` game s. → true when it plays. */
  boomZone(view, x, y, dur = 0, tgt = null) {
    if (!this.enabled || !isEnemyView(view)) return false;
    const name = BOOM_ZONE[this._key(view)];
    const doc = name ? this._doc(view) : null;
    const d = doc && this._docFor(name, doc);
    if (!d?.prefabs?.[name]) return false;
    const loop = dur > 0 && !!d.prefabs[name].fx?.loop;
    const g = this.playFx(this._spot(Number(x), Number(y)), d, name, { def: 'ground', loop });
    if (!g) return false;
    if (loop) this.pending.push({ t: dur, fn: () => g.stop() });
    const hit = BOOM_ZONE_HIT[this._key(view)];
    if (hit && tgt && !tgt.destroyed && this._docFor(hit, doc)) this.playFx(tgt, this._docFor(hit, doc), hit, { def: 'hit' });
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-11 "sarkaz wither tank's attack isn't using the wither effect") 萨卡兹枯朽战车's
   * 秽蚀轰击 (sim fx 'zone' kind pollution, its id, at its target): the skill's own polluted shell (bindings
   * skills.PollutedRangedAtk → projectile_enemy_nhtank_polluted: no flight effect of its own — the attack's shell flies
   * beside it — speed 4, its arrival effect enemy_nhtank_attack_range) lands after its flight and its pool loops there
   * for the zone's life (`dur` game s), the same 【污染秽蚀】 field the 枯朽战士 leave as they fall (their death projectile
   * plays enemy_nhpbr_attack_range: deathBlast). → true when it plays (the generic zone is then left out).
   */
  pollutedShot(view, x, y, dur = 0) {
    if (!this.enabled || !isEnemyView(view)) return false;
    const rec = this._rec(view);
    const doc = rec?.skills ? this._doc(view) : null;
    if (!doc) return false;
    const projs = Object.values(rec.skills).flatMap((sk) => (sk?.abilities || []).map((a) => a?.proj)).filter((k) => typeof k === 'string' && /polluted/.test(k));
    let n = 0;
    for (const k of projs) {
      const pj = this._projOf(k);
      const names = [pj?.reached].flat().filter((nm) => nm && this._docFor(nm, doc));
      if (!names.length) continue;
      const speed = Number(pj?.mv?.[0]) > 0 ? Number(pj.mv[0]) : 0;
      const flight = speed > 0 ? Math.hypot(Number(x) - view.x, Number(y) - view.y) / speed : 0;
      const land = () => {
        for (const nm of names) {
          const d = this._docFor(nm, doc);
          const loop = dur > 0 && !!d.prefabs[nm]?.fx?.loop;
          const g = this.playFx(this._spot(Number(x), Number(y)), d, nm, { def: 'ground', loop });
          if (g && loop) this.pending.push({ t: Math.max(0, dur - flight), fn: () => g.stop() });
        }
      };
      if (flight > 0.02) this.pending.push({ t: flight, fn: land }); else land();
      n += names.length;
    }
    return n > 0;
  }

  /**
   * [CUSTOM] (user report 2026-10-17) The effects a unit's always-on abilities keep running while it is on the field
   * (bindings `aura` of a summon: 夕's 小自在 — the ink at its feet, the glow with its trail at its eyes), looped on it;
   * applied once its effects are loaded.
   */
  _always(view) {
    const rec = this._rec(view);
    if (!rec?.aura?.length || view.destroyed || view.alive === false) return;
    // (its model must be in: an effect held on a bone — 小自在's eyes — placed before it would stay at its feet)
    // ([CUSTOM 2026-12-09] a summon with no model of its own (bindings noModel) has none to wait for: it waited forever)
    if (view.spineReady === false && !rec.noModel) { this.pending.push({ t: 0.25, fn: () => this._always(view) }); return; }
    const doc = this._doc(view);
    if (!doc) {
      const k = this._key(view);
      if (k) this._docReady(view).then((d) => { if (d && !view.destroyed && view.alive !== false) this._always(view); });
      return;
    }
    let wait = false, on = 0;
    // [CUSTOM 2026-12-21] (owner: "defender-4's defence buff aura is definitely silenceable") the effects of a talent the game
    // silences (bindings `auraSil`: its talent component's _isSilenceable — 御4's defdrn_buff_01_range) are off while the
    // unit is silenced, back once it is not (_auraSilence, every frame)
    const sil = rec.auraSil?.length ? new Set(rec.auraSil) : null;
    if (sil) (this._silAura || (this._silAura = new Map())).set(view.id, view);
    const hushed = !!sil && silencedView(view);
    // [CUSTOM 2026-12-09] (owner: "Ulpianus s3 still has a diamond token") the outfit its summoner wears swaps these
    // effects (bindings outfitFx, from skinpack/<token id>.ab: 乌尔比安 epoque#48's 锚点 token_ulpia_buff_01_epoque#48)
    const tag = typeof view.info?.skin === 'string' && view.info.skin.includes('@') ? view.info.skin.slice(view.info.skin.indexOf('@') + 1) : null;
    const outfit = (tag && rec.outfitFx?.[tag]) || null;
    for (const n0 of rec.aura) {
      if (hushed && sil.has(n0)) continue;
      const n = outfit?.[n0] && this._docFor(outfit[n0], doc) ? outfit[n0] : n0;
      const k = view.id + ':a:' + n0;
      if (this.statusFx.has(k)) { on++; continue; }
      // its textures still loading: try again shortly
      const sw = this._swapFx(view, n, doc), d = this._docFor(sw, doc);
      if (d && !this.lib.ready(d.key, sw)) { this.lib.prepare(d.key, sw); wait = true; continue; }
      const g = this.playFx(view, doc, n, { def: 'foot', loop: true });
      if (g) { this.statusFx.set(k, g); on++; }
    }
    // [CUSTOM 2026-12-09] a summon with no model of its own (bindings noModel: an EmptyAnimator — 乌尔比安's 锚点, 圣聆初雪's
    // frozen gate) is these effects alone in the game: no placeholder diamond once they play (units.js ofxBody)
    if (rec.noModel && on > 0) view.ofxBody = true;
    if (wait) this.pending.push({ t: 0.25, fn: () => this._always(view) });
  }

  /** b.ev 'skill' → { burst, aura }: whether the official effects replace the generic activation burst / active aura. */
  /** [CUSTOM 2026-12-21] The silenceable always-on effects (bindings `auraSil`) off while their unit is silenced, back after. */
  _auraSilence() {
    if (!this._silAura) return;
    for (const [id, view] of this._silAura) {
      if (view.destroyed) { this._silAura.delete(id); continue; }
      const names = this._rec(view)?.auraSil || [];
      if (silencedView(view)) {
        view._auraHushed = true;
        for (const n of names) { const k = id + ':a:' + n, g = this.statusFx.get(k); if (g) { g.stop(); this.statusFx.delete(k); } }
      } else if (view._auraHushed) { view._auraHushed = false; if (view.alive !== false) this._always(view); }
    }
  }

  /** A stand-in view for a map point (x, y): what an effect placed there is drawn against. */
  _spot(x, y) {
    return { id: -1, x, y, z: 0, alive: true, info: {}, root: { zIndex: this._depthAt(x, y, 0.03) } };
  }

  /**
   * [CUSTOM] (user report 2026-10-24) A lock by `src` on `tgt` that the sim names the official projectile of (fx 'lock'
   * `proj`, `fx`: 蕾缪安 S3's projectile_chr_lemuen_s3_aim): the projectile's effects on its target as it is fired
   * (lemuen_skill_03_trail_01, the beam onto the enemy) and the effects the sim adds (`fx`: those its buff plays on the
   * target — lemuen_proj_s3_effect's lemuen_skill_03_crosshair_01) once, and its own effect (the ground mark
   * lemuen_skill_03_crosshair_range) on the enemy — following it, staying where it fell — until `src`'s skill ends.
   * → true when something plays (the generic reticle is then left out).
   */
  lockOn(src, tgt, d) {
    if (!this.enabled || !src || !tgt || !d?.proj) return false;
    const doc = this._doc(src);
    const pj = doc && this._projOf(d.proj);
    if (!pj) return false;
    let n = this._targetStart(src, tgt, doc, pj);
    for (const name of d.fx || []) {
      const dd = this._docFor(name, doc);
      if (dd && this.playFx(tgt, dd, name, { def: 'hit', loop: false })) n++;
    }
    const md = pj.main && this._docFor(pj.main, doc);
    const g = md && this.playFx(tgt, md, pj.main, { def: 'ground', loop: true, hold: true, keepOnDeath: true });
    if (g) {
      n++;
      if (!this.marks.has(src.id)) this.marks.set(src.id, []);
      this.marks.get(src.id).push(g);
    }
    return n > 0;
  }

  /**
   * [CUSTOM] (user report 2026-10-24) A shell `src` fires at (x, y) that the sim names the official projectile of (fx
   * 'bombardShell' `proj`: 蕾缪安 S3's projectile_chr_lemuen_s3_attack): its own effect there — lemuen_skill_03_trail_02,
   * the shell dropping out of the sky (0.27 s, the sim's flight 0.3 s) — and its arrival effect (lemuen_skill_03_hit_01)
   * at the sim's impact ('bombard', landed()). → true when it plays (the generic mortar is then left out).
   */
  shell(src, x, y, d, waited = 0) {
    if (!this.enabled || !src || !d?.proj) return false;
    const doc = this._doc(src);
    const pj = this._projOf(d.proj);
    // [CUSTOM] (owner's report 2026-11-14: 帝国炮火先兆者's lock sometimes a red line from the drone instead of the
    // reticle from the sky) the shooter's document or the shell's textures still loading: it waits for them (in steps of
    // 0.1 game s, at most its flight) instead of the generic mortar
    const flight = Number(d.t) > 0 ? Number(d.t) : 0;
    const md0 = doc && pj?.main && this._docFor(pj.main, doc);
    if (pj?.main && (!md0 || !this.lib.ready(md0.key, pj.main))) {
      if (md0) this.lib.prepare(md0.key, pj.main);
      if (waited + 0.1 < flight) {
        const gen = this.gen;
        this.pending.push({ t: 0.1, fn: () => { if (this.gen === gen && !src.destroyed) this.shell(src, x, y, { ...d, t: flight - 0.1 }, waited + 0.1); } });
      }
      return true;
    }
    const md = md0;
    if (!md) return false;
    // (an AttachToTarget projectile's flight effect lasts until it reaches — its looping parts too: 帝国炮火先兆者's
    // falling shell, 3 s)
    // [CUSTOM 2026-11-23] (owner's report: 帝国炮火先兆者's shell came in slanted, off its red aiming pillar) a flight
    // effect with no spawn location of its own (enemy_emppnt_attack_01_trail: its fx has no `loc`) belongs to the
    // projectile, which stands in the map's frame — not the char frame's 30° tilt; its falling "fixed" node then runs
    // (0.05, 3.73, −5.27) → 0 along the start effect's guangzhu pillar (0, 1.314, −1.85), as in the game. 蕾缪安's
    // lemuen_skill_03_trail_02 names FOOT (loc 1) and keeps the char frame.
    const def = md.prefabs[pj.main]?.fx?.loc == null ? 'ground' : 'foot';
    const g = this.playFx(this._spot(x, y), md, pj.main, { def, loop: !!pj.at });
    if (!g) return false;
    this.shells.push({ src: src.id, x, y, reached: pj.reached, doc, t: this.time, g: pj.at ? g : null });
    if (this.shells.length > 64) this.shells.shift();
    return true;
  }

  /**
   * [CUSTOM] (user report 2026-10-24) A projectile `src` throws at the spot (x, y) that the sim names (fx 'lob' `proj`,
   * `t` its flight in game s: 波登可 S2's vial projectile_chr_podego_s2): its own effect flies there from her muzzle on
   * its arc, and the field the sim starts there when it lands ('zone', zoneLanded) is its arrival effect.
   */
  lob(src, x, y, d) {
    if (!this.enabled || !src || !d?.proj) return false;
    const doc = this._doc(src);
    const pj = doc && this._projOf(d.proj);
    const md = pj?.main && this._docFor(pj.main, doc);
    if (!md) return false;
    const spot = this._spot(x, y);
    // [CUSTOM] (owner's report 2026-11-07) a throw that leaves the hand at its animation's event (LOB_AT): launched then
    // ([CUSTOM 2026-12-23] `thrown`: the sim sends it at the throw itself — a SKILL-state cast's strike, skills.js
    // _holdForCast: no wait of its own)
    const at = d.thrown ? 0 : Number(LOB_AT[d.proj]) || 0;
    const launch = () => {
      if (!this._launch(src, spot, 'lob', md, pj.main, null, pj.mv, pj.arc)) return false;
      const tr = this.trails[this.trails.length - 1];
      if (tr && Number(d.t) > 0) tr.dur = Number(d.t) / this._ts();   // (the sim's flight)
      return true;
    };
    if (at > 0) {
      const gen = this.gen;
      this.pending.push({ t: at, fn: () => { if (this.gen === gen && !src.destroyed && src.alive !== false) launch(); } });
    } else if (!launch()) return false;
    const base = this.proj?.[d.proj] || this.proj?.[d.proj + '_graphic'];
    // [CUSTOM] (owner's report 2026-11-03: 自制投石机's stones) a throw with no field after it (`land`): its arrival effects
    // play once where it lands, at the end of its flight — the sim's damage lands then too
    if (d.land) {
      const names = base?.reached?.length ? base.reached : pj.reached ? [pj.reached] : [];
      const fall = () => { for (const n of names) { const nd = this._docFor(n, doc); if (nd) this.playFx(this._spot(x, y), nd, n, { def: 'ground', loop: false }); } };
      const t = at + (Number(d.t) > 0 ? Number(d.t) : 0);
      if (t > 0.02) this.pending.push({ t, fn: fall }); else fall();
      return true;
    }
    this.lobs.push({ src: src.id, x, y, proj: d.proj, reached: pj.reached, all: base?.reached || [], doc, gt0: this.gtime || 0, flight: at + (Number(d.t) > 0 ? Number(d.t) : 0) });
    if (this.lobs.length > 32) this.lobs.shift();
    return true;
  }

  /** A zone `src` starts at (x, y) for `dur` game s where a lob() landed: that projectile's arrival effect there, looped
   *  for the zone's life. → true when it was one of those (the generic zone is then left out).
   *  [CUSTOM] (owner's report 2026-11-02: 锡人's skill effects were missing) a projectile with several arrival effects
   *  (_effectsWhenReached: 锡人's ring, flask on the ground and splashes) plays them all, each looping as its prefab does;
   *  a zone that starts while its flask still flies (锡人: the sim's area starts at the cast) shows them as it lands. */
  zoneLanded(src, x, y, dur, key = null, d = null) {
    // [CUSTOM] (owner's report 2026-11-03: 引星棘刺 S2's alchemy unit drew the generic zone) a zone the sim re-sends under
    // its `key` as it drifts (棘刺 S2's unit floats away from her): the landed effects move with it
    // [CUSTOM] (owner's report 2026-11-13) and between the sim's sends (once a second) it glides on at the sim's own drift
    // (`vx`, `vy` tiles per game s) and its area effect grows at the sim's rate (`grow`; ZONE_AURA): each send puts it
    // back on the sim's spot and radius (_updateZones)
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    // [CUSTOM] (owner's report 2026-11-14: 引星棘刺 S2's stand-in aura flashed as it ended) the sim's last send of a keyed
    // zone, at the end of its life, finds it already gone: it draws nothing (no generic zone)
    if (key != null && this.zoneEnded?.has(key)) return true;
    if (key != null && this.zoneKeys?.has(key)) {
      const z = this.zoneKeys.get(key);
      z.x = z.sx = x; z.y = z.sy = y;
      if (Number(d?.r) > 0) z.r = Number(d.r);
      z.sr = z.r; z.st = this.zoneT;
      if (Array.isArray(d?.lim)) z.lim = d.lim;
      this._placeZone(z);
      return true;
    }
    const i = this.lobs.findIndex((s) => s.src === src?.id && Math.hypot(s.x - x, s.y - y) < 0.05);
    if (i < 0) return false;
    const [s] = this.lobs.splice(i, 1);
    const names = s.all.length > 1 ? s.all.slice() : s.reached ? [s.reached] : [];
    const aura = s.proj ? ZONE_AURA[s.proj] : null;
    if (aura && !names.includes(aura)) names.push(aura);
    const wait = Math.max(0, s.flight - ((this.gtime || 0) - s.gt0));
    const r0 = Number(d?.r) > 0 ? Number(d.r) : 0;
    const z = key != null ? { x, y, gs: [], vx: num(d?.vx), vy: num(d?.vy), grow: num(d?.grow), r: r0, r0, aura: [],
      sx: x, sy: y, sr: r0, st: this.zoneT, lim: Array.isArray(d?.lim) ? d.lim : null } : null;
    if (z) {
      (this.zoneKeys ||= new Map()).set(key, z);
      this.pending.push({ t: Math.max(0.05, dur), fn: () => { if (this.zoneKeys?.get(key) === z) { this.zoneKeys.delete(key); (this.zoneEnded ||= new Set()).add(key); } } });
    }
    const land = () => {
      if (z?.dead) return;
      for (const n of names) {
        const d = this._docFor(n, s.doc);
        if (!d) continue;
        const loop = names.length > 1 ? !!d.prefabs[n]?.fx?.loop : true;
        // [CUSTOM] (owner's report 2026-11-14: S2's alchemy unit stayed put while its ring drifted) one spot per zone: an
        // effect its prefab holds (thorn2_skill_02_token, hold) follows that spot, so _placeZone moves the spot too
        if (z && !z.spot) z.spot = this._spot(z.x, z.y);
        const g = this.playFx(z ? z.spot : this._spot(x, y), d, n, { def: 'ground', loop });
        if (g && z) { z.gs.push(g); if (n === aura) z.aura.push(g); }
        if (g && loop && dur - wait > 0) this.pending.push({ t: dur - wait, fn: () => g.stop() });
      }
    };
    if (wait > 0.02) this.pending.push({ t: wait, fn: land }); else land();
    return true;
  }

  /** A keyed zone's effects at its spot, its area effect at its radius (ZONE_AURA: × radius / landing radius). */
  _placeZone(z) {
    const k = z.r0 > 0 && z.r > 0 ? z.r / z.r0 : 1;
    if (z.spot) { z.spot.x = z.x; z.spot.y = z.y; z.spot.root.zIndex = this._depthAt(z.x, z.y, 0.03); }
    for (const g of z.gs) {
      for (const it of g.insts || []) {
        if (z.aura.includes(g) && it.opts) it.opts.scale = k;
        it.move?.(z.x, z.y, 0);
      }
    }
  }

  /** [CUSTOM] (owner's report 2026-11-14) the battle's render clock (snapshot time), set each frame until the battle has
   *  ended: the keyed zones glide on it (_updateZones), so they stop with the round. */
  zoneClock(t) { if (Number.isFinite(t)) this.zoneT = t; }

  /** [CUSTOM] (owner's request 2026-11-14) a keyed zone ended by the sim before its time (引星棘刺 S2's unit when he is
   *  knocked out): its effects stop now. */
  zoneEnd(key) {
    const z = key != null ? this.zoneKeys?.get(key) : null;
    if (!z) return;
    z.dead = true;
    for (const g of z.gs) g.stop?.();
    this.zoneKeys.delete(key);
    (this.zoneEnded ||= new Set()).add(key);
  }

  /** The keyed zones glide and grow between the sim's sends (zoneLanded).
   *  [CUSTOM] (owner's report 2026-11-14: the ball and ring overshot, then jumped back at each send) from the last send on
   *  the render clock (zoneClock: the time the sim's spot is at, not the frame time × an estimated rate), no further than
   *  one send interval ahead, kept in the board rect the sim clamps it to (`lim`); frozen once the battle has ended. */
  _updateZones(gdt) {
    if (!this.zoneKeys?.size) return;
    for (const z of this.zoneKeys.values()) {
      if (!z.vx && !z.vy && !z.grow) continue;
      if (Number.isFinite(z.st) && Number.isFinite(this.zoneT)) {
        const el = Math.min(ZONE_SEND_IV, Math.max(0, this.zoneT - z.st));
        z.x = z.sx + z.vx * el; z.y = z.sy + z.vy * el; z.r = z.sr + z.grow * el;
      } else {
        if (!(gdt > 0)) continue;
        z.x += z.vx * gdt; z.y += z.vy * gdt; z.r += z.grow * gdt;
      }
      if (z.lim) {
        z.x = Math.max(z.lim[0], Math.min(z.lim[1], z.x));
        z.y = Math.max(z.lim[2], Math.min(z.lim[3], z.y));
      }
      this._placeZone(z);
    }
  }

  /** The impact ('bombard') of a shell shell() drew: its arrival effect at the spot. → true when it was one of those. */
  landed(src, x, y) {
    const i = this.shells.findIndex((s) => s.src === src?.id && Math.hypot(s.x - x, s.y - y) < 0.05);
    if (i < 0) return false;
    const [s] = this.shells.splice(i, 1);
    s.g?.stop?.();
    const d = s.reached && this._docFor(s.reached, s.doc);
    if (d) this.playFx(this._spot(x, y), d, s.reached, { def: 'ground', loop: false });
    return true;
  }

  /** [CUSTOM] fx 'ofx': an official effect the sim names (`name`) played once on unit `view` from its own effects — one
   *  a buff template creates, which the bindings do not read (蕾缪安's lemuen_skill_03_start_01 as her S3 ends). */
  /**
   * [CUSTOM] (user report 2026-10-25) A 望 piece set off (fx 'explode' skill wang_1/2/3 at tile x, y — height z): the
   * official effects of the token skill (sktok_wang_N, [uc]skills.ab) or, for a 跟子, of her stone projectile
   * (projectile_chr_wang_stoneN): S1 token_wang_skill_01_hit on the tile; S2 token_wang_skill_02_hit along each connected
   * side — ExplodeRow CreateEffect RIGHT, ExplodeCol UP, ExplodeCross both (the map frame's facing rotation: RIGHT 0 —
   * the row —, UP a quarter turn — the column) — and token_wang_skill_02_hit_02 on each enemy hit; S3
   * token_wang_skill_03_hit, token_wang_skill_03_hit_02 on each enemy. A 跟子 adds its _triggeredEffect
   * (wang_passive_01_buff_02) and has no line (the projectile names none). `views`: id → view (the enemies hit).
   * → true when something plays (the generic blast is then left out).
   */
  /**
   * [CUSTOM 2026-12-08] (owner: "I think it has a standin explosion effect?") A 香槟炸弹 going off (fx 'explode' `consumed`
   * of token_10031_swire2_gdtrap, `id` the bomb, `hits` 1 or 2): its own Attack's cast effects at it — the token prefab's
   * (pkgrps/btl_pfb_tokens, bindings chars[token_10031_swire2_gdtrap]): Default token_swire2_attack_01_hit; M2, the mode
   * its skill switches to after duration_switch s (the two-hit blast), token_swire2_attack_01_hit and _hit_02 — from its
   * document token_swire2 (export.py 'token_swire2:token_swire2_'). It drew the generic blast. → true when it plays.
   */
  champagne(view, d) {
    if (!this.enabled || !view || view.info?.spine !== 'token_10031_swire2_gdtrap') return false;
    const rec = this._rec(view);
    const doc = this._doc(view);
    if (!rec || !doc) { this._key(view) && this.lib.load(this._key(view)); return false; }
    const mode = Number(d.hits) >= 2 && rec.modes?.M2 ? rec.modes.M2 : rec.modes?.Default;
    const names = (mode?.abilities?.[0]?.cast || []).flatMap((c) => c[1] || []);
    let n = 0;
    for (const name of names) if (this.playFx(view, doc, name, { def: 'foot', loop: false })) n++;
    return n > 0;
  }

  wangTrap(x, y, z, d, views) {
    if (!this.enabled || !d) return false;
    const tw = this.lib.doc('token_wang');
    if (!tw) { this.lib.load('token_wang'); return false; }
    const wd = this.lib.doc('wang');
    if (!wd) this.lib.load('wang');
    const n0 = { n: 0 };
    const put = (doc, name, rot = 0) => {
      if (!doc?.prefabs?.[name]) return;
      const it = this.player.play(doc.key, name, { x, y, z, frame: 'map', rot, dropRootZ: true, loop: false, stand: true, depth: this._depthAt(x, y, 0.005) });
      if (it) n0.n++;
    };
    const k = d.skill === 'wang_3' ? 3 : d.skill === 'wang_2' ? 2 : 1;
    const follower = !!d.follower;
    if (k === 2) {
      if (!follower) {
        if (d.h) put(tw, 'token_wang_skill_02_hit', 0);                // ExplodeRow: RIGHT
        if (d.v || !d.h) put(tw, 'token_wang_skill_02_hit', Math.PI / 2);  // ExplodeCol: UP
      }
    } else put(tw, k === 3 ? 'token_wang_skill_03_hit' : 'token_wang_skill_01_hit');
    if (follower) put(wd, 'wang_passive_01_buff_02');
    const hit = k === 2 ? 'token_wang_skill_02_hit_02' : k === 3 ? 'token_wang_skill_03_hit_02' : null;
    if (hit) for (const id of d.hits || []) {
      const v = views?.get?.(id);
      if (v && this.playFx(v, tw, hit, { def: 'hit', loop: false })) n0.n++;
    }
    return n0.n > 0;
  }

  /**
   * [CUSTOM] (owner's report 2026-10-31) 谢拉格's 6-member cold wind: the game's own effect — the storm buff
   * act1autochess_bond_eff_kjerag[storm] runs CreateEffectAtScreenPos map_snow_left_2_right at the screen's centre
   * (config/buff_template_holder.ab; battle/prefabs/effects/map.ab, exported as the document map_snow). [ASSUMED] the
   * screen centre is taken on the ground (`x`, `y`, `z`) and the prefab in the map frame. → false when not ready.
   */
  coldWind(x, y, z) {
    if (!this.enabled) return false;
    const name = 'map_snow_left_2_right';
    // its particles fly along the prefab's +y: the rows, bottom to top of the screen (owner 2026-11-03)
    const play = () => !!this.player.play('map_snow', name, { x, y, z, frame: 'map', rot: COLD_WIND_ROT, loop: false });
    const doc = this.lib.doc('map_snow');
    if (doc && !doc.prefabs?.[name]) return false;
    if (doc && this.lib.ready(doc.key, name)) return play();
    // [CUSTOM] (owner's report 2026-11-03: the storm showed the generic blizzard) not loaded yet — the storm comes once a
    // battle, so it never was: it plays as soon as its files are in (the generic one is left out meanwhile)
    const gen = this.gen = (this.gen || 0);
    this.lib.prepare('map_snow', name).then((ok) => { if (ok && this.enabled && this.gen === gen) play(); });
    return true;
  }

  /** [CUSTOM] Load 谢拉格's storm ahead (render/app.js at a battle's start). */
  preloadColdWind() { if (this.enabled) this.lib.prepare('map_snow', 'map_snow_left_2_right'); }

  /**
   * [CUSTOM] (owner's report 2026-11-02: 寒檀 S2's icicles were the generic blast) a skill whose attacks the sim lands on a
   * tile itself (fx 'iceSpike' at the tile): its skill projectile's reached effect there — the game's own icicle,
   * projectile_chr_sntlla_s2 → sntlla_skill_02_start_01 (its fall and impact) — on the ground at (x, y). → false when the
   * running skill has none (灵知 S3's iceSpike: procedural) or it is not ready yet.
   */
  reachedAt(view, x, y, z = 0) {
    if (!this.enabled || !view) return false;
    const doc = this._doc(view);
    const pj = doc ? this.projectile(this._key(view), this._skillNum(view)) : null;
    const n = pj?.reached;
    const d = n && this._docFor(n, doc);
    if (!d) return false;
    if (!this.lib.ready(d.key, n)) { this.lib.prepare(d.key, n); return false; }
    return !!this.player.play(d.key, n, { x, y, z, frame: 'map', dropRootZ: true, depth: this._depthAt(x, y, 0.01) });
  }

  /**
   * [CUSTOM] (owner's report 2026-11-15: 卷心籽's flames were missing) the looping effects of an enemy's battle-prefab mode
   * (bindings enemies[…].modes[mode].buffs) on it until it changes mode or falls: 卷心籽's Default (enemy_ftsjc[can_burn]:
   * enemy_ftzlc_buff_01) from its spawn (ENEMY_MODE_FX), its OnFire (enemy_ftzlc[boom]: enemy_ftzlc_buff_02) once lit
   * (sim fx 'ignite'). The previous mode's effects stop. → true when one plays.
   */
  /**
   * [CUSTOM 2026-11-22] A sim form that is one of the enemy's own modes (咸鳞汁推荐者's 'M2' after its barrel): the old
   * mode's looping buff effects stop, the new one's play (enemyMode), and its attacks are that mode's (_modeKey).
   * → true when the form names one of its modes.
   */
  enemyForm(view, form0) {
    if (!view || !isEnemyView(view)) return false;
    const rec = this._rec(view);
    // ([CUSTOM 2026-12-18] a form back to none — “余音” gold again — is its base mode, if it had left it for another)
    if (form0 === null) {
      const st0 = this.modeFx?.get(view.id);
      const base = rec?.baseMode || rec?.modeOrder?.[0] || 'Default';
      if (!st0?.form || !rec?.modes?.[base]) return false;
      this.enemyMode(view, base);
      const st1 = this.modeFx?.get(view.id);
      if (st1) st1.form = null;
      return true;
    }
    if (typeof form0 !== 'string') return false;
    // [CUSTOM 2026-12-05] (owner: "opfor: rebirth death effect also has generic ring") a sim form standing for one of the
    // enemy's modes under another name (FORM_MODE: a Revive[Trigger] knock-out's 'husk' is its Prop mode)
    const form = rec?.modes?.[form0] ? form0 : FORM_MODE_BY_ENEMY[String(view.info?.defId ?? '')]?.[form0] || FORM_MODE[form0];
    if (!form || !rec?.modes?.[form]) return false;
    this.enemyMode(view, form);
    const st = this.modeFx?.get(view.id);
    if (st) st.form = form;
    return true;
  }

  enemyMode(view, mode, retry = true) {
    if (!this.enabled || !view) return false;
    this.modeFx ||= new Map();
    const st = this.modeFx.get(view.id);
    for (const g of st?.gs || []) g.stop();
    this.modeFx.set(view.id, { mode, gs: [] });
    const m = this._rec(view)?.modes?.[mode], doc = this._doc(view);
    if (!m) return false;
    if (!doc) {
      // (its effects still loading: played once they are, if it is still in that mode)
      const k = this._key(view);
      if (k && retry) Promise.resolve(this.lib.load(k)).then(() => { if (!view.destroyed && this.modeFx.get(view.id)?.mode === mode) this.enemyMode(view, mode, false); });
      return false;
    }
    const gs = this.modeFx.get(view.id).gs;
    if (MODE_BUFFS_BY_SIM.has(String(view.info?.defId ?? ''))) return false;
    const flagged = new Set((FLAG_FX[String(view.info?.defId ?? '')] || []).map((f) => f.name));   // ([CUSTOM 2026-12-05] worn by its flag)
    // ([CUSTOM 2026-12-18] its stealth effect is stealthFx's, drawn while it is hidden: 锏's Reborn common_t_invisible)
    const hid = STEALTH_FX[String(view.info?.defId ?? '')] || STEALTH_FX[String(view.info?.defId ?? '').split('_').slice(0, 3).join('_')];
    for (const b of m.buffs || []) {
      const name = b && b[1];
      if (flagged.has(name) || name === hid) continue;
      // ([CUSTOM 2026-12-18] a buff the sim reports itself — its official key: talent() wears it, e.g. 守墓石像's
      // enemy_refracting in every mode — not twice)
      if (b[0] && this.talentState?.get(view.id + ':' + String(b[0]).split('[')[0])?.[1] > 0) continue;
      const nd = name && this._docFor(name, doc);
      if (!nd) continue;
      const g = this.playFx(view, nd, name, { def: 'foot', loop: true, track: true });
      if (g) gs.push(g);
    }
    return gs.length > 0;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-03: 重犯's aura as it is freed did not play, nor the other prisoners') a prisoner freed
   * (sim fx 'liberate'): its battle prefab's mode L — the buffs it gains there and their effects (bindings modes.L.buffs:
   * enemy_liberty[state]'s common_v015_ liberation_0N_start, once; 重犯's lifbos_liberty enemy_vofsd_def_down_01 and 强壮
   * 囚犯's vofsd_liberty enemy_vofsd_attack_01_buff, looping as their prefabs do, on it until it falls) — and, when it
   * frees the field (`opener`), the cast of its LibertyOthersAbility (enemy_lifbos_open_start).
   * → true when one plays (the generic blast is then left out).
   */
  liberate(view, d = {}) {
    if (!this.enabled || !view) return false;
    const rec = this._rec(view), doc = this._doc(view);
    const m = rec?.modes?.L;
    if (!m || !doc) return false;
    const names = (m.buffs || []).map((x) => x[1]).filter(Boolean);
    if (d.opener) for (const a of m.abilities || []) if (/LibertyOthers/i.test(a.name || '')) for (const e of a.cast || []) names.push(...e[1]);
    // [CUSTOM 2026-12-18] (owner: "do them all") freed, it is in its L mode: its attacks are that mode's (精英囚犯's
    // enemy_lidbox_attack_01_start, _modeKey) and its looping buff effects are that mode's — the base mode's end
    this.modeFx ||= new Map();
    for (const g of this.modeFx.get(view.id)?.gs || []) g.stop();
    const st = { mode: 'L', form: 'L', gs: [] };
    this.modeFx.set(view.id, st);
    let n = 0;
    for (const name of names) {
      const nd = this._docFor(name, doc);
      if (!nd) continue;
      const loop = !!nd.prefabs[name]?.fx?.loop;
      const g = this.playFx(view, nd, name, loop ? { def: 'foot', loop: true, track: true } : { def: 'foot', loop: false });
      if (g) { n++; if (loop) st.gs.push(g); }
    }
    return n > 0;
  }

  /**
   * [CUSTOM] (owner's request 2026-11-03: "if some effect is using the fallback effect … find the proper effects and
   * don't play the fallback") whether the procedural effect of a sim fx is left out because the game's own effects
   * stand for it. → true to leave it out.
   *  - On its operator (the fx at the unit it names, no other source): the operator's equipped skill has official
   *    effects in the game's bindings (its cast / range / buff / aura effects, its mode's attacks — played by skill(),
   *    the attack and hit paths), so the sparkle, ring or burst drawn there on top is a stand-in: 德克萨斯 S2's ring under
   *    texas_skill_01_range, 银灰 S3's slashes under his mode's hits, 莫斯提马 S3's zone under mostma_skill_03_range_02 …
   *  - Elsewhere, only the effects the game draws there itself (FX_COVERED_AT): 妮芙 S2's blast where her projectile's
   *    reached effects land, 烛煌 S3's splash under her mode's hits; 异客 S3 / 溯光星源 S2 play their own (pasngrStorm,
   *    halo2Link).
   * UI cues (DP / SP numbers, crit / dodge flashes, aim reticles) always stay.
   */
  covers(kind, x, y, ex, viewOf) {
    if (!this.enabled || !this.bind || !ex || typeof ex !== 'object') return false;
    // [CUSTOM 2026-12-21] (owner: "rhine defense senior member has a shield effect, when this shield pops, theres a stand-in
    // hexagon shaped effect. investigate whether an effect is missing or the game simply has no effect there") a shield
    // that wore the game's own effect breaks with that effect's own end: 莱茵生命防卫科高级成员's lysdb[damage_block_once]
    // (buff_template_holder: BlockDamage with no _specifyBlockEffect, FinishBuffsById — no break effect anywhere) takes
    // enemy_lysdb_attack_buff off, which fades out (its fin, 0.5 s). Its end came with this break (_wornEnded: the same
    // moment); a shield with no effect of the game's (an operator's vest, a stand-in shield) still shatters
    if (kind === 'shieldBreak' && ex.id != null && this._fxEnded?.get(ex.id) >= this.time - 0.1) return true;
    const spec = fxSpec(kind, ex);
    if (FX_UI_ARCH.has(spec.a)) return false;
    const own = ex.id != null ? viewOf(ex.id) : null;
    const src = ex.src != null ? viewOf(ex.src) : null;
    const at = FX_COVERED_AT.find((c) => c.kind === kind && (c.skill == null || c.skill === ex.skill));
    if (at) {
      const v = (at.by === 'src' ? src : own);
      if (v && at.char.test(String(v.info?.spine ?? '')) && this._doc(v)) return true;
    }
    // a unit's own motion (a push / pull / dash / lift-off / blink — the model moves, its clips play) or a summon's
    // arrival (the token's own deploy clip and birth effect): nothing procedural on top when an operator with effects of
    // its own caused it (the fx's src / from, else the unit it is on)
    if (FX_MOTION_ARCH.has(spec.a)) {
      const by = viewOf(ex.src ?? ex.from) || own;
      if (by && !by.destroyed && !enemyModelView(by) && this._hasDoc(by)) return true;
    }
    if (!own || own.destroyed || enemyModelView(own) || !FX_OWN_ARCH.has(spec.a) || FX_PLACED.has(kind)) return false;
    if ((ex.src != null && ex.src !== ex.id) || (ex.from != null && ex.from !== ex.id)) return false;
    // a summon with effects of its own (bindings chars[tokenId] with its fxDoc: 风丸's <替身> — kazema_birth_01_start as it
    // appears, its origami burst paired with that effect, bindings talentFx): nothing procedural on it either
    if (typeof own.info?.spine === 'string' && own.info.spine.startsWith('token_')) {
      const r = this._rec(own);
      if (!r || !this._hasDoc(own)) return false;
      if (Number.isFinite(x) && Number.isFinite(y) && Math.hypot(own.x - x, own.y - y) > 0.75) return false;
      return !!((r.aura && r.aura.length) || Object.keys(r.modes || {}).length || (r.talentFx && r.talentFx.length));
    }
    if ((ex.src != null && ex.src !== ex.id) || (ex.from != null && ex.from !== ex.id)) return false;
    if (Number.isFinite(x) && Number.isFinite(y) && Math.hypot(own.x - x, own.y - y) > 0.75) return false;
    if (!this._hasDoc(own)) return false;
    return skillHasFx(this._skillRec(own, this._skillNum(own)));
  }

  /** [CUSTOM 2026-12-21] An effect of the game's the unit wore (a talent buff's, a kit-placed one) has just ended (covers). */
  _wornEnded(view) { if (view && view.id != null) (this._fxEnded || (this._fxEnded = new Map())).set(view.id, this.time); }

  /** [CUSTOM] Whether a unit has an effect file with effects in it (one still loading counts; a missing one — a 404,
   *  kept as null — or an empty one — 电弧's radian.json, its prefabs named raidian_* not exported — does not). */
  _hasDoc(view) {
    const k = this._key(view);
    if (!k) return false;
    const kd = this.lib.docs?.get(k);
    if (this.lib.docs?.has(k) && kd === null) return false;
    if (kd && !(kd instanceof Promise) && !Object.keys(kd.prefabs || {}).length) return false;
    if (!this.lib.docs?.has(k)) this.lib.load(k);
    return true;
  }

  /**
   * [CUSTOM] (owner's request 2026-11-03) 异客 S3's storm (sim fx 'storm' at its centre, `duration` game s; 'lightning' on
   * each enemy a strike or its chain hits): its official projectile projectile_chr_pasngr_s3 — the range effect it
   * reaches, pasngr_skill_03_range (looping), for the storm's life at its centre, and its hit pasngr_attack_hit on each
   * enemy struck. → true when it plays (the generic zone / bolt left out).
   */
  /**
   * [CUSTOM] (owner's report 2026-11-13: "Gladiia s3 should have textures on the whirlpool but ours is just pure white")
   * 歌蕾蒂娅 S3's whirlpool (sim fx 'tornado' at the bound target, `duration`): her ChantAttack2's projectile
   * projectile_chr_glady_s3_2 — its reached effects glady_skill_03_range and glady_skill_03_range_02 (both looping) at that
   * point for the skill's duration, instead of the generic white zone; its pulses ('tornadoPulse') draw nothing more —
   * the whirlpool is already spinning there. → true when it plays.
   */
  gladyTornado(view, kind, x, y, d = {}) {
    if (!this.enabled || !view || !/glady/.test(String(view.info?.spine ?? ''))) return false;
    if (kind === 'tornadoPulse') return !!this._gladyOn?.has(view.id);
    const doc = this._doc(view), T = this.proj, base = T && (T.projectile_chr_glady_s3_2 || null);
    const names = (base?.reached || []).filter((n) => doc?.prefabs?.[n]);
    if (!doc || !names.length) return false;
    const dur = Number(d.duration ?? d.dur) || 0;
    const gs = [];
    const spot = this._spot(x, y);
    for (const n of names) {
      const g = this.playFx(spot, doc, n, { def: 'ground', loop: true });
      if (g) gs.push(g);
    }
    if (!gs.length) return false;
    const on = this._gladyOn || (this._gladyOn = new Map());
    const tok = {};
    on.set(view.id, tok);
    const end = () => { for (const g of gs) g.stop(); if (on.get(view.id) === tok) on.delete(view.id); };
    // [CUSTOM] (owner's reference video 2026-11-14: it was drawn twice — here and by the kit's own keyed ofx, now gone)
    // the sim's ofx stop 'glady:s3:<id>' ends it with the skill (early on a knock-out), else its duration
    this.placed ||= new Map();
    const key = `glady:s3:${view.id}`, z = { x, y, gs };
    this.placed.set(key, z);
    this.pending.push({ t: Math.max(0.05, dur), fn: () => { end(); if (this.placed.get(key) === z) this.placed.delete(key); } });
    return true;
  }

  pasngrStorm(view, kind, x, y, d = {}, viewOf = () => null) {
    if (!this.enabled || !view || !/pasngr/.test(String(view.info?.spine ?? ''))) return false;
    const doc = this._doc(view), pj = this._projOf('projectile_chr_pasngr_s3');
    if (!doc || !pj) return false;
    if (kind === 'storm') {
      const n = pj.reached, nd = n && this._docFor(n, doc);
      if (!nd) return false;
      const g = this.playFx(this._spot(x, y), nd, n, { def: 'ground', loop: true });
      const dur = Number(d.duration ?? d.dur) || 0;
      if (g && dur > 0) this.pending.push({ t: dur, fn: () => g.stop() });
      return !!g;
    }
    // [CUSTOM 2026-12-23] (owner: "audit passenger fully") a strike of the storm as its projectile draws it
    // (projectile_chr_pasngr_s3, [uc]projectiles.ab): its first target the special hit (_playSpecialEffectOnFirstOne,
    // _specialHitEffect pasngr_skill_03_hit) [ASSUMED: in place of the hit, not beside it], each bounce its chain line
    // (_mainEffect pasngr_attack_line) from the target before (the sim's `from`) and its hit (_effectsWhenHit
    // pasngr_attack_hit). The strike's damage draws no second hit (damage(): stormHit). Until now every target took
    // pasngr_attack_hit twice — here and from its damage — with no line and no special hit
    const tgt = d.id != null ? viewOf(d.id) : null;
    const host = tgt && !tgt.destroyed ? tgt : this._spot(x, y);
    const prev = d.from != null ? viewOf(d.from) : null;
    if (prev && !prev.destroyed && tgt && !tgt.destroyed) this._stormLine(prev, tgt, doc);
    const sp = d.from == null && this._docFor('pasngr_skill_03_hit', doc) ? 'pasngr_skill_03_hit' : null;
    const h = sp || pj.hit, hd = h && this._docFor(h, doc);
    if (!hd) return false;
    if (tgt) (this.stormHit || (this.stormHit = new Map())).set(tgt.id, { src: view, at: this.gtime || 0 });
    return !!this.playFx(host, hd, h, { def: 'hit', loop: false });
  }

  /** [CUSTOM 2026-12-23] 异客 S3: a storm strike's chain line (pasngr_attack_line) from one target to the next. */
  _stormLine(prev, next, doc) {
    const m = this._projOf('projectile_chr_pasngr_s3')?.main;
    const name = (Array.isArray(m) ? m[0] : m) || 'pasngr_attack_line';
    const dl = this._docFor(name, doc);
    if (!dl) return;
    if (!this.lib.ready(dl.key, name)) { this.lib.prepare(dl.key, name); return; }
    const a = [0, 0, 0], b = [0, 0, 0];
    const line = () => {
      a[0] = prev.x + (prev.hoverX || 0); a[1] = prev.y + (prev.hoverY || 0); a[2] = -this._bodyZ(prev, 0.5);
      b[0] = next.x + (next.hoverX || 0); b[1] = next.y + (next.hoverY || 0); b[2] = -this._bodyZ(next, 0.5);
      return [a, b];
    };
    const o = this._placeFx(prev, dl, name, { def: 'hit', loop: false });
    const g = this.player.play(dl.key, name, { ...o, loop: false, line });
    // (as a chain shot's line: it ends with its strike — CHAIN_LINE_END after it)
    if (g) this.pending.push({ t: CHAIN_LINE_END, fn: () => g.stop?.() });
  }

  /** [CUSTOM 2026-11-27] Whether the running skill `skill` fires its prefab ability's own projectile (SKILL_SHOT_OWN_PROJ). */
  _skillOwnProj(src, skill) {
    return !!skill && SKILL_SHOT_OWN_PROJ.has(src?.info?.skillPrefab || `skchr_${String(src?.info?.spine || '').split('_').slice(2).join('_')}_${skill}`);
  }

  /**
   * [CUSTOM 2026-11-27] (owner: "the heal arc looks like a fallback but i'm not sure") The chain line of a projectile:
   * the `_mainEffect` its prefab names besides its flying one (_proj.json `main` lists every behaviour's — the flying
   * effect is its `_graphic` part's) — the ChainLightningEffectBehaviour's line, which the client plays between the
   * chain's targets as the shot reaches them (render/vfx/flight.js projectileParts `chain`): projectile_chr_papyrs →
   * papyrs_line_01 (异客 pasngr_attack_line, 惊蛰 leizi_attack_02_line …). Null for a projectile with none.
   */
  _chainLine(name) {
    const T = this.proj;
    if (!T || !name) return null;
    const n = String(name);
    const base = T[n] || T[n.toLowerCase()], gfx = T[n + '_graphic'] || T[n.toLowerCase() + '_graphic'];
    if (!base?.main || !gfx?.main) return null;
    return base.main.find((m) => typeof m === 'string' && !gfx.main.includes(m)) || null;
  }

  /** [CUSTOM 2026-11-27] An attack of `src` on `tgt` with projectile `name`: a chain shot opens its chain there (chainBounce). */
  _openChain(src, tgt, doc, name) {
    const line = this._chainLine(name);
    if (!line || !tgt || !this._docFor(line, doc)) return;
    const pj = this._projOf(name);
    const c = { src, doc, line, hit: pj?.hit || null, until: (this.gtime || 0) + CHAIN_OPEN_S };
    (this.chainOf || (this.chainOf = new Map())).set(tgt.id, c);
    // a heal shot (an ally's on an ally): its projectile's hit on the ally as it arrives (the flight of _launch, game s)
    // — a heal draws no hit of its own (no 'dmg'); officialHeal() keeps the generic heal glow off it
    // (a 链愈师's: the other shooters with a chain line strike enemies or link no heal)
    const dh = c.hit && !isEnemyView(src) && !isEnemyView(tgt) && this.ctx.subProf?.(src) === 'chainhealer' && this._docFor(c.hit, doc);
    if (!dh) return false;
    const ts = this._ts(), sp = this.ctx.projSpeed ? this.ctx.projSpeed('orb') : 12;
    const fly = Math.min(TRAIL_MAX * ts, Math.max(TRAIL_MIN * ts, Math.hypot(tgt.x - src.x, tgt.y - src.y) / (sp || 12)));
    this._healOwn(tgt, fly + 0.5);
    this.pending.push({ t: fly, fn: () => { if (!tgt.destroyed && tgt.alive !== false) this.playFx(tgt, dh, c.hit, { def: 'hit', loop: false }); } });
    return true;
  }

  /**
   * [CUSTOM 2026-12-24] (owner: "she throws projectiles when she heals? and they are visible and audible?" → "ok") A heal
   * shot (an operator's projectile on an ally) just launched (`_launch`, its trail the last of this.trails): the projectile's
   * own hit effect on the ally as it arrives, as the game plays a projectile's hit effects when it reaches its target
   * whatever it does there — 古米's ration (projectile_sunbr: sunbr_skill_01_hit, S1 and S2's serving), every healer's
   * projectile with a hit effect. A heal draws no hit of its own (no 'dmg'): it was the generic heal glow, which
   * officialHeal() now keeps off. Not a chain healer's (_openChain plays it), an enemy's or a shot on an enemy.
   */
  _healShotHit(src, tgt, doc, pj) {
    if (!tgt || !pj?.hit || isEnemyView(src) || isEnemyView(tgt)) return;
    const dh = this._docFor(pj.hit, doc);
    const tr = this.trails[this.trails.length - 1];
    if (!dh || !tr) return;
    const fly = tr.dur * this._ts();
    this._healOwn(tgt, fly + 0.5);
    this.pending.push({ t: fly, fn: () => { if (!tgt.destroyed && tgt.alive !== false) this.playFx(tgt, dh, pj.hit, { def: 'hit', loop: false }); } });
  }

  /** [CUSTOM 2026-11-27] A heal on `view` within `s` game s is drawn by an official hit (officialHeal). */
  _healOwn(view, s) {
    (this.healOwn || (this.healOwn = new Map())).set(view.id, (this.gtime || 0) + s);
  }

  /**
   * [CUSTOM 2026-11-27] (owner: "the heal arc looks like a fallback but i'm not sure") Whether b.ev 'heal' on `view` now is
   * drawn by an official hit (a chain heal shot's: _openChain, chainBounce) — render/app.js then shows its number only.
   */
  officialHeal(view) {
    const t = view && this.enabled && this.healOwn ? this.healOwn.get(view.id) : null;
    return t != null && (this.gtime || 0) <= t;
  }

  /**
   * [CUSTOM 2026-11-27] (owner: "the heal arc looks like a fallback but i'm not sure") b.ev ['atk', prev, next, 'chain' |
   * 'chainHeal']: a bounce of a chain an official shot opened on `prev` (_openChain — the sim names the previous target
   * as its source and bounces in the tick its shot lands): the shot's chain line from prev's HitPoint to next's
   * (ChainLightningHitBehaviour → PlayLineEffect) and the projectile's hit on next — 莎草's papyrs_line_01 and
   * papyrs_hit_01 (S2: papyrs_skill2_hit_01), not the generic green arc (render/fx/projectiles.js _beam). → true when
   * drawn. [ASSUMED: every bounce at once (`_interval` 0), the line between the HitPoints]
   */
  chainBounce(prev, next, kind = 'chainHeal') {
    if (!this.enabled || !prev || !next || prev === next || !this.chainOf) return false;
    const c = this.chainOf.get(prev.id);
    if (!c || (this.gtime || 0) > c.until) return false;
    this.chainOf.set(next.id, c);
    const dl = this._docFor(c.line, c.doc);
    if (!dl) return false;
    if (!this.lib.ready(dl.key, c.line)) { this.lib.prepare(dl.key, c.line); return false; }
    const a = [0, 0, 0], b = [0, 0, 0];
    const line = () => {
      a[0] = prev.x + (prev.hoverX || 0); a[1] = prev.y + (prev.hoverY || 0); a[2] = -this._bodyZ(prev, 0.5);
      b[0] = next.x + (next.hoverX || 0); b[1] = next.y + (next.hoverY || 0); b[2] = -this._bodyZ(next, 0.5);
      return [a, b];
    };
    const o = this._placeFx(prev, dl, c.line, { def: 'hit', loop: false });
    const g = this.player.play(dl.key, c.line, { ...o, loop: false, line });
    if (!g) return false;
    // [CUSTOM 2026-12-03] (owner: "leizi's outfit's attacks projectile lighting lingers for a long time … when it hops
    // between enemies it stays for a long time") the line lasts as long as its shot: the game's ChainLightningEffectBehaviour
    // keeps one line effect (PlayLineEffect finishes the last one as it draws the next) and finishes it when the projectile
    // stops — after its last bounce — and it then fades for its own _delayToFinish (fx.fin, 0.5 s). Left to itself, the
    // line prefab's looping holder system ('fixed', 2 s + 5 s lifetime) kept 惊蛰's lightning up for 7 s. Here: every line
    // of the chain ends CHAIN_LINE_END s after its latest bounce
    (c.lines ||= []).push(g);
    const at = c.lastBounce = (this.gtime || 0);
    this.pending.push({ t: CHAIN_LINE_END, fn: () => {
      if (c.lastBounce !== at) return;
      for (const l of c.lines) l.stop?.();
      c.lines = [];
    } });
    // (a heal shows no hit of its own — no 'dmg' plays it; a damage bounce's hit comes with its damage, damage())
    const dh = kind === 'chainHeal' && c.hit && this._docFor(c.hit, c.doc);
    if (dh && !next.destroyed && this.playFx(next, dh, c.hit, { def: 'hit', loop: false })) this._healOwn(next, 0.3);
    return true;
  }

  /**
   * [CUSTOM] (owner's request 2026-11-03) 溯光星源 S2's link between the enemies her shot hit (sim fx 'link' `ids`: the
   * first one, then the others): her LinkOther ability's projectile projectile_chr_halo2_s2_link — its line
   * halo2_skill_02_line_01 from the first enemy to each other one and its hit halo2_skill_02_hit_02 on it. → true when it
   * plays (the generic beam left out).
   */
  halo2Link(view, ids, viewOf, s3 = false) {
    if (!this.enabled || !view || !Array.isArray(ids) || ids.length < 2 || !/halo2/.test(String(view.info?.spine ?? ''))) return false;
    const doc = this._doc(view), pj0 = this._projOf('projectile_chr_halo2_s2_link');
    // (S3's link — the kit tags it skill 'skchr_halo2_3' — is its own line, halo2_skill_03_line_01, which no projectile
    // carries; its hit is S2's link hit)
    const pj = s3 && pj0 ? { ...pj0, main: 'halo2_skill_03_line_01' } : pj0;
    if (!doc || !pj?.main || !doc.prefabs[pj.main]) return false;
    if (!this.lib.ready(doc.key, pj.main)) { this.lib.prepare(doc.key, pj.main); if (pj.hit) this.lib.prepare(doc.key, pj.hit); return false; }
    const a0 = viewOf(ids[0]);
    if (!a0 || a0.destroyed) return false;
    let n = 0;
    for (const id of ids.slice(1)) {
      const b0 = viewOf(id);
      if (!b0 || b0.destroyed) continue;
      const a = [0, 0, 0], b = [0, 0, 0];
      const line = () => {
        a[0] = (a0.x + (a0.hoverX || 0)); a[1] = (a0.y + (a0.hoverY || 0)); a[2] = -this._bodyZ(a0, 0.5);
        b[0] = (b0.x + (b0.hoverX || 0)); b[1] = (b0.y + (b0.hoverY || 0)); b[2] = -this._bodyZ(b0, 0.5);
        return [a, b];
      };
      const o = this._placeFx(a0, doc, pj.main, { def: 'hit', loop: false });
      if (this.player.play(doc.key, pj.main, { ...o, loop: false, line })) n++;
      if (pj.hit && doc.prefabs[pj.hit]) this.playFx(b0, doc, pj.hit, { def: 'hit', loop: false });
    }
    return n > 0;
  }

  /**
   * [CUSTOM] (owner's request 2026-11-03: "I don't want any fallbacks") An official effect a kit names (sim fx 'ofx',
   * standing for the generic drawing it used to send): `name` — one prefab or a list — from the effect document of `src`
   * (default: the unit `id`), played on the unit `on` (default `id`; it follows it), or at the event's (x, y) on the
   * ground when `at` is 'spot' (or no unit is given). `mount`: the mount point ('foot', 'hit', 'ground' …; default: the
   * prefab's own, else 'foot' / 'ground'); `dur` game s: it loops that long (else as its prefab does, once or looping
   * until stopped); `key`: the same key sent again moves it to the new spot (a drifting object) and `stop: true` ends it.
   * → true when one plays.
   */
  place(x, y, d, viewOf) {
    if (!this.enabled || !d) return false;
    this.placed ||= new Map();
    const key = d.key != null ? String(d.key) : null;
    const cur = key ? this.placed.get(key) : null;
    if (cur) {
      if (d.stop) { for (const g of cur.gs) g.stop(); if (cur.icon) this._markIcon(cur.icon.view, cur.icon.key, false); if (cur.view) this._wornEnded(cur.view); this.placed.delete(key); return true; }
      if (Number.isFinite(x) && Number.isFinite(y)) { cur.x = x; cur.y = y; for (const g of cur.gs) for (const it of g.insts || []) it.move?.(x, y, 0); }
      return true;
    }
    if (d.stop) return true;
    const src = viewOf(d.src ?? d.id);
    const doc = src && this._doc(src);
    if (!doc) return false;
    if (d.line && d.on != null) {
      const g = this.lineFx(src, viewOf(d.on), [].concat(d.name || [])[0], Number(d.dur) || 0);
      if (key && g && g !== true) this.placed.set(key, { x, y, gs: [g] });
      return !!g;
    }
    const spot = d.at === 'spot' || (d.on == null && d.id == null);
    const on = spot ? null : viewOf(d.on ?? d.id);
    if (!spot && (!on || on.destroyed)) return false;
    // ([CUSTOM 2026-12-06] a spot effect laid the way its unit faced — `dir`, 'UP' | 'RIGHT' | 'DOWN' | 'LEFT': 伊内丝's sentry
    // ring, ines_range_01 FOUR_DIRECTION, turned as her range is)
    const where = spot ? (typeof d.dir === 'string' ? { ...this._spot(x, y), dir: d.dir } : this._spot(x, y)) : on;
    const dur = Number(d.dur ?? d.duration) || 0;
    const gs = [];
    let waiting = false;
    for (const n of [].concat(d.name || [])) {
      const nd = n && this._docFor(n, doc);
      // [CUSTOM] (owner's report 2026-11-11: a rare effect from another document — the Siracusa proc's
      // common_071_bond_siracusa_hit_01 — was lost the first time, its document still loading) played once it is in
      if (!nd) { if (n && !d._waited && this.lib.doc(this._docKey(n)) == null) waiting = true; continue; }
      // ([CUSTOM 2026-12-20] `loop: false`: one play of a prefab that loops — a hit effect the game plays once, 炎佑's
      // enemy_acloon_skill_hit — not left looping on the unit for good)
      const loop = dur > 0 ? true : d.loop === false ? false : undefined;
      const g = this.playFx(where, nd, n, { def: d.mount || (spot ? 'ground' : 'foot'), loop, ...(spot ? {} : { track: true }) });
      if (!g) continue;
      gs.push(g);
      if (dur > 0) this.pending.push({ t: dur, fn: () => g.stop() });
    }
    if (waiting && !gs.length) {
      this.pending.push({ t: 0.25, fn: () => { if (spot || (on && !on.destroyed && on.alive !== false)) this.place(x, y, { ...d, _waited: true }, viewOf); } });
      return true;
    }
    if (key && gs.length) {
      const z = { x, y, gs, view: spot ? null : on };
      // [CUSTOM 2026-12-20] (owner: "gnosis talent effect now shows a ring on operators that gets the buff, remove the
      // shield icon on the buffed operators that get the \"resist\"") `marks`: the sim status this mark is the game's own
      // drawing of (灵知's talent: 'resist', its common_ resistance_01 ring) — no icon of ours for it on the unit while the
      // mark holds (view.ofxIcons, as a status's own mark: status())
      const icon = !spot && d.marks ? statusIconKey(String(d.marks)) : null;
      if (icon) { z.icon = { view: on, key: icon }; this._markIcon(on, icon, true); }
      this.placed.set(key, z);
      if (dur > 0) this.pending.push({ t: dur, fn: () => { if (this.placed.get(key) === z) { if (z.icon) this._markIcon(z.icon.view, z.icon.key, false); this.placed.delete(key); } } });
    }
    return gs.length > 0;
  }

  /**
   * [CUSTOM 2026-12-20] (owner: "blaze alter's talent prevents her from dying once and gives her a shield. this effect
   * persists even after death") a kit's held effect on a unit (place: `key`, `on`) ends with that unit, as a status's
   * does (update): 百炼嘉维尔 dying while down left her down and shield looks burning where she fell.
   */
  _endPlacedWithUnits() {
    if (!this.placed) return;
    for (const [k, z] of this.placed) {
      const v = z.view;
      if (!v || !(v.destroyed || v.alive === false || v.down)) continue;   // (a downed operator's as well: update)
      for (const g of z.gs) g.stop();
      if (z.icon) this._markIcon(z.icon.view, z.icon.key, false);
      this.placed.delete(k);
    }
  }

  /**
   * [CUSTOM] (owner's request 2026-11-03) A projectile a kit fires itself (sim fx 'shot': `proj`, the official key, from
   * the document of `id`; to the unit `to` or the spot (x, y); `from`: another unit it leaves from — a chain's previous
   * link — else `id`'s muzzle; `t`: the sim's flight, game s): its flight effect, its hit on the unit it reaches and
   * its reached effects where it lands. → true when it flies.
   */
  shot(x, y, d, viewOf) {
    if (!this.enabled || !d?.proj) return false;
    const src = viewOf(d.id);
    const doc = src && this._doc(src);
    const pj = doc && this._projOf(d.proj);
    if (!pj) return false;
    const base = this.proj?.[d.proj] || this.proj?.[d.proj + '_graphic'] || {};
    const tgtV = d.to != null ? viewOf(d.to) : null;
    const tgt = tgtV && !tgtV.destroyed ? tgtV : this._spot(x, y);
    const fv = d.from != null ? viewOf(d.from) : null;
    // (from another unit — a chain's previous link — or from a spot `fromX` / `fromY` on the ground: 伊内丝 S3's recalled
    // sentry)
    const from = fv && !fv.destroyed ? { id: -1, x: fv.x, y: fv.y, z: fv.z || 0, hover: fv.hover || 0, hoverX: fv.hoverX || 0, hoverY: fv.hoverY || 0, _headTiles: fv._headTiles, info: {}, root: fv.root }
      : Number.isFinite(d.fromX) && Number.isFinite(d.fromY) ? this._spot(d.fromX, d.fromY) : src;
    const md = pj.main && this._docFor(pj.main, doc);
    let dur = 0;
    if (md && this._launch(from, tgt, 'enemy', md, pj.main, null, pj.mv, pj.arc)) {
      const tr = this.trails[this.trails.length - 1];
      if (tr && Number(d.t) > 0) tr.dur = Number(d.t) / this._ts();
      dur = tr ? tr.dur * this._ts() : 0;
    }
    const hits = [].concat(base.hit || pj.hit || []);
    const reached = [].concat(base.reached || pj.reached || []);
    if (!md && !hits.length && !reached.length) return false;
    const land = () => {
      if (tgtV && !tgtV.destroyed && tgtV.alive !== false) for (const n of hits) { const nd = this._docFor(n, doc); if (nd) this.playFx(tgtV, nd, n, { def: 'hit', loop: false }); }
      for (const n of reached) { const nd = this._docFor(n, doc); if (nd) this.playFx(this._spot(tgt.x, tgt.y), nd, n, { def: 'ground', loop: false }); }
    };
    if (dur > 0.02) this.pending.push({ t: dur, fn: land }); else land();
    return true;
  }

  // [CUSTOM 2026-12-19] (owner: "then wire up the 6 effects?") `now`: the sim places it at the moment its own delay
  // leads to (煌 S3's huang_skill_03_range, 2.2 s after the Loop_End's check point, at her finish burst): played at once
  named(view, name, opts) {
    if (!this.enabled || !view || !name) return false;
    const doc = this._doc(view);
    const d = doc && this._docFor(name, doc);
    return !!(d && this.playFx(view, d, name, { def: 'foot', loop: false, now: !!opts?.now }));
  }

  skill(view, on, opts) {
    const res = { burst: false, aura: false };
    // [CUSTOM] (owner's report 2026-11-06) `resume`: a skill already running when its view came into sight (render/app.js
    // resumeSkillFx) — only its running effects (buffs, attached, aura, a looping start / range); no cast / begin burst
    const resume = !!opts?.resume;
    if (!this.enabled || !view) return res;
    const doc = this._doc(view);
    const cur = this.skills.get(view.id);
    if (!on && opts?.held) {
      // [CUSTOM 2026-12-09] (owner: "Hoshiguma outfit s2, swire the elegant wit outfit s2, they have an effect that plays …
      // Right now they play on deploy and disappear. Is that normal?") a deploy-time passive's clip window ended
      // (render/app.js skillFx `held`): its buffs' effects the game keeps as long as the unit stays (bindings `inf`:
      // lifeTimeType INFINITY — 星熊 S2's thorns, 琳琅诗怀雅 S2's bomb range) stay on, the rest end with the window
      if (!cur) return res;
      const inf = new Set(this._skillRec(view, cur.num)?.inf || []);
      const keep = cur.loops.filter((it) => it && inf.has(it._fxName));
      for (const it of cur.loops) if (!keep.includes(it)) it.stop();
      cur.loops = keep;
      cur.held = inf;   // (a held effect still loading starts later: the retry below plays only these)
      if (!keep.length && ![...inf].some((n) => cur.names?.has(n))) this.skills.delete(view.id);
      return res;
    }
    if (!on) {
      if (cur) { for (const it of cur.loops) it.stop(); this.skills.delete(view.id); }
      // (its lock marks end with it: the game finishes its managed projectiles as the skill ends — 蕾缪安 lemuen_s3_end)
      const mk = this.marks.get(view.id);
      if (mk) { for (const g of mk) g.stop(); this.marks.delete(view.id); }
      const wall = this.walls?.get(view.id);
      if (wall) { wall.stop(); this.walls.delete(view.id); }
      if (doc && cur) {
        const end = pickPrefab(doc, 'end', { skill: cur.num });
        // [CUSTOM 2026-12-08] (owner: "there's another blue border popping up, it ignores the camera angle … it looks
        // perfectly straight") placed as every other effect of hers (playFx: the outfit's own copy, a ground spawn laid on
        // the ground) — played raw here, 锏's blkkgt_skill_03_end stood up facing the camera, in her default look — and
        // not at all when it is one of the skill's finish-ability casts: her kit places those as the skill ends
        const fin = end && finishCastNames(this._skillKey(view, cur.num), this._skillRec(view, cur.num));
        const base = end && String(end.name).replace(/_[a-z0-9]+#\d+$/i, '');
        // ([CUSTOM 2026-12-19] nor when the skill's bindings place it themselves — a play-on-event effect: 煌 S3's
        // huang_skill_03_end at its finish burst, which her kit places, not when the skill stops a second later)
        const placed = end && (this._skillRec(view, cur.num)?.play || []).some((e) => e[1] === end.name || e[1] === base);
        if (end && end.grp === 'sk' && !noEndFx(end.name) && !fin.has(end.name) && !fin.has(base) && !placed) this.playFx(view, doc, end.name, { def: 'foot', loop: false });
      }
      return { burst: !!cur, aura: !!cur?.buff };
    }
    const num = this._skillNum(view);
    // [CUSTOM] (user report: a skill's first activation of the round showed nothing) the operator's effect document still
    // loading: its official effects start once it is in, if the skill still runs (the generic burst is not played for an
    // operator the game's bindings know)
    // [CUSTOM] (user report 2026-10-25: 宴's S2, on from her first deployment, showed nothing until a 突袭 redeploy) the
    // same when the bindings are not in yet either — then the generic effects are left to the caller
    if (!doc && num && this._key(view)) {
      const known = !!this._rec(view);
      // ([CUSTOM 2026-11-28] _docReady: once the outfit's sk_<key> is in too — waiting on the operator's document alone
      // froze the page, see _docReady)
      this._docReady(view).then((d) => {
        // ([CUSTOM 2026-12-09] a deploy-time passive never shows the flag: it is on all battle — render/app.js skillFx)
        if (d && !view.destroyed && view.alive !== false && (view.statuses?.has?.('skill') || view.info?.passiveSkill === true) && !this.skills.has(view.id)) this.skill(view, true, opts);
      }, () => {});
      return known ? { burst: true, aura: true } : res;
    }
    if (!doc || !num) return res;
    if (cur) for (const it of cur.loops) it.stop();
    const state = { num, loops: [], buff: false, view };
    this.skills.set(view.id, state);
    const key = doc.key;
    const rec = this._rec(view);
    if (rec) {
      // the game's skill: its cast effects at activation, its buffs' effects (and its mode's) and attached effects
      // running until it ends
      const sr = this._skillRec(view, num);
      const face = this._face(view);
      // the skill's cast effects by their start event (AbilityStandard.Event): ON_CAST_START (2) ones as the clip starts —
      // their own delay keeps them in step with it (锡人's spark tinman_skill_02_start_03: 0.6 s, his throw at 0.567) —
      // and ON_SPELL_ON / ON_SPELL_END / ON_ATTACK_CHECK_POINT (4 / 5 / 7) ones on the clip's strike: [CUSTOM 2026-11-25]
      // (owner: "leonhardt s2's smash wave timing looks kind of off") 莱恩哈特 S2's wave lionhd_skill_02_range played at the
      // activation, 0.3 s before his smash. The strike: the skill clip's first OnAttack (manifest hits; 0 without one).
      // Not if the skill was cut or the unit left meanwhile — an instant skill has already ended by then: only a newer
      // activation or the unit leaving cancels it. (CAST_AT, an older stand-in for those delays, is no longer used.)
      const strikeAt = resume ? 0 : skillStrikeAt(view, sr);
      const once = new Set();
      // [CUSTOM 2026-11-27] (owner: "kit audit for papyrus") a skill whose ability is the attack it replaces
      // (SKILL_SHOT_OWN_PROJ: 莎草 S1) casts with that attack (_attackBound plays its cast rows): not a second time here —
      // her papyrs_attack_start_01 flashed twice on every S1 heal
      const shotCasts = this._skillOwnProj(view, num);
      if (shotCasts && !resume && sr?.cast?.length) res.burst = true;   // (drawn by the attack: no generic burst either)
      // ([CUSTOM 2026-12-07] a finish ability's cast held back to the skill's end — SKILL_FINISH_ABILITIES — is the game's
      // own too: no generic burst in its place)
      if (!resume && (sr?.cast?.length || 0) > activationCasts(this._skillKey(view, num), sr).length) res.burst = true;
      const playCast = (phase) => {
        // [CUSTOM] (owner's report 2026-11-25) once per effect: the skill's cast list is the union of its abilities' own
        // (锡人 S2: HitEnemy and HitTile both name start_03 / start_04) and only one of them is cast
        // ([CUSTOM 2026-12-07] not a finish ability's: SKILL_FINISH_ABILITIES)
        for (const e of resume || shotCasts ? [] : activationCasts(this._skillKey(view, num), sr)) {
          if ((e[2] === 4 || e[2] === 5 || e[2] === 7 ? 'strike' : 'swing') !== phase) continue;
          const n = castSlot(e[1], e[0], face);
          if (!n || once.has(n)) continue;
          once.add(n);
          const g = n && this.playFx(view, doc, n, { def: 'foot', track: !!doc.prefabs[n]?.fx?.loop });
          // (the attack its ability makes casts it no second time — _casts)
          if (g) {
            const sc = (this.skillCast || (this.skillCast = new Map())).get(view.id);
            const until = (this.gtime || 0) + SKILL_CAST_DEDUPE_S;
            if (sc && sc.until >= (this.gtime || 0)) { sc.names.add(n); sc.until = until; }
            else this.skillCast.set(view.id, { names: new Set([n]), until });
          }
          if (g) { res.burst = true; if (doc.prefabs[n]?.fx?.loop) state.loops.push(g); }
          if (g && doc.prefabs[n]?.fx?.loop && !(e[4] & 1)) this._castEnd(view, state, sr, e, n, g, phase);
        }
      };
      playCast('swing');
      if (strikeAt > 0.02) this.pending.push({ t: strikeAt, fn: () => {
        const now = this.skills.get(view.id);
        if (!view.destroyed && view.alive !== false && (!now || now === state)) playCast('strike');
      } });
      else playCast('strike');
      // the effects its buffs create by the charges it is cast with (灵知 S2: range_02 with 2 stored, else range_01) — chosen
      // at the frame's end, once the kit's fx of this activation (its `charged`) has come in
      if (!resume && sr?.stock?.cast?.length) {
        const before = this.stock.get(view.id)?.seen;
        this.stockFlag.delete(view.id);
        this.pending.push({ t: 0, fn: () => {
          if (view.destroyed) return;
          const f = this.stockFlag.get(view.id);
          const n = f != null ? (f ? Math.max(2, view.charges?.[1] | 0) : 1) : before ?? stockCount(view) + 1;
          for (const e of sr.stock.cast) if (stockHolds(e[0], n)) this.playFx(view, doc, e[1], { def: 'foot', loop: false });
        } });
        res.burst = true;
      }
      const mk = this._modeKey(view, rec, num);
      const sm = mk ? rec.modes[mk] : null;
      // its start effects (the skill's begin effects, its mode's)
      if (!resume) for (const n of new Set([...(sr?.begin || []), ...(sm?.begin || [])])) if (this.playFx(view, doc, n, { def: 'foot' })) res.burst = true;
      // effects played for the skill's own action (its play-on-event components: 星熊 S3's spinning glow) run through
      // the skill, and their hit effect replaces the attack's
      for (const e of sr?.play || []) { if (e[4]) state.playHit = e[4]; }
      // [CUSTOM] (owner's report 2026-11-19) a skill buff that is an abnormal state (幽灵鲨 S2's stun after it, also 阿米娅 /
      // 断崖 / 雷蛇 / 赫默's): the status draws it when the sim applies it ('status' → this.status), not for the whole skill
      const own = (list) => (list || []).filter((b) => !STATUS_FX[b[0]] && !TARGET_BUFF_FX.has(b[0])).map((b) => b[1]);
      // [CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") the skill's 过载 effects (bindings `over`: its
      // buffs started at ON_OVERLOAD — 号角 S3's horn_skill_03_buff_02_02, S2's horn_skill_02_buff_02, 洛洛 S2's, 维什戴尔
      // S2's) wait for its 过载 (the sim's fx 'overload' → overload()); before, they ran from the activation
      const over = new Set(sr?.over || []);
      state.over = [...over];
      const loops = [...own(sr?.buffs), ...own(sm?.buffs),
        ...(sr?.attach || []).map((e) => castSlot(e[1], e[0], face)), ...(sr?.aura || []), ...(sm?.aura || []),
        ...(sr?.play || []).filter((e) => !this._playOnce(doc, e)).map((e) => e[1])].filter((n) => !over.has(n));
      // (a skill resumed in its second gauge — the snapshot's UF.OVERLOAD — has them on already)
      if (resume && over.size && (view.flags & UF.OVERLOAD)) this.pending.push({ t: 0, fn: () => this.overload(view) });
      state.names = new Set(loops.filter(Boolean));   // (_updateLooks: a form's mode loops none of these twice)
      for (const n of new Set(loops.filter(Boolean))) {
        // [CUSTOM 2026-12-03] (owner: "Can you audit her entire kit? Her s3 feels like it's missing some stuff vfx") a
        // buff's [start_effect] whose prefab does not loop (荒芜拉普兰德 S3's whitw2_m3_t[start_effect]
        // whitw2_skill_03_buff_start: loop 0) plays once at the cast, as the game's; forced to loop, its start burst
        // replayed for the whole 40 s
        const nd = this._docFor(n, doc);
        if (nd?.prefabs?.[n]?.fx?.loop === 0 && [...(sm?.buffs || []), ...(sr?.buffs || [])].some((b) => b[1] === n && /\[start_effect\]$/.test(String(b[0])))) {
          // ([CUSTOM 2026-12-08] (owner: "Lappland s3 is missing something or doesn't look right", with the game's video)
          // it is the cast's own burst too: res.burst, so no generic gold pillar and hex ring (render/fx/rings.js skill)
          // flashes over the game's black wolf burst — only res.aura was set, and the gold burst played with it)
          if (!resume) { const g1 = this.playFx(view, doc, n, { def: 'foot', loop: false }); if (g1) { res.aura = true; res.burst = true; } }
          continue;
        }
        const g = this.playFx(view, doc, n, { def: 'foot', loop: true, track: true });
        if (g) { g._fxName = n; state.loops.push(g); state.buff = true; res.aura = true; continue; }
        // [CUSTOM] (user report 2026-10-17) not ready yet (its document or textures still loading: the first 雷蛇 S1):
        // tried again while this skill still runs
        let tries = 0;
        const retry = () => {
          if (this.skills.get(view.id) !== state || view.destroyed || view.alive === false) return;
          if (state.held && !state.held.has(n)) return;
          const g2 = this.playFx(view, doc, n, { def: 'foot', loop: true, track: true });
          // (until its textures are in: a whole board's effects load at the first deployment — 12 tries were not always enough)
          if (g2) { g2._fxName = n; state.loops.push(g2); state.buff = true; } else if (++tries < 240) this.pending.push({ t: 0.25, fn: retry });
        };
        this.pending.push({ t: 0.25, fn: retry });
      }
      // [CUSTOM 2026-12-08] (owner: "Vendela s2 has generic hexagon?" — "Our standin must go") a skill the game's bindings
      // record draws what they name and nothing of ours: no generic turning hex aura (render/fx/rings.js _aura) under an
      // operator the game draws nothing under — 刺玫 S2 casts vendla_skill_02_start_01 and marks her protégé (the kit's
      // vendla_skill_02_buff_01) but loops nothing under her, so the generic hex turned under her for the 15 s — and no
      // generic gold activation burst (light pillar, shockwave, hex ring: rings.js skill, drawn by us; the game has no
      // common skill-start effect) where the game plays no cast of its own
      if (sr) { res.burst = true; res.aura = true; }
      // ([CUSTOM 2026-12-09] a deploy-time passive's view built mid-battle — render/app.js skillFx: only its held effects)
      if (opts?.thenHold) this.skill(view, false, { held: true });
      return res;
    }
    const back = view.dir === 'UP' || view.info?.dir === 'UP';
    const start = pickPrefab(doc, 'start', { skill: num, back });
    if (start && start.grp === 'sk') {
      if (start.loopy) {
        // the weapon / stance glow of the running skill: at the muzzle (else the feet), following the operator
        const it = this.player.play(key, start.name, { follow: view, flip: this._flip(view), loop: true, depth: this._before(view), muzzle: true });
        if (it) state.loops.push(it);
      } else if (!resume) {
        this.player.play(key, start.name, { x: view.x, y: view.y, z: view.z || 0, flip: this._flip(view), depth: this._before(view) });
      }
      res.burst = true;
    }
    for (const p of pickAll(doc, 'buff', num, back)) {
      const it = this.player.play(key, p.name, { follow: view, flip: this._flip(view), loop: true, depth: this._before(view) });
      if (it) { state.loops.push(it); state.buff = true; res.aura = true; }
    }
    const rot = { RIGHT: 0, UP: Math.PI / 2, LEFT: Math.PI, DOWN: -Math.PI / 2 }[view.dir || view.info?.dir || 'RIGHT'] ?? 0;
    for (const p of pickAll(doc, 'range', num)) {
      if (resume && !p.loopy) continue;
      // ([CUSTOM 2026-12-19] on the ground level, not the operator's tile height — as the ground spawns, placeAt)
      const it = this.player.play(key, p.name, { x: view.x, y: view.y, z: 0, frame: 'map', rot, loop: p.loopy });
      if (it && p.loopy) state.loops.push(it);
      if (it) res.burst = true;
    }
    return res;
  }

  /** The kit's fx of a charge skill's activation said whether it spent every charge (sim fx extra `charged`). */
  stockCharged(id, charged) { if (this.stock.has(id) || this.skills.has(id)) this.stockFlag.set(id, !!charged); }

  /** The skills' effects by stored charges (bindings `stock.held`): each shown while its conditions hold. */
  _updateStock() {
    for (const [id, s] of this.stock) {
      const v = s.view;
      if (!v || v.destroyed || v.remove) { for (const it of s.on.values()) it?.stop?.(); this.stock.delete(id); continue; }
      const n = stockCount(v);
      s.seen = n;
      const live = this.enabled && v.alive !== false && !v.down;
      const doc = live ? this.lib.doc(s.key) : null;
      for (const [conds, name] of s.held) {
        const want = live && stockHolds(conds, n);
        let it = s.on.get(name);
        const dead = it && (it.insts ? it.insts.length && it.insts.every((i) => i.dead) : it.dead);
        if (want && (!it || dead)) {
          const d = doc && this._docFor(name, doc);
          it = d && this.lib.ready(d.key, name) ? this.playFx(v, d, name, { def: 'foot', loop: true, track: true }) : null;
          if (it) s.on.set(name, it); else s.on.delete(name);
        } else if (!want && it) { it.stop?.(); s.on.delete(name); }
      }
    }
  }

  _updateCharges() {
    for (const [id, c] of this.charges) {
      const v = c.view;
      if (!v || v.destroyed || v.remove) { if (c.inst) c.inst.stop(); this.charges.delete(id); continue; }
      const want = this.enabled && v.alive !== false && !!v.actor?.chargedRest?.();
      const dead = c.inst && (c.inst.insts ? c.inst.insts.length && c.inst.insts.every((i) => i.dead) : c.inst.dead);
      if (want && (!c.inst || dead)) {
        const doc = this._rec(v) ? this.lib.doc(c.key) : null;
        c.inst = doc && doc.prefabs[c.name]
          ? this.playFx(v, doc, c.name, { loop: true, noAnims: true })   // the game's placement and its 1 s delay
          : this.player.play(c.key, c.name, { follow: v, flip: this._flip(v), loop: true, depth: this._before(v), muzzle: true, noAnims: true });
      } else if (!want && c.inst) { c.inst.stop(); c.inst = null; }
    }
  }

  /**
   * [CUSTOM 2026-11-27] (owner: "When Hoshiguma gets stunned during s3, make sure her effect stops glowing") the running
   * effects of a skill in STUN_HIDES_SKILL_FX are hidden while its unit is stunned or asleep (UnitView._stunLook: the
   * stun clip on screen) and back as it recovers — the skill runs on, only its look pauses with her shield's spin.
   */
  _updateStunnedSkills() {
    if (!this.skills) return;
    for (const st of this.skills.values()) {
      const v = st.view;
      const slots = v?.info?.spine ? STUN_HIDES_SKILL_FX[v.info.spine] : null;
      if (!slots || !slots.includes(st.num - 1)) continue;
      const hide = !!(v && !v.destroyed && typeof v._stunLook === 'function' && v._stunLook());
      if (st.stunHidden === hide) continue;
      st.stunHidden = hide;
      for (const it of st.loops) {
        if (it?.container) it.container.visible = !hide;
        if (it?.back) it.back.visible = !hide;
      }
    }
  }

  update(dt, cam) {
    const gdt = dt * this._ts();
    this.time += dt;
    this.gtime = (this.gtime || 0) + gdt;   // [CUSTOM] game seconds (channels)
    // delayed plays (the effects' own delays, game time)
    if (this.pending.length) {
      const due = [];
      this.pending = this.pending.filter((p) => { p.t -= gdt; if (p.t <= 0) { due.push(p); return false; } return true; });
      for (const p of due) p.fn();
    }
    this._updateZones(gdt);
    this._updateCharges();
    this._updateStock();
    this._updateArmMarks(); this._updateChannels();
    this._updateFunnels();
    this._updateLooks();
    this._updateStunnedSkills();
    for (const [id, h] of this.held) {
      if (h.view.destroyed) { this.held.delete(id); continue; }
      if (!h.on && h.view.actor?.spine) { h.on = h.view.actor.useHeldSkin?.(h.names) || true; h.redraw = Math.max(h.redraw || 0, 2); }   // (an impostor redraws with it)
      if (h.redraw > 0) { h.redraw--; if (h.view.imp) h.view.imp.dirty = true; }
    }
    for (const [id, o] of this.orbs) {
      if (!o.view || o.view.destroyed || o.view.alive === false) this._clearOrbs(id);
    }
    // ([CUSTOM 2026-12-20] (owner: "this effect doesn't go away on death, i think enemy applied it") an operator knocked
    // out and waiting to redeploy — `down`, the countdown ring — is off the field in the game: its states' looks end then
    // too, as at a death — the 凋亡 burst's common_darkdamage_debuff went on over the downed operators)
    for (const [k, g] of this.statusFx) {
      const v = g.view;
      if (!v || v.destroyed || v.alive === false || v.down) { g.stop(); this.statusFx.delete(k); if (v?.ofxIcons) v.ofxIcons.clear(); }
    }
    this._endPlacedWithUnits();
    this._auraSilence();
    // (bondFly: unscaled time — _isIndependentUpdate; DOTween InQuad)
    const flies = this.bondFlies || [];
    for (let i = flies.length - 1; i >= 0; i--) {
      const fl = flies[i];
      fl.t += dt;
      const u = Math.min(1, fl.t / fl.dur), k = u * u;
      fl.x = fl.from[0] + (fl.to[0] - fl.from[0]) * k; fl.y = fl.from[1] + (fl.to[1] - fl.from[1]) * k;
      fl.inst.move(fl.x, fl.y, fl.from[2] + (fl.to[2] - fl.from[2]) * k);
      if (u >= 1 || fl.inst.dead) {
        if (fl.inst.release) fl.inst.release(); else fl.inst.kill();
        flies.splice(i, 1);
      }
    }
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i];
      tr.t += dt;
      const u = (tr.dur > 0 ? Math.min(1, tr.t / tr.dur) : 1);
      const tgt = tr.tgt;
      if (tr.returning) {
        // on its way back: to the shooter's hand (its muzzle), wherever it is now
        const v = tr.back, m = this._boneFn(v, 'muzzle')(this._mz);
        if (m) { tr.to[0] = m.x; tr.to[1] = m.y; tr.to[2] = m.z; } else if (Number.isFinite((v.x + (v.hoverX || 0)))) { tr.to[0] = (v.x + (v.hoverX || 0)); tr.to[1] = (v.y + (v.hoverY || 0)); tr.to[2] = this._bodyZ(v, 0.45); }
      } else if (tgt && tgt.alive !== false && Number.isFinite((tgt.x + (tgt.hoverX || 0)))) { tr.to[0] = (tgt.x + (tgt.hoverX || 0)); tr.to[1] = (tgt.y + (tgt.hoverY || 0)); tr.to[2] = this._bodyZ(tgt, 0.5); }
      let x, y, z;
      if (tr.returning) {
        // [CUSTOM] (owner's footage 2026-11-02: 跃跃 facing up, the boomerang jumped sideways just before the catch) on its
        // way back it homes on her hand instead of being placed along from → to: her muzzle bone moves from the throw
        // pose to the idle hand as her attack ends, and a lerp moved the boomerang by that whole jump at once near the
        // end. Each frame it covers its share of what is left (dt / the time left), so it arrives on time, never jumps.
        const p = tr.pos || (tr.pos = tr.from.slice());
        const k = u >= 1 ? 1 : Math.min(1, dt / Math.max(1e-6, tr.dur - tr.t + dt));
        for (let a = 0; a < 3; a++) p[a] += (tr.to[a] - p[a]) * k;
        x = p[0]; y = p[1]; z = p[2] + (tr.bend ? tr.bend * 4 * u * (1 - u) : 0);
      } else {
        x = tr.from[0] + (tr.to[0] - tr.from[0]) * u; y = tr.from[1] + (tr.to[1] - tr.from[1]) * u; z = tr.from[2] + (tr.to[2] - tr.from[2]) * u + (tr.bend ? tr.bend * 4 * u * (1 - u) : 0);
      }
      const rv = tr.rev || 1;
      tr.inst.opts.dir = [(tr.to[0] - tr.from[0]) * rv, (tr.to[1] - tr.from[1]) * rv, -(tr.to[2] - tr.from[2]) * rv];
      tr.x = x; tr.y = y;
      if (tr.lead && PROJ_LEAD.has(tr.lead) && !tr.returning) { const q = leadBack(tr.lead, x, y, z, [tr.to[0] - tr.from[0], tr.to[1] - tr.from[1], -(tr.to[2] - tr.from[2])]); tr.inst.move(q[0], q[1], q[2]); }
      else tr.inst.move(x, y, z);
      // reached: the projectile's effect is cleared (the official _clearMainEffectWhenReached), the hit effect follows
      if (u >= 1 && tr.back && !tr.returning && !tr.inst.dead && tr.back.alive !== false && !tr.back.destroyed) {
        // reached: a coming-back projectile turns round (official _comeBack) after its landing effect
        if (tr.reached) this.player.play(tr.key, tr.reached, { x: tr.to[0], y: tr.to[1], z: 0, frame: /range|ground/.test(tr.reached) ? 'map' : 'char', depth: this._depthAt(tr.to[0], tr.to[1], 0.01) });
        tr.returning = true; tr.reached = null; tr.from = tr.to.slice(); tr.pos = null; tr.t = 0;
        const v = tr.back, d = Math.hypot(v.x - tr.from[0], v.y - tr.from[1]);
        if (tr.backSp > 0 && Number.isFinite(d)) tr.dur = Math.max(TRAIL_MIN, d / tr.backSp / this._ts());
        continue;
      }
      if (u >= 1 || tr.inst.dead) {
        // [CUSTOM] (user report 2026-10-17) the effect is released, not cut: its trails stay where they were drawn and
        // fade over their own time (空弦 S3's 0.5 s streaks from bow to target), its particles live out; its meshes go
        if (tr.inst.release) tr.inst.release(); else tr.inst.kill();
        this.trails.splice(i, 1);
        if (tr.held && --tr.held.out <= 0) { tr.held.out = 0; this._setHeld(tr.held, true); }   // caught (or lost)
        // the projectile's landing effect (official _effectsWhenReached, e.g. 波登可 S2's spore field) on the ground there
        if (u >= 1 && tr.reached) this.player.play(tr.key, tr.reached, { x: tr.to[0], y: tr.to[1], z: 0, frame: /range|ground/.test(tr.reached) ? 'map' : 'char', depth: this._depthAt(tr.to[0], tr.to[1], 0.01) });
      }
    }
    this._drawSprites(cam);
    this.player.update(gdt, cam);
  }

  clear() {
    this.player.clear();
    this.skills.clear();
    for (const c of this.charges.values()) c.inst = null;
    for (const st of this.stock.values()) st.on.clear();
    this.channels?.clear();
    this.eyes?.clear();
    this.clipAb?.clear();
    this.stockFlag.clear();
    this.swung.clear();
    this.kinds.clear();
    this.pending.length = 0;
    this.hitFx.clear();
    this.turns.clear();
    this.turned.clear();
    this.flyers.clear();
    this.funnels.clear();
    for (const st of this.looks.values()) for (const it of [...st.on.values(), ...(st.pass?.values() || [])]) it?.stop?.();
    this.looks.clear();
    for (const st of this.modeFx?.values() || []) for (const g of st.gs) g.stop();
    this.modeFx?.clear();
    this.droneSeq.clear();
    this.wolves.clear();
    this.traced.clear();
    this.ringed.clear();
    for (const tr of this.trails) if (tr.inst?.sprite) tr.inst.kill();
    this.spriteShots?.clear();
    this.ammoFx?.clear();
    this.trails.length = 0;
    if (Array.isArray(this.bondFlies)) for (const fl of this.bondFlies) fl.inst?.kill?.();
    this.bondFlies = [];
    // [CUSTOM] (owner's report 2026-11-14: 引星棘刺 S2) a battle's throws and keyed zones end with it — the next battle's
    // unit ids and zone keys start over, and a stale key would swallow its zone (zoneLanded)
    this.lobs.length = 0;
    this.shells.length = 0;
    this.zoneKeys?.clear();
    this.zoneEnded?.clear();
    this.zoneT = undefined;
    this.snow.clear();
    this.mire = null;   // (its instances went with player.clear())
    this.wind = null;   // (likewise: blowerWind)
    this.lastHit.clear();
    this.lastBy.clear();
    this.chainOf?.clear();   // [CUSTOM 2026-11-27] (the open chains: chainBounce)
    this.healOwn?.clear();
    this.gen = (this.gen || 0) + 1;   // (a storm still loading from the last battle never plays in the next)
    for (const g of this.statusFx.values()) if (g.view?.ofxIcons) g.view.ofxIcons.clear();
    this.statusFx.clear();
    this._stealthWait?.clear();
    this.orbs.clear();
    this.inputLive.clear();
    for (const h of this.held.values()) { h.out = 0; this._setHeld(h, true); }
  }
}
