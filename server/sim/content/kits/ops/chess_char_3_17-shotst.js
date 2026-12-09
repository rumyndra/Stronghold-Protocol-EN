// server/sim/content/kits/ops/chess_char_3_17-shotst.js — 流星 (char_126_shotst) kit, tier 3.
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.

import { finalScale } from '../shared/tier1.js';
import { num, defOf, talentBb, altSkills, instantKindOf, textCount } from '../shared/tier3.js';

export default {
  // ---- 3_17 流星 · 速射手 — S2 碎甲击·扩散: at once an attack of ATK% phys on ≤5 enemies in range + DEF shred for `duration` s;
  //      空射专精: ×atk_scale vs flying (stacks with the module fly bonus)
  chess_char_3_17_a: (bb, chess, def) => {
    const d = defOf(chess, def);
    const t0 = talentBb(d, 0);
    const n = textCount(d.skill?.description, /至多(\d+)个/, 5, 'at-most');
    const flyMul = (unit, t) => (t.isFlying ? (unit.profile.flyScale ?? 1) * num(t0.atk_scale, 1) : 1);
    return {
      trait: { dmgMul: (battle, unit, target) => flyMul(unit, target) },
      // [CUSTOM 2026-11-20] (owner: "Meteor's s2 feels wrong") the game's own S2 is an attack: its ability
      // (_bindings.json skills.skchr_shotst_2) plays the Attack clip and fires projectile_shotst_s2 at the targets — the
      // damage and the DEF shred land as each shot arrives. It used to deal them all at once as the skill started, before
      // any shot left, with the generic arrows flying afterwards.
      skill: {
        kind: 'instant',
        targeting: { maxTargets: n },
        attack: {
          atkScale: num(bb.atk_scale, 1), maxTargets: n, projectile: 'projectile_shotst_s2',
          onHit({ battle, unit, target }) {
            if (target && target.alive && target.side === 'enemy') battle.addBuff(target, { key: 'skill:shotst_shred', duration: num(bb.duration, 5), refresh: 'extend', mods: { defMul: finalScale(bb.def) }, source: unit, visible: true });   // shotst_s_2 DEF FINAL_SCALER
          },
        },
      },
      // S1 碎甲击: next attack ×atk_scale (fly × of the trait kept) and the target's DEF − for `duration` s
      skills: altSkills(chess, d, bb, {
        skchr_shotst_1: (s) => ({
          kind: instantKindOf(s),
          attack: {
            atkScale: num(s.bb.atk_scale, 1),
            onHit({ battle, unit, target }) {
              if (target && target.alive && target.side === 'enemy') battle.addBuff(target, { key: 'skill:shotst_shred', duration: num(s.bb.duration, 5), refresh: 'extend', mods: { defMul: finalScale(s.bb.def) }, source: unit, visible: true });   // shotst_s_1 DEF FINAL_SCALER
            },
          },
        }),
      }),
    };
  },
};
