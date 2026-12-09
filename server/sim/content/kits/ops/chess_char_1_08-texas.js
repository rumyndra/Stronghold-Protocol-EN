// server/sim/content/kits/ops/chess_char_1_08-texas.js — 德克萨斯 (char_102_texas) kit, tier 1.
// Conventions of the tier-1 kits: ../shared/tier1.js; kit contract and rules: ../README.md.

import { num, talentBb, enemiesInGrid, skillBbOf, RING1 } from '../shared/tier1.js';

/** 剑雨's repeat: [uc]skills.ab skchr_texas_2 `_triggerDelta` (s between its two hits). */
export const TEXAS_S2_REPEAT = 0.7667;
/**
 * [CUSTOM] (owner's report 2026-11-08: "texas s2's damage timing is off … we are missing the projectiles … a yellow streak
 * that drops onto the enemies, like a sword rain") the game's own timings of 剑雨 — [uc]skills.ab skchr_texas_2: its
 * Skill clip has no attack event, the ability fires after `_preDelay` 0.5 s; [uc]projectiles.ab projectile_sword_rain:
 * one sword per enemy, born after a random delay below `_randomDelayToBorn` 0.5 s, plays texas_skill_01_hit on its
 * target as it is born (_effectsToTargetWhenStart) and hits it as its `_lifeTime` 0.2 s ends (_alwaysHitTraceTargetInTheEnd).
 */
export const TEXAS_S2 = Object.freeze({ preDelay: 0.5, bornDelayMax: 0.5, life: 0.2, sword: 'texas_skill_01_hit',
  hit: 'battle.ON_PROJECTILE_HIT.projectile_sword_rain' });

/**
 * [CUSTOM] (owner's report 2026-11-13: "Texas shouldn't be attacking during her s2 animation") 剑雨's Skill clip
 * (char_102_texas, 2.167 s: data/assets.json spine animations; shared/allyAttackClips.js `s`): no attack while it plays —
 * her next attack waits for its end (the attack interval still counts down meanwhile: whichever ends later).
 */
export const TEXAS_S2_CLIP = 2.167;

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 1_08 德克萨斯 剑雨: +cost DP; every enemy around (skill grid) takes two hits of atk_scale × ATK arts, 0.7667 s apart, each
  // stunning `stun` s — air units too (PRTS 备注 "※可对空"). 战术快递: +cost initial DP. (Elite hidden runtime_cost −4
  // "首次部署时部署费用-4": the initial deployment is free in battle ⇒ no effect.)
  // Alternate S1 冲锋号令·γ型 (AUTO, no target): +cost DP at once. An AUTO skill keeps its normal rule in this mode
  // (research 03 §1.4: only MANUAL skills are converted by the trigger table) ⇒ it fires as soon as SP is full.
  chess_char_1_08_a: (bb, chess, def) => ({
    skills: {
      'skcom_charge_cost[3]': {
        kind: 'instant', trigger: 'SP_FULL',
        onStart({ battle, unit }) {
          const n = num(skillBbOf(chess, 'skcom_charge_cost[3]').cost);
          battle.addDp(unit.ownerId, n);
          battle.fx('dp', { x: unit.x, y: unit.y, n, id: unit.id });
        },
      },
    },
    skill: {
      kind: 'instant',
      onStart({ battle, unit }) {
        battle.addDp(unit.ownerId, num(bb.cost));
        battle.fx('dp', { x: unit.x, y: unit.y, n: num(bb.cost), id: unit.id });
        // (TEXAS_S2_CLIP) the clip holds her attacks: a swing not struck yet is cut, the next waits for the clip's end
        if (unit.swing && battle.time + 1e-9 < unit.swing.at) unit.swing = null;
        unit.atkCd = Math.max(unit.atkCd || 0, TEXAS_S2_CLIP);
        if (unit.atkCd === TEXAS_S2_CLIP) unit.atkCdFixed = true;   // [CUSTOM 2026-12-06] a clip at its own speed (Unit.markDirty)
        unit.skillAnimUntil = Math.max(unit.skillAnimUntil ?? -1, battle.time + TEXAS_S2_CLIP);
        const grid = def?.skill?.rangeGrid;
        const seq = unit.deploySeq;
        const here = () => unit.alive && unit.deployed && unit.deploySeq === seq;
        // each wave: the enemies around her then, one sword each (TEXAS_S2): born after its random delay (the falling
        // sword on its target, the game's texas_skill_01_hit), the hit — damage, stun, its sound — 0.2 s later. A
        // sword already falling still lands if she has left [ASSUMED: the game's projectile outlives its source].
        const wave = () => {
          if (!here()) return;
          const foes = grid ? enemiesInGrid(battle, unit, grid) : battle.foesInRadius(unit.x, unit.y, RING1).filter((e) => !e.s.flags.untargetable);
          for (const e of foes) {
            const born = battle.rng.range(0, TEXAS_S2.bornDelayMax);
            const fall = () => {
              if (!e.alive) return;
              battle.fx('ofx', { x: e.x, y: e.y, id: unit.id, on: e.id, name: TEXAS_S2.sword });
              battle.after(TEXAS_S2.life, () => {
                if (!e.alive) return;
                battle.fx('ofx', { x: e.x, y: e.y, id: unit.id, on: e.id, sfx: TEXAS_S2.hit });
                battle.dealDamage(unit, e, { amount: unit.s.atk * num(bb.atk_scale), type: 'arts', isSkill: true, tags: ['skill', 'noHitFx'] });
                if (e.alive) battle.applyStatus(e, 'stun', { duration: num(bb.stun), source: unit });
              });
            };
            if (born > 0) battle.after(born, fall); else fall();
          }
        };
        battle.after(TEXAS_S2.preDelay, wave, { owner: unit });
        battle.after(TEXAS_S2.preDelay + TEXAS_S2_REPEAT, wave, { owner: unit });
      },
    },
    talents: [{ install(battle, unit) {
      const n = num(talentBb(chess, 0).cost);
      if (n > 0) battle.on('battleStart', () => battle.addDp(unit.ownerId, n), { owner: unit });
    } }],
  }),
};
