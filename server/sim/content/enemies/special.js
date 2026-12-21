// server/sim/content/enemies/special.js — SPECIAL 特异 kits (prisoners, 穿刺手, 暴虐兵长, 镜卫, chimeras, 圣杯, the act-2 specials
// …) and their part of KITS (split from content/enemies.js).

import { ALLY_COLLIDER_RADIUS } from '../../constants.js';
import { canTargetAlly, areaSelectable } from '../../targeting.js';
import { periodicDamage } from '../../attack.js';
import {
  nthOf, stOf, T, elem, hurt, targetsNear, allTargets, areaAllies, areaAlliesInTiles, byPriority,
  stayRoute, spawnChildren, expose, auraBuff, watchDeaths, onTerrain, castSlot, standForClip, grantHitShield, attackSkillOf, setForm,
  ofxOn, ofxOff, ofxAt, addFxBuff, passiveFx,
} from './helpers.js';
import {
  unblockable, runWhenHit, blockWeight, taunt, maxTargets, ep, nthAttackPower, lowHpBuff, deathBoom, setFloat, float,
  reborn, frontGuard, unbalanced, skill, kitEp, kitPrisoner, kitStun3,
} from './archetypes.js';
import { hypot } from '../../detmath.js';
import { attackStand } from '../../ai.js';
import { passengerBus } from './passengers.js';
import { boundedCount, PLUGIN_TIMES_MAX } from '../../../../shared/plugins/limits.js';
import { bbCap } from '../../../../shared/plugins/officialBounds.js';
import { stepOf, STEP_PER_TICK } from '../../../../shared/plugins/steps.js';

/** projectile_enemy_mncrer_heal _lifeTime (battle/prefabs/[uc]projectiles.ab): 新手祭司学徒's death heal lands this long after. */
const MNCRER_HEAL_DELAY = 0.7;

/** projectile_snslime's CircleCollider2D radius ([uc]projectiles.ab): 冰爆源石虫's death blast (until r278 its undefined
 *  enemy rangeRadius 1.75). 高能源石虫's projectile_bslime is 1.25 = BOOM_RADIUS. */
const SNSLIME_BOOM_RADIUS = 1.65;

/** [CUSTOM 2026-12-18] s: its entrance lock mark (Appear/effect enemy_vtsk_skillRange lifeTime, battle/enm_pfb). */
const VTSK_MARK_LIFE = 5.8;
/** “帝国的甲胄” entrance barrage timing (projectile_enemy_vtsk_s `_delayToStart`, `_interval`). */
const VTSK_BARRAGE_DELAY = 0.8, VTSK_BARRAGE_GAP = 0.5333;
/** [CUSTOM 2026-12-20] (owner: "armor of the empire is sliding while doing someithing … same with enemy boss \"opfor gun\", hes calling his carts in sliding")
 *  “帝国的甲胄”'s skill clips, s (data/assets.json enemy_10027_vtsk: Appear/attack `_animKey` Skill_1, MultiCombat
 *  Skill_2): it stands through each (helpers.js standForClip). */
const VTSK_SKILL_1_CLIP = 6.033, VTSK_SKILL_2_CLIP = 4.967;

// ---------------------------------------------------------------------------------------------------------------
// constants (numbers that exist nowhere in the data)

/** 孽罪奇美拉 污染模式 aura (PRTS 天赋 "自身半径1.2范围内的所有单位…每0.5秒受到50真实持续伤害（同类效果取最高）"): radius,
 *  damage period (s). */
const CHIMERA_AURA_RADIUS = 1.2, CHIMERA_AURA_EVERY = 0.5;

/** 自行炮 Cannon (PRTS 高准度伦蒂尼姆城防自行炮 技能 "以攻击范围内生命上限最高的我方单位为中心，生成9格的炮击区域，6s内每0.5s对炮击
 *  区域中生命比例最高的我方单位进行攻击…(最多进行10次攻击)"): shot interval (s), shot cap; 3 shots 1 s apart [ASSUMED] until
 *  0.1.1. 备注: during the skill animation 失衡免疫 + 晕眩 / 冻结 / 浮空 / 沉睡免疫 — held over the bombardment [ASSUMED length]. */
const CANNON_EVERY = 0.5, CANNON_SHOTS = 10;

const CANNON_IMMUNE = Object.freeze(['stun', 'freeze', 'cold', 'levitate', 'sleep']);

/** Radius of 骸骨拷打者's "周围" death sensing when its talent has no Attack.range_radius [ASSUMED]. */
const TORTURER_RADIUS = 1;

/** Barrel zone radius of 咸鳞汁推荐者 [ASSUMED]. */
const BARREL_RADIUS = 1.5;

// ---------------------------------------------------------------------------------------------------------------
// kits

/** 源石污染区 (act1 m04 infection tiles). */
/**
 * 源石感染 state of a unit for the 枯朽 family's mode switch (enemy_lrsldr / lrnazg / lrcmra [switchMode][toOrig]: any of
 * buff_originum[tile] — standing on 源石污染区 —, enemy_lrcmra[originum][mark] — inside an active 奇美拉's aura, either side
 * (its validator targetSide 3, ground) — or enemy_bigstorm[mark], a map storm this mode has none of).
 */
const inOriginium = (b, u) => onTerrain(b, u, 'infection') || (u.mem.originMarkUntil ?? -Infinity) > b.time;

function infectionArts() {
  return { hitOut(c, b, e) { if (c.dmg.isAttack && inOriginium(b, e)) c.dmg.type = 'arts'; } };
}

/**
 * [CUSTOM 2026-12-18] (owner: "do them all") The 枯朽 enemies' two modes (battle prefab): their *[switchMode][toOrig]
 * switches them to Originium on a 源石污染区 tile and [toDefault] back off it — the model's mode for the client (render
 * enemyForm) — and 萨卡兹枯朽前锋's toOrig puts enemy_lrsldr[mode_fx] (enemy_lrsldr_buff_01) on it while it is there.
 */
function originiumMode(fx = null) {
  const key = (e) => `orig:${e.id}`;
  return {
    iv: 0.25,
    tick(b, e, a) {
      const on = inOriginium(b, e);
      if (on === !!a.orig) return;
      a.orig = on;
      setForm(b, e, on ? 'Originium' : null);
      if (fx) { if (on) ofxOn(b, e, fx, { key: key(e) }); else ofxOff(b, e, key(e)); }
    },
    death(c, b, e) { if (fx) ofxOff(b, e, key(e)); },
  };
}

function kitChimera(ab) {
  const dmg = T(ab, 'OrigAura.damage') ?? 0, spr = T(ab, 'OrigAura.sp_recover_ratio') ?? 0;
  const activate = (b, e, a) => {
    if (a.on || !inOriginium(b, e)) return;
    a.on = true;
    e.mem.ab.atkType = 'arts';
    castSlot(b, e, ab.sk.triggerAnim);   // its activation (triggerAnim): the skill slot for the client, display only
    b.fx('telegraph', { x: e.x, y: e.y, r: CHIMERA_AURA_RADIUS, kind: 'chimera', id: e.id });
  };
  return [{
    hitOut(c, b, e, a) { if (c.dmg.isAttack && !a.on) { activate(b, e, a); if (a.on) c.dmg.type = 'arts'; } },
    iv: 0.25,
    tick(b, e, a) {
      activate(b, e, a);
      if (!a.on) return;
      a.acc = (a.acc ?? 0) + 0.25;
      const pulse = a.acc >= CHIMERA_AURA_EVERY - 1e-9;
      if (pulse) a.acc -= CHIMERA_AURA_EVERY;
      for (const u of b.alliesInRadius(e.x, e.y, CHIMERA_AURA_RADIUS)) {
        auraBuff(b, u, 'ab:originium', 0.25, { spRecoveryMul: Math.max(0, 1 + spr) }, null, true);
        // PRTS "持续视为受到源石污染区影响…每0.5秒受到50真实持续伤害": a damage instance (受击回复, the 重装 trigger), not a
        // 流失 — 无来源 like the 源石污染区 terrain it stands for [ASSUMED], the chimera keeps the credit; "同类效果取最高": one
        // tick per unit per period however many chimeras reach it (`mem.chimeraAt`; every chimera's is 50). A terrain
        // effect, not an area selection: 隐匿 allies inside are reached too ("所有单位" [ASSUMED], DESIGN §22.12)
        if (!pulse || !(dmg > 0) || b.time - (u.mem.chimeraAt ?? -Infinity) < CHIMERA_AURA_EVERY - 1e-6) continue;
        u.mem.chimeraAt = b.time;
        b.dealDamage(e, u, { ...periodicDamage(dmg), tags: ['dot', 'pollution'] });
      }
      for (const u of b.alliesInRadius(e.x, e.y, CHIMERA_AURA_RADIUS)) u.mem.originMarkUntil = b.time + 0.3;
      // the aura's validator is targetSide 3 (both sides, ground, professionMask 767): the ground enemies inside carry
      // enemy_lrcmra[originum][mark] too — 枯朽前锋 attack with arts, 灵幛 widens, another 奇美拉 wakes — and take the same
      // enemy_lrcmra[originum][dmg] (FixedValueDamage PURE, 无来源) [the aura's own unit: `_selfOption` 2, left out]
      for (const o of b.enemiesInRadius(e.x, e.y, CHIMERA_AURA_RADIUS)) {
        if (o === e || o.isFlying || !o.alive) continue;
        o.mem.originMarkUntil = b.time + 0.3;
        if (!pulse || !(dmg > 0) || b.time - (o.mem.chimeraAt ?? -Infinity) < CHIMERA_AURA_EVERY - 1e-6) continue;
        o.mem.chimeraAt = b.time;
        b.dealDamage(null, o, { ...periodicDamage(dmg), tags: ['dot', 'pollution'] });
      }
    },
  }];
}

function kitNazg(ab, e) {
  const r = (e.def.raw && e.def.raw.stats && e.def.raw.stats.rawRangeRadius) || e.base.rangeRadius || 1.3;
  return [originiumMode(), {
    // ([CUSTOM 2026-12-18] its attack's enemy_lrnazg[AOE] — the hit enemy_lrnazg_attack_hit_01 on each unit it strikes)
    dealt(c, b, e2) { if (c.dmg.isAttack && c.target) ofxOn(b, e2, 'enemy_lrnazg_attack_hit_01', { on: c.target }); },
    before(c, b, e2) {
      const l = targetsNear(b, e2, r);
      if (inOriginium(b, e2)) for (const u of b.allies()) if (!l.includes(u) && inOriginium(b, u) && canTargetAlly(e2, u, true)) l.push(u);
      if (l.length) c.targets = byPriority(e2, l);
    },
  }];
}

/** 吉兆飞鳞 【失温坠落】: the stun when a freeze ends (PRTS "冻结结束时，获得0.05秒晕眩"). */
const PARROT_CHILL_STUN = 0.05;

/**
 * 吉兆飞鳞 (PRTS): 近地悬浮 (失衡免疫), no normal attack; 受晕眩/无法行动/沉睡/缚地影响后进入晕眩模式 — the float is off, it
 * cannot be blocked and is stunned `Stun.duration` (8) s — and floats again once none of those effects holds it
 * (初始模式); 冻结 grounds it only when the freeze ends (【失温坠落】: 0.05 s stun). 首次受到伤害后 its speed is ×
 * `M0SpeedUp.move_speed` for `M0SpeedUp.duration` s ("最终提升至300%"; never in 晕眩模式, dropped when its mode
 * changes). 搬运模式 (carrying a 寻险水手) needs a level checkpoint (`ThrowEnemy.checkpoint` 0 = never) — not in this mode.
 */
function kitParrot(ab) {
  const down = T(ab, 'Stun.duration') ?? 0;
  return [float(), {
    taken(c, b, e, a) {
      if (a.ran || a.down) return;
      a.ran = true;
      // ([CUSTOM 2026-12-18] its parrot_m0_t[speed_up_core] wears enemy_parrot_move_1 while it lasts)
      addFxBuff(b, e, { key: 'ab:parrotRun', duration: T(ab, 'M0SpeedUp.duration') ?? 0, mods: { moveMul: T(ab, 'M0SpeedUp.move_speed') ?? 1 } }, 'enemy_parrot_move_1');
    },
    status(c, b, e, a) {
      if (c.status === 'freeze') { a.chill = true; return; }
      if (a.down || !(c.status === 'stun' || c.status === 'sleep' || c.status === 'groundbind')) return;
      a.down = true;
      setFloat(b, e, false);
      b.removeBuff(e, 'ab:parrotRun');
      b.addBuff(e, { key: 'ab:parrotDown', flags: { unblockable: true }, persist: true });
      if (down > 0) b.applyStatus(e, 'stun', { duration: down, source: null });
      // [CUSTOM 2026-12-18] (owner: "do them all") its parrot_a[fly] landing: its Stun mode and enemy_parrot_land; floating
      // again its takeoff (enemy_parrot_takeoff) back in its Fly mode — no generic phase effect
      ofxOn(b, e, 'enemy_parrot_land');
      setForm(b, e, 'Stun');
    },
    tick(b, e, a) {
      if (a.chill && !e.s.flags.freeze) { a.chill = false; b.applyStatus(e, 'stun', { duration: PARROT_CHILL_STUN, source: null }); }
      // "离开上述异常效果影响后进入初始模式": s.flags.stun also holds while asleep / frozen (units.js), so a sleep that
      // outlasts the mode stun keeps it down; so does a 缚地 (flag `groundbind`)
      if (a.down && !e.s.flags.stun && !e.s.flags.groundbind) {
        a.down = false;
        b.removeBuff(e, 'ab:parrotDown');
        b.removeBuff(e, 'ab:parrotRun');
        setFloat(b, e, true);
        ofxOn(b, e, 'enemy_parrot_takeoff', { sfx: 'battle.ON_CUSTOM_TRIGGER.parrot_fly' });
        setForm(b, e, 'Fly');
      }
    },
  }];
}

/**
 * 萨卡兹穿刺手 (PRTS 天赋; the battle prefab's Rush / FirstAttack abilities — templates dlancer_t_listener[a] / [b] / [c],
 * dlancer_t[trigger], dlancer_t_atk): every RUSH_LISTEN (0.1) s — 晕眩 (STUNNED) or 束缚 (UNMOVABLE) ends the acceleration
 * and its speed layers with it; not blocked and not accelerating starts it. While it accelerates, every
 * `rush.dlancer_t[trigger].interval` (0.5) s — the first one 0.5 s after the start — one more layer of move speed
 * +`move_speed` (50 %, MULTIPLIER, the layers add up), at most `trig_cnt` (25) tries — blocked or not, frozen, asleep or
 * slowed or not (only the two flags stop it). Every normal attack carries dlancer_t_atk: while it accelerates, the hit
 * adds 当前移动速度 × `firstattack.atk_scale` (600) physical damage — a second instance, melee, no 受击回复 (ignoreForSp) —
 * and ends the acceleration, so once blocked only its first hit has it. Until 0.2.0 it kept accelerating through a stun
 * and kept the speed after it, and the first hit after a block multiplied the attack instead (×(1 + 6 × layers / 25)),
 * a stun in between included (community report of 2026-10-06, item 36).
 */
const RUSH_LISTEN = 0.1;

function kitRush(ab) {
  const ms = T(ab, 'rush.dlancer_t[trigger].move_speed') ?? 0;
  const iv = stepOf('rush.dlancer_t[trigger].interval', T(ab, 'rush.dlancer_t[trigger].interval') ?? 0.5, 0.5);
  const max = boundedCount(T(ab, 'rush.dlancer_t[trigger].trig_cnt') ?? 0, bbCap('rush.dlancer_t[trigger].trig_cnt'), 0);
  const scale = T(ab, 'firstattack.atk_scale') ?? 0;
  // 晕眩 / 束缚 only (the client's STUNNED / UNMOVABLE flags: not 冻结, 沉睡 or 浮空, which hold flags.stun here too)
  const held = (e) => e.buffs.some((x) => x.status === 'stun' || x.status === 'bind');
  const stop = (b, e, a) => { a.on = false; a.n = 0; b.removeBuff(e, 'ab:rush'); };
  return [{
    iv: RUSH_LISTEN,
    // the listeners first look at once (waitFirstTriggerInterval 0): a walker spawned unblocked starts at t = 0
    spawn(b, e, a) { a.on = !e.blockedBy && !held(e); a.n = 0; a.tries = 0; a.acc = 0; },
    tick(b, e, a, dt) {
      if (held(e)) { if (a.on) stop(b, e, a); return; }
      if (!a.on) {
        if (!e.blockedBy) { a.on = true; a.tries = 0; a.acc = 0; }
        return;
      }
      if (a.tries >= max || !(iv > 0)) return;
      a.acc += dt;
      let grew = false;
      let guard = 0;
      while (a.acc >= iv - 1e-9 && a.tries < max && guard++ < STEP_PER_TICK) { a.acc -= iv; a.tries++; a.n++; grew = true; } // loop-cap: stepOf interval
      // ([CUSTOM 2026-12-18] each layer is its dlancer_t[core], wearing dlancer_buff_01_start while it accelerates)
      if (grew) b.addBuff(e, { key: 'ab:rush', mods: { moveMul: 1 + ms * a.n }, persist: true, official: 'dlancer_t[core]' });
    },
    dealt(c, b, e, a) {
      if (!a.on) return;
      const t = c.target;
      const amount = e.s.moveSpeed * scale;
      stop(b, e, a);
      if (t && t.alive && amount > 0) b.dealDamage(e, t, { amount, type: 'phys', canDodge: false, isSkill: true, noSp: true, tags: ['enemyAbility', 'rush'] });
    },
  }];
}

/**
 * 萨卡兹悖谬暴虐兵长: blocked only by a blocker with ≥ 3 free block; its first hit also strikes the units around its target
 * (PRTS 技能0 暴击 "对目标和周围4格的我方单位造成攻击力150%的物理普通伤害（无视无法选择，无视迷彩）※此技能仅能触发一次"):
 * the splash ignores 无法选择, so it reaches an airborne 起飞 ally too (`ignoreSelect`).
 */
function kitFirstAoe(ab) {
  const scale = T(ab, 'AOEAttack.atk_scale') ?? 0;
  return [blockWeight(3), {
    // the splashing first attack is its AOEAttack: the skill slot for the client (castSlot, display only)
    before(c, b, e, a) { if (!a.done && !a.cast) { a.cast = true; castSlot(b, e, ab.sk.AOEAttack); } },
    // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") Talents/AOEAttack: enemy_wdrrl[first_attack_flag] (its
    // weapon's enemy_wdrrl_skill_start_weapon_01, until that first attack) and enemy_wdrrl[fx] (enemy_wdrrl_buff_01, for good)
    spawn(b, e) {
      b.addBuff(e, { key: 'ab:wdrrlFirst', persist: true, official: 'enemy_wdrrl[first_attack_flag]' });
      b.addBuff(e, { key: 'ab:wdrrlFx', persist: true, official: 'enemy_wdrrl[fx]' });
    },
    // enemy_wdrrl[AOE_attack] (ON_BEFORE_DEAL_DAMAGE, while enemy_wdrrl[first_attack_flag]): the first attack's own damage is
    // cancelled (CancelModifier) and an AOEDamage of ATK × atk_scale, physical, range x-5 (its target's tile and the 4
    // beside it), ground units, hits instead — the target too (until r278: the target took a plain hit and the others
    // within 1.0 the ×1.5)
    hitOut(c, b, e, a) {
      if (a.done || !c.dmg.isAttack) return;
      a.done = true;
      c.dmg.cancel = true;
      const t = c.target;
      b.removeBuff(e, 'ab:wdrrlFirst');
      // (its AOEDamage's _hitEffectKey enemy_wdrrl_skill_hit_01 on each unit hit, and the CreateEffect
      // enemy_wdrrl_skill_hit_rangre_01 on the target — no generic blast)
      ofxOn(b, e, 'enemy_wdrrl_skill_hit_rangre_01', { on: t });
      // PRTS 暴击 "对目标和周围4格…（无视无法选择，无视迷彩）": no selection rules (an airborne 起飞 or 隐匿 unit is hit); the
      // AOEDamage's WALK_ONLY leaves out flying units (the 炎佑 dragon)
      const inCross = (u) => Math.abs(u.tileR - t.tileR) + Math.abs(u.tileC - t.tileC) <= 1;
      const hit = [t, ...b.allies().filter((u) => u !== t && u.deployed && !u.hidden && u.kind !== 'device' && inCross(u))];
      for (const u of hit) if (!u.isFlying && u.alive) { hurt(b, e, u, e.s.atk * scale, 'phys', { ignoreSelect: true, tags: ['aoeAttack'] }); ofxOn(b, e, 'enemy_wdrrl_skill_hit_01', { on: u }); }
    },
  }];
}

// [CUSTOM 2026-12-18] (owner: "do them all") its enemy_cbshld_t shows how worn its shield is: enemy_cbshld_t[effect_1]
// (enemy_cbshld_shield_01) from the start, [effect_2] (_02) from `change1_stack_cnt` hits, [effect_3] (_03) from
// `change2_stack_cnt` — one at a time (FinishDerivedBuffById)
const CBSHLD_FX = Object.freeze(['enemy_cbshld_shield_01', 'enemy_cbshld_shield_02', 'enemy_cbshld_shield_03']);
function kitDefDecay(ab) {
  const max = T(ab, 'def_reduce.max_stack_cnt') ?? 0, def = T(ab, 'def_reduce.def') ?? 0, res = T(ab, 'def_reduce.magic_resistance') ?? 0;
  const c1 = T(ab, 'def_reduce.change1_stack_cnt') ?? Infinity, c2 = T(ab, 'def_reduce.change2_stack_cnt') ?? Infinity;
  const stage = (n) => (n < c1 ? 0 : n < c2 ? 1 : 2);
  const show = (b, e, a, i) => {
    if (a.fx === i) return;
    if (a.fx != null) ofxOff(b, e, `cbshld:${e.id}`);
    a.fx = i;
    ofxOn(b, e, CBSHLD_FX[i], { key: `cbshld:${e.id}` });
  };
  return [{
    spawn(b, e, a) { show(b, e, a, 0); },
    taken(c, b, e, a) {
      if (!(max > 0)) return;
      const buff = b.addBuff(e, { key: 'ab:defDecay', refresh: 'stack', stacks: 1, maxStacks: max, persist: true, mods: { defFlat: def / max, resFlat: res / max } });
      a.n = Math.min(max, (a.n || 0) + 1);
      show(b, e, a, stage(buff?.stacks ?? a.n));
    },
    death(c, b, e) { ofxOff(b, e, `cbshld:${e.id}`); },
  }];
}

function kitExposeOnHit(ab) {
  const dur = T(ab, 'Expose.weak[limit]') ?? 0, scale = T(ab, 'Expose.damage_scale') ?? 1;
  return [{ sil: true, taken(c, b) { const s = c.source; if (s && s.side === 'ally' && s.alive && s.kind !== 'device') expose(b, s, dur, scale); } }];
}

/**
 * 自制投石机 (PRTS 天赋). A normal stone is a physical attack that splashes every ally within 1.5 of the impact
 * (the page's 半径1.5; the blackboard `projectile_range` 0.5 is the 入戏 stone, not this volley). `times` stones
 * land `hit_interval` (0.3 s) apart, each its own damage instance — DEF, shields and 「每次受到攻击」 effects
 * (坚守 thorns, cd 0.2 s) see them separately. The attack does not end when the target is lost: a later stone
 * still splashes at the last aim, and a stone already scheduled still lands if the catapult dies (no `owner`
 * on the timer, so offOwner does not cancel it). 入戏(敌方) — a buff key or flag `inPlay`, which this mode's
 * tables never grant — aims each stone at a random point of the side-`offset_bound`*2 square (默认 ±3, side 6)
 * and splashes `projectile_range` (0.5) there, without forcing a hit on the main target. The roll is `battle.rng`.
 */
const CATAPULT_SPLASH = 1.5;
const CATAPULT_STONE = 'catapult:stone';

function catapultInPlay(e) {
  if (e?.s?.flags?.inPlay) return true;
  for (const bf of e?.buffs ?? []) if (bf && (bf.key === 'inPlay' || bf.flags?.inPlay)) return true;
  return false;
}

function catapultSplash(b, e, x, y, r, skip) {
  if (!(r > 0)) return;
  for (const u of areaAllies(b, e, x, y, r)) {
    if (u === skip) continue;
    b.dealDamage(e, u, { amount: e.s.atk, type: 'phys', isAttack: true, isSplash: true, tags: [CATAPULT_STONE] });
  }
}

/** One stone. `forcePrimary` hits the locked ally when they are still selectable, then splashes around the impact. */
function catapultStone(b, e, aim, radius, forcePrimary, inPlay, bound) {
  let x = aim.x, y = aim.y;
  const t = aim.target;
  if (inPlay) {
    if (t && t.alive) { x = t.x; y = t.y; aim.x = x; aim.y = y; }
    const span = bound > 0 ? bound : 0;
    x += (b.rng() * 2 - 1) * span;
    y += (b.rng() * 2 - 1) * span;
    catapultThrow(b, e, x, y, CATAPULT_PROJ_OFFSET, () => catapultSplash(b, e, x, y, radius, null));
    return;
  }
  if (t && t.alive) { x = t.x; y = t.y; aim.x = x; aim.y = y; }
  catapultThrow(b, e, x, y, CATAPULT_PROJ, () => {
    let skip = null;
    if (forcePrimary && t && t.alive && canTargetAlly(e, t, true)) {
      b.dealDamage(e, t, { amount: e.s.atk, type: 'phys', isAttack: true, tags: [CATAPULT_STONE] });
      skip = t;
    }
    catapultSplash(b, e, x, y, radius, skip);
  });
}

/**
 * [CUSTOM] (owner's report 2026-11-03: its three stones and their splashes were not drawn) a stone is the official
 * projectile of its ability (bindings: Normal → projectile_enemy_mnctpt, 入戏's Special → projectile_enemy_mnctpt_offset;
 * _proj.json mv speed 8, an arc) flying from the catapult to the spot: the sim names it (fx 'lob' `land`: the client draws
 * its flight and its arrival effect enemy_mnctpt_attack_hit as it lands) and the stone's damage lands with it, as a
 * projectile's does on reaching (until 2026-11-03 each stone struck at its throw).
 */
const CATAPULT_PROJ = 'projectile_enemy_mnctpt';
const CATAPULT_PROJ_OFFSET = 'projectile_enemy_mnctpt_offset';
export const CATAPULT_STONE_SPEED = 8;

function catapultThrow(b, e, x, y, proj, land) {
  const t = hypot(x - e.x, y - e.y) / CATAPULT_STONE_SPEED;
  b.fx('lob', { x, y, id: e.id, proj, t, land: 1 });
  if (t > 0) b.after(t, land); else land();
}

function catapultVolley(ab, b, e, aim) {
  const n = Math.max(1, Math.floor(boundedCount(T(ab, 'Attack.attack@times') ?? 1, PLUGIN_TIMES_MAX, 1)));
  const interval = T(ab, 'Attack.attack@hit_interval') ?? 0.3;
  const inPlay = catapultInPlay(e);
  const radius = inPlay ? (T(ab, 'Attack.attack@projectile_range') ?? 0.5) : CATAPULT_SPLASH;
  const bound = T(ab, 'Attack.attack@offset_bound') ?? 3;
  for (let i = 0; i < n; i++) {
    const fire = () => catapultStone(b, e, aim, radius, true, inPlay, bound);
    if (i === 0 || !(interval > 0)) fire();
    else b.after(interval * i, fire);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// this family's part of KITS (content/enemies.js spreads the parts in this order)

/**
 * 心虚设计师: while a living blocker stands off the same column, the front is that side; otherwise the walk
 * (faceMove). The unit's `dir` and the display-only snapshot `face` use the same sign, so the model turns with the
 * cut. A blocker on the same column keeps the last sign [ASSUMED: PRTS names the front, not a same-column tie].
 */
function faceCrshd(b, e, a) {
  const blk = e.blockedBy;
  let sign = null;
  if (blk && blk.alive) {
    const dx = blk.x - e.x;
    if (Math.abs(dx) > 1e-6) sign = dx > 0 ? 1 : -1;
  } else {
    const dx = e.x - a.px;
    if (Math.abs(dx) > 1e-6) sign = dx > 0 ? 1 : -1;
  }
  if (sign != null) a.facing = sign;
  e.facing = a.facing;
  e.mem.publishFacing = true;
  a.px = e.x;
}

export const SPECIAL_KITS = Object.freeze({
  // --- SPECIAL 特异 / others
  enemy_1045_hammer: kitStun3,                                       // 粉碎攻坚手 · every 3rd attack stuns
  enemy_1045_hammer_2: kitStun3,                                     // 粉碎攻坚组长 · same
  enemy_1116_liprr: kitPrisoner(),                                   // 普通囚犯 · confined (ASPD −50) → freed after 4 attacks (ATK +50 %)
  enemy_1116_liprr_2: kitPrisoner(),                                 // 老练囚犯 · same
  enemy_1118_lidbox_2: kitPrisoner(),                                // 拳师囚犯 · + DEF penetration when freed
  enemy_1119_vofsd: kitPrisoner(),                                   // 强壮囚犯 · + RES and regen when freed
  enemy_1121_lifbos: kitPrisoner(true),                              // 重犯 · confined DEF up; first liberation frees every prisoner
  enemy_1121_lifbos_2: kitPrisoner(true),                            // 传奇重犯 · same
  enemy_1072_dlancer: kitRush,                                       // 萨卡兹穿刺手 · accelerates while walking; first hit after block ×speed
  enemy_1320_wdrrl_2: kitFirstAoe,                                   // 萨卡兹悖谬暴虐兵长 · block ≥3 only; first attack splashes
  enemy_1302_ymtro_2: (ab) => [blockWeight(4), passengerBus(ab, false, ['enemy_ymtro_buff_01', 'enemy_ymtro_buff_02', 'enemy_ymtro_buff_03', 'enemy_ymtro_buff_04'])],    // “越长尘” · block ≥4, carries up to Bus.max_cnt
  enemy_1329_cbshld: kitDefDecay,                                    // 弧光镜卫 · DEF/RES drop with every damage instance
  enemy_1329_cbshld_2: kitDefDecay,                                  // 弧光镜卫长 · same
  enemy_1249_lysdb_2: (ab) => [{ spawn(b, e) { grantHitShield(b, e, T(ab, 'Shield.max_block_damage_cnt') ?? 0, 'lysdb[damage_block_once]'); } }], // 莱茵生命防卫科高级成员 · blocks one phys/arts hit
  enemy_1402_tgshd_2: kitExposeOnHit,                                // 重装侦察兵 · exposes its attackers 5 s
  // 访问团持盾者 · mode Default's ColdShield (enemy_winshd_t[cold], every ColdShield.interval s): one more
  // enemy_winshd_t[stack_shield] layer, DEF ×(1 + ColdShield.def) (MULTIPLIER) and RES +ColdShield.magic_resistance, up to
  // ColdShield.max_stack_cnt. Its Burn mode (供暖器 range: MeltShield, a layer off every 3 s) needs a heater this game has
  // none of. (until r278: no layers at all)
  enemy_1387_winshd: (ab) => {
    const iv = T(ab, 'ColdShield.interval') ?? 3, max = T(ab, 'ColdShield.max_stack_cnt') ?? 0;
    const def = T(ab, 'ColdShield.def') ?? 0, res = T(ab, 'ColdShield.magic_resistance') ?? 0;
    return [{
      iv,
      tick(b, e, a) {
        if (!(max > 0) || (a.n ?? 0) >= max) return;
        a.n = (a.n ?? 0) + 1;
        b.addBuff(e, { key: 'ab:coldShield', persist: true, visible: true, refresh: 'replace', mods: { defPct: def * a.n, resFlat: res * a.n } });
        // ([CUSTOM 2026-12-18] (owner: "do them all") its enemy_winshd_shield_effect: [broken] (enemy_winshd_buff_01) while
        // the layers are short of the cap, [full] (enemy_winshd_buff_02) at it)
        const fx = a.n >= max ? 'enemy_winshd_buff_02' : 'enemy_winshd_buff_01';
        if (fx !== a.fx) { if (a.fx) ofxOff(b, e, `winshd:${e.id}`); a.fx = fx; ofxOn(b, e, fx, { key: `winshd:${e.id}` }); }
      },
      death(c, b, e) { ofxOff(b, e, `winshd:${e.id}`); },
    }];
  },
  enemy_1081_sotisd: (ab) => [taunt(T(ab, 'taunt.taunt_level') ?? 0)], // 游击队盾卫 · taunt +1
  enemy_1427_lrnazg: kitNazg,                                        // “灵幛” · attack hits everyone around it (+ on infection tiles)
  enemy_1422_lrsldr: () => [infectionArts(), originiumMode('enemy_lrsldr_buff_01')],                        // 萨卡兹枯朽前锋 · arts attacks on 源石污染区 (infection tiles)
  enemy_1422_lrsldr_2: () => [infectionArts(), originiumMode('enemy_lrsldr_buff_01')],                      // 萨卡兹枯朽辟路前锋 · same
  enemy_1425_lrcmra: kitChimera,                                     // 孽罪奇美拉 · activated on infection: arts attacks + pollution aura
  enemy_1425_lrcmra_2: kitChimera,                                   // 渎罪奇美拉 · same
  enemy_1430_lrrook: (ab) => [{                                      // 愧悔魂灵圣杯 · shares damage taken by nearby ground enemies
    spawn(b, e, a) { a.r = T(ab, 'takeDmg.range_radius') ?? 1.7; a.share = T(ab, 'takeDmg.damage_scale') ?? 0; stOf(b).chalices = (stOf(b).chalices ?? 0) + 1; },
    death(c, b) { stOf(b).chalices = Math.max(0, (stOf(b).chalices ?? 1) - 1); },
  }],
  enemy_1025_reveng: (ab) => [lowHpBuff(0.5, { atkPct: T(ab, 'atkup.atk') ?? 0 }, 'ab:lowhp', 'reveng_t_atkup')],   // ([CUSTOM 2026-12-18] its reveng_buff_01_self)     // 寻仇者 · ATK up below half HP
  enemy_1021_bslime: (ab) => [deathBoom({ scale: T(ab, 'boom.atk_scale') ?? 0 })],       // 高能源石虫 · death: phys blast
  enemy_1067_snslime: (ab) => [deathBoom({ scale: T(ab, 'boom.atk_scale') ?? 0, r: SNSLIME_BOOM_RADIUS, status: { key: 'cold', dur: T(ab, 'boom.freeze') ?? 0 } })], // 冰爆源石虫 · death: phys blast + cold
  enemy_1069_icebrk_2: (ab) => [{ hitOut(c, b, e) { if (c.dmg.isAttack && c.target.s.flags.freeze) c.dmg.amount *= T(ab, 'atkup.atk_scale') ?? 1; } }], // 雪怪小队破冰者 · ×3 vs frozen
  enemy_1026_aghost: () => [unblockable()],                          // 幽灵组长 · unblockable
  enemy_1062_rager_2: (ab) => [{ iv: 1, tick(b, e) { const v = T(ab, 'periodic_damage.damage') ?? 0; if (v > 0) b.dealDamage(null, e, periodicDamage(v)); } }], // 狂暴宿主组长 · "自身每秒受到500无来源真实伤害" (damage, not 流失)
  enemy_1183_mlasrt: (ab) => [ep('erosion', T(ab, 'EpDamage.attack@ep_damage_ratio') ?? 0), nthAttackPower(nthOf(ab.sk.PowerAttack), (ab.sk.PowerAttack && ab.sk.PowerAttack.bb.atk_scale) || 1, null, 0, ab.sk.PowerAttack)], // 无胄盟清扫小队 · erosion; every 4th attack ×1.5
  enemy_1273_stmgun_2: (ab, e0) => {                                   // 高准度伦蒂尼姆城防自行炮 · locks the highest max-HP unit in range, bombards the highest HP% on its 9 tiles
    // the allies in its range (the engine's ranged reach: radius + the ally collider)
    const inRange = (b, e) => allTargets(b, e).filter((a) => hypot(a.x - e.x, a.y - e.y) <= (e.base.rangeRadius || 0) + ALLY_COLLIDER_RADIUS + 1e-9);
    return [skill(ab.sk.Cannon, (b, e) => {
      const lock = inRange(b, e).sort((p, q) => q.s.maxHp - p.s.maxHp)[0];
      if (!lock) return;
      const r0 = Math.round(lock.y), c0 = Math.round(lock.x);
      const dur = CANNON_SHOTS * CANNON_EVERY;
      b.fx('telegraph', { x: c0, y: r0, r: 1.5, dur, kind: 'cannon' });
      b.addBuff(e, { key: 'ab:cannon', duration: dur, flags: { noDisplace: true } });
      const ab2 = e.mem.ab;
      const had = new Set(ab2.immune || []);
      ab2.immune = new Set([...had, ...CANNON_IMMUNE]);
      for (let i = 1; i <= CANNON_SHOTS; i++) b.after(i * CANNON_EVERY, () => {
        if (!e.alive) return;
        if (i === CANNON_SHOTS) ab2.immune = had;
        // each shot picks inside the 9-tile zone (格子判定): an area selection — a 迷彩 ally may be shot, an unblocking 隐匿
        // one not (areaSelectable; it used to skip 迷彩 like a normal attack)
        const t = b.allies().filter((a) => areaSelectable(e, a) && Math.abs(Math.round(a.y) - r0) <= 1 && Math.abs(Math.round(a.x) - c0) <= 1)
          .sort((p, q) => q.hpRatio - p.hpRatio)[0];
        if (t) { b.fx('explode', { x: t.x, y: t.y, r: 0.5, kind: 'cannon' }); hurt(b, e, t, e.s.atk * (ab.sk.Cannon.bb.atk_scale ?? 0), 'arts'); }
      }, { owner: e });
    }, { cond: (b, e) => inRange(b, e).length > 0, turn: attackSkillOf('enemy_1273_stmgun_2', 'Cannon') })];   // the attack's turn (DESIGN §35.52)
  },
  // 萨卡兹骸骨拷打者 · heals + ATK stack when a unit within Attack.range_radius is knocked out; leaves 2 血珀 on death — they
  // stay where it fell, uncounted, and bleed out (enemy_1367_dseed). This mode has no 唤血祭坛 to pulse them.
  enemy_1364_spnaxe_2: (ab) => [{
    death(c, b, e) {
      const key = ab.tS['Summon.enemy_key'], n = T(ab, 'Summon.cnt') ?? 0;
      if (c.reason !== 'killed' || !key || !(n > 0)) return;
      spawnChildren(b, e, key, n, { route: stayRoute(e), countInTotal: false, mods: null });
    },
  }, {
    // [CUSTOM] (owner's report 2026-11-15) its ranged Attack ability fires no projectile (battle prefab: Attack_2 with a hit
    // effect on the target — enemy_spnaxe_attack_1_hit): a ranged hit that lands at once, no generic bolt
    spawn(b, e) { watchDeaths(b, e); e.profile.noProjectile = true; },
    otherDeath(c, b, e) {
      const u = c.unit;
      if (!u || u === e || c.reason !== 'killed' || hypot(u.x - e.x, u.y - e.y) > (T(ab, 'Attack.range_radius') ?? TORTURER_RADIUS) + 1e-9) return;
      b.heal(e, e, e.s.maxHp * (T(ab, 'Attack.hp_ratio') ?? 0), { self: true });
      // ([CUSTOM 2026-12-18] enemy_spnaxe_buffs2[mark]: its CreateEffect enemy_spnaxe_heal on it, and the stack buff
      // enemy_spnaxe_atk[stack] wearing enemy_spnaxe_2_buff_1)
      ofxOn(b, e, 'enemy_spnaxe_heal');
      b.addBuff(e, { key: 'ab:torture', refresh: 'stack', stacks: 1, maxStacks: T(ab, 'Attack.max_stack_cnt') ?? 1, persist: true, official: 'enemy_spnaxe_atk[stack]', mods: { atkPct: T(ab, 'Attack.atk') ?? 0 } });
    },
    hitOut(c, b, e) { if (c.dmg.isAttack && c.target !== e.blockedBy) c.dmg.amount *= T(ab, 'Attack.attack@ranged_atk_scale') ?? 1; },
  }],
  // 血珀 · PRTS 天赋: 自缚, 失衡免疫, 不攻击, 无法被阻挡. With no 唤血祭坛 / 沥血王座 on the field, lose Passive.hp_ratio of
  // max HP per second (true 流失, can kill). The handbook line is the altar rebirth ("在祭坛处重生为新生血裔"); this mode
  // has no altar, so that pulse is not modelled. Passive.damage_resistance is 0 (0% 庇护) and applies nothing.
  enemy_1367_dseed: (ab) => [{
    spawn(b, e) {
      e.profile.noAttack = true;
      b.addBuff(e, { key: 'ab:dseed', persist: true, flags: { selfBound: true, noMove: true, unblockable: true, noDisplace: true } });
    },
    iv: 1,
    tick(b, e) {
      const r = T(ab, 'Passive.hp_ratio') ?? 0;
      if (r > 0) b.loseHp(e, e.s.maxHp * r);
    },
  }],
  // 萨卡兹百夫长 · attacks 2 targets; [CUSTOM] its sword slam strikes at once (no projectile): the damage at the impact
  enemy_1501_demonk: () => [maxTargets(2), { spawn(b, e) { e.profile.noProjectile = true; } }],
  // [CUSTOM] (owner's report 2026-11-03: 威龙 drew a fallback projectile) 妖怪MKII / 威龙's official attack ability fires no
  // projectile (battle prefab: Attack, a hit effect on the target only — common_enemy_hit_01): a ranged hit that lands at once
  enemy_1005_yokai_2: () => [{ spawn(b, e) { e.profile.noProjectile = true; } }],
  enemy_1005_yokai_3: () => [{ spawn(b, e) { e.profile.noProjectile = true; } }],
  enemy_10018_sgrobh: () => [maxTargets(2)],                         // “独轮车玩具” · attacks 2 targets
  // ([CUSTOM 2026-12-18] (owner: "do them all") 高普尼克: no ability of its own but its Talent bearmi_t_1 for good — its
  // effect bearmi_buff_01_start, display only)
  enemy_2002_bearmi: () => [passiveFx('bearmi_t_1')],
  enemy_2002_bearmi_2: () => [passiveFx('bearmi_t_1')],
  enemy_2001_duckmi: (ab) => [unblockable(), runWhenHit(T(ab, 'run.attack@move_speed') ?? 0)],   // 鸭爵 · unblockable, no attack; runs +400 % once hurt
  enemy_2001_duckmi_2: (ab) => [unblockable(), runWhenHit(T(ab, 'run.attack@move_speed') ?? 0)], // 鸭爵 (鸭爵 strategy) · same, +300 %
  enemy_10159_mntrjn: (ab) => [unblockable(), passengerBus(ab, true)], // 伊利昂的木驮兽 · unblockable; bus.max_cnt / bus.move_speed
  enemy_2009_csaudc: kitEp('neural', 'combat.attack@ep_damage_ratio'), // 骇笑看客 · neural on hit
  enemy_2010_csdcr: (ab) => [ep('neural', T(ab, 'attack.attack@ep_damage_ratio') ?? 0), { // 绯红歌伶 · neural on hit; every 20 hits taken: global enemy ASPD up
    taken(c, b, e, a) {
      // csdcr_t (ON_APPLIED_MODIFIER): IsDamage + IfNot IsIgnoreForSp — a DoT / 持续 tick (`_ignoreForSp`) does not count
      if (c.dmg?.noSp || c.dmg?.tags?.includes('dot')) return;
      a.n = (a.n ?? 0) + 1;
      if (a.n < (T(ab, 'AttackSpeedUp.stack_cnt') ?? Infinity)) return;
      a.n = 0;
      // ([CUSTOM 2026-12-18] its song's csdcr_skill[audio])
      b.fx('telegraph', { x: e.x, y: e.y, r: 99, kind: 'songOfWar', id: e.id, sfx: 'battle.ON_BUFF_START.csdcr_skill[audio]' });
      for (const o of b.aliveEnemies()) b.addBuff(o, { key: 'ab:songOfWar', duration: T(ab, 'AttackSpeedUp.duration') ?? 0, refresh: 'extend', mods: { aspd: T(ab, 'AttackSpeedUp.attack_speed') ?? 0 }, visible: true });
    },
  }],
  enemy_10001_trslim: (ab) => [skill(ab.sk.StartRun, (b, e) => {    // 简饲源石虫 · below half: runs (faster, unblockable 3 s)
    const s = ab.sk.StartRun.bb;
    // prefab: trslim_t[skill] switches it to its run mode for good with move speed FINAL_SCALER (formulaItem 3) ×move_speed
    // (1.5, not +150 %), and trslim_t[block_free] makes it unblockable only for block_free_time (until r276: ×2.5 for 3 s)
    b.addBuff(e, { key: 'ab:run', persist: true, mods: { moveMul: s.move_speed ?? 1 }, visible: true });
    // ([CUSTOM 2026-12-18] its StartRun buff trslim_t[block_free] by key: enemy_trslim_skill_buff_01 while it lasts)
    b.addBuff(e, { key: 'ab:runFree', duration: s.block_free_time ?? 0, flags: { unblockable: true }, official: 'trslim_t[block_free]' });
  }, { sil: true, cond: (b, e) => e.hpRatio < 0.5 })],
  enemy_10027_vtsk: (ab) => {                                        // “帝国的甲胄” · entrance barrage on the highest-HP unit; ranged ×0.8; 3-hit charge attack
    const ap = ab.sk.Appear, mc = ab.sk.MultiCombat;
    return [{
      spawn(b, e) {
        const n = boundedCount(ap ? ap.bb.times ?? 0 : 0, PLUGIN_TIMES_MAX, 0);
        b.after(0.5, () => {
          if (!e.alive || !n) return;
          const lock = allTargets(b, e).sort((p, q) => q.hp - p.hp)[0];
          if (!lock) return;
          castSlot(b, e, ap);   // the entrance barrage is its Appear skill (display only)
          standForClip(b, e, VTSK_SKILL_1_CLIP);   // (standing through its Skill_1, not sliding: standForClip)
          b.fx('telegraph', { x: lock.x, y: lock.y, r: 1, kind: 'barrage', id: e.id });
          // ([CUSTOM 2026-12-18] its Appear/effect _activeBuffs enemy_vtsk_skillRange on the locked unit: overrideEffectKey
          // enemy_vtsk_skill_01_marker_01 for its lifeTime)
          ofxOn(b, e, 'enemy_vtsk_skill_01_marker_01', { on: lock, dur: VTSK_MARK_LIFE, sfx: 'battle.ON_CUSTOM_TRIGGER.enemy_vtsk_skillRange' });
          // projectile_enemy_vtsk_s (prefab): `_delayToStart` 0.8 s, then one strike every `_interval` 0.5333 s (Skill_1's
          // MultiRangedAttack: 1 + `_additionalTimes` 7) — until r274 all the strikes landed at once
          for (let i = 0; i < n; i++) b.after(VTSK_BARRAGE_DELAY + i * VTSK_BARRAGE_GAP, () => {
            if (!e.alive) return;
            // "对碰撞范围内的1名当前生命值最高的我方单位" — its x-4 selector (HP_DES, 1): an area selection: never an airborne
            // 起飞 ally nor an unblocking 隐匿 one (PRTS “帝国的甲胄”; areaAlliesInTiles)
            const t = areaAlliesInTiles(b, e, lock.tileR, lock.tileC, 'box', 1).sort((p, q) => q.hp - p.hp)[0];
            if (t) hurt(b, e, t, e.s.atk, 'phys');
          }, { owner: e });
        }, { owner: e });
      },
      hitOut(c, b, e) { if (c.dmg.isAttack && c.target !== e.blockedBy) c.dmg.amount *= T(ab, 'range.attack@atk_scale_range') ?? 1; },
    }, mc ? {
      cd: mc.cd, icd: mc.icd, sk: mc, fire(b, e) { e.mem.ab.multi = boundedCount(mc.bb.times ?? 1, PLUGIN_TIMES_MAX, 1); standForClip(b, e, VTSK_SKILL_2_CLIP); },
      dealt(c, b, e) {
        const m = e.mem.ab.multi;
        if (!(m > 1)) return;
        e.mem.ab.multi = 0;
        // ([CUSTOM 2026-12-18] MultiCombat's _hitEffects enemy_vtsk_skill_02_hit_01, _onlyOnce: one on its target)
        ofxOn(b, e, 'enemy_vtsk_skill_02_hit_01', { on: c.target });
        for (let i = 1; i < m; i++) hurt(b, e, c.target, e.s.atk, 'phys');
      },
    } : null];
  },
  enemy_10044_wintun: (ab) => {                                      // 咸鳞汁推荐者 · fast with the barrel; first attack (SILENCE): big hit + buff zone for enemies
    const s = ab.sk.BlockedBoom ? ab.sk.BlockedBoom.bb : {};
    return [{
      sil: true,                                                     // silenced: the barrel is kept (and its speed) until an unsilenced attack
      spawn(b, e) { b.addBuff(e, { key: 'ab:barrel', persist: true, mods: { moveMul: T(ab, '1.move_speed') ?? 1 } }); },
      // the barrel blow is its BlockedBoom: the skill slot for the client (castSlot, display only)
      before(c, b, e, a) { if (!a.done) castSlot(b, e, ab.sk.BlockedBoom); },
      hitOut(c, b, e, a) { if (!a.done && c.dmg.isAttack) c.dmg.amount *= s.blockee_atk_scale ?? 1; },
      attack(c, b, e, a) {
        if (a.done) return;
        a.done = true;
        b.removeBuff(e, 'ab:barrel');
        const x = e.x, y = e.y, life = s.fixed_duration ?? 0;
        // [CUSTOM 2026-11-22] (owner: "garum gourmet is missing some effects") its battle prefab (battle/enm_pfb_1.ab): the
        // blow's wintun_m1_s1[real_damage] plays enemy_wintun_attack_1_hit on the unit it hits (`id` / `tgt`: render/ofx
        // battle.js boomZone, the zone's enemy_wintun_range — projectile_enemy_wintun_range's arrival effect — and the hit);
        // then M2 (wintun_m0_t[switch_mode]): its B_ clips and B_Attack's enemy_wintun_attack_2_hit (render/units.js FORMS,
        // ofx enemyForm)
        b.fx('zone', { x, y, r: BARREL_RADIUS, dur: life, kind: 'barrel', id: e.id, tgt: c.targets?.[0]?.id ?? null });
        setForm(b, e, 'M2', 'wintunBarrel', { nofx: true });
        let left = life;
        const h = b.every(0.5, () => {
          // (visible, with its source: the zone buff's effect enemy_wintun_range_buff on each enemy in it — wintun_t[…])
          for (const o of b.enemiesInRadius(x, y, BARREL_RADIUS)) auraBuff(b, o, 'ab:barrelZone', 0.5, { aspd: s.attack_speed ?? 0, dodgePhys: s.prob ?? 0 }, null, true, { source: e });
          left -= 0.5;
          if (left <= 0) h.cancel();
        });
      },
    }];
  },
  enemy_10045_parrot: kitParrot,                                     // 吉兆飞鳞 · 近地悬浮 (grounded 8 s when stunned); sprints when first hit
  enemy_10087_hlchgr: (ab) => [{                                     // 圣堂剑士 · spends ammo (every 6 s, max 10) for permanent speed/ATK
    iv: T(ab, 'SkillTrigger.interval') ?? 6,
    tick(b, e, a) {
      // hlchgr_t[skill_trigger]: casts while hlchgr_t[stack_mark] < SkillTrigger.max_stack_cnt (10; until r276 capped at 5)
      if ((a.n ?? 0) >= (T(ab, 'SkillTrigger.max_stack_cnt') ?? 10)) return;
      a.n = (a.n ?? 0) + 1;
      castSlot(b, e, ab.sk.ForeverEnhance);   // each enhancement is its ForeverEnhance (display only)
      const s = ab.sk.ForeverEnhance ? ab.sk.ForeverEnhance.bb : {};
      // hlchgr_t[attribute_storage]: move_speed (from AttributeStorage.move_speed 1) += move_speed_add → MOVE_SPEED FINAL_SCALER;
      // atk (AttributeStorage.atk 0) += atk_add → ATK MULTIPLIER
      const mv = (T(ab, 'AttributeStorage.move_speed') ?? 1) + (s.move_speed_add ?? 0) * a.n, atk = (T(ab, 'AttributeStorage.atk') ?? 0) + (s.atk_add ?? 0) * a.n;
      b.addBuff(e, { key: 'ab:enhance', refresh: 'replace', persist: true, visible: true, mods: { moveMul: mv, atkPct: atk } });
      // ([CUSTOM 2026-12-18] its hlchgr_t[stack_mark], from the first enhancement on for good: enemy_hlchgr_buff_01)
      if (a.n === 1) ofxOn(b, e, 'enemy_hlchgr_buff_01', { key: `hlchgr:${e.id}` });
    },
    death(c, b, e) { ofxOff(b, e, `hlchgr:${e.id}`); },
  }],
  enemy_10094_crstf: kitEp('neural', 'ep.ep_damage_ratio'),          // 临时收音师 · neural on hit (filming zones n/a → always)
  enemy_10097_crshd: (ab) => [                                       // 心虚设计师 · neural to its blocker every s; front damage −80 % (faces the blocker, else the walk)
    { iv: 1, tick(b, e) { if (e.blockedBy) elem(b, e, e.blockedBy, 'neural', e.s.atk * (T(ab, 'block.ep_damage_ratio') ?? 0)); } },
    frontGuard(T(ab, 'weakness.damage_resistance') ?? 0, faceCrshd), // 减少来自正面的物理/法术伤害 (#869)
    passiveFx('enemy_crshd_t[shield]'),   // ([CUSTOM 2026-12-18] its Talents/weakness buff wears enemy_crshd_shield_01 for good)
  ],
  // ([CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") their Talents/inside buffs for good: 主角阵营角色's
  // enemy_crhro[inside] / [mark] (enemy_crhro_buff_01 / _02), 反派阵营角色's enemy_crvln[inside] (enemy_crvln_buff_01) — their
  // Shooting mode needs the act43side stage's env_act43side[shooting], never here)
  enemy_10098_crhro: (ab) => [ep('neural', T(ab, 'inside.attack@ep_damage_ratio') ?? 0), // 主角阵营角色 · neural on hit; 重生 once (reborn.duration s, full HP)
    passiveFx('enemy_crhro[inside]', 'enemy_crhro[mark]'),
    reborn({ dur: T(ab, 'reborn.duration') ?? 0, invincible: T(ab, 'reborn.invincible') ?? 0 })],
  enemy_10099_crvln: (ab) => [...kitEp('neural', 'inside.attack@ep_damage_ratio')(ab), passiveFx('enemy_crvln[inside]')], // 反派阵营角色 · neural on hit
  enemy_10116_ymgtop: (ab) => {                                     // 水遁忍者 · spinning phase (SILENCE): phys AoE every s; 失衡 stops it
    const spin = {
      sil: true, cd: ab.sk.SwitchModeTrigger ? ab.sk.SwitchModeTrigger.cd : 60, icd: ab.sk.SwitchModeTrigger ? ab.sk.SwitchModeTrigger.icd : 10,
      fire(b, e, a) { a.from = b.time; a.until = b.time + (T(ab, 'EndRotate.rotate_duration') ?? 0); b.fx('telegraph', { x: e.x, y: e.y, r: 1, kind: 'spin', id: e.id, dur: a.until - a.from }); },
      iv: T(ab, 'RotateDamage.interval') ?? 1,
      // "每秒对半径1.0范围内的所有我方单位造成…（无视迷彩，不可对空），自身受阻止攻击类异常效果影响期间无法造成此伤害": an area
      // selection, skipped while 晕眩 / 冻结 / 浮空 (flag stun), 沉睡 or 缴械 hold it (PRTS 异常效果 §阻止攻击; until 0.1.3 it spun on);
      // 不可对空: never a flying ally (the 炎佑 dragon — until 0.2.1 it was hit)
      tick(b, e, a) {
        if (!(a.until > b.time) || e.s.flags.stun || e.s.flags.sleep || e.s.flags.disarm) return;
        let n = 0;
        for (const u of areaAllies(b, e, e.x, e.y, T(ab, 'RotateDamage.attack@range_radius') ?? 1)) if (!u.isFlying) { hurt(b, e, u, e.s.atk * (T(ab, 'RotateDamage.attack@atk_scale') ?? 1), 'phys'); n++; }
        // ([CUSTOM 2026-12-18] (owner: "do them all") each spin hit's PlayAudio ymgtop_hit_audio)
        if (n) b.fx('ofx', { x: e.x, y: e.y, id: e.id, sfx: 'battle.ON_CUSTOM_TRIGGER.ymgtop_hit_audio' });
      },
    };
    // 漩涡形态 "不进行普通攻击" (PRTS 天赋): no blocked attack while it spins (until 0.1.3 its blocker took both)
    const noAtk = { tick(b, e) { e.profile.noAttack = spin.until > b.time; } };
    // ymgtop_a[switch_mode] (失衡 → M0 + EndAnim) is skipped while ymgtop_t[protection] holds: the first
    // ProtectionTime.protection_duration (1) s of the M1 spin (until r277 a 失衡 at once stopped it)
    const prot = T(ab, 'ProtectionTime.protection_duration') ?? 0;
    return [spin, noAtk, unbalanced((b, e) => { if (spin.until > b.time && b.time - (spin.from ?? -Infinity) >= prot) { spin.until = 0; b.fx('phase', { x: e.x, y: e.y, id: e.id, kind: 'spinStop' }); } })];
  },
  enemy_10118_ymgprc: (ab) => {                                      // 澪 · double hits; 寒晖: every 4th attack (spCost 3) is a ×1.5 double hit
    const scale = (ab.sk.PowerAttack && ab.sk.PowerAttack.bb.atk_scale) || 1;
    const pw = nthAttackPower(nthOf(ab.sk.PowerAttack), scale, null, 0, ab.sk.PowerAttack);
    return [pw, { dealt(c, b, e) { hurt(b, e, c.target, e.s.atk * (pw.power ? scale : 1), 'phys', { isSkill: false }); } }];
  },
  // 异质裂兽·α · M0 (rkmbst_m0_t[shield] / [atk_speed]): TAUNT_LEVEL +1, ASPD +M0Shield.attack_speed, and physical / arts damage
  // ×(1 − M0Shield.damage_resistance). Its init_shield_hp_ratio shield (BlockDamage) takes only PHYSICAL damage from units
  // with enemy_mcreep_self_mark — the 主线16 creeps this roster has none of — and breaking it is the only way to M1, so here
  // it stays in M0. (until r277: every damage type ×0.5 and a 5 % max-HP barrier against everything)
  enemy_10127_rkmbst_2: (ab) => {
    const cut = T(ab, 'M0Shield.damage_resistance') ?? 0;
    return [taunt(1), {
      spawn(b, e) { b.addBuff(e, { key: 'ab:m0', persist: true, visible: true, mods: { aspd: T(ab, 'M0Shield.attack_speed') ?? 0 } }); },
      hitIn(c) { if (c.dmg.type === 'phys' || c.dmg.type === 'arts') c.dmg.mul *= Math.max(0, 1 - cut); },
    }];
  },
  enemy_10156_mncrer: (ab) => [{ sil: true, death(c, b, e) {         // 新手祭司学徒 · death: heals nearby enemies
    if (c.reason !== 'killed') return;
    // enemy_mncrer_heal emits projectile_enemy_mncrer_heal (enemy side, ground and air; collider r 1.0 × projectile_range, scaleble),
    // which lands when its _lifeTime 0.7 s ends (_onlyCheckHitWhenStop) — until r277 the heal was instant
    const r = T(ab, 'Boom.projectile_range') ?? 1, amt = e.s.atk * (T(ab, 'Boom.heal_scale') ?? 0), x = e.x, y = e.y;
    // ([CUSTOM 2026-12-18] (owner: "do them all") its enemy_mncrer_heal_water's CreateEffect enemy_mncrer_die_start where it fell)
    ofxAt(b, e, 'enemy_mncrer_die_start', x, y);
    b.after(MNCRER_HEAL_DELAY, () => {
      b.fx('explode', { x, y, r, kind: 'heal' });
      for (const o of b.enemiesInRadius(x, y, r)) if (o !== e && o.alive) b.heal(e, o, amt);
    });
  } }],
  enemy_10162_mnctpt: (ab) => [{                                     // 自制投石机 · 3 physical attacks, 1.5 splash; 索敌不受阻挡影响
    // PRTS 天赋 「索敌不受阻挡影响，且不会因丢失目标而结束攻击」: its target selection ignores its block — a 隐匿 blocker (an
    // operator on the 排气格栅) is no target, so with nobody else in range it does not attack (the official game, community
    // report of 2026-10-06, item 24); it picks by 仇恨值, not its blocker first. The volley itself is the kit's
    // (profile.deferHit): three physical attacks `hit_interval` apart, each splashing, including after the target is lost.
    spawn(b, e) { e.profile.blockFree = true; e.profile.deferHit = true; },
    // [CUSTOM 2026-12-21] (owner: "handmade catapult aim effect is stand-in i think? and doesn't disappear") its ability's
    // _castTargetEffects — Normal's enemy_mnctpt_lockon_1, 入戏's Special enemy_mnctpt_lockon_2 (bindings: startEvent 2
    // ON_CAST_START, endEvent 3 ON_CAST_END, looping) — on the target it swings at, following it, from the swing's start to
    // the end of its attack clip; a swing cut short ends it. Before, it was laid on the ground at the strike and, a looping
    // prefab with no end, stayed there for good.
    tick(b, e, a) {
      if (e.swing && !a.lockKey) {
        const t = e.swingTargets && e.swingTargets[0];
        if (!t) return;
        const st = attackStand(e);
        a.lockKey = `mnctpt:lock:${e.id}:${a.lockN = (a.lockN || 0) + 1}`;
        a.struck = false;
        ofxOn(b, e, catapultInPlay(e) ? 'enemy_mnctpt_lockon_2' : 'enemy_mnctpt_lockon_1', { on: t, dur: st.wind + st.rest, key: a.lockKey });
      } else if (a.lockKey && !e.swing) {
        if (!a.struck) ofxOff(b, e, a.lockKey);
        a.lockKey = null;
      }
    },
    before(c, b, e) {
      e.profile.deferHit = true;
      const t = c.targets && c.targets[0];
      e.mem.catapultAim = t ? { target: t, x: t.x, y: t.y } : (e.mem.catapultAim || { target: null, x: e.x, y: e.y });
    },
    attack(c, b, e, a) {
      if (a) a.struck = true;
      catapultVolley(ab, b, e, e.mem.catapultAim || { target: null, x: e.x, y: e.y });
    },
    // a follow-up stone is itself an attack, so `dealt` runs again; the tag keeps it from starting another volley
    dealt(c) { if (c.dmg?.tags?.includes(CATAPULT_STONE)) return; },
  }],
});
