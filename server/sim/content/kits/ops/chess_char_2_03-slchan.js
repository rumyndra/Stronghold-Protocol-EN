// server/sim/content/kits/ops/chess_char_2_03-slchan.js — 崖心 (char_173_slchan) kit, tier 2 (hidden).
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.

import { num, talentBb, traitBb, enemiesInGrid, toggleBuff, skillBbOf } from '../shared/tier1.js';

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 2_03 崖心 (hidden) 束缚链: up to max_target enemies in the large front grid are dragged (force 1 = 中力; Battle.pullToFront:
  // the official 力度 − 重量 pull — weight ≤ 1 all the way in front of her, 2 a third of the way, 3 barely, ≥ 4 not at all),
  // take atk_scale × ATK true damage and are stunned `stun` s. 雪境猎手: ATK/DEF +atk/+def while not blocking.
  // Elite module (HOK-X, trait value/dist): dragged enemies take `value` arts per `dist` tiles travelled.
  // Both skills' abilities pick by DIST_TO_SOURCE_DES (selector _postFilter 10, charpack skchr_slchan_1/_2): the
  // farthest enemies first (until r282: her normal priority).
  // Alternate S1 钩索 (AUTO, "下次攻击"): the next attack (ability damageType 2: arts; until r282 an instant true-damage
  // hit) is atk_scale × ATK on the farthest enemy in range and drags it `force` (projectile_slchan_s1).
  chess_char_2_03_a: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const tb = traitBb(chess);
    const force = num(bb.force, 1);
    const chainProj = chess?.skill?.skillId === 'skchr_slchan_1' ? 'projectile_slchan_s1' : 'projectile_slchan_s2';
    const drag = (battle, unit, e, f) => {
      const moved = battle.pullToFront(e, unit, f);
      if (moved > 0 && num(tb.value) > 0) {
        battle.dealDamage(unit, e, { amount: num(tb.value) * moved / Math.max(0.01, num(tb.dist, 1)), type: 'arts', isSkill: true, canDodge: false, tags: ['drag'] });
      }
      return moved;
    };
    const b1 = skillBbOf(chess, 'skchr_slchan_1');
    return {
      skills: {
        skchr_slchan_1: {
          kind: 'instant',
          targeting: { priority: 'farthest' },
          attack: {
            dmgType: 'arts', atkScale: num(b1.atk_scale, 1), projectile: 'projectile_slchan_s1',
            onHit({ battle, unit, target }) { if (target && target.alive && target.side === 'enemy') drag(battle, unit, target, num(b1.force, 1)); },
          },
        },
      },
      skill: {
        kind: 'instant',
        onStart({ battle, unit }) {
          const foes = enemiesInGrid(battle, unit, def?.skill?.rangeGrid ?? null, { n: Math.max(1, Math.floor(num(bb.max_target, 1))), farthestFirst: true });
          for (const e of foes) {
            drag(battle, unit, e, force);
            // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the game's own chain, not the generic pull streak: the
            // skill's ability fires projectile_slchan_s2 (bindings skills.skchr_slchan_2; S1's projectile_slchan_s1) — its
            // chain flight slchan_skill_01_trail + slchan_skill_0N_line, its hit slchan_skill_0N_hit / slchan_skill_01_buff
            // on the enemy (the enemy's slide is its 'displace')
            battle.fx('shot', { x: e.x, y: e.y, id: unit.id, proj: chainProj, to: e.id });
            if (!e.alive) continue;
            battle.dealDamage(unit, e, { amount: unit.s.atk * num(bb.atk_scale), type: 'true', isSkill: true, tags: ['skill'] });
            if (e.alive) battle.applyStatus(e, 'stun', { duration: num(bb.stun), source: unit });
          }
        },
      },
      talents: [{ install(battle, unit) {
        if (num(t.atk) || num(t.def)) toggleBuff(battle, unit, 'slchan:hunter', () => unit.blocking.length === 0, { atkPct: num(t.atk), defPct: num(t.def) });
      } }],
    };
  },
};
