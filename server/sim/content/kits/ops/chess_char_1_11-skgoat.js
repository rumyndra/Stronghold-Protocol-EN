// server/sim/content/kits/ops/chess_char_1_11-skgoat.js — 地灵 (char_183_skgoat) kit, tier 1 (hidden).
// Conventions of the tier-1 kits: ../shared/tier1.js; kit contract and rules: ../README.md.

import { num, talentBb, traitBb, skillBbOf } from '../shared/tier1.js';

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 1_11 地灵 (hidden) 攻击力强化·β型: ATK +atk. Elite 地质勘探: trait 停顿 +sluggish s (module trait 1.2 s included).
  chess_char_1_11_a: (bb, chess) => {
    const add = num(talentBb(chess, 0).sluggish);
    const s2 = skillBbOf(chess, 'skchr_skgoat_2');
    const iv = Math.max(0.1, num(s2.interval, 1.7)), slug = num(s2.sluggish, 0.8);
    const kit = {
      skill: { kind: 'duration', mods: { atkPct: num(bb.atk) } },
      skills: {
        // S2 流沙化 (skchr_skgoat_2): its Aura (removeBuffWhenTargetLeave) holds slow3_s_2[self] on her — abnormalFlags
        // DISARMED (停止攻击) — and slow3_s_2 on each enemy in her range, whose trigger (every `interval` s) gives it
        // 停顿 for `sluggish` s (CreateBuffById sluggish). Until r281 this skill was not in the kit (generic fallback).
        skchr_skgoat_2: {
          kind: 'duration', flags: { disarm: true },
          onStart({ unit }) { unit.mem.skgoatQuick = 0; },
          onTick({ battle, unit, dt }) {
            unit.mem.skgoatQuick = (unit.mem.skgoatQuick ?? 0) + (dt ?? 0);
            if (unit.mem.skgoatQuick + 1e-9 < iv) return;
            unit.mem.skgoatQuick -= iv;
            for (const e of battle.enemiesInKeys(unit.rangeKeys, unit, unit.profile)) if (e.alive) battle.applyStatus(e, 'sluggish', { duration: slug, source: unit });
          },
        },
      },
    };
    if (add > 0) kit.trait = { onHitStatus: { key: 'sluggish', duration: num(traitBb(chess).sluggish, 0.8) + add } };
    return kit;
  },
};
