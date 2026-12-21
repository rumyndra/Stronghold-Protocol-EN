// server/sim/content/enemies/element.js — ELEMENT 元素 kits (element damage, 海嗣 / 萨卡兹 / 孽生 enemies) and their part of
// KITS (split from content/enemies.js).

import { periodicDamage, isHpLoss } from '../../attack.js';
import { hypot } from '../../detmath.js';
import {
  stOf, T, elem, hurt, targetsNear, areaAllies, areaAlliesInTiles, targetAndArea, byPriority, setForm, onTerrain, stepToward,
  attackSkillOf, ofxOn, ofxOff, addFxBuff,
} from './helpers.js';
import { taunt, ep, deathSpawn, deathBoom, setFloat, float, skill, kitEp, kitStun3 } from './archetypes.js';

/** 术师快艇's DeathRattle buff (magmot_deathrattle, enemy_magmot_summon) blackboard delay: its 控潮术师 comes this long after
 *  the death (SummonEnemiesFollowMyRoute reads 'delay'; until r278 at once). */
const MAGMOT_SUMMON_DELAY = 0.8;

// ---------------------------------------------------------------------------------------------------------------
// constants (numbers that exist nowhere in the data)

/** 假想敌：淤困: element damage its host's burst spreads to the allies of the 4 tiles around (PRTS 假想敌：淤困 "附着对象元素爆发时
 *  …对附着对象及周围4格内的所有我方单位…造成1000同类型元素损伤"; the host itself is in its 爆发冷却). */
const PARASITE_SPREAD = 1000;

// ---------------------------------------------------------------------------------------------------------------
// kits

function kitDeepsea(ab, { swim = false, drown = false }) {
  return [{
    iv: 0.25,
    spawn(b, e) { if (swim) e.mem.immuneDrown = true; },
    tick(b, e, a, dt) {
      const wet = onTerrain(b, e, 'deepsea');
      if (swim) {
        // ([CUSTOM 2026-12-18] (owner: "do them all") in the water it is in its Swim mode — its enemy_divman_swim's
        // enemy_divman_switch_mode wearing enemy_divman_2_buff, its attack's enemy_divman_2_attack_01_start_02 — and back
        // in its Default one out of it)
        if (wet && !a.wet) {
          addFxBuff(b, e, { key: 'ab:swim', mods: { atkPct: T(ab, 'Swim.atk') ?? 0 }, flags: { stealth: true }, visible: true }, 'enemy_divman_2_buff');
          setForm(b, e, 'Swim');
        }
        if (!wet && a.wet) { b.removeBuff(e, 'ab:swim'); setForm(b, e, null); }
        if (wet) b.removeBuff(e, 'terrain:deepsea');   // 免疫水蚀: drop devices.js' deep-water debuff
      }
      // PRTS 码头水手 "水蚀状态下或处于清澈水域时，每秒受到1000点无来源真实伤害" (伤害分类: 深水区/涨潮水蚀 is BUFF damage):
      // damage, not a 流失 — 脆弱 scales it (player report D1 audit)
      if (drown && wet) { const v = T(ab, 'Drown.damage') ?? 0; if (v > 0) b.dealDamage(null, e, { ...periodicDamage(v * dt), tags: ['dot', 'periodic', 'drown'] }); }
      a.wet = wet;
    },
    // 免疫水蚀: the deep-water tick (devices.js, tag 'deepsea') and drowning — not 环境伤害 ('terrain', e.g. 活性源石)
    hitIn(c, b, e, a) { if (swim && a.wet && c.dmg.tags && c.dmg.tags.some((t) => t === 'deepsea' || t === 'drown')) c.dmg.cancel = true; },
  }];
}

function kitTidmag(ab) {
  return [ep('erosion', T(ab, 'EpDamage.attack@ep_damage_ratio') ?? 0), {
    before(c, b, e) {
      // PRTS 控潮术师 "对目标所在地块及周围四格内的所有我方单位造成法术普通伤害": the 周围四格 are an area selection (格子判定:
      // a 迷彩 ally is hit; an unblocking 隐匿 or an airborne 起飞 one is not — areaAlliesInTiles)
      const t0 = c.targets[0];
      if (!t0) return;
      const l = c.targets.slice();
      // [CUSTOM] (user report 2026-10-31) the 周围四格 are the area of the one shot at the target (ai.js enemyAttack
      // `ctx.area`): hit as it lands, no shot of their own — the game's cross hit effect plays once, on the target
      const area = [];
      for (const u of areaAlliesInTiles(b, e, t0.tileR, t0.tileC, 'plus', 1)) if (!l.includes(u)) { l.push(u); area.push(u); }
      c.targets = l;
      c.area = area;
    },
  }];
}

/** 掠海漂移体 爬行模式: the stun it takes on dropping (PRTS "进入爬行模式并晕眩0.5秒"; not in its blackboard). */
const SYUFO_CRAWL_STUN = 0.5;

/**
 * 掠海漂移体 (PRTS): 初始模式 近地悬浮 + 失衡免疫, 不会攻击飞行单位; 受晕眩/无法行动/沉睡/冻结/缚地影响后进入爬行模式 for
 * good and is stunned 0.5 s — a ground unit (blockable, melee operators hit it) that "仅进行阻挡攻击" (only its blocker).
 * The engine has 晕眩 / 冻结 / 沉睡 / 缚地 (予愿安洁莉娜 S2; no operator here applies 无法行动). Erosion on every attack.
 */
function kitSyufo(ab) {
  return [float(), ep('erosion', T(ab, 'EpDamage.attack@ep_damage_ratio') ?? 0), {
    spawn(b, e) { e.profile.canTarget = (u) => !u.isFlying; },
    status(c, b, e, a) {
      if (a.crawl || !(c.status === 'stun' || c.status === 'freeze' || c.status === 'sleep' || c.status === 'groundbind')) return;
      a.crawl = true;
      setFloat(b, e, false);
      e.profile.melee = true;
      b.applyStatus(e, 'stun', { duration: SYUFO_CRAWL_STUN, source: null });
      setForm(b, e, 'crawl');
    },
  }];
}

/** [CUSTOM] (owner's report 2026-11-15) 死亡之眼's sounds (audio_data): its cast, each tick of the line, the burst. */
export const DEATH_EYE_SFX = Object.freeze({
  cast: 'battle.ON_ABILITY_START.enemy_1275_dwlock_2.DeathEye.1',
  tick: 'battle.ON_PROJECTILE_HIT.projectile_enemy_dwlock_line',
  burst: 'battle.ON_PROJECTILE_HIT.projectile_enemy_dwlock_charge',
});

function kitDeathEye(ab, e) {
  const s = ab.sk.DeathEye;
  const r = e.base.rangeRadius || 2.5;
  return [ep('apoptosis', T(ab, 'empty.attack@ep_damage_ratio') ?? 0), skill(s, (b, e2, a) => {
    const t = byPriority(e2, targetsNear(b, e2, r))[0];
    if (!t) return;
    const dur = s.bb.hit_duration ?? 0;
    // [CUSTOM 2026-12-02] (owner: "stays stationary for a long time. However on client side the beam comes out and it looks
    // like he used the skill and keeps attacking and walking like normal") he stands for the whole channel (noMove, as the
    // other 持续施法 casters) and is drawn in his Skill_Begin / Skill_Loop / Skill_End (skillAnimUntil: snapshot ANIM.SKILL)
    // — he walked on in his Move clip, and the Attack clip played between ticks
    // ([CUSTOM 2026-12-21] (owner: "sarkaz royal court caster's skill supposed to have animation") the buff's `skillAnim`
    // is what the client draws as his skill state (snapshot UF.SKILL); skillAnimUntil alone (ANIM.SKILL) is not read by it
    // — he stood in his Idle through the whole channel)
    b.addBuff(e2, { key: 'ab:channel', duration: dur, flags: { disarm: true, noMove: true, skillAnim: true } });
    e2.skillAnimUntil = b.time + dur;
    const stop = () => { b.removeBuff(e2, 'ab:channel'); e2.skillAnimUntil = b.time; };
    b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'deathEye', dur, sfx: DEATH_EYE_SFX.cast });
    let n = 0;
    const h = b.every(1, () => {
      // [CUSTOM] (owner's report 2026-11-17: the beam stayed on after its caster died) the caster's fall ends the channel's
      // effects too
      if (!e2.alive) { h.cancel(); b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'deathEyeEnd' }); return; }
      // a stun or the locked target's fall interrupts the channel: no burst. A silence does not: LineAttack / ChargeAttack each
      // carry dwlock_skill_anti_flag[silence] (abnormalAntis SILENCED) — it only keeps the skill from starting (until r278 it
      // broke the channel)
      if (e2.s.flags.stun || !t.alive) { h.cancel(); stop(); b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'deathEyeEnd' }); return; }
      hurt(b, e2, t, e2.s.atk * (s.bb.atk_scale ?? 0), 'arts');
      b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'deathEyeTick', sfx: DEATH_EYE_SFX.tick });
      if (++n >= dur) {
        h.cancel();
        stop();
        // [CUSTOM] (owner's report 2026-11-15) the burst is the game's ChargeAttack (enemy_dwlock_skill_hit_02 on the target,
        // render/ofx deathEye) — the channel's end with `burst`, not the generic apoptosis blast
        b.fx('beam', { x: e2.x, y: e2.y, from: e2.id, to: t.id, kind: 'deathEyeEnd', burst: 1, sfx: DEATH_EYE_SFX.burst });
        // "对目标及其周围4格的我方单位": the locked target (a 隐匿 it gained mid-channel does not save it) + an area around it
        for (const u of targetAndArea(t, areaAllies(b, e2, t.x, t.y, 1))) elem(b, e2, u, 'apoptosis', e2.s.atk * (s.bb.ep_damage_ratio ?? 0));
      }
    }, { owner: e2 });
  }, { sil: true, cond: (b, e2) => targetsNear(b, e2, r).length > 0, turn: attackSkillOf('enemy_1275_dwlock_2', 'DeathEye') })];   // the attack's turn (DESIGN §35.52)
}

/**
 * 淤困's "受到的元素损伤提高至130%" on its host: an `elementHit` multiplier (SIM.md §7.2 — every "受到的元素损伤±N%"; on an
 * operator at priority 20, before a 损伤屏障), never 元素伤害. One battle-wide handler, installed with the first host.
 */
function ensureParasiteHook(b) {
  const st = stOf(b);
  if (st.parasiteHook) return;
  st.parasiteHook = true;
  b.on('elementHit', (c) => {
    const bf = c.target && c.dmg && c.dmg.type === 'element' ? c.target.findBuff('ab:parasite') : null;
    const m = bf && bf.data ? bf.data.epMul : 1;
    if (m > 0 && m !== 1) c.dmg.mul *= m;
  }, { priority: 20 });
}

function kitParasite(ab) {
  const scale = T(ab, '1.atk_scale') ?? 0, elMul = T(ab, '1.ep_damage_scale') ?? 1;
  return [taunt(-1), {
    iv: 0.2,
    tick(b, e, a) {
      const host = e.blockedBy && e.blockedBy.alive ? e.blockedBy : null;
      if (a.host && a.host !== host) {
          b.removeBuff(a.host, 'ab:parasite');
          b.removeBuff(e, 'ab:parasiteAttached');
          a.host = null;
          b.fx('parasiteForm', { x: e.x, y: e.y, id: e.id, form: null });   // [CUSTOM] back to its own clips
      }
      if (!host || a.host === host) return;
      a.host = host;
      // [CUSTOM] the client plays its Parasitic clip while it holds a host (render/units.js FORMS)
      b.fx('parasiteForm', { x: e.x, y: e.y, id: e.id, form: 'parasite' });
      ensureParasiteHook(b);
      // PRTS parasite: blink to the blocker's tile centre and stay self-bound until the block ends.
      const fromX = e.x, fromY = e.y;
      stepToward(e, host.tileC, host.tileR, hypot(host.tileC - fromX, host.tileR - fromY));
      if (e.route) e.route.pts = null;
      b.addBuff(e, { key: 'ab:parasiteAttached', flags: { noMove: true, selfBound: true } });
      b.fx('teleport', { x: e.x, y: e.y, fromX, fromY, id: e.id, kind: 'parasite' });
      b.fx('beam', { x: e.x, y: e.y, from: e.id, to: host.id, kind: 'parasite' });
      // ([CUSTOM 2026-12-18] (owner: "do them all") its enemy_acelem[to_parasitic]'s enemy_acelem[parasitic] on the host
      // wears enemy_acelem_buff while it holds)
      addFxBuff(b, e, {
        // "受到的元素损伤提高至130%": a 元素损伤 multiplier on the element hit (ensureParasiteHook), not 元素伤害
        key: 'ab:parasite', visible: true, interval: 1, data: { src: e, spread: PARASITE_SPREAD, epMul: elMul },
        onTick: ({ battle, unit }) => { if (e.alive) battle.dealDamage(e, unit, { amount: e.s.atk * scale, type: 'arts', canDodge: false, ignoreSelect: true, tags: ['enemyAbility', 'parasite'] }); },
      }, 'enemy_acelem_buff', { on: host });
    },
    death(c, b, e, a) { if (a.host) b.removeBuff(a.host, 'ab:parasite'); b.removeBuff(e, 'ab:parasiteAttached'); },
  }];
}

// [CUSTOM] (owner's report 2026-11-15: the 灼藤 / 卷心籽 flames and sounds were missing) the game's effects and banks:
// 卷心籽 lit (enemy_ftzlc[on_fire]: its 'onfire' skill — battle.ON_ABILITY_START.enemy_10065_ftzlc.onfire — then mode
// OnFire: the 2_* clips and the looping enemy_ftzlc_buff_02, render/units.js FORMS / ofx enemyMode), its blast when it
// falls lit (projectile_enemy_ftzlc: enemy_ftzlc_boom_01, battle.ON_PROJECTILE_BORN.projectile_enemy_ftzlc), 灼藤's
// first attack (enemy_ftsjc[aoe]: enemy_ftsjc_boom_01 + PlayAudio → battle.ON_CUSTOM_TRIGGER.enemy_ftsjc.aoe) and its ATK
// ramp (enemy_ftsjc_buff: enemy_ftsjc_buff_01 / _02 / _03 by the ramp's ratio, < effect_1 0.5 / < effect_2 0.99 — the
// enemy prefab's buff blackboard)
export const FTZLC_ONFIRE_SFX = 'battle.ON_ABILITY_START.enemy_10065_ftzlc.onfire';
export const FTZLC_BOOM_FX = 'enemy_ftzlc_boom_01', FTZLC_BOOM_SFX = 'battle.ON_PROJECTILE_BORN.projectile_enemy_ftzlc';
export const FTSJC_BOOM_FX = 'enemy_ftsjc_boom_01', FTSJC_BOOM_SFX = 'battle.ON_CUSTOM_TRIGGER.enemy_ftsjc.aoe';
const FTSJC_RAMP_FX = ['enemy_ftsjc_buff_01', 'enemy_ftsjc_buff_02', 'enemy_ftsjc_buff_03'];
// 灼藤's burn_mark aura (its Ability0: a 0.5 trigger collider, enemies holding enemy_ftsjc[can_burn] — the 卷心籽) on a
// 卷心籽's 0.1 collider (ENEMY_COLLIDER_RADIUS): lit on contact, checked every 0.2 s as the seedling's can_burn buff does
const IGNITE_REACH = 0.5 + 0.1;

function kitIgnitable(ab) {
  return [deathBoom({ scale: T(ab, 'boom.atk_scale') ?? 0, type: 'arts', cond: (e) => !!e.mem.ab.ignited, sil: true, ofx: FTZLC_BOOM_FX, sfx: FTZLC_BOOM_SFX })];
}

function ignite(b, o) {
  o.mem.ab.ignited = true;
  setForm(b, o, 'onfire', 'ignite', { sfx: FTZLC_ONFIRE_SFX });
}

function kitFlameVine(ab) {
  const add = T(ab, 'pow.add_max_atk') ?? 0, time = T(ab, 'pow.time') ?? 0;
  const first = T(ab, 'pow.attack@ep_damage_ratio') ?? 0, normal = T(ab, 'pow.attack@ep_damage_ratio_normal') ?? 0;
  const rampFx = (b, e, a, lvl) => {
    if (a.lvl === lvl) return;
    if (a.lvl != null) b.fx('ofx', { x: e.x, y: e.y, id: e.id, key: `ftsjc:ramp:${e.id}`, stop: true });
    a.lvl = lvl;
    if (lvl != null) b.fx('ofx', { x: e.x, y: e.y, id: e.id, src: e.id, on: e.id, name: FTSJC_RAMP_FX[lvl], dur: 9999, key: `ftsjc:ramp:${e.id}` });
  };
  return [{
    iv: 0.5,
    spawn(b, e, a) { a.t0 = b.time; a.first = true; a.lvl = null; },   // (the ramp's effect from its first tick: the view is in by then)
    tick(b, e, a) {
      if (!a.first || !(time > 0)) return;
      const k = Math.min(1, (b.time - a.t0) / time);
      // ([CUSTOM 2026-12-18] the ramp is its Talents/pow buff enemy_ftsjc[first_attack]: by key, enemy_ftsjc_buff until the first attack)
      b.addBuff(e, { key: 'ab:pow', mods: { atkPct: add * k }, persist: true, official: 'enemy_ftsjc[first_attack]' });
      rampFx(b, e, a, k < 0.5 ? 0 : k < 0.99 ? 1 : 2);
    },
    dealt(c, b, e, a) {
      const t = c.target;
      if (a.first) {
        // 首次攻击 (PRTS 灼藤): every other ally of the target's 3×3 (range x-4, "格子判定，不受迷彩制约") takes 100 % ATK
        // arts splash and everyone there 25 % ATK burn — an area selection (no unblocking 隐匿 ally); then the ATK ramp
        // ends and later attacks add 20 %
        a.first = false;
        b.fx('ofx', { x: t.x, y: t.y, id: e.id, src: e.id, at: 'spot', name: FTSJC_BOOM_FX, sfx: FTSJC_BOOM_SFX });
        b.fx('explode', { x: t.x, y: t.y, r: 1.5, kind: 'flameVine', nofx: true });
        for (const u of targetAndArea(t, areaAlliesInTiles(b, e, t.tileR, t.tileC, 'box', 1))) { if (u !== t) hurt(b, e, u, e.s.atk, 'arts'); elem(b, e, u, 'burn', e.s.atk * first); }
        b.removeBuff(e, 'ab:pow');
        rampFx(b, e, a, null);
        // ([CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") enemy_ftsjc[first_attack_finish]: the buff
        // enemy_ftsjc[common] it keeps from then on wears enemy_ftsjc_buff_01)
        b.fx('ofx', { x: e.x, y: e.y, id: e.id, src: e.id, on: e.id, name: FTSJC_RAMP_FX[0], dur: 9999, key: `ftsjc:common:${e.id}` });
      } else elem(b, e, t, 'burn', e.s.atk * normal);
    },
    death(c, b, e, a) { rampFx(b, e, a, null); },
  }, {
    iv: 0.2,
    // lights the 卷心籽 its aura touches
    tick(b, e) {
      for (const o of b.enemiesInRadius(e.x, e.y, IGNITE_REACH)) if (o.defId === 'enemy_10065_ftzlc' && o.mem.ab && !o.mem.ab.ignited) ignite(b, o);
    },
  }];
}

/** [CUSTOM 2026-11-27] (owner: "Nucleic maleficent needs audit") the official buff key of 元核孽生者's neural aura
 *  (battle prefab bindings talentFx: dslntf_tr_1[aura_effect] → enemy_dslntf_buff_03).
 *  [CUSTOM 2026-11-28] (owner: "nucleic maleficient's ripple effect is supposed to be from himself i think, not on operators
 *  taking damage") worn by the enemy itself while its combat state lasts: its talent's own buff (talentFx: the effects a
 *  talent shows on its owner), and the ripple is the aura's ring — a band 1.08 × startSize 1.5 ≈ 1.6 tiles in radius
 *  around its feet, far wider than a mark on one unit (it was drawn on every operator the pulse reached). */
const NUCLEUS_AURA_FX = 'dslntf_tr_1[aura_effect]';
/** The battle prefab's mode the combat state switches to (bindings modeOrder ["Default", "1"]): Skill_Idle / Skill_Move
 *  and its Combat ability (Skill_Attack, enemy_dslntf_attack_01_start / _hit) — the Default mode has no ability at all. */
const NUCLEUS_COMBAT_MODE = '1';

function kitNucleus(ab) {
  const r = T(ab, '1.range_radius') ?? 0, iv = T(ab, '1.interval') ?? 1, ratio = T(ab, '1.ep_damage_ratio') ?? 0;
  return [{
    // [CUSTOM 2026-11-27] (owner: "Nucleic maleficent needs audit") talent "初始状态下不进行攻击" (wiki 异光体孽生者; the
    // battle prefab's Default mode has no ability and the skeleton no plain Attack clip): no normal attack until the
    // combat state — until then a blocker only holds it
    spawn(b, e) { e.profile.noAttack = true; },
    // dslntf_tr_1[take_damage]: MOVE_SPEED MULTIPLIER (formulaItem 1) — ×(1 + 0.move_speed), ×5 (until r278 ×4)
    // [CUSTOM 2026-11-27] (owner: "Nucleic maleficent needs audit") "受到伤害时进入临战状态": a 流失 is no 受到伤害 (PRTS
    // 作战机制, attack/helpers.js isHpLoss); the state arms its attack and switches the model to mode "1" (sim form → render
    // units.js FORMS: Skill_Begin, then Skill_Idle / Skill_Move; ofx enemyForm: that mode's attack effects)
    taken(c, b, e, a) {
      if (a.on || !e.alive || isHpLoss(c.dmg)) return;
      a.on = true;
      e.profile.noAttack = false;
      b.addBuff(e, { key: 'ab:combat', persist: true, visible: true, mods: { moveMul: 1 + (T(ab, '0.move_speed') ?? 0) } });
      // ([CUSTOM 2026-11-28] the aura's ripple on itself, for as long as it lives in that state: NUCLEUS_AURA_FX)
      b.addBuff(e, { key: 'ab:nucleusAura', persist: true, official: NUCLEUS_AURA_FX });
      setForm(b, e, NUCLEUS_COMBAT_MODE, 'nucleusCombat', { nofx: true });
    },
    iv,
    // 【孽生者的神经毒素】 "（无视迷彩，同名效果不叠加…）": an area selection (no unblocking 隐匿 ally)
    // ([CUSTOM 2026-11-28] the units it reaches carry no ring of their own any more: the ripple is the aura's, on itself)
    tick(b, e, a) {
      if (!a.on) return;
      for (const u of areaAllies(b, e, e.x, e.y, r)) elem(b, e, u, 'neural', e.s.atk * ratio);
    },
  }];
}

// ---------------------------------------------------------------------------------------------------------------
// this family's part of KITS (content/enemies.js spreads the parts in this order)

export const ELEMENT_KITS = Object.freeze({
  // --- ELEMENT 元素
  enemy_1148_dssbr: kitEp('neural', 'epdamage.attack@ep_damage_ratio'),       // 底海滑动者 · neural on hit
  enemy_1148_dssbr_2: kitEp('neural', 'epdamage.attack@ep_damage_ratio'),     // 富营养的滑动者 · neural on hit
  enemy_1158_divman: (ab) => kitDeepsea(ab, { swim: true }),          // 潜水员 · in deep water: ATK up + stealth; immune to 水蚀
  enemy_1160_hvyslr: (ab) => [...kitStun3(ab), ...kitDeepsea(ab, { drown: true })],   // 码头水手 · every (spCost+1)th attack stuns; drowns in deep water
  enemy_1160_hvyslr_2: (ab) => [...kitStun3(ab), ...kitDeepsea(ab, { drown: true })], // 码头水手长 · same
  enemy_1161_tidmag: kitTidmag,                                      // 控潮术师 · attack hits target + 4 neighbours, erosion
  enemy_1161_tidmag_2: kitTidmag,                                    // 领潮员 · same
  // ([CUSTOM 2026-12-18] (owner: "do them all") its enemy_magmot_effect on water (under_sea[tile]: this game's deep water):
  // magmot_swim[effect] / [effect_2] — enemy_magmot_idle_01 and enemy_magmot_move_01 — while it is on it)
  enemy_1162_magmot: (ab) => [...kitTidmag(ab), deathSpawn(ab.tS['DeathRattle.enemy_key'], 1, {}, { delay: MAGMOT_SUMMON_DELAY }), {
    iv: 0.25,
    tick(b, e, a) {
      const wet = onTerrain(b, e, 'deepsea');
      if (wet === !!a.wet) return;
      a.wet = wet;
      if (wet) { ofxOn(b, e, 'enemy_magmot_idle_01', { key: `magmot:a:${e.id}` }); ofxOn(b, e, 'enemy_magmot_move_01', { key: `magmot:b:${e.id}` }); } else { ofxOff(b, e, `magmot:a:${e.id}`); ofxOff(b, e, `magmot:b:${e.id}`); }
    },
    death(c, b, e) { ofxOff(b, e, `magmot:a:${e.id}`); ofxOff(b, e, `magmot:b:${e.id}`); },
  }], // 术师快艇 · same + 控潮术师 on death
  enemy_1305_mhslim: kitEp('burn', 'EpDamage.attack@ep_damage_ratio'),        // 灼热源石虫 · burn on hit
  enemy_1305_mhslim_2: kitEp('burn', 'EpDamage.attack@ep_damage_ratio'),      // 炽焰源石虫 · burn on hit
  enemy_2021_syfish: kitEp('erosion', 'EpDamage.attack@ep_damage_ratio'),     // 骨海漂流体 · erosion on hit
  enemy_2025_syufo: kitSyufo,                                        // 掠海漂移体 · 近地悬浮 (drops to 爬行模式 when stunned) + erosion
  enemy_1229_darmy: kitEp('apoptosis', 'epdamage.attack@ep_damage_ratio'),    // 萨卡兹王庭军战士 · apoptosis on hit
  enemy_1229_darmy_2: kitEp('apoptosis', 'epdamage.attack@ep_damage_ratio'),  // 萨卡兹王庭军精锐战士 · apoptosis on hit
  enemy_1275_dwlock_2: kitDeathEye,                                  // 萨卡兹王庭军精锐术师 · apoptosis on hit + DeathEye channel → group apoptosis
  enemy_1439_dslntf: kitNucleus,                                     // 元核孽生者 · first damage: combat state (speed ×, neural pulse around)
  enemy_1439_dslntf_2: kitNucleus,                                   // 异光体孽生者 · same
  enemy_9007_acelem: kitParasite,                                    // 假想敌：淤困 · taunt −1; parasitises its blocker (arts/s, element taken ×, its burst spreads 1000)
  enemy_10065_ftzlc: kitIgnitable,                                   // 卷心籽 · ignited by 灼藤 → arts death blast
  enemy_10067_ftsjc: kitFlameVine,                                   // 灼藤 · ATK ramps until the 1st attack (3×3 arts + burn), burn on hit, ignites 卷心籽
});
