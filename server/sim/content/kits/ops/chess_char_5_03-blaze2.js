// server/sim/content/kits/ops/chess_char_5_03-blaze2.js — 烛煌 (char_1040_blaze2) kit, tier 5.
// Conventions of the tier-5 kits: ../shared/tier5.js; kit contract and rules: ../README.md.

import { COLS } from '../../../constants.js';
import { bodyInKeys } from '../../../body.js';
import {
  AURA_IV, AURA_DUR, num, on, talent, traitBb, skillGrid, batPct, mods, isOp, selectedId, lazySkills, instantKind,
  skillRange, burstSpUp, elementHit, whileOn, burstDamageUp,
} from '../shared/tier5.js';

/** 烛煌 绝处重燃 "使附近的敌人晕眩" radius (tiles). PRTS 备注: 1.7. */
const NEARBY_RADIUS = 1.7;
/** 烛煌 S3 "攻击变为群体攻击": splash radius around the target (tiles). PRTS 技能3 备注 "攻击溅射半径1.7". */
const BLAZE_S3_SPLASH = 1.7;

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 烛煌 — S3 众恶的焚场 (ammo): skill range 4-11 (the targets; the DEFAULT cast still needs an enemy in 3-1), ATK +,
  // BAT −1.3 s, "攻击变为群体攻击" = one target + a BLAZE_S3_SPLASH (1.7) splash around it (PRTS 备注 "攻击溅射半径1.7",
  // 中点判定 — so the fire reaches past the diamond; it used to hit every enemy inside it instead, community report E1
  // after 0.1.0), +attack@atk_scale ATK elemental damage to every enemy of the attack in a burn burst (main and splash),
  // dealt BEFORE the attack's own damage ("于攻击造成伤害前判定元素爆发并造成元素伤害": a 'hit' hook — so a hit that kills
  // or starts the burst keeps / does not get it); loses 3 % max HP/s; any burn burst on the field refills ammo_recover
  // bullets, never above the skill's ammo ("补充后的弹药数量无法超过上限"). Each landed bolt shows its splash (fx 'splash' r 1.7).
  // T1 熔点引爆: burn burst anywhere → 350 % ATK elemental damage to it + heal 12 % max HP. T2 绝处重燃: downed instead of
  // dying (6000 shield, no attack, no heal, 3 %/s regen) → revives at full HP and stuns nearby enemies.
  // Module (elite): ×damage_scale vs enemies in an element burst.
  // S1 炙手之援 (instant): the operator with the highest max HP in her range carries a fire aura for max_duration s —
  // every `interval` s the enemies within range_radius of it take atk_scale × her ATK arts + element_multiplier × that
  // damage as 灼燃损伤. S2 沸血燎原 (duration): skill range, BAT +0.9 s, ATK +, 3 targets; each attack costs
  // attack@hp_ratio of her max HP and leaves a burning tile under every target: ground enemies on it move −50 % and take
  // atk_scale × ATK arts + element_damage_scale × that as 灼燃损伤 per second (the tiles burn until the skill ends
  // [ASSUMED: no duration in the data]). Module PRI-Y (elite): SP +0.2/s while an enemy in range is in an element burst.
  chess_char_5_03_a: (bb, chess, def) => {
    const t0 = talent(chess, 0), t1 = talent(chess, 1), tb = traitBb(chess), tm = talent(chess, -1);
    const sid = selectedId(chess, def);
    const lose = num(bb.lose_hp_scale);
    const burnTiles = (battle, unit) => {
      const tiles = unit.mem.blazeTiles;
      if (!tiles || !tiles.size) return;
      unit.mem.blazeAcc2 = (unit.mem.blazeAcc2 ?? 0) + AURA_IV;
      const dmgTick = unit.mem.blazeAcc2 >= 1 - 1e-9;
      if (dmgTick) unit.mem.blazeAcc2 -= 1;
      for (const e of battle.enemies) {
        if (!e.alive || e.hidden || e.isFlying || !bodyInKeys(e, tiles)) continue;
        battle.addBuff(e, { key: `blaze2:ground:${unit.id}`, duration: AURA_DUR, mods: { moveMul: Math.max(0, 1 + num(bb.move_speed)) } });
        if (!dmgTick) continue;
        // ([CUSTOM 2026-12-06] 'noHitFx': the tile's damage — buff blaze2_s_2[on_tile], buff_template_data — has no hit
        // effect of its own; it drew her S2 shot's hit on every tick)
        const d = battle.dealDamage(unit, e, { amount: unit.s.atk * num(bb.atk_scale), type: 'arts', isSkill: true, tags: ['skill', 'blazeGround', 'noHitFx'] });
        if (d > 0 && e.alive) battle.dealDamage(unit, e, { type: 'element', element: 'burn', amount: d * num(bb.element_damage_scale), tags: ['skill', 'blazeGround', 'noHitFx'] });
      }
    };
    return {
      skills: lazySkills({
        skchr_blaze2_1: () => ({
          kind: instantKind(chess, def),
          // [CUSTOM 2026-12-23] (owner: "Fix it for every skill") the aid reaches its operator at her Skill_1 clip's strike
          // (skchr_blaze2_1: _waitForAttackEvent, 0.467 s — SkillSpec onStrike, server/sim/skills.js _holdForCast); until
          // now as the skill started
          onStrike({ battle, unit }) {
            const t = battle.alliesInGrid(unit).filter((a) => isOp(a)).sort((a, b) => b.s.maxHp - a.s.maxHp || a.id - b.id)[0];
            if (!t) return;
            const r = num(bb.range_radius, 1.5);
            battle.addBuff(t, {
              key: `blaze2:aid:${unit.id}`, duration: num(bb.max_duration, 20), interval: Math.max(0.1, num(bb.interval, 1)), visible: true, data: { src: unit },
              onTick: ({ unit: x }) => {
                for (const e of battle.foesInRadius(x.x, x.y, r)) {
                  // ([CUSTOM 2026-12-06] 'noHitFx': blaze2_s_1[aura]'s damage has no hit effect of its own — its zone shows)
                  const d = battle.dealDamage(unit, e, { amount: unit.s.atk * num(bb.atk_scale), type: 'arts', isSkill: true, tags: ['skill', 'blazeAid', 'noHitFx'] });
                  if (d > 0 && e.alive) battle.dealDamage(unit, e, { type: 'element', element: 'burn', amount: d * num(bb.element_multiplier), tags: ['skill', 'blazeAid', 'noHitFx'] });
                }
              },
            });
            // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the aid buff is the game's blaze2_s_1 ([uc]skills.ab
            // skchr_blaze2_1: overrideEffectKey blaze2_skill_01_hit_range, durationKey max_duration): its effect on the
            // operator for the buff's life (one per caster: a recast restarts it) instead of the generic blast
            if (unit.mem.aidFxKey) battle.fx('ofx', { x: t.x, y: t.y, id: unit.id, key: unit.mem.aidFxKey, stop: true });
            const aidKey = unit.mem.aidFxKey = `blaze2:aid:${unit.id}:${unit.mem.aidFxSeq = (unit.mem.aidFxSeq ?? 0) + 1}`;
            battle.fx('ofx', { x: t.x, y: t.y, id: unit.id, on: t.id, name: 'blaze2_skill_01_hit_range', dur: num(bb.max_duration, 20), key: aidKey });
          },
        }),
        skchr_blaze2_2: () => ({
          kind: 'duration',
          mods: mods({ atkPct: num(bb.atk), batPct: batPct(bb.base_attack_time, chess) }),
          targeting: skillRange(chess, def, { maxTargets: Math.max(1, num(bb['attack@max_target'], 3)) }),
          attack: {
            onEachHit({ unit, target }) {
              if (target && target.side === 'enemy') unit.mem.blazeTiles?.add(Math.round(target.y) * COLS + Math.round(target.x));
            },
          },
          onStart({ unit }) { unit.mem.blazeTiles = new Set(); unit.mem.blazeAcc2 = 0; },
          onAttack({ battle, unit }) { battle.loseHp(unit, unit.s.maxHp * num(bb['attack@hp_ratio']), { source: unit }); },
          onEnd({ unit }) { unit.mem.blazeTiles = null; },
        }),
      }),
      skill: {
        kind: 'ammo', ammo: num(bb['attack@trigger_time'], 18),
        mods: mods({ atkPct: num(bb.atk), batPct: batPct(bb.base_attack_time, chess) }),
        targeting: skillGrid(chess, def) ? { rangeGrid: skillGrid(chess, def) } : undefined,
        attack: {
          splashRadius: BLAZE_S3_SPLASH,
          // the fire of each landed bolt (the screen rings splash attacks by sub-profession; 本源术师 is not one): once
          // per attack at the main target / its spot — from the profile it was fired with, so the last bolt too
          onHit({ battle, unit, target, x, y }) {
            battle.fx('splash', { x, y, ...(target && target.alive ? { id: target.id } : {}), src: unit.id, r: BLAZE_S3_SPLASH, element: 'burn' });
          },
        },
        onStart({ unit }) { unit.mem.blazeAcc = 0; },
        onTick({ battle, unit, dt }) {
          if (!(lose > 0)) return;
          unit.mem.blazeAcc = (unit.mem.blazeAcc ?? 0) + dt;
          while (unit.mem.blazeAcc >= 1 && unit.alive) { // loop-cap: one-second step
            unit.mem.blazeAcc -= 1;
            battle.loseHp(unit, unit.s.maxHp * lose, { source: unit });
          }
        },
      },
      talents: [
        { install(battle, unit) { // 熔点引爆
          battle.on('elementBurst', (c) => {
            if (c.element !== 'burn' || !on(unit) || c.target.side !== 'enemy') return;
            // [CUSTOM 2026-12-06] (owner: "blaze alter has a fireball drop whenever the elemental burst fire procs … is that
            // the same in game?") no: blaze2_t_1 (buff_template_data) deals it with no effect — 'noHitFx', where the client
            // drew her running attack's hit on it (in S3 the falling flare); its own sound is the template's PlayAudio
            // fire_ep_break (battle.ON_CUSTOM_TRIGGER.fire_ep_break — p_imp_hcnsrfrbm), on the enemy, which was silent
            battle.fx('ofx', { x: c.target.x, y: c.target.y, id: unit.id, sfx: 'battle.ON_CUSTOM_TRIGGER.fire_ep_break' });
            elementHit(battle, unit, c.target, unit.s.atk * num(t0.ep_damage_scale), 'blazeMelt', 'burn', { tags: ['element', 'blazeMelt', 'noHitFx'] });
            // 绝处重燃: "倒地期间…无法被治疗" — the meltdown heal does not reach her while downed
            if (!unit.mem.downed) battle.heal(unit, unit, unit.s.maxHp * num(t0.hp_ratio), { self: true });
            // [CUSTOM] (owner's request 2026-11-03: no fallbacks) no fx: the game's 熔点引爆 (buff_template_holder
            // blaze2_t_1) has no effect of its own — the burn burst's state shows on the enemy; the generic blast is gone
          }, { owner: unit });
        } },
        { install(battle, unit) { // 绝处重燃
          battle.on('deploy', (c) => { if (c.unit === unit) unit.mem.downed = false; }, { owner: unit });
          battle.on('fatal', (c) => {
            if (c.unit !== unit || c.prevented || unit.mem.downed) return;
            c.prevented = true;
            unit.mem.downed = true;
            if (unit.skill?.active) unit.skill.end('downed');
            battle.releaseBlocked(unit);
            const dep = unit.deploySeq;
            // (fx only: the keys of this down's official effects, one pair per down)
            const fxDown = `blaze2:down:${unit.id}:${unit.mem.downFxSeq = (unit.mem.downFxSeq ?? 0) + 1}`, fxShield = `${fxDown}:shield`;
            let shieldFx = true;
            battle.addBuff(unit, {
              key: 'blaze2:downed', visible: true, shield: num(t1.dynamic), interval: 0.2,
              // ([CUSTOM 2026-12-21] noCast: her reborn mode has no skill — skills.js activate)
              flags: { disarm: true, noHeal: true, noCast: true },
              mods: mods({ hpRegenRatio: num(t1.hp_recovery_per_sec_by_max_hp_ratio), blockCnt: -99 }),
              onTick: ({ unit: u, buff }) => {
                // [CUSTOM] (fx only) the game ends the shield's effect (blaze2_t_2[reborn_state][vfx1]) once the shield is spent
                if (shieldFx && !(buff.shield > 0)) { shieldFx = false; battle.fx('ofx', { x: u.x, y: u.y, id: u.id, key: fxShield, stop: true }); }
                if (u.deploySeq !== dep || u.hp < u.s.maxHp - 1e-6) return;
                battle.removeBuff(u, buff);
                u.mem.downed = false;
                for (const e of battle.foesInRadius(u.x, u.y, NEARBY_RADIUS)) if (e.alive) battle.applyStatus(e, 'stun', { duration: num(t1.stun), source: u });
                // [CUSTOM] `form: null`: the client plays her Revive_End and stands again (render/units.js FORMS)
                // [CUSTOM] (owner's request 2026-11-03: no fallbacks) `nofx` (the fx stays for the form): the down effects
                // end, and her CauseStun ability plays its effect blaze2_revive_end_start (charpack char_1040_blaze2
                // CauseStun._effects) — the stuns show the game's buff_stun
                battle.fx('ofx', { x: u.x, y: u.y, id: u.id, key: fxDown, stop: true });
                if (shieldFx) battle.fx('ofx', { x: u.x, y: u.y, id: u.id, key: fxShield, stop: true });
                battle.fx('ofx', { x: u.x, y: u.y, id: u.id, name: 'blaze2_revive_end_start' });
                battle.fx('revive', { x: u.x, y: u.y, id: u.id, r: NEARBY_RADIUS, form: null, nofx: true });
              },
            });
            // [CUSTOM] `form: 'revive'`: the client plays her Revive_Begin, then Revive_Idle while she is down
            // [CUSTOM] (owner's request 2026-11-03: no fallbacks) `nofx` (the fx stays for the form): the game's down
            // state shows blaze2_revive_buff (buff_template_holder blaze2_t_2 → blaze2_t_2[reborn_state]) and, while its
            // shield holds, blaze2_revive_buff_03 ([reborn_state][vfx1], finished as the shield runs out)
            battle.fx('downed', { x: unit.x, y: unit.y, id: unit.id, form: 'revive', nofx: true });
            battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'blaze2_revive_buff', key: fxDown });
            battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'blaze2_revive_buff_03', key: fxShield });
          }, { owner: unit, priority: -50 });
        } },
      ],
      install(battle, unit) {
        burstDamageUp(battle, unit, num(tb.damage_scale));
        burstSpUp(battle, unit, 'blaze2:module', num(tm.sp_recovery_per_sec));
        if (sid === 'skchr_blaze2_2') whileOn(battle, unit, AURA_IV, () => burnTiles(battle, unit));
        if (sid && sid !== 'skchr_blaze2_3') return;
        // S3: each hit of her skill attack (main and splash) on an enemy in a burn burst deals the bonus first (PRTS 备注);
        // a splash victim's bonus stays splash damage (the client draws the attack's falling flare on the main target only).
        // Gated on the attack's own isSkill (captured when the bolt was fired), not on the live skill: her bolts land after
        // the last bullet's end('ammo') / an early end (downed), and those still carry it. Only S3 runs here (sid gate).
        battle.on('hit', (c) => {
          const d = c.dmg, t = c.target;
          if (c.source !== unit || !d.isAttack || !d.isSkill || d.cancel) return;
          // ([CUSTOM 2026-12-06] 'noHitFx': blaze2_s_3[additional_damage] has no hit effect — her flare's own hit is the attack's)
          if (t.side === 'enemy' && t.alive && t.findBuff('burnBurst')) elementHit(battle, unit, t, unit.s.atk * num(bb['attack@atk_scale']), 'blazeBurn', 'burn', { tags: ['element', 'blazeBurn', 'noHitFx'], ...(d.isSplash ? { isSplash: true } : {}) });
        }, { owner: unit });
        const maxAmmo = num(bb['attack@trigger_time'], 18);
        battle.on('elementBurst', (c) => { // S3: burn bursts refill ammo, up to the skill's ammo
          const sk = unit.skill;
          if (c.element !== 'burn' || !sk?.active || sk.kind !== 'ammo' || !on(unit)) return;
          const n = Math.min(num(bb.ammo_recover), maxAmmo - sk.ammoLeft);
          if (n > 0) sk.addAmmo(n);
        }, { owner: unit });
      },
    };
  },
};
