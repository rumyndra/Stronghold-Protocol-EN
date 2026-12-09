// server/sim/content/kits/ops/chess_char_3_15-vodfox.js — 巫恋 (char_254_vodfox) kit, tier 3 (hidden).
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.

import { releaseSkillSummon } from '../../tokens.js';
import { num, defOf, talentBb, aura, altSkills } from '../shared/tier3.js';

export default {
  // ---- 3_15 巫恋 · 削弱者 (hidden) — S2 诅咒娃娃 "获得一个诅咒娃娃（最多可库存1个）": the doll is a hand piece the player
  //      places (user playtest #6; PRTS 卫戍协议/帮助); each cast gives one and the placed piece takes the field on its
  //      own tile (tokens.js releaseSkillSummon: not at the battle start; not placed ⇒ no doll); its token kit keeps the
  //      3×3 ATK/DEF aura (the token skill's bb) for 15 s; 溃败暗示: low-HP enemies fragile
  chess_char_3_15_a: (bb, chess, def) => {
    const d = defOf(chess, def);
    const t0 = talentBb(d, 0);
    const s1 = (chess?.skills ?? []).find((x) => x?.skillId === 'skchr_vodfox_1')?.bb ?? {};
    const tokenId = chess?.skill?.overrideTokenKey ?? (d.tokens || []).find((t) => /doll/.test(String(t))) ?? 'token_10006_vodfox_doll';
    return {
      skill: {
        kind: 'instant',
        onStart({ battle, unit }) { releaseSkillSummon(battle, unit, tokenId); },
      },
      // S1 (skchr_vodfox_1, 持续时间无限): vodfox_s_1 ATK MULTIPLIER +atk; 溃败暗示's damage bonus ×scale_delta_to_one
      // ("天赋的伤害加成提升至1.4倍": 1 + (damage_scale − 1) × 1.4). Until r282 this skill was not in the kit.
      skills: altSkills(chess, d, bb, {
        skchr_vodfox_1: (s) => ({ kind: 'toggle', trigger: 'SP_FULL', mods: { atkPct: num(s.bb.atk) } }), // AUTO: on when ready
      }),
      talents: [{ install(battle, unit) {
        aura(battle, unit, {
          key: 'talent:weak_fragile', side: 'enemy', tiles: () => unit.rangeKeySet, filter: (e) => e.hpRatio < num(t0.hp_ratio, 0.4),
          mods: () => ({ dmgTakenMul: unit.skill?.id === 'skchr_vodfox_1' && unit.skill.active
            ? 1 + (num(t0.damage_scale, 1) - 1) * num(s1.scale_delta_to_one, 1) : num(t0.damage_scale, 1) }), interval: 0.1,
        });
      } }],
    };
  },
};
