// server/sim/content/kits/ops/chess_char_1_13-podego.js — 波登可 (char_258_podego) kit, tier 1.
// Conventions of the tier-1 kits: ../shared/tier1.js; kit contract and rules: ../README.md.

import { hypot } from '../../../detmath.js';
import {
  num, talentBb, moduleBb, up, enemiesInGrid, enemyInRange, installAura, spTimeBonus, makeZone, skillBbOf,
} from '../shared/tier1.js';

// =================================================================================================================
// tier-local constants that exist nowhere in data

/** Radius (tiles) of 波登可's spore cloud. No blackboard key; PRTS 波登可 备注 "孢子群范围半径为0.9，可对空". */
const SPORE_RADIUS = 0.9;
/**
 * [CUSTOM] (user report 2026-10-24) 孢子扩散 as the game plays it: her Skill clip throws the vial at its OnAttack event
 * (0.7 s, the clip's event in data/assets.json hits.Skill), and the vial — projectile_chr_podego_s2, _speed 10 tiles/s
 * (public/assets/ofx/_proj.json mv) — lands where its target stood, the spore field starting there (its
 * _effectsWhenReached podego_skill_02_range). Until now the cloud started the moment the skill did.
 */
const VIAL_THROW = 0.7, VIAL_SPEED = 10;
/** Her Skill clip's length (data/assets.json animations.Skill): she casts it instead of attacking meanwhile. */
const SKILL_CLIP = 1.1;

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 1_13 波登可 孢子扩散: a vial bursts on the current target into a projectile_delay_time s spore cloud (radius 0.9,
  // PRTS 备注, 可对空): enemies inside are 停顿 and lose their abilities (silence) and take atk_scale × ATK arts per second.
  // 园丁: every 【辅助】 operator on the field ATK +atk. Elite module (DEC-X): +sp_recovery_per_sec SP/s with an enemy in range.
  // Alternate S1 花香疗法: ATK +atk, normal attacks heal the most injured ally in range instead (ATK per attack). A heal
  // skill: DEFAULT fires it with an injured ally inside her initial range (research 03 §1.4) — also checked every tick,
  // since she is only "about to attack" with an enemy in range.
  chess_char_1_13_a: (bb, chess) => {
    const t = talentBb(chess, 0);
    const spBonus = num(moduleBb(chess).sp_recovery_per_sec);
    const dur = num(bb.projectile_delay_time, 5);
    const S1 = 'skchr_podego_1';
    return {
      skills: {
        [S1]: { kind: 'duration', heal: true, mods: { atkPct: num(skillBbOf(chess, S1).atk) }, attack: { dmgType: 'heal', heal: { mode: 'single' } } },
      },
      install(battle, unit) {
        if (unit.skill?.id !== S1) return;
        battle.on('tick', () => {
          const sk = unit.skill;
          if (!up(unit) || !unit.canAct || !sk.ready || sk.active || sk.opCooling || unit.s.flags.silence) return;
          if (battle.injuredAlliesInKeys(unit.baseRangeKeys || unit.rangeKeys, unit).length) sk.activate('DEFAULT');
        }, { owner: unit });
      },
      skill: {
        kind: 'instant',
        onStart({ battle, unit }) {
          const tgt = enemiesInGrid(battle, unit, null, { n: 1 })[0];
          const x = tgt ? tgt.x : unit.x + unit.fwd[1], y = tgt ? tgt.y : unit.y + unit.fwd[0];
          const atk = unit.s.atk;
          const seq = unit.deploySeq;
          // the cast: her Skill clip plays out with no attack cutting in (its official sound with it); then the vial
          battle.addBuff(unit, { key: 'podego:cast', duration: SKILL_CLIP, flags: { disarm: true } });
          battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, sfx: 'battle.ON_ABILITY_START.skchr_podego_2' });
          battle.after(VIAL_THROW, () => {
            if (!unit.alive || !unit.deployed || unit.deploySeq !== seq) return;
            const flight = hypot(x - unit.x, y - unit.y) / VIAL_SPEED;
            battle.fx('lob', { x, y, id: unit.id, proj: 'projectile_chr_podego_s2', t: flight });
            battle.after(flight, () => {
              battle.fx('ofx', { x, y, id: unit.id, sfx: 'battle.ON_PROJECTILE_REACH.projectile_chr_podego_s2' });
              cloud();
            }, { owner: unit });
          }, { owner: unit });
          const cloud = () => makeZone(battle, unit, {
            x, y, radius: SPORE_RADIUS, duration: dur, skill: 'spores', onPulse(b) {
              for (const e of b.foesInRadius(x, y, SPORE_RADIUS)) {
                if (e.s.flags.untargetable) continue;
                b.applyStatus(e, 'sluggish', { duration: 1.05, source: unit });
                b.applyStatus(e, 'silence', { duration: 1.05, source: unit });
                b.dealDamage(unit, e, { amount: atk * num(bb.atk_scale), type: 'arts', isSkill: true, canDodge: false, tags: ['dot', 'zone'] });
              }
            },
          });
        },
      },
      talents: [{ install(battle, unit) {
        const v = num(t.atk);
        if (v) installAura(battle, unit, { key: 'talent:podego', value: v, select: (a) => a.kind === 'op' && a.def.profession === 'SUPPORT', mods: { atkPct: v } });
        spTimeBonus(battle, unit, spBonus, () => enemyInRange(battle, unit));
      } }],
    };
  },
};
