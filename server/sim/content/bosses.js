// server/sim/content/bosses.js — scripted leaders (boss_1…boss_10) and their parts (DESIGN §7, research 05 §5, 06 §10.1).
//
// install(battle) ensures the enemy dispatch hooks (enemies.js) and attaches a boss kit to every spawned leader / part
// listed in BOSS_KITS. Damage dealt TO a leader routes to the shared boss pool through the engine (tag 'boss' +
// sharedBoss); parts that "传递伤害" push the damage they take into the pool with a 无来源 battle.loseHp(leader, …)
// credited to the attacker (PART_TRANSFER = 1, "等量"). Numbers come from the (template-overridden) talent / skill blackboards; the rest are named
// constants ([ASSUMED] or PRTS-sourced). Boss HP rules ("<20 %", "≤50 %") read the leader's HP ratio, which the engine
// syncs from the shared pool, so both mirrored copies switch phase together.
//
// Wave template: branches / extraRoutes / devices / patrol steps are read from the template the battle was built
// from — `opts.waveTemplate|template|templateId|waveId` when the match passes it, else inferred from data/waves.json
// (the template whose leader spawn matches and whose route list equals battle.routes). Without a template the
// fallbacks spawn summons at the leader and route them to the nearest goal. Branch spawns keep their literal key
// unless the match passes the round's placeholder replacements as `opts.slotKeys` ({ NF: key, N: key, … }).
//   · patrol: a leader / part walking `patrol` steps loops them (never reaches the goal: 卢西恩 lpr 30, 铳, 碎铳之簧).
//   · 'boss_battle_multi_player' (铳, 卢西恩): with ≥2 players on the field the mirrored copy is spawned from the branch
//     (skipped if the match already spawned a second copy, or opts.bossMirror === false).
//
// Leaders (see each kit for details):
//   boss_1/8 假想敌：胄      random arts beam (range 8); 灭顶之灾 one 刺胄之弹 at the highest-ATK operator in range (8-hit
//                            flying shell, 3×3 stun + phys DoT on arrival); <20 %: damage ×0.5 (no extra shell: PRTS
//                            能力修正); 死亡集群 drones — a drone that dies costs the leader 2 % of its max HP = the shared
//                            pool's (DRONE_LINK_BASE, [ASSUMED] reading), past 限伤 (a share, no hit). boss_8 adds 斩胄之剑 /
//                            破胄之锤.
//   斩胄之剑 / 破胄之锤      初始模式: hover invulnerable next to 胄, AoE attacks (锤 150 % ATK). 出击模式: blink to the
//                            level's blink route, fly at the lowest-ATK operator (3×3 stun + DoT); 15 hits shoot it
//                            down (瘫痪: stun 10 s, ground unit, damage ×1.3). Either way a new 初始模式 copy with its HP
//                            replaces it at home. Every damage it takes costs 胄 as much (PART_TRANSFER, 无来源, 等量) —
//                            grounded per both texts, during the dive per the PRTS talent [ASSUMED]. The shell, 剑 and
//                            锤 are 失衡免疫 + 静态刚体 (PRTS 天赋): no push or pull moves them.
//   boss_2/9 假想敌：铳      unblockable; highest-DEF target in range; erosion; ASPD ramp (+80 × 5) on the same target
//                            (floor 20); 最终之罚 charge at the highest-DEF ground unit (disabled by the h07_02 override).
//                            boss_9: damage ×0.2 while springs live, 盲信之誓 links (100 phys/s on the lines), 末日布道 dash.
//   碎铳之簧 a/b/c           arts barrier (a held barrier in the ordered injury chain: absorbs arts after RES; NORMAL phys
//                            ×0.1 and a 无来源 phys ADDITION counter on its attacker, erosion only when the counter lands) /
//                            element shield (phys+arts ×0.1, broken by its own element burst; every (spCost+1)-th attack a
//                            bouncing erosion shot) / 5-hit count shield (every (spCost+1)-th attack a ten-hit combo); always
//                            unblockable (PRTS 能力修正: also without the shield); shield back 25 s after breaking. It passes
//                            on as 无来源 HP loss to the highest-hatred 铳 (PART_TRANSFER) and, split, the other springs: the
//                            arts variant every applied modifier — damage, heals, element (actrpa_passive ON_APPLIED_MODIFIER)
//                            —, the others the damage they take at their injury stage (§35.34).
//   boss_3/10 假想敌：管     summons 余音 (dark) every 40 s (20 s < 50 %); normal attacks strike dark 余音 (their pulse hurts
//                            operators); 裂管之奏 3 strikes on every dark 余音 (AoE arts + apoptosis). boss_10 + 假想敌：弦
//                            (invulnerable, gold 余音, 断弦之奏 AoE + flips them dark; leaves with 管).
//   余音                     10-hit unit, block ≥ 2 only; gold (ASPD +50) / dark (ATK +50 %, slower) forms that swap after
//                            10 strikes; pulses on every hit taken; 合奏 every 5 s.
//   boss_4 盐风主教昆图斯     2 highest-DEF targets (+ neural); 3 growth stages (33 % HP lost or 75 s / 200 s): 大潮 global
//                            arts + neural, 崩坍 delayed strikes on 2/4/8 highest-DEF units, 断裂生殖 子代 (grown after 12 s, they seize and devour an operator),
//                            物种爆发 LP loss (stage 3).
//   boss_5 卢西恩            evade 40 % while unblocked, DEF pen 40 %, neural on hit; AoE skill (radius 2); blinks past its
//                            blocker leaving a 不祥幻影 (same kit minus blink). Template overrides (0.2 / 0.12) apply.
//   boss_6 阿利斯泰尔        王权号令 (SP 1/s, plus-shaped 200 % strike + random equipment drop); 莫非王土 animates the
//                            latest equipment on the field (2 s after it appears, then once per 王权号令 cycle) (sword strike / directional vest + barrier / wand: a 黄金回响 lion on its tile); ≤50 %: DEF +100 %,
//                            RES +45, animates 2; 斥退 at 999 s.
//   boss_7 “萨米的意志”      冰凌 (its normal attack) hits a whole column; 自然涌动 stun + arts DoT; <50 %: damage taken
//                            ×(1−0.6), 2 targets; Doom at 600 s (LP −30). Targets via fairOrder (two players alternate).
// The huge leaders (SELF_BOUND: 胄 ×2, 管 ×2, 昆图斯, 阿利斯泰尔, 萨米的意志 — the 巨型单位 with a data `hitArea`) are
// 自缚 + 无法被阻挡 (PRTS 天赋): a persistent noMove + unblockable buff from spawn, so they never walk their route.
// Every leader (tag boss) ignores 侵蚀 gauge damage ("最终攻势中，敌方领袖不会受到侵蚀损伤").
// An airborne (起飞) operator is no selection of a ground leader or part (对地规避: canTargetAlly, the damage pipeline,
// the area selectors); still reach it (`ignoreSelect`): the 刺胄之弹 / 剑 / 锤 blasts (flying units, 无来源 DoT; 掷剑 /
// 掷锤 pick their operator "（无视无法选择）"), the 盲信之誓 chains ("无视无法选择"), the 法术护盾 counter on its attacker
// (a direct pick) and the ticks of a debuff already on it (【自然涌动】: a tick selects nobody).
// Every area effect of a leader or part — pulses, strikes around an echo, blasts, charges and tramples, crosses, columns,
// whole-field skills — selects with enemies/helpers.js areaAllies / areaAlliesInTiles / fieldAllies (targeting.js
// areaSelectable): no 隐匿 operator, the one blocking the unit included (GitHub #97), no untargetable or sleeping one, no 起飞 one for a
// ground unit; 迷彩 is not checked (splash-type, 中点判定 / 格子判定 or "无视迷彩" on PRTS; the rest [ASSUMED], DESIGN
// §22.12). Only 【盲信之誓】 ("无视无法选择、迷彩") takes everyone on its lines.
// LP effects ('lpLoss' hook + result.lpLoss) must be applied by the match (see the report of this module's owner).
// fx kinds: 'beam' 'shell' 'explode' 'telegraph' 'charge' 'link' 'dash' 'column' 'tide' 'rockfall' 'tentacle' 'equip'
//   'sword' 'vest' 'blink' 'summon' 'grow' 'phase' 'lpLoss' (x, y + extra {id, r, tiles, kind, tx, ty …}).

import { MOVE_SCALE, MAX_ALIVE_ENEMIES } from '../constants.js';
import { aggroCmp, areaSelectable } from '../targeting.js';
import { compileRoute } from '../ai.js';
import { normalizeRoute } from '../simdata.js';
import {
  ensureInstalled, abOf, attach, T, elem, hurt, targetsNear, allTargets, byPriority, areaAllies, areaAlliesInTiles, fieldAllies,
  remainingRoute, stayRoute, stepToward, setHits, hitCount, lpLoss, blinkForward, canCast, unbalancedNow, nthOf,
  castSlot, standForClip, attackTurnSkill, ofxOn, ofxOff, ofxAt, addFxBuff,
} from './enemies.js';
import { hypot, powi } from '../detmath.js';
import { damageAttackType, isHpLoss } from '../attack.js';

// ---------------------------------------------------------------------------------------------------------------
// constants

/**
 * Share of the damage a 剑/锤 or a 碎铳之簧 takes that its leader loses: 1, 等量 — PRTS talents (“斩胄之剑” / “破胄之锤”
 * "受到伤害时令假想敌：胄受到等量的无来源生命流失"; 碎铳之簧 (all three) "…令全场范围内仇恨值最高的1名假想敌：铳受到等量的无来源
 * 生命流失"; the arts variant's "被施加调整值后（调整值包括伤害、治疗、元素损伤等）"); the enemy data carries no ratio blackboard
 * (the handbook's "以一定比例" is that 1). The loss is 无来源 (hooks see
 * no source; the attacker keeps the credit — stats, the per-player pool tally) and follows EVERY damage taken: a
 * 剑/锤 only takes damage outside its invulnerable 初始模式 (its 出击模式 dive and 【瘫痪】). The two official texts
 * disagree on the dive: the PRTS talent says "受到伤害时" (any damage), the in-game handbook (data/enemies.json abilities,
 * PRTS 能力) "被击落时受到伤害以一定比例传递" (only once shot down) — the dive hits passing on is [ASSUMED] (the talent
 * text; ≤ 15 hits per dive). A loss passed on to a leader is one hit for 限伤 (sim/attack/health.js leaderHitCancelled, via
 * Battle.dealHPLose). v2.5: 0.5 [ASSUMED], and a 剑/锤 passed damage on only while grounded (DESIGN §20.10, §20.13).
 */
export const PART_TRANSFER = 1;
/** The 斩胄之剑 / 破胄之锤 share — the same PRTS 等量 as PART_TRANSFER (kept as a name for the blade kit and its tests). */
export const BLADE_TRANSFER = PART_TRANSFER;
/** 破胄之锤 normal attack: 150 % ATK (PRTS 天赋 "普通攻击对攻击范围内的所有我方单位造成攻击力150%的物理普通伤害"; 斩胄之剑 100 %). */
const BLADE_ATK_SCALE = Object.freeze({ enemy_9015_acstmb: 1.5 });
/**
 * Level branches of each part (act1autochess_h08_01 / _s): 斩胄之剑 spawns on the start of `left_hand_origin` (3,12),
 * 破胄之锤 on `right_hand_origin` (3,8). `<hand>_blink` = the preset route 掷剑 blinks to (its start; PRTS "将自身路径改为
 * 关卡预设路径并闪现至路径起点"), `<hand>_origin` = the route the new 初始模式 copy is summoned on ("以关卡预设路径召唤").
 */
const BLADE_HAND = Object.freeze({ enemy_9014_acstma: 'left_hand', enemy_9015_acstmb: 'right_hand' });
/**
 * 死亡集群: a drone that dies (PRTS 能力修正 "该无人机单位死亡时", whoever kills it) costs 胄 `hp_ratio` (2 %) of "最大生命值"
 * (PRTS 假想敌：胄 "该妖怪死亡时令假想敌：胄受到最大生命值2%的真实伤害"). WHICH max HP is not documented [ASSUMED reading]:
 *   'pool' (default, = v2.5): the leader's max HP as the battle shows it — the shared pool (the engine syncs the unit's
 *          HP to it). It is the same HP the "自身生命值低于20%" talent reads, and that one must read the pool (the
 *          unit's data 600 000 is above the co-op 标准 pool 247 500 and above every solo pool, where a fixed 600 000
 *          would never drop below 20 %). A drone = 2 % of the leader bar in every mode and difficulty (终极 72 000).
 *   'unit': the in-battle unit's data max HP (600 000 / hidden 1 200 000, 不死) — 12 000 / 24 000 per drone at every
 *          difficulty: 0.33 % of the 终极 bar but 19 % of the solo 标准 bar (61 875), so drones decide solo fights.
 * Round 2 of the boss-HP review tried 'unit'; the review measured the solo regression, so the default is back to 'pool'.
 * 限伤 (shared/constants.js BOSS_HIT_LIMIT): the share is no hit and passes the limit (Battle.loseHp `noHitLimit`).
 * Since the pool counts every player alive at the fight's start (DESIGN §25.13.4, the owner's decision of 2026-10-06),
 * the hidden 胄 终极 pool reaches 21 600 000 / 28 800 000 with 3 / 4 players — a drone 432 000 / 576 000, which the
 * limit (ceil ≥ 300000) would cancel, so drones would stop counting exactly in the largest fights. [ASSUMED]: the
 * official client checks every damage modifier on a leader (research 11 §2.1) and PRTS calls the drone's 2 % 真实伤害,
 * but which max HP it reads is not documented; the remake reads the pool and keeps the 2 % share.
 */
export const DRONE_LINK_BASE = 'pool';
/** 卢西恩 / 不祥幻影 AoE radius (PRTS "半径2"). */
const LUCIEN_AOE_RADIUS = 2;
/** [CUSTOM 2026-11-25] 卢西恩 / 不祥幻影's aoe: s from the cast to the blast — their skill clip's OnAttack (data/assets.json
 *  enemies.<key>.spine.hits: Skill_2 0.5, Skill 0.467), the ability's _waitForAttackEvent (battle/enm_pfb_19.ab). */
const LUCIEN_AOE_HIT = Object.freeze({ enemy_2016_csphtm: 0.5, enemy_2017_csphts: 0.467 });
/** 余音 on-hit pulse radius (PRTS 1.6) and 合奏 radii per form (PRTS gold 0.8 / dark 1.6). */
const ECHO_PULSE_RADIUS = 1.6;
const ECHO_ENSEMBLE_RADIUS = Object.freeze({ gold: 0.8, dark: 1.6 });
/** "只能被阻挡数大于等于2的单位阻挡". */
const ECHO_BLOCK_WEIGHT = 2;
/** 余音's SP (spData maxSp 12) and its SkillTrigger buff's check interval (acdums_skill_trigger triggerInterval 1 s). */
const ECHO_SP_COST = 12, ECHO_TRIGGER_IV = 1;
/** [CUSTOM] 管's normal attack: 1 + `_additionalTimes` 2 projectiles, `_triggerDelta` 0.25 s apart (enemy_9021_acduml prefab). */
const PIPE_VOLLEY = 3, PIPE_VOLLEY_GAP = 0.25;
/** [CUSTOM] 裂管之奏's apoptosis radius (buff template acduml_s_1 `_rangeRadius`), wider than its strike's range_radius. */
const PIPE_APOPTOSIS_RADIUS = 1.8;
/** projectile_enemy_acduml (battle/prefabs/[uc]projectiles): its HitBehaviour's CircleCollider2D radius 1.8 (scaled only by a
 *  `range_scale` key, which 管's data has none of), `_maxHitNum` 1, `_alwaysHitTraceTargetInTheEnd`. */
const PIPE_SHOT_RADIUS = 1.8;
/**
 * [CUSTOM] (owner's request 2026-11-05) 断裂生殖's 子代 / Offspring (trap_039_dstnta) and 莫非王土's 黄金回响 / Golden Echo
 * (trap_185_vtlntw, the golden lion) as real units. Both are trap-class tokens of the enemy side that data/enemies.json does
 * not carry: their records come from the game's character_table (phase 0 attributes) / skill_table, spawned with an inline
 * def (Battle.spawnEnemy opts.def) and the round's enemy multipliers (summonMods [ASSUMED: the round's effects reach them
 * like any enemy]). Their models: data/assets.json enemies.<key>.spineLocal (spine/token/<key>, exported from the client).
 *   子代: HP 3000, ATK 150, DEF 0, RES 0 · talent grow_duration 12 (<幼体>: 隐匿) · duration 35 (its whole life) · skill
 *     sktok_dstnta 【摄食】 "使目标晕眩并持续受到物理与神经损伤" (ep_damage_ratio 1; a 1 s channel tick). It is spawned when
 *     its growth ends [ASSUMED: the 隐匿 幼体 is not modelled — hidden, it can be neither seen nor targeted, so it appears
 *     then], seizes an operator around it (OFFSPRING_REACH: its 3×3 [ASSUMED: "周围目标", the prefab has no range]) and every
 *     second stuns it 1 s + ATK phys + ATK neural until one of them dies or its 35 s run out; a seized operator that dies
 *     makes it seize the next one [ASSUMED]. "可以受到我方攻击": operators kill it to free the target.
 *   黄金回响: HP 8000, ATK 425, DEF 150, RES 70, attack interval 3.8 s, range x-1 (the diamond of radius 2 = a circle of 2),
 *     arts (its attack ability), taunt −1, stationary (no Move clip); summoned on the 冲击式施术单元's tile when 莫非王土
 *     animates it (handbook "在装备位置召唤黄金回响"; until 0.3.3 the next attack turned arts and disarmed instead).
 */
export const OFFSPRING_KEY = 'trap_039_dstnta', GOLDEN_ECHO_KEY = 'trap_185_vtlntw';
export const OFFSPRING_GROW = 12, OFFSPRING_LIFE = 35, OFFSPRING_TICK = 1, OFFSPRING_REACH = 1;
const trapDef = (name, st, extra = {}) => Object.freeze({
  name, rank: 'NORMAL', notCountInTotal: true,
  stats: Object.freeze({ blockCnt: 1, massLevel: 0, lpr: 0, motion: 'WALK', moveSpeed: 0, aspd: 100, ...st }), ...extra,
});
export const OFFSPRING_DEF = trapDef('子代', { maxHp: 3000, atk: 150, def: 0, res: 0, bat: 1, rangeRadius: 0, dmgType: 'phys' },
  { applyWay: 'MELEE', skills: [{ prefabKey: 'devour', cooldown: 0, initCooldown: 0, spCost: 0, bb: { ep_damage_ratio: 1 }, bbStr: {} }] });
export const GOLDEN_ECHO_DEF = trapDef('黄金回响', { maxHp: 8000, atk: 425, def: 150, res: 70, bat: 3.8, rangeRadius: 2, dmgType: 'arts', tauntLevel: -1 },
  { applyWay: 'RANGED' });
const stayRouteAt = (pos) => ({ motion: 'WALK', start: pos, end: pos, steps: [{ t: 'wait', s: 99999 }] });
/** 崩坍 delay (PRTS 1 s), targets per growth stage (PRTS 2/4/8) and 物种爆发 delay (PRTS 4 s). */
const ROCKFALL_DELAY = 1, ROCKFALL_TARGETS = [2, 4, 8], DOOM_DELAY = 4;
/** 萨米的意志's 冰凌: the run down its column (projectile_enemy_smdeer _speed, tiles/s) and each icicle's fall (s): the
 *  impact parts of enemy_smdeer_attack_01_hit start at 1.0 s (render/ofx battle.js COLUMN_STRIKE plays the same). */
const ICICLE_RUN = 5, ICICLE_FALL = 1;
/** 铳: minimum attack speed (PRTS "最低20") and charge hit radius (PRTS 0.35 — also “碎铳之簧”'s 追逐模式 trample). */
const ASPD_FLOOR = 20, CHARGE_RADIUS = 0.35;
/** 盲信之誓 link half-width (PRTS 0.5). */
const LINK_WIDTH = 0.5;
/** 碎铳之簧 bullet bounce falloff / reach [ASSUMED], combo = 十连击; tag of the damage share passed between springs. */
const SPRING_BOUNCE_FALLOFF = 0.85, SPRING_BOUNCE_RANGE = 2, SPRING_COMBO_HITS = 10, SPRING_SHARE_TAG = 'springShare';
/**
 * Leaders that are 自缚 and cannot be blocked — the 天赋 line of every 巨型单位 page (PRTS 假想敌：胄 (both copies) "自缚、
 * 不可阻挡", 假想敌：管 (+ 隐秘核心) / 盐风主教昆图斯 / 阿利斯泰尔，帝国余晖 / “萨米的意志” "自缚 … 无法被阻挡"). 自缚 (PRTS
 * 异常效果 UNMOVABLE_PRIVATE) = 无法移动, like 束缚 but never recognised as 束缚: flag noMove, not bind. They stand where
 * they spawn whatever their route says (the official routes walk to a goal; only the talent holds them), so their
 * hit area (body.js) stays on the pipe block. These are exactly the enemies with a data `hitArea`.
 */
export const SELF_BOUND = Object.freeze([
  'enemy_9013_acstmk', 'enemy_9013_acstmk_2', 'enemy_9021_acduml', 'enemy_9021_acduml_2', 'enemy_1521_dslily',
  'enemy_9032_aclionk', 'enemy_9033_acdeer',
]);
/** 阿利斯泰尔: enemy SP per second [ASSUMED] and 莫非王土 delay after each 王权号令 [ASSUMED]. */
const ENEMY_SP_PER_SEC = 1, ANIMATE_DELAY = 2;
const EQUIP_KEYS = Object.freeze(['enemy_10028_vtswd', 'enemy_10029_vtshld', 'enemy_10030_vtwand']);
const SHELL_KEY = 'enemy_9016_acstmr', ECHO_KEY = 'enemy_9023_acdums', PHANTOM_KEY = 'enemy_2017_csphts';
/**
 * The attack-class skills of the leaders and parts other than 昆图斯 (QUINTUS_CLIP): enemy key → skill prefabKey → the
 * length in s of the clip its official ability plays (prefab ability `_animKey`: fx/index.json units.<key>.skills.
 * <prefabKey>.abilities[].animKey → data/assets.json enemies.<key>.spine.animations), or 0 when the ability names no
 * clip. Each one is cast in place of a normal attack (`atk`, enemies.js attackTurnSkill — PRTS's skill rules,
 * 「大多数技能自动触发会占用攻击间隔」) and its cooldown counts from its clip's end (「同一技能的冷却时间于该技能结束时开始
 * 计时」). The class of each official ability: 卢西恩 / 不祥幻影 `aoe` MeleeAttack (Skill_2 / Skill), 胄 `1` (灭顶之灾)
 * RangedAttack Skill_1, 管 `1` (裂管之奏) MultiRangedAttack Skill, 弦 `1` (断弦之奏) RangedAttack Skill, 阿利斯泰尔 `equip` /
 * `equipA` (王权号令) RangedAttack Skill_1 and `Suicide` (斥退) MeleeAttack Skill_3, “萨米的意志” `Lasso` (自然涌动)
 * RangedAttack with no `_animKey` [ASSUMED: no clip, cooldown from the cast — its clips Skill_01_Begin / _Loop / _End
 * are a channel whose length the prefab does not give] and `Doom` MeleeAttack Skill_02 (DESIGN §35.29).
 */
export const ATTACK_SKILL_CLIP = Object.freeze({
  enemy_2016_csphtm: { aoe: 1.8 },
  enemy_2017_csphts: { aoe: 1.8 },
  enemy_9013_acstmk: { 1: 2.333 },
  enemy_9013_acstmk_2: { 1: 2.333 },
  enemy_9021_acduml: { 1: 4.167 },
  enemy_9021_acduml_2: { 1: 4.167 },
  enemy_9022_acdumm: { 1: 3.333 },
  enemy_9032_aclionk: { equip: 3.667, equipA: 3.667, Suicide: 5.667 },
  enemy_9033_acdeer: { Lasso: 0, Doom: 2.667 },
});
/** The `atk` / `clip` fields of attack-class skill `prefabKey` of enemy `e` (ATTACK_SKILL_CLIP). */
const atkSkill = (e, prefabKey) => ({ atk: true, clip: ATTACK_SKILL_CLIP[e.defId]?.[prefabKey] ?? 0 });

// ---------------------------------------------------------------------------------------------------------------
// per-battle state, template resolution

const STATE = new WeakMap();
function stOf(b) {
  let st = STATE.get(b);
  if (!st) { st = { tpl: undefined, mirrored: new Set() }; STATE.set(b, st); }
  return st;
}

const pairEq = (a, b) => Array.isArray(a) && Array.isArray(b) && Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/** The wave template this battle was built from (or null). */
export function templateOf(b) {
  const st = stOf(b);
  if (st.tpl !== undefined) return st.tpl;
  const o = b.opts || {};
  for (const cand of [o.waveTemplate, o.template, o.templateId, o.waveId]) {
    if (!cand) continue;
    const t = typeof cand === 'string' ? b.data.getWave(cand) : cand;
    if (t && typeof t === 'object') { st.tpl = t; return t; }
  }
  let best = null, bestScore = 0;
  const ids = typeof b.data.waveIds === 'function' ? b.data.waveIds() : [];
  for (const id of ids) {
    const w = b.data.getWave(id);
    if (!w || !Array.isArray(w.spawns) || !Array.isArray(w.routes)) continue;
    if (!w.spawns.some((s) => s && s.tag === 'boss' && BOSS_KITS[s.key ?? s.enemyKey])) continue;
    if (w.routes.length !== b.routes.length) continue;
    let score = 1;
    if (w.routes.every((r, i) => { const n = normalizeRoute(r); const m = b.routes[i]; return m && pairEq(n.start, m.start) && pairEq(n.end, m.end); })) score += 8;
    if (/_s$/.test(id) === (b.players.length <= 1)) score += 1;
    if (score > bestScore) { best = w; bestScore = score; }
  }
  st.tpl = bestScore >= 9 ? best : null;
  return st.tpl;
}

const legSig = (legs) => legs.map((l) => `${l.t}:${l.r ?? ''},${l.c ?? ''},${l.time ?? ''}`).join('|');

/** Raw template route an enemy is walking (matched on compiled legs). */
function rawRouteOf(b, e, tpl) {
  if (!tpl || !e.route || !Array.isArray(e.route.legs)) return null;
  const sig = legSig(e.route.legs);
  for (const r of [...(tpl.routes || []), ...(tpl.extraRoutes || [])]) {
    if (!r) continue;
    try { if (legSig(compileRoute(normalizeRoute(r), b.rect)) === sig) return r; } catch { /* skip */ }
  }
  return null;
}

/** Fallback route from a position to the nearest goal. */
function toGoal(b, x, y, motion = 'WALK') {
  const ends = b.grid.specialTiles('end');
  let best = ends[0] ?? [Math.round(y), Math.round(x)], bd = Infinity;
  for (const p of ends) { const d = hypot(p[0] - y, p[1] - x); if (d < bd) { bd = d; best = p; } }
  return { motion, start: [y, x], end: best, checkpoints: [] };
}

/** The extra route of a template branch's first spawn (or null). */
function branchRoute(tpl, name) {
  const br = tpl && tpl.branches && tpl.branches[name];
  const s = Array.isArray(br) && Array.isArray(br[0]) ? br[0][0] : null;
  return (s && tpl.extraRoutes && tpl.extraRoutes[s.routeIndex]) || null;
}

/** Spawn one phase of a template branch. Returns the spawned enemies. The loop stops at MAX_ALIVE_ENEMIES and does not allocate a refusal per extra count. */
export function branchSpawn(b, tpl, name, phaseIdx, { fallback = null, mods = null, at = null } = {}) {
  const br = tpl && tpl.branches && tpl.branches[name];
  if (!Array.isArray(br) || !br.length) return fallback ? fallback() : [];
  const phase = br[Math.max(0, Math.min(phaseIdx, br.length - 1))] || [];
  const out = [];
  for (const s of phase) {
    if (!s || (s.action && String(s.action).toUpperCase() !== 'SPAWN')) continue;
    // placeholder slots (NF/N…) of branch spawns: the match may pass the round's replacements as opts.slotKeys
    const key = (s.slot && b.opts && b.opts.slotKeys && b.opts.slotKeys[s.slot]) || s.key || s.enemyKey;
    if (!key || !String(key).startsWith('enemy_')) continue;
    const route = tpl.extraRoutes && tpl.extraRoutes[s.routeIndex];
    const raw = s.count ?? 1;
    const want = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(1, raw) : 1;
    const cap = Math.min(MAX_ALIVE_ENEMIES, want);
    for (let i = 0; i < cap; i++) {
      if (b.enemies.length >= MAX_ALIVE_ENEMIES && b.aliveEnemies().length >= MAX_ALIVE_ENEMIES) break;
      const u = b.spawnEnemy(key, { route: route || (at ? toGoal(b, at.x, at.y) : undefined), pos: route ? undefined : at ? [at.y, at.x] : undefined, tag: s.tag ?? null, countInTotal: s.unharmful ? false : undefined, mods });
      if (!u) break;
      out.push(u);
    }
  }
  return out;
}

/**
 * Spawn mods of a leader's mid-fight summon (死亡集群's 妖怪, 刺胄之弹, “裂管之音”/“断弦之音”, 不祥幻影): the round's enemy
 * effects (攻坚装备 / II / III, 补给线 / II, 急行军 — `enemy_attribute_mul` / `enemy_move_speed_mul` on 所有敌人, `enemy_exclude`
 * only 炎佑 and, for 补给线, the 器物) reach a summon like any enemy; only the leader's own HP, the server pool, is exempt
 * ("领袖单位于服务器的生命值加成不受上述加成影响", PRTS 下半). They come as the battle's `flags.enemyScale` (gd.enemyScale of the
 * boss round, set by the match — a BattleSpec flag, so browsers run the same); `hpRatio` = the skill's own summon HP ratio
 * (死亡集群 `summon.hp_ratio`), multiplied in. No flags (tests, tools): the ratio alone. Until 0.2.1 the summons took no
 * round effect at all (PR #272). 王权号令's equipment is left out: invulnerable, untargetable, it never fights.
 */
/** A summon's max HP without the 补给线 / 补给线II share: those HP-only effects' `enemy_exclude` lists 21 keys — the 14 器物, 炎佑,
 *  刺胄之弹 (enemy_9016_acstmr), “余音” (enemy_9023_acdums) … (activity_table aceffect_enemy_2 / 2_2), as archetypes.js `times`. */
function noSupplyHp(e) {
  const sh = Number(e.mods && e.mods.supplyHpMul);
  return e.base.maxHp / (Number.isFinite(sh) && sh > 0 ? sh : 1);
}

function summonMods(b, hpRatio = null) {
  const s = b.flags && b.flags.enemyScale;
  if (!s || typeof s !== 'object') return hpRatio ? { hpMul: hpRatio } : null;
  const m = { hpMul: (Number.isFinite(s.hpMul) && s.hpMul > 0 ? s.hpMul : 1) * (hpRatio || 1), atkMul: s.atkMul, speedMul: s.speedMul };
  if (s.supplyHpMul != null) m.supplyHpMul = s.supplyHpMul;
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// install

export function install(battle) {
  ensureInstalled(battle);
  battle.on('enemySpawn', ({ enemy }) => onSpawn(battle, enemy), { priority: 90 });
  // "最终攻势中，敌方领袖不会受到侵蚀损伤" (PRTS 卫戍协议：盟约/PRTS盟约记录 规则; research 06 §10.1): leaders ignore erosion gauge damage
  battle.on('elementHit', (c) => { if (c.target && c.target.isBoss && c.dmg.element === 'erosion') c.dmg.cancel = true; }, { priority: 100 });
}
export function registerMeta() {}

function onSpawn(b, e) {
  const kit = BOSS_KITS[e.defId];
  if (typeof kit !== 'function') return;
  if (SELF_BOUND.includes(e.defId)) b.addBuff(e, { key: 'boss:selfBound', persist: true, flags: { noMove: true, selfBound: true, unblockable: true } });
  const tpl = templateOf(b);
  const ab = abOf(b, e);
  let list = [];
  try { list = kit(ab, e, b, tpl) || []; } catch (err) { b._handlerError('content:bosses', e, err); }
  attach(b, e, list);
  // patrol loop for leaders / parts
  const raw = rawRouteOf(b, e, tpl);
  if (raw && Array.isArray(raw.steps) && raw.steps.some((s) => s && s.t === 'patrol')) attach(b, e, [patrolLoop()]);
  // mirrored leader for 2 players (boss_battle_multi_player)
  if (e.isBoss || e.tag === 'boss') mirror(b, e, tpl);
}

function patrolLoop() {
  return {
    tick(b, e) {
      const R = e.route;
      if (!R || !Array.isArray(R.legs) || R.legs.length < 2) return;
      if (R.legIdx >= R.legs.length - 1) { R.legIdx = 0; R.pts = null; R.waitLeft = null; }
    },
  };
}

function mirror(b, e, tpl) {
  if (b.data.raw?.config?.version?.rules?.bossMirrorShare === false) return;
  const st = stOf(b);
  const br = tpl && tpl.branches && tpl.branches.boss_battle_multi_player;
  if (!Array.isArray(br) || !br.length || st.mirrored.has(e.defId) || (b.opts && b.opts.bossMirror === false)) return;
  if (b.players.length < 2 || e.mem.mirror) return;
  st.mirrored.add(e.defId);
  for (const s of br[0] || []) {
    const key = s.key ?? s.enemyKey;
    if (key !== e.defId) continue;
    b.after(Math.max(0, (s.time ?? 0) - b.time), () => {
      if (b.aliveEnemies().filter((o) => o.defId === key && o.isBoss).length >= 2) return; // the match already did it
      const route = tpl.extraRoutes && tpl.extraRoutes[s.routeIndex];
      const u = b.spawnEnemy(key, { route: route || undefined, tag: 'boss', mods: e.mods });
      if (u) u.mem.mirror = true;
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// shared bits

const opsOnly = (list) => list.filter((u) => u.kind === 'op');
const nearestOf = (b, e, pred) => {
  let best = null, bd = Infinity;
  for (const o of b.enemies) { if (!o.alive || o === e || !pred(o)) continue; const d = hypot(o.x - e.x, o.y - e.y); if (d < bd) { bd = d; best = o; } }
  return best;
};
/** Apply a floor to an enemy whose data attack speed is 0 (skill-driven leaders: 铳/管/弦). */
function aspdFloor(b, e, extra = 0) {
  const rawAspd = e.def.raw && e.def.raw.stats ? Number(e.def.raw.stats.aspd) : NaN;
  if (!(rawAspd === 0)) return;
  b.addBuff(e, { key: 'boss:aspd', persist: true, mods: { aspd: Math.max(ASPD_FLOOR, rawAspd + extra) - e.base.aspd } });
}
/**
 * Engine target priority (blocker → taunt → latest deployed), made fair for two players on one boss field: within the top
 * priority tier the picks alternate between the players' units, starting with the other player each call. Both
 * players deploy at t = 0, so "latest deployed" alone would always single out the second player [ASSUMED fairness
 * rule]. `P.turn` keeps the rotation.
 */
export function fairOrder(b, e, list, P) {
  const l = byPriority(e, list);
  if (b.players.length < 2 || l.length < 2) return l;
  const key = (u) => `${e.blockedBy === u ? 0 : 1}|${u.s.taunt || 0}`;
  const top = key(l[0]);
  const tier = l.filter((u) => key(u) === top), rest = l.filter((u) => key(u) !== top);
  const ids = b.players.map((p) => p.playerId);
  P.turn = ((P.turn ?? -1) + 1) % ids.length;
  const queues = ids.map((pid) => tier.filter((u) => u.ownerId === pid));
  const out = [];
  for (let k = 0; out.length < tier.length && k < tier.length * ids.length + ids.length; k++) {
    const q = queues[(P.turn + k) % ids.length];
    if (q.length) out.push(q.shift());
  }
  for (const u of tier) if (!out.includes(u)) out.push(u);
  return out.concat(rest);
}

/**
 * Stun + phys DoT on the 3×3 around (r, c), credited to `src` (胄). The blast is a flying unit's — `by`: 刺胄之弹 /
 * 斩胄之剑 / 破胄之锤 (PRTS 行动方式 飞行) — and its damage 无来源, so 对地规避 does not stop it: `ignoreSelect` (an airborne
 * 起飞 ally in the 3×3 is stunned and hurt like the others, although the credited 胄 walks). It is still that unit's area
 * selection (PRTS: "令自身周围8格内的所有我方单位…" / "…无视迷彩，可对空", no 无视无法选择): areaAlliesInTiles of `by` — no
 * 隐匿 ally, the one blocking it included (GitHub #97; 掷剑 / 掷锤's "无视无法选择" is their pick of the operator they fly at, not the blast).
 */
function stunBlast(b, src, by, r, c, stun, dot, dur, kind) {
  b.fx('explode', { x: c, y: r, r: 1.5, kind, tiles: 'box' });
  for (const u of areaAlliesInTiles(b, by, r, c, 'box', 1)) {
    if (stun > 0) b.applyStatus(u, 'stun', { duration: stun, source: src, ignoreSelect: true });
    if (dot > 0 && dur > 0) b.addBuff(u, { key: `boss:${kind}Dot`, duration: dur, refresh: 'replace', interval: 1, visible: true,
      onTick: ({ battle, unit }) => battle.dealDamage(src, unit, { amount: dot, type: 'phys', canDodge: false, ignoreSelect: true, tags: ['enemyAbility', kind] }) });
  }
}
/** Distance from point p to segment a–b. */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// ---------------------------------------------------------------------------------------------------------------
// 假想敌：胄 (boss_1 / boss_8) + 刺胄之弹 + 斩胄之剑 / 破胄之锤

function kitHelm(ab, e, b, tpl) {
  const s1 = ab.sk['1'], s2 = ab.sk['2'];
  const lowRatio = T(ab, '1.hp_ratio') ?? 0, lowScale = T(ab, '1.damage_scale') ?? 1;
  const P = { low: false };
  const range = () => e.base.rangeRadius || 8;
  // 灭顶之灾 "触发索敌和普通攻击相同：选择攻击范围内攻击力最高的1名我方干员" (PRTS 技能, both copies)
  const shellTargets = (b2) => opsOnly(targetsNear(b2, e, range()));
  return [
    {
      spawn(b2, e2, a, ab2) { ab2.atkType = 'arts'; },
      before(c, b2, e2) { const l = targetsNear(b2, e2, range()); if (l.length) c.targets = [b2.rng.pick(l)]; }, // 随机选择目标
      attack(c, b2, e2) { const t = c.targets[0]; if (t) b2.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'helmRay' }); },
      iv: 0.25,
      tick(b2, e2) {
        if (P.low || !(e2.hpRatio < lowRatio)) return;
        P.low = true;                                     // <20 %: damage taken ×0.5 (no extra shell: see 灭顶之灾)
        b2.addBuff(e2, { key: 'boss:helmGuard', persist: true, visible: true, mods: { physTakenMul: lowScale, artsTakenMul: lowScale } }); // 物理与法术伤害降低
        b2.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'helmLow' });
      },
    },
    s1 && {
      cd: s1.cd, icd: s1.icd, sk: s1, ...atkSkill(e, '1'), cond: (b2) => shellTargets(b2).length > 0, // in the attack's turn
      // 【灭顶之灾】 one shell, also below 20 %: the handbook's "额外发射<刺胄之弹>" is wrong in game (PRTS 能力修正 原因 6
      // "描述与游戏实际表现不符合": "【灭顶之灾】不会额外发射") and no blackboard holds a second shell (skill 1 has none)
      fire(b2, e2) {
        const t = shellTargets(b2).sort((p, q) => q.s.atk - p.s.atk || aggroCmp(p, q))[0];
        if (t) fireShell(b2, e2, t);
      },
    },
    s2 && {
      cd: s2.cd, icd: s2.icd, sk: s2,
      // 【死亡集群】: a drone on the branch route; when it dies (PRTS 能力修正 "该无人机单位死亡时", whoever kills it) the leader
      // loses hp_ratio × max HP. Drone HP: `summon.hp_ratio` (隐秘核心 only) scales it [ASSUMED: the summon's max HP]; the
      // `max_hp` 0.5 both copies carry is not read [ASSUMED] — no source says what it does (PRTS 技能 lists the 2 % only,
      // the 妖怪 page has no summon rule, the level gives the 妖怪 no override; as an attribute key it would be +50 %).
      fire(b2, e2) {
        const hpMul = s2.bb['summon.hp_ratio'] > 0 ? s2.bb['summon.hp_ratio'] : null;
        const key = s2.bs.enemy_key ?? 'enemy_1005_yokai';
        const drones = branchSpawn(b2, tpl, s2.bs.branch_id ?? 'boss_summon_enemy', 0, {
          mods: summonMods(b2, hpMul), at: { x: e2.x, y: e2.y },
          fallback: () => [b2.spawnEnemy(key, { pos: [e2.y, e2.x], route: toGoal(b2, e2.x, e2.y, 'FLY'), mods: summonMods(b2, hpMul) })].filter(Boolean),
        });
        b2.fx('summon', { x: e2.x, y: e2.y, id: e2.id, key, n: drones.length });
        const ratio = s2.bb.hp_ratio ?? 0;
        for (const d of drones) attach(b2, d, [{
          death(c, b3) {
            if (c.reason !== 'killed' || !(ratio > 0)) return;                 // a leak is no death
            const boss = e2.alive ? e2 : b3.aliveEnemies().find((o) => o.isBoss && o.defId === e2.defId);
            const by = c.killer && c.killer.side === 'ally' ? c.killer : null;  // credited to the killing operator
            if (boss) { b3.loseHp(boss, droneLinkBase(boss) * ratio, { source: by, noHitLimit: true }); b3.fx('beam', { x: d.x, y: d.y, from: d.id, to: boss.id, kind: 'droneLink' }); }
          },
        }]);
      },
    },
  ];
}

/**
 * Max HP the 死亡集群 drone link reads (DRONE_LINK_BASE): 'pool' = the leader's shown max HP (the shared pool), 'unit' =
 * the unit's data max HP (template × spawn hpMul).
 */
export function droneLinkBase(boss, base = DRONE_LINK_BASE) {
  if (base !== 'unit' || !boss.def || !(boss.def.maxHp > 0)) return boss.s.maxHp;
  const m = boss.mods && Number(boss.mods.hpMul);
  return boss.def.maxHp * (Number.isFinite(m) && m > 0 ? m : 1);
}

/** Launch a 刺胄之弹 from `boss` at `target`'s tile. */
function fireShell(b, boss, target) {
  const tr = target.tileR, tc = target.tileC;
  const sh = b.spawnEnemy(SHELL_KEY, { pos: [boss.y, boss.x], route: { motion: 'FLY', start: [boss.y, boss.x], end: [tr, tc], steps: [{ t: 'wait', s: 99999 }] }, tag: 'part', countInTotal: false, ownerPlayerId: boss.ownerId, mods: summonMods(b) });
  if (!sh) return null;
  sh.mem.ab.shell = { tr, tc, boss };
  b.fx('shell', { x: boss.x, y: boss.y, id: sh.id, tx: tc, ty: tr, r: 1.5, kind: 'helmShell' });
  return sh;
}

/**
 * [CUSTOM] (owner's report 2026-11-04: Hidden Core not lethal) 刺胄之弹's flight: a projectile of its own speed
 * (projectile_enemy_acstmr `_speed` 0.45, [ASSUMED] tiles per second), so no slow holds it back — it flew at the enemy's
 * moveSpeed 0.5 × MOVE_SCALE (0.25 tiles/s) and slows stopped it short. Its landing leaves the projectile's zone
 * (projectile_enemy_acstmr_s1): HELM_ZONE_PULSES pulses 1 s apart on the 3×3, each a `killed.stun` (2.1 s) stun +
 * `killed.value` phys on every ally there — flyers too, 迷彩 ignored — instead of one stun of `killed.duration` on those
 * standing there as it landed.
 */
export const HELM_SHELL_SPEED = 0.45, HELM_ZONE_PULSES = 10;

function kitShell(ab, e) {
  const stun = T(ab, 'killed.stun') ?? 0, dot = T(ab, 'killed.value') ?? 0;
  const pulses = Math.max(1, Math.round(T(ab, 'killed.duration') ?? HELM_ZONE_PULSES));
  return [{
    spawn(b, e2) {
      setHits(e2, noSupplyHp(e2)); hitCount(b, e2, true);                     // 需要数次攻击击倒 (× the round's HP: summonMods)
      // 失衡免疫 (PRTS 天赋; also 静态刚体). enemy_acstmr[check] (ON_TAKE_DAMAGE): a non-continuous hit is cancelled and
      // replaced by FixedValueDamage `check_block.hit` (1); a continuous (DoT) tick is left alone — it deals its full damage
      b.addBuff(e2, { key: 'boss:shellGuard', persist: true, flags: { noDisplace: true, hitCountDotFull: true } });
    },
    tick(b, e2, a, dt) {
      const s = e2.mem.ab.shell;
      if (!s || a.done) return;
      if (!stepToward(e2, s.tc, s.tr, HELM_SHELL_SPEED * dt)) return;
      a.done = true;                                            // arrival: the 3×3 zone
      const src = s.boss && s.boss.alive ? s.boss : e2;
      stunZone(b, src, e2, s.tr, s.tc, stun, dot, pulses, 'helmShell');
      b.kill(e2, null);
    },
  }];
}

/** [CUSTOM] The 刺胄之弹 zone (kitShell): `pulses` pulses 1 s apart (the first on landing) on the 3×3 around (r, c). */
function stunZone(b, src, by, r, c, stun, dmg, pulses, kind) {
  const pulse = () => {
    b.fx('explode', { x: c, y: r, r: 1.5, kind, tiles: 'box', span: pulses });   // (span: the zone's life, s — its ground effect)
    for (const u of areaAlliesInTiles(b, by, r, c, 'box', 1)) {
      if (stun > 0) b.applyStatus(u, 'stun', { duration: stun, source: src, ignoreSelect: true });
      if (dmg > 0) b.dealDamage(src, u, { amount: dmg, type: 'phys', canDodge: false, ignoreSelect: true, tags: ['enemyAbility', kind] });
    }
  };
  pulse();
  for (let k = 1; k < pulses; k++) b.after(k, pulse);
}

/**
 * “斩胄之剑” / “破胄之锤” (PRTS 天赋 + 技能 掷剑 / 掷锤; numbers from skill 1's blackboard).
 *   初始模式 ('hover'): 无敌 + 自缚 (selectable: its taunt level 1 draws attacks it takes no damage from); AoE physical attack
 *     on every ally in its range (锤 150 % ATK, BLADE_ATK_SCALE).
 *   掷剑 (skill 1 cd / icd, an operator on the field) → 出击模式 ('dive'): no normal attack, vulnerable; blinks to the start
 *     of its `<hand>_blink` route and flies at the tile of the lowest-ATK operator (无视无法选择).
 *   Arriving (no 【瘫痪】): `stun` s stun + `dot_damage`/s for `dot_duration` s on the 3×3 around it, then it is replaced.
 *   Once, after `max_hit_cnt` damage instances: 【瘫痪】 ('down') — `special_stun_duration` s, but it ends with its own
 *     `stun` s stun ("该晕眩结束时也会结束【瘫痪】"): ground unit, damage taken ×`damage_scale`; when it ends, replaced.
 *   Replaced: a new 初始模式 copy with its current HP is summoned on its `<hand>_origin` route (at home without a template),
 *     then it is killed (强制击杀自身; a part: no kill count, no bounty). The copy is a new unit [ASSUMED: only its HP is
 *     inherited] — its 掷剑 starts from the initial cooldown again, so the data's cooldown (80 s) never comes into play.
 *   Every damage it takes is lost by 假想敌：胄 too (BLADE_TRANSFER = PART_TRANSFER 1, 无来源, credited to the attacker).
 */
function kitBlade(ab, e, b, tpl) {
  const s = ab.sk['1'];
  const bb = s ? s.bb : {};
  const hand = BLADE_HAND[e.defId];
  const P = { state: 'hover', home: { x: e.x, y: e.y }, hits: 0, target: null };
  const leader = (b2) => nearestOf(b2, e, (o) => o.isBoss && /enemy_9013_acstmk/.test(o.defId));
  const hover = (b2, on) => {
    // [CUSTOM] (owner's report 2026-11-04: Hidden Core not lethal) invulnerable but still selectable — the game's resting
    // modes carry the invulnerable flag and no untargetable one, and its taunt level 1 (data) draws the operators' attacks
    // onto it while it hovers (they hit for nothing). Untargetable, it let them all shoot 胄 itself.
    if (on) b2.addBuff(e, { key: 'boss:hover', persist: true, visible: true, flags: { invulnerable: true } });
    else b2.removeBuff(e, 'boss:hover');
  };
  const replace = (b2, e2) => { // 以关卡预设路径召唤一个继承自身生命值的初始模式的 copy，随后强制击杀自身
    P.state = 'gone';
    e2.motion = 'FLY';
    const origin = hand ? branchRoute(tpl, `${hand}_origin`) : null;
    const home = [P.home.y, P.home.x];
    const n = b2.spawnEnemy(e2.defId, {
      route: origin || { motion: 'FLY', start: home, end: home, steps: [{ t: 'wait', s: 99999 }] }, pos: origin ? undefined : home,
      tag: e2.tag, countInTotal: false, mods: e2.mods, ownerPlayerId: e2.ownerId,
    });
    // ([CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") the copy comes in with its BornAnim skill: the Born clip's
    // cast enemy_acstma_revive / enemy_acstmb_revive — no generic blink streak)
    if (n) { n.hp = Math.min(n.s.maxHp, e2.hp); ofxOn(b2, n, `enemy_${String(e2.defId).split('_')[2]}_revive`); }
    b2.kill(e2, null);
  };
  const shotDown = (b2, e2) => { // 【瘫痪】
    P.state = 'down';
    e2.motion = 'WALK';                                              // 变为地面单位（不改变寻路方式）
    const stun = bb.stun ?? 0;
    b2.applyStatus(e2, 'stun', { duration: stun, source: null, force: true });
    b2.addBuff(e2, { key: 'boss:downed', duration: Math.min(bb.special_stun_duration ?? stun, stun), visible: true,
      mods: { dmgTakenMul: bb.damage_scale ?? 1 }, onExpire: () => { if (e2.alive && P.state === 'down') replace(b2, e2); } });
    // ([CUSTOM 2026-12-18] its *_s_1[special_stun]'s sound, acstma_s_1[special_stun] / acstmb_s_1[special_stun])
    b2.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'shotDown', sfx: `battle.ON_BUFF_START.${String(e2.defId).split('_')[2]}_s_1[special_stun]` });
  };
  return [
    {
      spawn(b2, e2) {
        hover(b2, true);
        // 自缚 (moved by hand) · 不可阻挡 · 失衡免疫 (PRTS 天赋 "{{特殊机制|静态刚体}}，不可阻挡、失衡免疫…" — data `staticBody` too)
        b2.addBuff(e2, { key: 'boss:anchor', persist: true, flags: { noMove: true, selfBound: true, unblockable: true, noDisplace: true } });
        if (BLADE_ATK_SCALE[e2.defId]) e2.profile.atkScale = BLADE_ATK_SCALE[e2.defId];
        e2.profile.canTarget = (u) => !u.isFlying;   // "…不可对空" (below)
      },
      // 范围物理伤害 — "普通攻击对攻击范围内的所有我方单位造成…物理普通伤害，不可对空": a normal attack on every operator it can target
      // (canTargetAlly: no 隐匿 or 迷彩 one — it is never blocked —, PRTS 选择器: a normal attack does not ignore 迷彩; until
      // 0.1.2 it took them all, `ranged: false`), never a flying ally (the 炎佑 dragon — until 0.2.1 it was hit)
      before(c, b2, e2) { const l = targetsNear(b2, e2, e2.base.rangeRadius || 1.6).filter((u) => !u.isFlying); if (l.length) c.targets = l; },
      taken(c, b2, e2) {
        if (c.amount > 0) { // 受到伤害时令假想敌：胄受到等量的无来源生命流失 (【瘫痪】; 出击模式 [ASSUMED], see PART_TRANSFER)
          const L = leader(b2);
          const src = c.source || c.credit;                                    // a 无来源 burst still passes on (credited)
          if (L) b2.loseHp(L, c.amount * BLADE_TRANSFER, { source: src && src.side === 'ally' ? src : null, from: c.dmg, sourceless: true });
        }
        // acstma_s_1 EVENT 7: FilterDamageModifer IS_CONTINUOUS — a continuous (DoT) tick does not count towards max_hit_cnt
        const dot = Array.isArray(c.dmg?.tags) && c.dmg.tags.includes('dot');
        if (!dot && P.state === 'dive' && e2.alive && ++P.hits >= (bb.max_hit_cnt ?? Infinity)) shotDown(b2, e2); // 仅1次
      },
      tick(b2, e2, a, dt) {
        if (P.state !== 'dive' || !canCast(e2, false, b2)) return;                         // a stunned blade does not fly on
        const t = P.target;
        // [CUSTOM] (owner's report 2026-11-07, the game's video: the thrown blade flies level) 出击模式 has no clip swap
        // (the Default / Back_End modes swap Move → Idle_B): the flight is drawn on its own Move clip
        e2.moving = true;
        if (!stepToward(e2, t.c, t.r, e2.s.moveSpeed * MOVE_SCALE * dt)) return;
        // arrival: 3×3 stun + DoT (无来源: credited to 胄, as the shell's), then the 初始模式 copy takes over
        stunBlast(b2, leader(b2) || e2, e2, t.r, t.c, bb.stun ?? 0, bb.dot_damage ?? 0, bb.dot_duration ?? 0, 'bladeDive');
        replace(b2, e2);
      },
    },
    s && {
      cd: s.cd, icd: s.icd, sk: s, cond: (b2) => P.state === 'hover' && opsOnly(allTargets(b2, e)).length > 0, // 存在至少1名可选我方干员
      fire(b2, e2) { // 【掷剑】/【掷锤】 → 出击模式
        // FindCharacter (common ability, EnemyChangeRouteToTargetUseSelector): ATK_ASC, `_ignoreTargetFree`, no profession mask —
        // the lowest-ATK unit of the field, a summon included (only the cast's own selector asks for an operator: mask 639)
        const t = b2.allies().filter((u) => u.alive && u.deployed && !u.hidden && u.kind !== 'device').sort((p, q) => p.s.atk - q.s.atk || aggroCmp(p, q))[0];
        if (!t) return;
        P.state = 'dive'; P.hits = 0; P.target = { r: t.tileR, c: t.tileC };
        hover(b2, false);
        b2.addBuff(e2, { key: 'boss:sortie', persist: true, flags: { disarm: true } }); // 出击模式：不进行普通攻击
        const blink = hand ? branchRoute(tpl, `${hand}_blink`) : null;
        if (blink && Array.isArray(blink.start)) {
          const from = { x: e2.x, y: e2.y };
          e2.x = blink.start[1]; e2.y = blink.start[0];
          b2.fx('blink', { x: e2.x, y: e2.y, id: e2.id, fx: from.x, fy: from.y });
        }
        b2.fx('charge', { x: e2.x, y: e2.y, id: e2.id, tx: t.tileC, ty: t.tileR, kind: 'bladeDive' });
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 假想敌：铳 (boss_2 / boss_9) + 碎铳之簧

const isGun = (o) => /enemy_9017_achunt/.test(o.defId);
const isSpring = (o) => /enemy_90(18|19|20)_actrp/.test(o.defId);

/**
 * [CUSTOM] (owner's report 2026-11-04: Hidden Core not lethal) A chase along the ground paths (the official TraceEnemy
 * movement of 最终之罚 achunt_s_1 and 末日布道 achunt_dog_move): one `dist` step of `u` toward `goal` (a unit — followed
 * as it moves — or a point {x, y}), re-pathed on the grid every CHASE_REPATH s. A goal on a tile no enemy walks (an
 * operator on a 高台 / fence tile) is chased to its nearest walkable neighbour. Returns true once `u` is at the goal tile
 * (its end point), false while on the way; null when there is no walkable path (it then stays). Until 0.3.3 both moved in
 * a straight line: the charge stopped on the first tile it could not enter (0.3–3.6 s of its 15 s) and the dash went
 * through walls, so neither reached the operators.
 */
export const CHASE_REPATH = 0.5;
function chaseStep(b, u, st, goal, dist) {
  const gx = goal.x, gy = goal.y;
  if (!st.path || b.time >= (st.repathAt ?? 0)) {
    st.repathAt = b.time + CHASE_REPATH;
    const sr = Math.round(u.y), sc = Math.round(u.x);
    let er = Math.round(gy), ec = Math.round(gx);
    if (!b.grid.walkable(er, ec)) {
      let best = null, bd = Infinity;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const r = er + dr, c = ec + dc;
        if ((dr || dc) && b.grid.walkable(r, c)) { const d = hypot(c - u.x, r - u.y); if (d < bd) { bd = d; best = [r, c]; } }
      }
      if (!best) { st.path = null; return null; }
      [er, ec] = best;
    }
    const wp = b.grid.walkable(sr, sc) ? b.grid.waypoints(sr, sc, er, ec) : [[sr, sc], [er, ec]];
    if (!wp) { st.path = null; return null; }
    st.path = wp.slice(1).map(([r, c]) => ({ x: c, y: r }));
    st.end = { x: ec, y: er };
    if (!st.path.length) st.path = [st.end];
  }
  let left = dist;
  // loop-cap: each pass drops a waypoint or ends the step (left = 0) — at most st.path.length passes
  while (st.path.length && left > 1e-9) {
    const p = st.path[0];
    const d = hypot(p.x - u.x, p.y - u.y);
    if (stepToward(u, p.x, p.y, left)) { st.path.shift(); left -= d; } else left = 0;
  }
  return !st.path.length;
}

function kitGun(ab, e, b) {
  const hidden = /_2$/.test(e.defId);
  const step = T(ab, '2.attack_speed') ?? 0, maxN = T(ab, '2.max_stack_cnt') ?? 0;
  const P = { last: null, at: null, n: 0, charge: null };
  const range = () => e.base.rangeRadius || 2;
  const setAspd = (b2) => aspdFloor(b2, e, step * P.n);
  // [CUSTOM 2026-12-09] (owner: "does he reset his atk spd when he pulls in the carts … In game" — "Yes") the talent is an
  // ability attachment (BrownbTalent_1, `_targetFamilyMask` 31: every ability family), applied by
  // AbilityStandard.DoCastOnTargets → OnCastOnTarget on each target any of his abilities casts on: a target other than
  // m_lastTarget clears the stacks (OverrideGroup.Clear) before this one's stack. His attacks, 【最终之罚】's cast on its
  // target and 【末日布道】's on each spring it calls (its selector: _targetSide ALLY — his own side) all count
  const stackOn = (b2, t) => {
    if (t === P.last && t.deploySeq === P.at) P.n = Math.min(maxN, P.n + 1);
    else { P.last = t; P.at = t.deploySeq; P.n = Math.min(maxN, 1); }
    setAspd(b2);
  };
  const s1 = ab.sk['1'], s2 = ab.sk['2'], s3 = ab.sk['3'];
  const groundTargets = (b2) => allTargets(b2, e).filter((u) => u.ground);
  const list = [
    {
      // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") its CommonAbilities achunt_passive (abnormal flag 3:
      // unblockable) wears enemy_achunt_shield for good
      spawn(b2, e2) { b2.addBuff(e2, { key: 'boss:unblockable', persist: true, official: 'achunt_passive', flags: { unblockable: true } }); setAspd(b2); },
      // achunt_passive ON_OWNER_KILLED → kill_achunt_mark_boss (InstantKill) on every other unit its BossSelector takes —
      // every enemy carrying achunt_mark: the springs and the other gun
      death(c, b2, e2) { if (c.reason !== 'killed') return; for (const o of b2.aliveEnemies()) if (o !== e2 && (isSpring(o) || isGun(o))) b2.kill(o, null); },
      // 优先攻击防御力最高的单位 — among every operator its attack reaches: [CUSTOM 2026-12-09] (owner: a fork's report — "It's
      // supposed to be 2.25 tiles radius target select. Atm he only does 2 tiles") its Attack selector keeps the target's
      // hit range (_ignoreHitRange 0): an ally whose collider touches the 2.0 circle (targetsNear: + ALLY_COLLIDER_RADIUS)
      before(c, b2, e2) { const l = targetsNear(b2, e2, range()); if (l.length) c.targets = [l.sort((p, q) => q.s.def - p.s.def || aggroCmp(p, q))[0]]; },
      attack(c, b2) {
        const t = c.targets[0];
        // [CUSTOM] (owner's report 2026-11-06: the hidden-core 铳 attacked far less often than in the game) every attack
        // gains a stack — the client's BrownbTalent_1 applies its _stackBuff (achunt_t_2) at each spell; a new target
        // (m_lastTarget) clears the old ones, so the first attack on it already counts one [ASSUMED: the clear happens
        // before this attack's stack, the game's text 「对同一个目标进行攻击时，自身获得一层攻击速度提升80的增益（上限为5层）」].
        // Until now a new target started at 0 stacks: data ASPD 0 (floor 20) → 22.5 s between attacks while it walked
        // [CUSTOM] (owner's report 2026-11-15) a target that died since is a new target, even revived at once: the game's
        // BrownbTalent_1.Apply keeps m_lastTarget as an ObjectPtr<Entity> (cached instanceUid) and an autochess death
        // recycles the entity (AutoChessBattleUtil.DestroyEntityToDummy → RecycleSelfImmediately: instanceUid 0) — the
        // redeployed operator is a new entity, so the old stacks are cleared (here: its deployment, battle/deploy.js deploySeq)
        // [CUSTOM] (client audit 2026-11-18: an attack with an empty target list threw on t.deploySeq) no target, no stack
        if (!t) return;
        stackOn(b2, t);
      },
      dealt(c, b2, e2) { elem(b2, e2, c.target, 'erosion', e2.s.atk * (T(ab, '1.ep_damage_ratio') ?? 0)); }, // 攻击时附带侵蚀损伤
      tick(b2, e2, a, dt) {
        const ch = P.charge;
        if (!ch || unbalancedNow(b2, e2)) return;                              // (失衡: no scripted move meanwhile)
        // [CUSTOM] it chases its target along the ground paths until it reaches it (achunt_s_1 TraceEnemy, ends on
        // [reached]) or the gain runs out — the target followed as it moves (a dead one: the spot it fell on)
        const t = ch.unit && ch.unit.alive ? ch.unit : ch.target;
        const sp = (e2.s.moveSpeed + (T(ab, '3.move_speed') ?? 0)) * MOVE_SCALE * dt;
        const arrived = chaseStep(b2, e2, ch, t, sp);
        // "对进入自身0.35半径范围内的我方单位（包括飞行单位）造成一次…": an area selection (areaAllies)
        // ([CUSTOM 2026-12-18] each unit run into: achunt_s_1[damage]'s CreateEffect enemy_achunt_skill_1_hit on it)
        for (const u of areaAllies(b2, e2, e2.x, e2.y, CHARGE_RADIUS)) if (!ch.hit.has(u)) { ch.hit.add(u); hurt(b2, e2, u, e2.s.atk * (T(ab, '3.atk_scale') ?? 1), 'phys'); ofxOn(b2, e2, 'enemy_achunt_skill_1_hit', { on: u }); }
        if (arrived || arrived === null || b2.time >= ch.until) {
          P.charge = null;
          b2.removeBuff(e2, 'boss:charge');
          ofxOff(b2, e2, `achunt:run:${e2.id}`);
          if (e2.route) e2.route.pts = null;
        }
      },
    },
    s1 && {
      cd: s1.cd, icd: s1.icd, sk: s1, cond: (b2) => groundTargets(b2).length > 0 && !P.charge && !(b2.time < (P.preachUntil ?? -1)),   // (not mid-【末日布道】: one combat slot)
      fire(b2, e2) { // 【最终之罚】 charge at the highest-DEF ground unit
        const t = groundTargets(b2).sort((p, q) => q.s.def - p.s.def || aggroCmp(p, q))[0];
        if (!t) return;
        stackOn(b2, t);   // ([CUSTOM 2026-12-09] its cast on its target: a new one clears his attack-speed stacks — stackOn)
        const dur = T(ab, '3.duration') ?? 0;
        P.charge = { target: { x: t.x, y: t.y }, unit: t, until: b2.time + dur, hit: new Set() };
        b2.addBuff(e2, { key: 'boss:charge', duration: dur, visible: true, flags: { noMove: true, disarm: true } });
        b2.fx('charge', { x: e2.x, y: e2.y, id: e2.id, tx: t.x, ty: t.y, kind: 'finalPenance' });
        // ([CUSTOM 2026-12-18] its S1 mode's achunt_s_1[speed] wears enemy_achunt_skill_1 while it runs)
        if (dur > 0) ofxOn(b2, e2, 'enemy_achunt_skill_1', { dur, key: `achunt:run:${e2.id}` });
      },
    },
  ];
  if (hidden) {
    // PRTS 未尽的告解: another gun OR spring keeps the reduction. Refresh on hit as well so the first hit and
    // a hit immediately after the last companion dies see the current condition, not a stale polling result.
    const confession = (b2, e2) => {
      const other = b2.enemies.some((o) => o !== e2 && o.alive && (isGun(o) || isSpring(o)));
      if (other) {
        const m = T(ab, '4.damage_scale') ?? 1;
        // achunt_take_damage: ModifierScaleUp only past FilterDamageModifer PHYSICAL_AND_MAGICAL + IS_CONTINUOUS — a DoT
        // tick is not cut
        b2.addBuff(e2, { key: 'boss:confession', duration: 0.35, refresh: 'replace', visible: true,
          injury(c) { if ((c.type === 'phys' || c.type === 'arts') && !c.dmg?.tags?.includes('dot')) c.amount *= m; } });
      } else b2.removeBuff(e2, 'boss:confession');
    };
    list.push({ iv: 0.25, tick: confession, hitIn(c, b2, e2) { confession(b2, e2); } });
    if (s3) list.push({
      iv: s3.bb.interval ?? 1,
      tick(b2, e2) { // 【盲信之誓】 links: phys per second on operators standing on a line ("无视无法选择、迷彩": 起飞 too)
        for (const sp of b2.enemies) {
          if (!sp.alive || !isSpring(sp)) continue;
          b2.fx('link', { x: e2.x, y: e2.y, from: e2.id, to: sp.id, kind: 'faithLink', dur: s3.bb.interval ?? 1 });
          // ([CUSTOM 2026-12-18] achunt_line_damage: its CreateEffect enemy_achunt_chain_hit on each unit the line hurts)
          for (const u of b2.allies()) if (segDist(u.x, u.y, e2.x, e2.y, sp.x, sp.y) <= LINK_WIDTH) { hurt(b2, e2, u, s3.bb.value ?? 0, 'phys', { ignoreSelect: true, tags: ['faithLink'] }); ofxOn(b2, e2, 'enemy_achunt_chain_hit', { on: u, sfx: 'battle.ON_CUSTOM_TRIGGER.achunt_line_damage.chain_hit' }); }
        }
      },
    });
    if (s2) list.push({
      cd: s2.cd, icd: s2.icd, sk: s2, cond: (b2) => b2.enemies.some((o) => o.alive && isSpring(o)),
      fire(b2, e2) { // 【末日布道】 springs chase 铳 for the whole 5 s gain, invulnerable, trampling operators (kitSpring)
        // [CUSTOM 2026-12-09] (owner: "When he pulls in the carts, can he attacking during the skill animation" — "Yes" to the
        // game's way) the cast itself lasts the gain: its ability (Skills/2, AbstractAnimatedAbility _timeMode
        // LOAD_FROM_BLACKBOARD, _cooldownKey dog_duration) holds Skill_2_Begin → Skill_2_Loop → Skill_2_End for 5 s, and an
        // enemy runs its attack and its skills through one combat slot (Enemy.CombatWrapper): no attack and no 【最终之罚】
        // meanwhile. `skillAnim`: the model's skill state (UF.SKILL) on slot 2's clips
        const hold = s2.bb.dog_duration ?? 0;
        if (hold > 0) {
          P.preachUntil = b2.time + hold;
          // ([CUSTOM 2026-12-18] its Skills/2 _effect enemy_achunt_skill_2, from the cast to its end)
          ofxOn(b2, e2, 'enemy_achunt_skill_2', { dur: hold });
          b2.addBuff(e2, { key: 'boss:preach', duration: hold, flags: { disarm: true, skillAnim: true } });
          // [CUSTOM 2026-12-20] (owner: "same with enemy boss \"opfor gun\", hes calling his carts in sliding") and it does
          // not walk while it holds that clip (helpers.js standForClip: an enemy's combat state)
          standForClip(b2, e2, hold);
        }
        // PRTS “碎铳之簧” 追逐模式 "不进行普通攻击": `disarm` for the dash (until 0.1.3 it kept shooting while it ran).
        // Each gun casts on its own data timer, and a cast takes every spring — on a pair field the later of the two
        // calls retargets them all to its gun (handbook 「持续召唤场上所有“碎铳之簧”向自身移动」; no stagger, no lock while
        // a chase runs: PR #347's pair coordination is not taken, the data has neither)
        for (const sp of b2.enemies) {
          if (!sp.alive || !isSpring(sp) || !sp.mem.ab) continue;
          sp.mem.ab.dash = { until: b2.time + (s2.bb.dog_duration ?? 0), mul: 1 + (s2.bb.move_speed ?? 0), gun: e2, hit: new Set() };
          b2.addBuff(sp, { key: 'boss:dash', duration: s2.bb.dog_duration ?? 0, visible: true, flags: { invulnerable: true, noMove: true, unblockable: true, disarm: true } });
          b2.fx('dash', { x: sp.x, y: sp.y, id: sp.id, tx: e2.x, ty: e2.y });
          stackOn(b2, sp);   // ([CUSTOM 2026-12-09] cast on each spring: a new target — his attack-speed stacks restart, stackOn)
        }
      },
    });
  }
  return list;
}

/** [CUSTOM 2026-12-18] Each 碎铳之簧's shield buff key (its Talents/1: the effect it wears while it holds). */
const SPRING_SHIELD_FX = Object.freeze({ arts: 'actrpa_t_1', element: 'actrpb_t_1', hits: 'actrpc_t_1' });
function kitSpring(ab, e) {
  const kind = /9018/.test(e.defId) ? 'arts' : /9019/.test(e.defId) ? 'element' : 'hits';
  const scale = T(ab, '1.damage_scale') ?? 1, regen = T(ab, '1.regenerate_duration') ?? 0;
  const P = { up: false, downAt: null };
  const gun = (b) => nearestOf(b, e, (o) => isGun(o));
  const raise = (b) => {
    P.up = true;
    // [ASSUMED] actrpc_t_1's native filterDamageType=false accepts every HP type; PRTS's detailed row says phys/arts.
    // Prefer the pinned native flag until client evidence settles the discrepancy (research 12, S86).
    const pool = kind === 'arts' ? { shield: e.s.maxHp * (T(ab, '1.shield_ratio') ?? 0), shieldType: 'arts' }
      : kind === 'hits' ? { shieldHits: T(ab, '1.block_damage_max_times') ?? 0 } : {};
    // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") the game's shield buff of each spring (Talents/1
    // actrpa_t_1 / actrpb_t_1 / actrpc_t_1: enemy_actrpa_shield / _actrpb_ / _actrpc_), worn while it holds — no generic
    // raise / break marks (the game draws none)
    b.addBuff(e, { key: 'boss:springShield', persist: true, visible: true, keepEmptyShield: true, ...pool, official: SPRING_SHIELD_FX[kind],
      injury(c) {
        if (!P.up) return;
        if (kind === 'arts' && c.type === 'phys' && damageAttackType(c.dmg) === 'NORMAL'
          || kind === 'element' && (c.type === 'phys' || c.type === 'arts')) c.amount *= scale;
      },
      observeInjury(c) {
        if (!P.up) return;
        if (kind === 'arts' && !(c.buff.shield > 1e-6) || kind === 'hits' && !(c.buff.shieldHits > 0)) {
          drop(b);
          return;
        }
        // actrpa_t_1: NORMAL physical filter, even after prior cancellation; child is source-less ADDITION.
        const source = c.source;
        if (kind !== 'arts' || c.type !== 'phys' || damageAttackType(c.dmg) !== 'NORMAL' || !source?.alive) return;
        // (actrpa_t_1's counter: CreateEffect enemy_actrpa_shield_hit on its attacker)
        ofxOn(b, e, 'enemy_actrpa_shield_hit', { on: source, sfx: 'battle.ON_CUSTOM_TRIGGER.actrpa_t_1.shield_hit' });
        b.dealDamage({ source: null, credit: e, target: source, amount: e.s.atk * (T(ab, '1.atk_scale') ?? 0),
          type: 'phys', attackType: 'ADDITION', applyWay: 'NONE', calculation: 'precomputed',
          ignoreSelect: true, origin: c.dmg, tags: ['springCounter'], onApplied() {
            elem(b, e, source, 'erosion', e.s.atk * (T(ab, '1.ep_damage_ratio') ?? 0), { ignoreSelect: true, tags: ['springCounter'] });
          } });
      },
    });
  };
  const drop = (b) => { P.up = false; P.downAt = b.time; b.removeBuff(e, 'boss:springShield'); };
  const transfer = (b, c) => {
    if (!(c.amount > 0) || c.cancelled || isHpLoss(c.dmg) || c.dmg?.tags?.includes(SPRING_SHARE_TAG)) return;
    const credited = c.source || c.credit;
    const credit = credited?.side === 'ally' ? credited : null;
    // 仇恨值最高 (PRTS): the official BossSelector's logic is not in our data, so the hatred order is the engine's targeting
    // one (targeting.js aggroCmp: taunt, then the latest arrival) applied to the guns — [ASSUMED] for enemy guns and ties.
    const g = b.enemies.filter(o => o.alive && isGun(o)).sort(aggroCmp)[0];
    const amount = c.amount * PART_TRANSFER;
    // Game files: the spring's BossSelector (limit 1, HATRED_DES, `_filterByEnemiesKey` enemy_9017_achunt + achunt_mark)
    // takes one gun only — no share for the other springs (until r271 an [ASSUMED] equal split went to them)
    if (g) b.dealHPLose({ source: null, credit, target: g, amount, origin: c.dmg });
  };
  const sk = ab.sk['1'];
  return [
    {
      spawn(b) {
        // PRTS corrects the handbook: unblockable even while the shield is regenerating.
        b.addBuff(e, { key: 'boss:springUnblockable', persist: true, flags: { unblockable: true } });
        raise(b);
        if (kind === 'arts') {
          // actrpa_passive: ON_APPLIED_MODIFIER, not HP-loss bookkeeping.
          b.on('modifierApplied', c => { if (c.target === e) transfer(b, c); }, { owner: e });
        } else {
          // [ASSUMED] Native templates have DEFAULT priority, but prefab initial buff order is unavailable.
          // Install after the first defence to preserve initial sharing order; regeneration reacquires only defence.
          b.addBuff(e, { key: 'boss:springShare', persist: true, observeInjury(c) { transfer(b, c); } });
        }
      },
      // elementBurst dispatch already precedes cooldown/status/HP resolution (ON_BEFORE_EP_BREAK_START).
      burst(c, b) { if (kind === 'element' && P.up) drop(b); },
      tick(b, e2, a, dt) {
        if (!P.up && P.downAt != null && b.time - P.downAt >= regen) raise(b);
        const d = e2.mem.ab.dash;
        if (!d || unbalancedNow(b, e2)) return;                               // (失衡: no scripted move meanwhile)
        // 追逐模式 lasts the whole gain (PRTS 末日布道 "令全场的“碎铳之簧”获得5秒增益…增益期间切换为追逐模式"; “碎铳之簧”
        // 追逐模式 "持续追踪令其进入该形态的场上的假想敌：铳移动" — no arrival clause, unlike the 铳's own 冲锋模式): reaching
        // the gun does not end it, the spring keeps following the gun until the 5 s are over (PR #347 by @CXUtk; until
        // 0.2.1 it ended on arrival or within 1 tile). The casting gun dead: the nearest other gun; none left on the
        // field: it holds still, the gain running on.
        const g = d.gun && d.gun.alive ? d.gun : gun(b);
        // [CUSTOM] along the ground paths (achunt_dog_move TraceEnemy), not straight through the walls
        if (g) chaseStep(b, e2, d, g, e2.s.moveSpeed * d.mul * MOVE_SCALE * dt);
        // 追逐模式 "对进入自身0.35半径范围内的我方单位（包括飞行单位）造成一次攻击力100%的物理普通伤害" (until 0.1.3: radius 0.5)
        // ([CUSTOM 2026-12-18] its MoveToHunter mode: achunt_dog_silence wears enemy_actrpa_skill_a while it runs, and each unit it
        // tramples wears actrpa_s_1[damage]'s enemy_actrpa_skill_a_hit — 碎铳之簧·a's only; the others' carry no effect)
        if (kind === 'arts' && !d.fx) { d.fx = true; ofxOn(b, e2, 'enemy_actrpa_skill_a', { dur: Math.max(0.1, d.until - b.time), key: `spring:run:${e2.id}` }); }
        for (const u of areaAllies(b, e2, e2.x, e2.y, CHARGE_RADIUS)) if (!d.hit.has(u)) { d.hit.add(u); hurt(b, e2, u, e2.s.atk, 'phys'); if (kind === 'arts') ofxOn(b, e2, 'enemy_actrpa_skill_a_hit', { on: u }); }
        if (b.time >= d.until) { e2.mem.ab.dash = null; b.removeBuff(e2, 'boss:dash'); if (e2.route) e2.route.pts = null; }
      },
    },
    // while shielded, every (spCost+1)-th attack (enemy SP +1 per attack, as 粉碎攻坚手's official text) adds the shield's
    // special attack on that attack's target
    (kind === 'element' || kind === 'hits') && sk && {
      // the shielded (spCost+1)-th attack is the skill's: its slot for the client (castSlot, display only)
      before(c, b, e2, a) { if (P.up && ((a.n ?? 0) + 1) % nthOf(sk) === 0) castSlot(b, e2, sk); },
      attack(c, b, e2, a) {
        if (!P.up) return;
        a.n = (a.n ?? 0) + 1;
        if (a.n % nthOf(sk)) return;
        const t0 = c.targets.find((u) => u && u.alive);
        if (!t0) return;
        if (kind === 'element') { // bouncing element bullet: `times` targets, weaker after each bounce
          const times = sk.bb.times || 1, ratio = sk.bb.ep_damage_ratio || 0;
          let t = t0;
          const hit = new Set();
          for (let k = 0; k < times && t; k++) {
            hit.add(t);
            b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'springBullet' });
            elem(b, e2, t, 'erosion', e2.s.atk * ratio * powi(SPRING_BOUNCE_FALLOFF, k));
            const prev = t;
            t = areaAllies(b, e2, prev.x, prev.y, SPRING_BOUNCE_RANGE).filter((u) => !hit.has(u)).sort((p, q) => hypot(p.x - prev.x, p.y - prev.y) - hypot(q.x - prev.x, q.y - prev.y) || aggroCmp(p, q))[0];
          }
        } else { // 十连击
          b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t0.id, kind: 'springCombo' });
          for (let i = 0; i < SPRING_COMBO_HITS && t0.alive; i++) hurt(b, e2, t0, e2.s.atk * (sk.bb.atk_scale || 0), 'phys');
        }
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 假想敌：管 (boss_3 / boss_10) + 假想敌：弦 + “余音”

const echoesOf = (b, form) => b.enemies.filter((o) => o.alive && o.defId === ECHO_KEY && o.mem.ab && o.mem.ab.form === form);

/** Switch an echo's form. */
export function setEchoForm(b, echo, form) {
  const ab = echo.mem.ab;
  if (!ab) return;
  ab.form = form;
  ab.strikes = 0;
  const mods = form === 'gold' ? { aspd: T(ab, '1.attack_speed') ?? 0 } : { atkPct: T(ab, '2.atk') ?? 0, moveMul: 1 - (T(ab, '2.move_speed') ?? 0) };
  const was = echo.findBuff?.('boss:echoForm');
  b.addBuff(echo, { key: 'boss:echoForm', persist: true, visible: true, mods });
  // ([CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") a switch, not its first form: acdums_t_1's CreateEffect
  // enemy_acdums_switch on it)
  // (its sound: acdums' switch_a into gold, switch_b into dark [ASSUMED: a = its A (Passion) clips])
  if (was) ofxOn(b, echo, 'enemy_acdums_switch', { sfx: form === 'gold' ? 'battle.ON_CUSTOM_TRIGGER.enemy_9023_acdums.switch_a' : 'battle.ON_CUSTOM_TRIGGER.enemy_9023_acdums.switch_b' });
  // [CUSTOM] (owner's report 2026-11-04) `form`: the client's clip set — dark = the prefab's Depression mode (A-B, then the
  // _B clips), gold = its base Passion mode (the _A clips, the manifest's) [ASSUMED: dark = Depression]
  b.fx('phase', { x: echo.x, y: echo.y, id: echo.id, kind: `echo_${form}`, form: form === 'dark' ? 'depression' : null });
}

/** An echo takes a strike/hit: pulse around it (PRTS “余音” "受到伤害时对半径1.6范围内的我方单位造成…": an area selection of the
 *  echo — no unblocking 隐匿 operator) and count towards the form switch. */
export function echoHit(b, echo, exclude = null) {
  const ab = echo.mem.ab;
  if (!ab || !echo.alive) return;
  // [ASSUMED] Resolve recursively earned pulses FIFO after the current pulse. A counter can remove dozens of
  // hit-count HP here; synchronous damaged → counter → pulse nesting used to trip the engine's 32-hook guard.
  // Keep the pulse earned by the lethal hit, too. No timer, extra RNG or skipped damage (DESIGN §28.24).
  (ab.pulses ||= []).push([echo.s.atk, exclude]);
  if (ab.pulsing) return;
  ab.pulsing = true;
  try {
    for (let i = 0; i < ab.pulses.length; i++) {
      const [atk, ex] = ab.pulses[i];
      b.fx('explode', { x: echo.x, y: echo.y, r: ECHO_PULSE_RADIUS, kind: 'echoPulse' });
      // ([CUSTOM 2026-12-18] its CommonAbilities AOE: cast enemy_acdums_A_skill_start_2 — render: 'explode:echoPulse' none)
      ofxOn(b, echo, 'enemy_acdums_a_skill_start_2', { sfx: 'battle.ON_CUSTOM_TRIGGER.acdums_audio[aoe]' });
      for (const u of areaAllies(b, echo, echo.x, echo.y, ECHO_PULSE_RADIUS)) {
        if (u === ex) continue;
        hurt(b, echo, u, atk * (T(ab, '3.atk_scale') ?? 0), 'arts');
        elem(b, echo, u, 'apoptosis', atk * (T(ab, '3.ep_damage_ratio') ?? 0));
      }
      const need = ab.form === 'gold' ? T(ab, '1.hit_times_to_switch') : T(ab, '2.hit_times_to_switch');
      ab.strikes = (ab.strikes ?? 0) + 1;
      if (echo.alive && need > 0 && ab.strikes >= need) setEchoForm(b, echo, ab.form === 'gold' ? 'dark' : 'gold');
    }
  } finally { ab.pulses.length = 0; ab.pulsing = false; }
}

function kitEcho(ab, e) {
  const s = ab.sk.Skill;
  const cost = s && s.sp > 0 ? s.sp : ECHO_SP_COST;
  return [
    {
      // [CUSTOM] (owner's report 2026-11-04) an echo starts in its base mode, Passion = gold (enemy_9023_acdums prefab):
      // the level's own echoes stay gold, 管's summons turn dark (pipeCore summon); until 0.3.3 every echo started dark
      spawn(b, e2) {
        // hits × the round's HP (summonMods) without the 补给线 share: the echo is one of the 21 keys those HP-only effects leave
        // out (activity_table enemy_exclude, with the 器物), like archetypes.js `times`. Game client: a PropLikeEnemy
        // (enm_pfb_28/29) — DoApplyModifier turns every HP-lowering modifier, any source and type, into −1
        setHits(e2, noSupplyHp(e2));
        hitCount(b, e2, true); e2.blockWeight = ECHO_BLOCK_WEIGHT; setEchoForm(b, e2, 'gold'); e2.mem.ab.sp = 0;
      },
      taken(c, b, e2) {
        // spData INCREASE_WHEN_TAKEN_DAMAGE: 1 SP per damage instance, up to the skill's spCost (12)
        e2.mem.ab.sp = Math.min(cost, (e2.mem.ab.sp ?? 0) + 1);
        // acdums_t_3 ON_TAKE_DAMAGE: the AOE on any damage taken (a 无来源 burst tick too), `_excludeTargetType` SOURCE —
        // the unit that dealt this damage is left out of its own pulse. Until 0.3.x only operator hits pulsed, the hitter included
        echoHit(b, e2, c.source || null);
      },
    },
    s && {
      // 合奏 (talent 4 SkillTrigger, buff acdums_skill_trigger: ON_BUFF_TRIGGER every 1 s, first after 1 s): once this echo's
      // SP is full, every echo on the field (acdums_s_1[ability_trigger] to the enemy side, filtered by this key) casts its
      // own form's ensemble at once — PassionSkill / DepassionSkill, castDirectly, `_checkSrcCastable` — and each clears its
      // SP (ClearEnemySp). Until 0.3.x each echo cast on a fixed 5 s timer. [ASSUMED] the data skill's cooldown 5 / initial
      // cooldown 2 gate nothing: no ability of the prefab is named after it.
      iv: ECHO_TRIGGER_IV,
      tick(b, e2) {
        if ((e2.mem.ab.sp ?? 0) < cost) return;
        e2.mem.ab.sp = 0;
        for (const o of echoesAll(b)) {
          if (!canCast(o, false, b)) continue;
          o.mem.ab.sp = 0;
          ensemble(b, o, ab, s);
        }
      },
    },
  ];
}

const echoesAll = (b) => b.enemies.filter((o) => o.alive && o.defId === ECHO_KEY && o.mem.ab);

/** One echo's 合奏: ATK arts + 凋亡 around it, gold = Passion (r 0.8), dark = Depassion (r 1.6). */
function ensemble(b, e2, ab, s) {
  const gold = e2.mem.ab.form === 'gold';
  const r = gold ? ECHO_ENSEMBLE_RADIUS.gold : ECHO_ENSEMBLE_RADIUS.dark;
  const ratio = gold ? T(ab, '4.ep_damage_ratio_passion') ?? 0 : T(ab, '4.ep_damage_ratio_depassion') ?? 0;
  e2.skillAnimUntil = b.time + 0.5;
  castSlot(b, e2, s);
  b.fx('explode', { x: e2.x, y: e2.y, r, kind: gold ? 'ensembleGold' : 'ensembleDark' });
  // ([CUSTOM 2026-12-18] its PassionSkill / DepassionSkill casts: enemy_acdums_A_skill_start / _B_skill_start — render:
  // 'explode:ensembleGold' / 'ensembleDark' none)
  ofxOn(b, e2, gold ? 'enemy_acdums_a_skill_start' : 'enemy_acdums_b_skill_start', { sfx: gold ? ['battle.ON_CUSTOM_TRIGGER.acdums_audio[passion]', 'battle.ON_CUSTOM_TRIGGER.acdums_audio[passion][delay]'] : ['battle.ON_CUSTOM_TRIGGER.acdums_audio[depassion]', 'battle.ON_CUSTOM_TRIGGER.acdums_audio[depassion][delay]'] });
  for (const u of areaAllies(b, e2, e2.x, e2.y, r)) { hurt(b, e2, u, e2.s.atk, 'arts'); elem(b, e2, u, 'apoptosis', e2.s.atk * ratio); }
}

/** 管 / 弦 core: summon loop, strikes on its own form of 余音, skill. */
/** 管 / 弦's projectile lands on an echo: the shot's damage (ATK ×1 arts; the echo-targeted attack's `_damageType` MAGICAL) is
 *  a real HP modifier — the echo, a PropLikeEnemy, loses 1 (no side check in Projectile.DealHitTarget or
 *  PropLikeEnemy.DoApplyModifier), its ON_TAKE_DAMAGE pulse fires and its spData earns 1 SP (the `taken` hook). Until r269 it
 *  cost no hit ([CUSTOM] owner's report 2026-11-04, withdrawn after the game code). */
function pipeHitsEcho(b, e, echo) {
  if (!echo.mem.ab || !echo.alive) return;
  b.dealDamage(e, echo, { type: 'arts', amount: e.s.atk, ignoreSelect: true, tags: ['enemyAbility'] });
}

function pipeShotLands(b, e, echo, { skill = null } = {}) {
  if (!e.alive || !echo.alive) return;
  // Game client (Projectile.DealProjectileReached → HitBehaviour.OnProjectileReached → DealHitTarget): on arrival the
  // shot's HitBehaviour (targetSide ENEMY — operators — `_ignoreCamouflage`, `_onlyCheckHitWhenReachTarget`) takes the
  // operators in its circle; DealHitTarget stops at `_maxHitNum` 1, so the first one found takes the hit; then
  // _DealHitTraceTarget forces the hit on the echo too. Each hit target gets the attack's ATK ×1 arts and, for 裂管之奏, the
  // ability's buff acduml_s_1 (`_onlyAddBuffsToTraceTarget` 0). [ASSUMED] "first found" = the nearest (Box2D overlap order).
  // 隐匿 operators stay out (TargetOptions ignoreTargetFree 0); 迷彩 does not protect (areaSelectable).
  const op = areaAllies(b, e, echo.x, echo.y, PIPE_SHOT_RADIUS)
    .sort((a, c) => hypot(a.x - echo.x, a.y - echo.y) - hypot(c.x - echo.x, c.y - echo.y))[0];
  if (op) {
    hurt(b, e, op, e.s.atk, 'arts', { isSkill: !!skill });
    if (skill && op.alive) pipeShotBuff(b, e, op, skill);
  }
  if (skill) pipeShotBuff(b, e, echo, skill);
  pipeHitsEcho(b, e, echo);
}

/** acduml_s_1 on a unit the 裂管之奏 shot hit: 凋亡损伤 (ep_damage_ratio × ATK) on it (BUFF_OWNER) and on every operator within
 *  `_rangeRadius` 1.8 of it (CreateBuffInCircleRange, targetSide ENEMY). */
function pipeShotBuff(b, e, at, skill) {
  const amt = e.s.atk * (skill.bb.ep_damage_ratio ?? 0);
  elem(b, e, at, 'apoptosis', amt);
  for (const u of areaAllies(b, e, at.x, at.y, PIPE_APOPTOSIS_RADIUS)) if (u !== at) elem(b, e, u, 'apoptosis', amt);
}

function pipeCore(ab, e, b, tpl, { form, prefix }) {
  const hi = T(ab, `1.${prefix}_t_1[high_hp].interval`) ?? 40, lo = T(ab, `1.${prefix}_t_1[low_hp].interval`) ?? hi, thr = T(ab, '1.hp_ratio') ?? 0;
  const key = ab.tS['1.enemy_key'] ?? ECHO_KEY;
  const P = { acc: 0, atk: Infinity, heldUntil: 0 };   // first strike as soon as an echo of its form exists (engine attack rule)
  const summon = (b2, e2) => {
    const got = branchSpawn(b2, tpl, 'summon_enemy', 0, { mods: summonMods(b2), at: { x: e2.x, y: e2.y }, fallback: () => [b2.spawnEnemy(key, { pos: [e2.y, e2.x], route: toGoal(b2, e2.x, e2.y), mods: summonMods(b2) })].filter(Boolean) });
    for (const u of got) if (u.defId === ECHO_KEY && u.mem.ab?.form !== form) setEchoForm(b2, u, form);   // 管: dark, 弦: gold
    b2.fx('summon', { x: e2.x, y: e2.y, id: e2.id, key, n: got.length });
  };
  return {
    spawn(b2, e2) { e2.profile.noAttack = true; aspdFloor(b2, e2); },
    tick(b2, e2, a, dt) {
      P.acc += dt;
      if (P.acc >= (e2.hpRatio < thr ? lo : hi)) { P.acc = 0; summon(b2, e2); }
      if (!canCast(e2, false, b2)) return;
      P.atk += dt;
      if (P.atk < e2.s.interval || b2.time < P.heldUntil) return;
      const t = b2.rng.pick(echoesOf(b2, form));                 // 优先攻击…形态余音
      // [CUSTOM] (owner's report 2026-11-04: Hidden Core not lethal) with no echo of its form, the prefab's second attack
      // ability (no enemy filter) shoots an operator: ATK × 1.0 arts — it did nothing at all before
      const op = t ? null : byPriority(e2, allTargets(b2, e2))[0];
      if (!t && !op) return;
      P.atk = 0;
      const cast = t ? attackTurnSkill(b2, e2) : null;            // 裂管之奏 / 断弦之奏 take this attack's turn (DESIGN §35.29)
      if (cast) {
        // [ASSUMED] a longer clip holds this custom attack loop too (管: 4.167 s clip, 3 s interval; DESIGN §35.54).
        P.heldUntil = b2.time + (cast.clip || 0);
        return;
      }
      e2.lastAttackAt = b2.time;
      e2.stats.attacks++;
      const to = t || op;
      // [CUSTOM] (owner's report 2026-11-04: its attack never animated) the attack event the client plays its Attack clip on
      // (a forced attack: no wind-up event before it)
      b2._ev(['atk', e2.id, to.id, 'none', 1, 0, 1]);
      // ([CUSTOM 2026-12-18] (owner: "do them all") 管's attack on an echo is its AbilityName ability: its cast
      // enemy_acduml_skill_start and the lock enemy_acduml_lockon on the echo — at an operator its AttackEnemy, the attack's own)
      if (t && prefix === 'acduml') { ofxOn(b2, e2, 'enemy_acduml_skill_start'); ofxOn(b2, e2, 'enemy_acduml_lockon', { on: t, dur: PIPE_VOLLEY * PIPE_VOLLEY_GAP + 0.3 }); }
      // [CUSTOM] 管 fires 3 projectiles 0.25 s apart (prefab `_additionalTimes` 2, `_triggerDelta` 0.25); 弦 one
      const shots = prefix === 'acduml' ? PIPE_VOLLEY : 1;
      for (let k = 0; k < shots; k++) {
        const hit = () => {
          if (!e2.alive || !to.alive) return;
          b2.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: to.id, kind: `${prefix}Strike` });
          if (t) pipeShotLands(b2, e2, t); else hurt(b2, e2, to, e2.s.atk, 'arts', { isSkill: false });
        };
        if (k === 0) hit(); else b2.after(k * PIPE_VOLLEY_GAP, hit, { owner: e2 });
      }
    },
  };
}

function kitPipe(ab, e, b, tpl) {
  const s = ab.sk['1'];
  const thr = T(ab, '1.hp_ratio') ?? 0, prob = T(ab, '1.prob') ?? 0;
  return [
    pipeCore(ab, e, b, tpl, { form: 'dark', prefix: 'acduml' }),
    // [CUSTOM] (owner's report 2026-11-04) below `1.hp_ratio` it dodges `1.prob` of physical and arts damage (acduml_t_1
    // event 10 → Evade): the talent value was never read
    prob > 0 && {
      iv: 0.25,
      tick(b2, e2) { if (e2.hpRatio < thr && !e2.findBuff?.('boss:pipeEvade')) b2.addBuff(e2, { key: 'boss:pipeEvade', persist: true, visible: true, mods: { dodgePhys: prob, dodgeArts: prob } }); },
    },
    {
      death(c, b2) { for (const o of b2.aliveEnemies()) if (o.defId === 'enemy_9022_acdumm') b2.kill(o, null); }, // 弦 leaves with 管
    },
    s && {
      cd: s.cd, icd: s.icd, sk: s, ...atkSkill(e, '1'), cond: (b2) => echoesOf(b2, 'dark').length > 0,
      fire(b2, e2) { // 【裂管之奏】 3 shots (MultiRangedAttack `_additionalTimes` 2) at every dark echo (selector: no target limit)
        for (const echo of echoesOf(b2, 'dark')) for (let k = 0; k < PIPE_VOLLEY; k++) b2.after(k * PIPE_VOLLEY_GAP, () => {
          if (!e2.alive || !echo.alive) return;
          b2.fx('explode', { x: echo.x, y: echo.y, r: PIPE_APOPTOSIS_RADIUS, kind: 'pipeStrike' });
          pipeShotLands(b2, e2, echo, { skill: s });
        }, { owner: e2 });
      },
    },
  ];
}

function kitString(ab, e, b, tpl) {
  const s = ab.sk['1'];
  return [
    pipeCore(ab, e, b, tpl, { form: 'gold', prefix: 'acdumm' }),
    { spawn(b2, e2) { b2.addBuff(e2, { key: 'boss:eternal', persist: true, flags: { invulnerable: true, untargetable: true } }); } }, // 永久无敌
    s && {
      cd: s.cd, icd: s.icd, sk: s, ...atkSkill(e, '1'), cond: (b2) => echoesOf(b2, 'gold').length > 0,
      fire(b2, e2) { // 【断弦之奏】 AoE on every gold echo, which then turns dark
        const r = s.bb.range_radius ?? 0, ep = s.bb.ep_damage_ratio ?? 0;
        for (const echo of echoesOf(b2, 'gold')) {
          b2.fx('explode', { x: echo.x, y: echo.y, r, kind: 'stringStrike' });
          for (const u of areaAllies(b2, e2, echo.x, echo.y, r)) { hurt(b2, e2, u, e2.s.atk, 'arts'); elem(b2, e2, u, 'apoptosis', e2.s.atk * ep); }
          setEchoForm(b2, echo, 'dark');
        }
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// 盐风主教昆图斯 (boss_4)

function kitQuintus(ab, e, b, tpl) {
  const P = { stage: 0, t0: null, stageAt: null, tent: 0 };
  const stageSkills = [['Tidewater', 'Rockfall', 'SummonTentac'], ['TidewaterG1', 'RockfallG1', 'SummonTentacG1'], ['TidewaterG2', 'RockfallG2', 'SummonTentacG2', 'Doom']];
  const skills = [];
  const atkRatio = T(ab, 'epdamage.attack@ep_damage_ratio') ?? 0;
  // 【大潮】 / 【崩坍】 are attack-class (prefab ability MeleeAttack like the Attack; PRTS 「触发索敌和普通攻击相同」): they take the
  // attack's turn (enemies.js attackSlotSkill; PRTS 「大多数技能自动触发会占用攻击间隔」), equal priorities at random. Every
  // skill's cooldown counts from the end of its clip (QUINTUS_CLIP; PRTS 「同一技能的冷却时间于该技能结束时开始计时」): the
  // third-form tide (3.5 + 1.667 s) alternates with the attack instead of coming on top of it every 3.5 s (DESIGN §35.19).
  // 断裂生殖 / 物种爆发 (AnimatedActionToOwnerAbility) take the attack's turn too — PRTS's default (most skills; no
  // exception noted for them) and arknights.wiki.gg's one action ("attacking once or using another ability") between two
  // tides —, with a trigger of their own (`own`: the abilities' `_allowNoTarget` 1), so they also come with the attack
  // ready and nothing in range (enemies.js onTick; DESIGN §35.55; until then on their own timers). 断裂生殖 「仅仍有未执行的小队动作指令时
  // 可触发」: its level branch (blackboard branch_id; prefab MoveNextLevelBranch, not looping) is shared by the three forms
  // and used up after its last phase (7 in act1autochess_h07_04 / _s); a template without the branch keeps the
  // random-target fallback with no limit.
  const tentLeft = (s) => {
    const br = tpl && tpl.branches && tpl.branches[s.bs.branch_id ?? 'dslily_dstnta'];
    return Array.isArray(br) && br.length ? br.length : Infinity;
  };
  const mk = (name, stage) => {
    const s = ab.sk[name];
    if (!s) return null;
    const kind = name.replace(/G\d$/, '');
    const phases = kind === 'SummonTentac' ? tentLeft(s) : Infinity;
    const a = {
      cd: s.cd, icd: s.icd, sk: s, stage, atk: true, own: !QUINTUS_ATTACK_SKILLS.has(kind), clip: QUINTUS_CLIP[kind] ?? 0,
      cond: () => P.stage === stage && P.tent < phases, fire: (b2, e2) => QUINTUS[kind](b2, e2, s, P, tpl),
    };
    skills.push(a);
    return a;
  };
  const list = [{
    spawn(b2, e2) { P.t0 = b2.time; P.stageAt = b2.time; e2.profile.maxTargets = 2; },
    before(c, b2, e2) { // 同时攻击防御最高的两个单位
      const l = targetsNear(b2, e2, e2.base.rangeRadius || 99).sort((p, q) => q.s.def - p.s.def || aggroCmp(p, q));
      if (l.length) c.targets = l.slice(0, 2);
    },
    dealt(c, b2, e2) { elem(b2, e2, c.target, 'neural', e2.s.atk * atkRatio); },
    iv: 0.25,
    tick(b2, e2) {
      const lost = 1 - e2.hpRatio;
      if (P.stage === 0 && (lost >= (T(ab, 'growup1.hp_ratio') ?? 1) || b2.time - P.t0 >= (T(ab, 'growup1.interval') ?? Infinity))) grow(b2, e2, 1);
      else if (P.stage === 1 && (lost >= 2 * (T(ab, 'growup2.hp_ratio') ?? 1) || b2.time - P.stageAt >= (T(ab, 'growup2.interval') ?? Infinity))) grow(b2, e2, 2);
    },
  }];
  const grow = (b2, e2, n) => {
    P.stage = n; P.stageAt = b2.time;
    // one form's bonus at a time (the key is shared): the official AtkUp1 / AtkUp2 are mode-scoped talents (G1 / G2),
    // so the third form is +70 %, not 40 + 70 (arknights.wiki.gg's +110 %, unsourced) [ASSUMED: inferred from where the
    // talents sit; footage of the third-form panel ATK at base × 2.1 would make it one key per form; DESIGN §35.19]
    b2.addBuff(e2, { key: 'boss:grow', persist: true, visible: true, mods: { atkPct: T(ab, `atkup${n}.atk`) ?? 0 } });
    for (const a of skills) if (a.stage === n) a.left = a.icd;   // the new form's skills start from their initial cooldown
    b2.fx('grow', { x: e2.x, y: e2.y, id: e2.id, stage: n });
  };
  stageSkills.forEach((names, i) => names.forEach((n) => list.push(mk(n, i))));
  return list;
}

/** 昆图斯's skills whose trigger is the attack's (「触发索敌和普通攻击相同」: MeleeAttack); 断裂生殖 / 物种爆发 trigger on their own. */
const QUINTUS_ATTACK_SKILLS = new Set(['Tidewater', 'Rockfall']);
/**
 * The clip of each 昆图斯 skill, in s: its official ability's animKey (prefab battle/enm_pfb_18.ab — fx/index.json units.
 * enemy_1521_dslily.skills: tidewater* Skill_02, rockfall* Skill_01, summontentac* Skill_03, doom Skill_04; not
 * looping, `_maxAnimScale` 1.0: never faster) → that clip's length in the model (data/assets.json
 * enemies.enemy_1521_dslily.spine.animations). The skill's cooldown counts from the clip's end (enemies.js castNow).
 * [ASSUMED] the length holds under an attack-speed cut too, as the engine's normal attack clip does (ai.js clipSpeed);
 * the skills' abilities share the timing fields of 昆图斯's own Attack (`_timeMode` 0, `_maxAnimScale` 1.0), but their
 * `_affectedBySlowDown` 1 allows a slower clip. So the third-form tide is ready 3.5 + 1.667 = 5.167 s after its cast
 * whatever the slow: an attack interval past that (寒冷's −30 gives 5.0 s; 寒冷 plus any further cut crosses it) makes
 * every turn a tide, with no normal attack (DESIGN §35.19, CHANGELOG 0.3.2).
 */
export const QUINTUS_CLIP = Object.freeze({ Tidewater: 1.667, Rockfall: 3, SummonTentac: 2, Doom: 4.467 });

const QUINTUS = {
  // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") drawn by its own effects (battle/enm_pfb_18.ab): each
  // skill's casts (render enemyCast — Tidewater's enemy_dslily_skill_02_start_l / _r / _range, its hit _02_hit on every unit
  // struck; Rockfall's _01_start / _02 / _02_1 / _range; SummonTentac's _03_start_l / _r; Doom's _04_start_l / _r / _02), no
  // generic tide / rockfall marks
  Tidewater(b, e, s) { // 【大潮】 "对场上所有我方单位…": every operator it can select (fieldAllies): arts + neural
    for (const u of fieldAllies(b, e)) { hurt(b, e, u, e.s.atk * (s.bb.atk_scale ?? 0), 'arts'); elem(b, e, u, 'neural', e.s.atk * (s.bb.ep_damage_ratio ?? 0)); }
  },
  Rockfall(b, e, s, P) { // 【崩坍】 delayed strikes on the N highest-DEF units
    const n = ROCKFALL_TARGETS[Math.min(P.stage, ROCKFALL_TARGETS.length - 1)];
    const ts = allTargets(b, e).sort((p, q) => q.s.def - p.s.def || aggroCmp(p, q)).slice(0, n);
    for (const t of ts) {
      // (dslily_rockfall[damage] on each: its AdvancedApplyDamage a second on, the ability's hit enemy_dslily_skill_01_hit)
      b.after(ROCKFALL_DELAY, () => { if (e.alive && t.alive) { hurt(b, e, t, e.s.atk * (s.bb.atk_scale ?? 0), 'phys'); ofxOn(b, e, 'enemy_dslily_skill_01_hit', { on: t }); } }, { owner: e });
    }
  },
  SummonTentac(b, e, s, P, tpl) { // 【断裂生殖】 tentacles at the template devices (phase i on the i-th cast)
    const br = tpl && tpl.branches && tpl.branches[s.bs.branch_id ?? 'dslily_dstnta'];
    let spots = [];
    if (Array.isArray(br) && br.length) {
      const phase = br[Math.min(P.tent, br.length - 1)] || [];
      const devs = (tpl.devices || []);
      for (const a of phase) { const d = devs.find((x) => x.alias === a.key); if (d && d.pos) spots.push(d.pos); }
    }
    if (!spots.length) { const t = b.rng.pick(allTargets(b, e)); if (t) spots = [[t.tileR, t.tileC]]; }
    P.tent++;
    // [CUSTOM] (owner's request 2026-11-05) a 子代 at each spot once it has grown (see OFFSPRING_DEF; until 0.3.3 a 5 s stun
    // in radius 1 at the cast, which reached nobody)
    for (const [r, c] of spots) {
      b.after(OFFSPRING_GROW, () => {
        if (!e.alive) return;
        b.spawnEnemy(OFFSPRING_KEY, { def: OFFSPRING_DEF, pos: [r, c], route: stayRouteAt([r, c]), tag: 'part', countInTotal: false, mods: summonMods(b), ownerPlayerId: e.ownerId });
      }, { owner: e });
    }
  },
  Doom(b, e, s) { // 【物种爆发】
    b.fx('telegraph', { x: e.x, y: e.y, r: 99, dur: DOOM_DELAY, kind: 'speciesBurst', id: e.id });
    // (its dslily_doom[effect]: CreateEffect enemy_dslily_skill_04_range three times a second apart — triggerCnt 3,
    // triggerInterval 1 —, [ASSUMED] on 昆图斯 itself: the skill selects no target)
    for (let i = 0; i < 3; i++) b.after(i, () => { if (e.alive) ofxOn(b, e, 'enemy_dslily_skill_04_range'); }, { owner: e });
    b.after(DOOM_DELAY, () => { if (e.alive) lpLoss(b, Math.abs(s.bb.value ?? 0), 'speciesBurst', e); }, { owner: e });
  },
};

// ---------------------------------------------------------------------------------------------------------------
// 卢西恩，“猩红血钻” (boss_5) + 不祥幻影

function lucienCore(ab, e) {
  const pen = T(ab, 'penetrate.def_penetrate') ?? 0, prob = T(ab, 'evade.prob') ?? 0, epr = T(ab, 'combat.attack@ep_damage_ratio') ?? 0;
  const s = ab.sk.aoe;
  return [
    {
      spawn(b, e2) { if (pen > 0) b.addBuff(e2, { key: 'boss:pierce', persist: true, mods: { defIgnorePct: pen } }); },
      tick(b, e2, a) { // 未被阻挡时有几率闪避物理与法术攻击
        const on = !e2.blockedBy && prob > 0;
        if (on === a.on) return;
        a.on = on;
        // ([CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") its talent buff csphtm_evade / csphts_evade wears
        // enemy_csphtm_buff_01_start while it holds)
        if (on) b.addBuff(e2, { key: 'boss:evade', persist: true, official: /2017_csphts/.test(e2.defId) ? 'csphts_evade' : 'csphtm_evade', mods: { dodgePhys: prob, dodgeArts: prob } });
        else b.removeBuff(e2, 'boss:evade');
      },
      dealt(c, b, e2) { elem(b, e2, c.target, 'neural', e2.s.atk * epr); },
    },
    s && {
      // cast with a target in the radius (PRTS 技能 "需要目标"; 不祥幻影 "仅在半径2范围内存在我方单位时触发"): the trigger
      // selection (targetsNear — PRTS 选择器 "所有触发选择器通常不无视迷彩"): an airborne (起飞) operator evades a ground
      // leader (对地规避 — counting her spent the skill on nobody, §21.22), nor does an unblocking 隐匿 or 迷彩 one count.
      // In the attack's turn: a swing's (blocked) or, with that selector of its own (`own`), the ready attack of an
      // unblocked one (enemies.js onTick; DESIGN §35.29)
      cd: s.cd, icd: s.icd, sk: s, ...atkSkill(e, 'aoe'), own: true, cond: (b) => targetsNear(b, e, LUCIEN_AOE_RADIUS).length > 0,
      // [CUSTOM 2026-11-25] its clip's strike (enemies.js castNow: in its own turn he stands for the clip, the blast lands then)
      hitAt: LUCIEN_AOE_HIT[e.defId] ?? 0,
      fire(b, e2) {
        // "该技能伤害无视迷彩": an area selection (areaAllies) — a 迷彩 operator is hit, an unblocking 隐匿 one not
        // ([CUSTOM 2026-11-25] `nofx`: the client draws the game's own wave, enemy_csphtm / _csphts_skill_02_range — ofx
        // enemyCast — not a generic blast)
        b.fx('explode', { x: e2.x, y: e2.y, r: LUCIEN_AOE_RADIUS, kind: 'crimsonAoe', nofx: true });
        for (const u of areaAllies(b, e2, e2.x, e2.y, LUCIEN_AOE_RADIUS)) { hurt(b, e2, u, e2.s.atk * (s.bb.atk_scale ?? 0), 'phys'); elem(b, e2, u, 'neural', e2.s.atk * (s.bb.ep_damage_ratio ?? 0)); }
      },
    },
  ];
}

function kitLucien(ab, e) {
  const s = ab.sk.blink;
  return [...lucienCore(ab, e), s && {
    cd: s.cd, icd: s.icd, sk: s, cond: () => !!e.blockedBy,
    fire(b, e2) { // blink past the blocker, leaving a 不祥幻影 on its path
      const route = remainingRoute(e2);
      // prefab (enm_pfb_19): the blink ability's buff is BLOCK_FREE only (1 s) — no invulnerability
      // ([CUSTOM 2026-11-25] `nofx`: the client plays its Blink ability's enemy_csphtm_skill_01_start — ofx enemyCast)
      const from = blinkForward(b, e2, s.bb.dist ?? 1.5, { invulnerable: false, nofx: true });
      if (!from) return;
      const ph = b.spawnEnemy(PHANTOM_KEY, { pos: [from.y, from.x], route, ownerPlayerId: e2.ownerId, sourcePlayerId: e2.sourcePlayerId, mods: summonMods(b) });
      if (ph) b.fx('summon', { x: from.x, y: from.y, id: e2.id, key: PHANTOM_KEY, n: 1 });
    },
  }];
}

// ---------------------------------------------------------------------------------------------------------------
// 阿利斯泰尔，帝国余晖 (boss_6)

function kitLion(ab, e, b) {
  const eq = ab.sk.equip, eqA = ab.sk.equipA, st = ab.sk.store, stA = ab.sk.storeA, su = ab.sk.Suicide;
  const P = { sp: 0, adv: false, nextAnim: null };
  const range = () => e.base.rangeRadius || 3.4;
  const cost = eq ? (eq.sp > 0 ? eq.sp : 25) : Infinity;
  /** Equipment lying on this field, oldest first. */
  const equipment = (b2) => b2.enemies.filter((q) => q.alive && EQUIP_KEYS.includes(q.defId)).sort((p, q) => p.spawnSeq - q.spawnSeq);
  const decree = (b2, e2) => { // 【王权号令】 plus-shaped strike + random equipment
    const sk = P.adv && eqA ? eqA : eq;
    // [CUSTOM] aimed at the most recently deployed operator in range (was: a random target); summons only when no
    // operator is in range
    const near = targetsNear(b2, e2, range());
    const pool = opsOnly(near).length ? opsOnly(near) : near;
    let t = null;
    for (const u of pool) if (!t || u.deploySeq > t.deploySeq) t = u;
    if (!t) return false;
    castSlot(b2, e2, sk, ATTACK_SKILL_CLIP[e2.defId]?.equip ?? 0);   // 【王权号令】: equip / equipA, an attack-turn clip (§35.57)
    const r0 = t.tileR, c0 = t.tileC;
    const tiles = [[r0, c0], [r0 + 1, c0], [r0 - 1, c0], [r0, c0 + 1], [r0, c0 - 1]];
    b2.fx('telegraph', { x: c0, y: r0, r: 1, kind: 'royalDecree', tiles: 'plus', id: e2.id });
    for (const u of areaAlliesInTiles(b2, e2, r0, c0, 'plus', 1)) hurt(b2, e2, u, e2.s.atk * ((sk && sk.bb.atk_scale) || 0), 'phys');
    const taken = equipment(b2);
    // projectile_enemy_vtlionk_s1 → SummonRandomEnemyWithRuntimeRoute on a tile its TileSelector (filter ACT37SIDE_EQUIP,
    // range x-5, one at random) keeps — game client TileSelector._DoFilter drops a lowland tile that is impassable, a highland
    // tile that is not deployable, a tile already holding a piece (tile blackboard act37side_equip > 0), a tile whose unit
    // is a summon (professionMask 639 fails) or an operator already holding a piece (enemy_vtmstr_equip_char[mark]). So a
    // piece CAN land on an operator holding none — who then picks it up (kitEquip). Until r273 only empty walkable lowland.
    const free = tiles.filter(([r, c]) => {
      if (!b2.grid.inRect(r, c)) return false;
      const t = b2.grid.tile(r, c);
      if (t.height === 'LOW' ? !b2.grid.groundPassable(r, c) : t.build === 'NONE') return false;
      if (taken.some((q) => Math.round(q.y) === r && Math.round(q.x) === c)) return false;
      const u = b2.unitAt(r, c);
      return !u || (u.kind === 'op' && !u.findBuff?.(EQUIP_PICKED));
    });
    const spot = b2.rng.pick(free);
    if (spot) {
      const key = b2.rng.pick(EQUIP_KEYS);
      const q = b2.spawnEnemy(key, { pos: spot, route: { motion: 'FLY', start: spot, end: spot, steps: [{ t: 'wait', s: 99999 }] }, tag: 'part', countInTotal: false, ownerPlayerId: e2.ownerId });
      // ([CUSTOM 2026-12-18] its equip skill's lock on the tile the piece is thrown at: enemy_vtlionk_skill_01_lock_01)
      if (q) { ofxAt(b2, e2, 'enemy_vtlionk_skill_01_lock_01', spot[1], spot[0]); b2.fx('equip', { x: spot[1], y: spot[0], id: q.id, key }); }
    }
    return true;
  };
  const animate = (b2, e2) => { // 【莫非王土】 the latest equipment (2 at ≤50 %)
    const n = P.adv && stA ? stA.bb.max_target ?? 2 : 1;
    const sk = P.adv && stA ? stA : st;
    castSlot(b2, e2, sk);   // store / storeA (display only)
    for (const q of equipment(b2).slice(-n)) {
      if (q.defId === 'enemy_10028_vtswd') {
        const t = b2.rng.pick(targetsNear(b2, e2, range()));
        if (t) { b2.fx('sword', { x: q.x, y: q.y, from: q.id, to: t.id }); hurt(b2, e2, t, e2.s.atk * ((sk && sk.bb.atk_scale) || 0), 'phys'); }
      } else if (q.defId === 'enemy_10029_vtshld') {
        const side = Math.sign(q.x - e2.x) || -1;
        const vest = { key: 'boss:vest', shield: (sk && sk.bb.dynamic) || 0, persist: true, visible: true, data: { side, cut: (sk && sk.bb.damage_resistance) || 0 } };
        // [CUSTOM 2026-12-18] (owner: "do them all") the vest's own effect on 亚历斯泰尔 while it holds: its
        // enemy_vtmstr_equip_damage_res puts enemy_vtmstr_shld[fx][front] (enemy_vtshld_shield_01) when the vest's side is the
        // one it faces, else [back] (enemy_vtshld_shield_02) — the effect of the piece's own document
        const front = side === e2.facing;
        addFxBuff(b2, q, vest, front ? 'enemy_vtshld_shield_01' : 'enemy_vtshld_shield_02', { on: e2 });
        b2.fx('vest', { x: e2.x, y: e2.y, id: e2.id, side });
      } else if (q.defId === 'enemy_10030_vtwand') {
        // [CUSTOM] (owner's request 2026-11-05) 黄金回响 (the golden lion) on its tile (GOLDEN_ECHO_DEF)
        const at = [Math.round(q.y), Math.round(q.x)];
        b2.fx('equip', { x: q.x, y: q.y, id: q.id, key: q.defId, kind: 'wand' });
        b2.spawnEnemy(GOLDEN_ECHO_KEY, { def: GOLDEN_ECHO_DEF, pos: at, route: stayRouteAt(at), tag: 'part', countInTotal: false, mods: summonMods(b2), ownerPlayerId: e2.ownerId });
      }
      b2.kill(q, null);
    }
  };
  return [
    {
      tick(b2, e2, a, dt) {
        if (!P.adv && e2.hpRatio <= (T(ab, 'advance.hp_ratio') ?? 0)) { // ≤50 %: DEF +100 %, RES +45, animate two
          P.adv = true;
          b2.addBuff(e2, { key: 'boss:advance', persist: true, visible: true, mods: { defPct: T(ab, 'advance.def') ?? 0, resFlat: T(ab, 'advance.magic_resistance') ?? 0 } });
          b2.fx('phase', { x: e2.x, y: e2.y, id: e2.id, kind: 'lionAdvance' });
        }
        if (!canCast(e2, false, b2)) return;
        P.sp += dt * ENEMY_SP_PER_SEC;
        // 【莫非王土】: ANIMATE_DELAY s after equipment first lies on the field, then once per 王权号令 cycle
        const has = equipment(b2).length > 0;
        if (!has) { P.nextAnim = null; return; }
        if (P.nextAnim == null) P.nextAnim = b2.time + ANIMATE_DELAY;
        if (b2.time >= P.nextAnim) { animate(b2, e2); P.nextAnim = b2.time + (Number.isFinite(cost) ? cost : ANIMATE_DELAY); }
      },
      hitIn(c, b2, e2) { // vest: damage from its side ×(1 − damage_resistance) while the barrier holds
        const v = e2.findBuff('boss:vest');
        if (v && v.shield > 0 && c.source && Math.sign(c.source.x - e2.x) === v.data.side) c.dmg.mul *= 1 - v.data.cut;
      },
    },
    // 【王权号令】 (equip / equipA, RangedAttack, priority 1): with its SP full, cast in the attack's turn (DESIGN §35.29;
    // until 0.3.2 at once, on top of the attacks); the SP restarts at the cast
    eq && {
      cd: 0, icd: 0, pr: eq.pr ?? 0, atk: true, clip: ATTACK_SKILL_CLIP[e.defId]?.equip ?? 0,
      cond: (b2, e2) => P.sp >= cost && targetsNear(b2, e2, range()).length > 0,
      fire(b2, e2) { if (decree(b2, e2)) P.sp = 0; },
    },
    su && {
      cd: su.cd, icd: su.icd, sk: su, ...atkSkill(e, 'Suicide'),
      fire(b2, e2) { // 【斥退】 "对场上所有我方单位…": every operator it can select (fieldAllies)
        b2.fx('telegraph', { x: e2.x, y: e2.y, r: 99, kind: 'repel', id: e2.id });
        for (const u of fieldAllies(b2, e2)) hurt(b2, e2, u, e2.s.atk * (su.bb.atk_scale ?? 0), 'arts');
        lpLoss(b2, Math.abs(su.bb.value ?? 0), 'repel', e2);
      },
    },
  ];
}

/** [CUSTOM] 子代 (OFFSPRING_DEF): seize an operator around it and devour it each second; gone after its life. */
function kitOffspring(ab, e) {
  const ratio = ab.sk.devour?.bb?.ep_damage_ratio ?? 1;
  const P = { target: null, acc: 0 };
  return [{
    spawn(b, e2) {
      e2.profile.noAttack = true;
      b.addBuff(e2, { key: 'boss:rooted', persist: true, flags: { noMove: true, unblockable: true } });
      b.after(OFFSPRING_LIFE - OFFSPRING_GROW, () => { if (e2.alive) b.kill(e2, null); }, { owner: e2 });
    },
    tick(b, e2, a, dt) {
      if (!e2.alive || !canCast(e2, false, b)) return;
      let t = P.target;
      if (!t || !t.alive) {
        const near = areaAlliesInTiles(b, e2, Math.round(e2.y), Math.round(e2.x), 'box', OFFSPRING_REACH)
          .sort((p, q) => hypot(p.x - e2.x, p.y - e2.y) - hypot(q.x - e2.x, q.y - e2.y) || aggroCmp(p, q));
        t = P.target = near[0] || null;
        if (!t) return;
        P.acc = OFFSPRING_TICK;                                   // the first bite at once
      }
      P.acc += dt;
      if (P.acc < OFFSPRING_TICK) return;
      P.acc -= OFFSPRING_TICK;
      // 【摄食】 a 1 s stun, refreshed every tick, + ATK phys + ATK × ep_damage_ratio neural (a direct pick: ignoreSelect)
      b._ev(['atk', e2.id, t.id, 'none', 1, 0, 1]);
      b.applyStatus(t, 'stun', { duration: OFFSPRING_TICK + 0.05, source: e2, ignoreSelect: true });
      b.dealDamage(e2, t, { amount: e2.s.atk, type: 'phys', canDodge: false, ignoreSelect: true, tags: ['enemyAbility', 'devour'] });
      if (t.alive) elem(b, e2, t, 'neural', e2.s.atk * ratio, { ignoreSelect: true, tags: ['devour'] });
    },
  }];
}

/** [CUSTOM] 黄金回响 (GOLDEN_ECHO_DEF): stands on the equipment's tile and attacks with the engine's normal attack. */
function kitGoldenEcho() {
  return [{ spawn(b, e) { b.addBuff(e, { key: 'boss:rooted', persist: true, flags: { noMove: true, unblockable: true } }); } }];
}

/**
 * Alistair's dropped equipment (enm_pfb_0: enemy_10028_vtswd / 10029_vtshld / 10030_vtwand). Besides waiting for 莫非王土,
 * each piece is a pickup on its own tile (range 0-1): its `[char]` ability's validator takes an operator (targetSide ENEMY,
 * ground, professionMask 639 — no summon) standing there that holds no piece yet (enemy_vtmstr_equip_char[A|B|C]); the
 * operator keeps the piece's effect for the rest of the battle and the piece is removed (InstantKill, noReason):
 *   sword (equip_A[char]): ATK ×(1 + `2.atk`) · vest (equip_C[char]): DEF ×(1 + `2.def`) ·
 *   wand (equip_B_disarm[char]): after `2.not_combat` s out of combat its next damage adds `2.value` 无来源 arts to the
 *   target and, on an enemy, disarmed_combat (InterruptEnemyCombat) — then it re-arms the same way.
 * The `[enemy]` pickup is for enemies carrying enemy_vtmstr_equip_avaliable (the 维多利亚 equipment users), none of which
 * this fight spawns.
 */
const EQUIP_PICKED = 'boss:equipHeld';
const EQUIP_CHAR_FX = Object.freeze({ enemy_10028_vtswd: 'enemy_vtswd_buff_01', enemy_10029_vtshld: 'enemy_vtshld_buff_01', enemy_10030_vtwand: 'enemy_vtwand_buff_01' });
const WAND_DISARM = 3; // [ASSUMED] disarmed_combat's duration for the operator's wand: the enemy-side talent's `1.disarmed_duration`
function kitEquip(ab, e) {
  const kind = e.defId === 'enemy_10028_vtswd' ? 'sword' : e.defId === 'enemy_10029_vtshld' ? 'vest' : 'wand';
  return [{
    spawn(b, e2) { b.addBuff(e2, { key: 'boss:equip', persist: true, flags: { invulnerable: true, untargetable: true, noMove: true } }); },
    iv: 0.1,
    tick(b, e2) {
      const r = Math.round(e2.y), c = Math.round(e2.x);
      const op = b.allies().find((u) => u.alive && u.deployed && !u.hidden && u.kind === 'op' && u.tileR === r && u.tileC === c && !u.findBuff?.(EQUIP_PICKED));
      if (!op) return;
      equipOperator(b, op, kind, ab);
      // [CUSTOM 2026-12-18] (owner: "do them all") the piece's enemy_vtmstr_equip_char[A|B|C] on the operator who holds it:
      // its own effect (enemy_vtswd_buff_01 / enemy_vtshld_buff_01 / enemy_vtwand_buff_01) for the rest of the battle
      ofxOn(b, e2, EQUIP_CHAR_FX[e2.defId], { on: op, key: `equip:${op.id}` });
      b.fx('equipPick', { x: c, y: r, id: op.id, key: e2.defId });
      b.kill(e2, null);
    },
  }];
}

function equipOperator(b, op, kind, ab) {
  if (kind === 'sword') { b.addBuff(op, { key: EQUIP_PICKED, persist: true, visible: true, mods: { atkPct: T(ab, '2.atk') ?? 0 } }); return; }
  if (kind === 'vest') { b.addBuff(op, { key: EQUIP_PICKED, persist: true, visible: true, mods: { defPct: T(ab, '2.def') ?? 0 } }); return; }
  const quiet = T(ab, '2.not_combat') ?? 10, value = T(ab, '2.value') ?? 0;
  const W = { since: b.time };
  b.addBuff(op, { key: EQUIP_PICKED, persist: true, visible: true });
  b.on('damaged', (c) => {
    if (c.source !== op || !op.alive || c.dmg?.tags?.includes('equipWand')) return;
    const armed = b.time - W.since >= quiet;
    W.since = b.time;
    if (!armed || !c.target.alive) return;
    b.dealDamage(null, c.target, { amount: value, type: 'arts', credit: op, sourceless: true, tags: ['equipWand'] });
    if (c.target.alive && c.target.side === 'enemy') b.addBuff(c.target, { key: 'boss:wandDisarm', duration: WAND_DISARM, visible: true, flags: { disarm: true } });
  }, { owner: op });
}

// ---------------------------------------------------------------------------------------------------------------
// “萨米的意志” (boss_7)

function kitDeer(ab, e) {
  const dr = T(ab, 'Madness.damage_resistance') ?? 0;
  const atkN = T(ab, 'Madness.enemy_smdeer_mad[attack].max_cnt') ?? 1, skN = T(ab, 'Madness.enemy_smdeer_mad[skill].max_target') ?? 1;
  const lasso = ab.sk.Lasso, doom = ab.sk.Doom;
  const P = { low: false, acc: Infinity, heldUntil: 0 };   // like engine attacks, the first 冰凌 comes as soon as it has a target
  return [
    {
      spawn(b, e2) { e2.profile.noAttack = true; },
      tick(b, e2, a, dt) {
        if (!P.low && e2.hpRatio < 0.5) { // <50 %: damage taken reduced, extra targets
          P.low = true;
          // ([CUSTOM 2026-12-18] its Madness buff enemy_smdeer_mad[attack] by key: enemy_smdeer_buff_02, its own glow, in
          // place of the generic phase effect)
          b.addBuff(e2, { key: 'boss:madness', persist: true, visible: true, official: 'enemy_smdeer_mad[attack]', mods: { physTakenMul: 1 - dr, artsTakenMul: 1 - dr } }); // 物理和法术伤害降低
        }
        if (!canCast(e2, false, b)) return;
        P.acc += dt;
        if (P.acc < e2.s.interval || b.time < P.heldUntil) return;
        const cands = fairOrder(b, e2, allTargets(b, e2), P);
        if (!cands.length) return;
        P.acc = 0;
        const cast = attackTurnSkill(b, e2);                        // 自然涌动 / Doom take this attack's turn (DESIGN §35.29)
        if (cast) {
          // [ASSUMED] no 冰凌 inside its skill clip even with a shortened interval (DESIGN §35.54).
          P.heldUntil = b.time + (cast.clip || 0);
          return;
        }
        // [CUSTOM] (owner's report 2026-11-07: "both sides of the board have their own icicle fall … below half hp two icicle
        // falls on each side") every player's side of the boss field takes its own 冰凌 — one column, max_cnt under 50 % —
        // picked from that player's units in the engine order (blocker → taunt → latest deployed: the deploy scan makes
        // that the rightmost column's lowest unit, then the next column to its left; the right side mirrored), no longer
        // one column for the whole field alternating between the players
        const cols = [];
        const per = P.low ? atkN : 1;
        const sides = b.players.length > 1 ? b.players.map((p) => p.playerId) : [null];
        for (const pid of sides) {
          const own = [];
          for (const t of byPriority(e2, cands.filter((u) => pid == null || u.ownerId === pid))) {
            if (!own.includes(t.tileC) && !cols.includes(t.tileC)) own.push(t.tileC);
            if (own.length >= per) break;
          }
          cols.push(...own);
        }
        for (const c of cols) { // 【冰凌】 its normal attack: the whole column (an area selection: no unblocking 隐匿 operator)
          b.fx('column', { x: c, y: e2.y, c, id: e2.id });
          // [CUSTOM] (owner's request 2026-11-14: "when the icicle falls onto the operator is when the damage is applied") each
          // tile's icicle lands as the client draws it (render/ofx battle.js columnStrike): its strike spawns as the run
          // reaches the tile (projectile_enemy_smdeer, DOWN from the field's first row at ICICLE_RUN tiles/s) and falls for
          // ICICLE_FALL s (enemy_smdeer_attack_01_hit: its impact parts start at 1.0 s) — the units on that tile then
          for (let r = b.rect.r0; r <= b.rect.r1; r++) {
            b.after((r - b.rect.r0) / ICICLE_RUN + ICICLE_FALL, () => {
              if (!e2.alive) return;   // [ASSUMED] the icicles still falling go with it (as its 碎石's ROCKFALL_DELAY)
              for (const u of b.allies()) {
                if (u.alive && u.tileC === c && u.tileR === r && areaSelectable(e2, u)) b.dealDamage(e2, u, { amount: e2.s.atk, type: 'phys', isAttack: true });
              }
            }, { owner: e2 });
          }
        }
        e2.lastAttackAt = b.time;
        e2.stats.attacks++;
        // [CUSTOM] (owner's report 2026-11-04: its attack never animated) the attack event the client plays Attack on
        if (cands[0]) b._ev(['atk', e2.id, cands[0].id, 'none', 1, 0, 1]);
      },
    },
    lasso && {
      cd: lasso.cd, icd: lasso.icd, sk: lasso, ...atkSkill(e, 'Lasso'), cond: (b) => allTargets(b, e).length > 0,
      fire(b, e2) { // 【自然涌动】 stun + arts per second
        const n = P.low ? skN : (lasso.bb.max_target ?? 1);
        const dur = lasso.bb.projectile_life_time ?? 0;
        for (const t of fairOrder(b, e2, allTargets(b, e2), P).slice(0, n)) {
          b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'naturalSurge', dur });
          b.applyStatus(t, 'stun', { duration: dur, source: e2 });
          b.addBuff(t, { key: 'boss:surge', duration: dur, interval: 1, visible: true,
            onTick: ({ battle, unit }) => battle.dealDamage(e2, unit, { amount: e2.s.atk * (lasso.bb.atk_scale ?? 0), type: 'arts', canDodge: false, ignoreSelect: true, tags: ['enemyAbility'] }) });
        }
      },
    },
    doom && {
      cd: doom.cd, icd: doom.icd, sk: doom, ...atkSkill(e, 'Doom'),
      fire(b, e2) {
        b.fx('telegraph', { x: e2.x, y: e2.y, r: 99, kind: 'samiDoom', id: e2.id });
        for (const u of fieldAllies(b, e2)) hurt(b, e2, u, e2.s.atk * (doom.bb.atk_scale ?? 0), 'arts');
        lpLoss(b, Math.abs(doom.bb.value ?? 0), 'samiDoom', e2);
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------

export const BOSS_KITS = Object.freeze({
  enemy_9013_acstmk: kitHelm,          // boss_1 假想敌：胄
  enemy_9013_acstmk_2: kitHelm,        // boss_8 假想敌：胄 (隐秘核心)
  enemy_9014_acstma: kitBlade,         // “斩胄之剑”
  enemy_9015_acstmb: kitBlade,         // “破胄之锤”
  enemy_9016_acstmr: kitShell,         // 刺胄之弹
  enemy_9017_achunt: kitGun,           // boss_2 假想敌：铳
  enemy_9017_achunt_2: kitGun,         // boss_9 假想敌：铳 (隐秘核心)
  enemy_9018_actrpa: kitSpring,        // “碎铳之簧” 法术护盾
  enemy_9019_actrpb: kitSpring,        // “碎铳之簧” 元素护盾
  enemy_9020_actrpc: kitSpring,        // “碎铳之簧” 频次护盾
  enemy_9021_acduml: kitPipe,          // boss_3 假想敌：管
  enemy_9021_acduml_2: kitPipe,        // boss_10 假想敌：管 (隐秘核心)
  enemy_9022_acdumm: kitString,        // 假想敌：弦
  enemy_9023_acdums: kitEcho,          // “余音”
  enemy_1521_dslily: kitQuintus,       // boss_4 盐风主教昆图斯
  enemy_2016_csphtm: kitLucien,        // boss_5 卢西恩，“猩红血钻”
  enemy_2017_csphts: lucienCore,       // 不祥幻影
  enemy_9032_aclionk: kitLion,         // boss_6 阿利斯泰尔，帝国余晖
  enemy_10028_vtswd: kitEquip,         // 未装配刀片 (inert until animated)
  enemy_10029_vtshld: kitEquip,        // 防护背心
  enemy_10030_vtwand: kitEquip,        // 冲击式施术单元
  [OFFSPRING_KEY]: kitOffspring,       // 子代 (断裂生殖)
  [GOLDEN_ECHO_KEY]: kitGoldenEcho,    // 黄金回响 (莫非王土 on the 冲击式施术单元)
  enemy_9033_acdeer: kitDeer,          // boss_7 “萨米的意志”
});
export const BOSS_KEYS = Object.freeze(Object.keys(BOSS_KITS));
