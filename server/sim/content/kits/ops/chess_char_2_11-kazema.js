// server/sim/content/kits/ops/chess_char_2_11-kazema.js — 风丸 (char_4016_kazema) kit, tier 2.
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.

import { num, talentBb, traitBb, up, cheb, freeTileAround } from '../shared/tier1.js';

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 2_11 风丸 纸艺·双影: lose hp_ratio of current HP, ATK +atk, summon the <替身> (overrideTokenKey) on a free melee tile
  // around her for the skill's duration [ASSUMED lifetime]. 折纸生花: whenever a <替身> appears (the summon, and the
  // dollkeeper substitution) enemies on the 8 surrounding tiles take damage_scale × its ATK arts — air units too [ASSUMED:
  // no 对空 note on PRTS; the <替身> itself "可对空"].
  // Trait substitution: she fights with the <替身>'s stats (the engine already swaps in its HP; the kit swaps ATK/DEF
  // with flat deltas so %-buffs still apply). Elite module (PUM-X, trait atk): while substituted, ATK +atk.
  // S1 纸艺·迅击 (alt, attack SP): the next attack hits at atk_scale × ATK and she loses hp_ratio of her MAX HP (PRTS:
  // ten casts knock her out — the loss can be fatal and so sets off the <替身> substitution).
  chess_char_2_11_a: (bb, chess) => {
    const t = talentBb(chess, 0);
    const tb = traitBb(chess);
    const tokId = chess?.skill?.overrideTokenKey ?? (chess?.tokens ?? []).find((x) => /shadow|doll/.test(String(x))) ?? 'token_10022_kazema_shadow';
    const ds = num(t.damage_scale);
    const origami = (battle, src, atk) => {
      // [CUSTOM] (owner's request 2026-11-03: no fallbacks) on her own switch to the 替身 `nofx`: charpack char_4016_kazema
      // StandBorn plays kazema_birth_01_start there (sent below as fx 'ofx') with kazema_stand_damage, the burst itself
      // has no effect of its own. On S2's summoned <替身> the token's own effects draw it (bindings
      // chars.token_10022_kazema_shadow: kazema_birth_01_start for its talent kazema_standin[damage] — render/ofx/battle.js
      // keeps the generic blast off it)
      // ([CUSTOM 2026-12-06] its sound, the 替身's own talent bank, rings with the 'summon' fx: audio.js SUMMON_SFX)
      battle.fx('aoe', { x: src.x, y: src.y, radius: 1.5, id: src.id, skill: 'origami', ...(src.kind === 'op' ? { nofx: true } : {}) });
      if (!(ds > 0)) return;
      for (const e of battle.enemies) {
        if (!e.alive || e.hidden || e.s.flags.untargetable || cheb(src, e) > 1) continue;
        battle.dealDamage(src, e, { amount: atk * ds, type: 'arts', isSkill: true, canDodge: false, tags: ['talent'] });
      }
    };
    return {
      // PRTS 特性备注 「<替身>状态下可对空，由技能产生的召唤物不可对空」: the trait's <替身> state targets flyers (targeting.js
      // canTargetEnemy reads `dollHitsFly` with Unit.trait.doll); S2's summoned <替身> (a token with its own profile) does not
      trait: { dollHitsFly: true },
      skill: {
        kind: 'duration', mods: { atkPct: num(bb.atk) },
        onStart({ battle, unit }) {
          // DamageViaCurHpRatio _isUndeadable: the loss leaves at least 1 HP (until r281: skipped when it would go below 1)
          const loss = Math.min(unit.hp * num(bb.hp_ratio), unit.hp - 1);
          if (loss > 0) battle.loseHp(unit, loss, { source: unit });
          const tile = freeTileAround(battle, unit, (r, c) => battle.grid.canStand(r, c));
          if (!tile) return;
          const doll = battle.spawnToken(unit, tokId, tile[0], tile[1], {});
          if (!doll) return;
          unit.mem.doll = doll;
          battle.fx('summon', { x: doll.x, y: doll.y, id: doll.id, token: tokId });
          origami(battle, doll, doll.s.atk);
        },
        onEnd({ battle, unit }) {
          const d = unit.mem.doll;
          if (d && d.alive) battle.retreat(d, { reason: 'expired', permanent: true });
          unit.mem.doll = null;
        },
      },
      skills: {
        skchr_kazema_1: {
          kind: 'instant', attack: { atkScale: num(bb.atk_scale, 1) },
          onAttack({ battle, unit }) {
            const loss = unit.s.maxHp * num(bb.hp_ratio);
            if (loss > 0 && unit.alive) battle.loseHp(unit, loss, { source: unit, tags: ['skill'] });
          },
        },
      },
      talents: [{ install(battle, unit) {
        const bonus = num(tb.atk);
        battle.on('tick', () => {
          const sub = up(unit) && !!unit.findBuff('trait:substitute');
          if (sub && !unit.mem.kzSub) {
            unit.mem.kzSub = true;
            const ts = battle.tokenDef(tokId, unit)?.stats ?? null; // the owner's module variant (DESIGN §16)
            const mods = {};
            if (num(ts?.atk) > 0) mods.atkFlat = num(ts.atk) - unit.base.atk;
            if (ts && Number.isFinite(ts.def)) mods.defFlat = ts.def - unit.base.def;
            if (bonus > 0) mods.atkPct = bonus;
            battle.addBuff(unit, { key: 'kazema:doll', mods, tags: ['trait'] });
            // [CUSTOM] (owner's report 2026-11-03: her switch to the 替身 had no effect or sound) the official switch
            // (charpack char_4016_kazema StandBorn: anim Start_B — render/units.js FORMS —, cast effect
            // kazema_birth_01_start) and her talent's ability as the 替身 appears (bank battle.ON_ABILITY_START.
            // char_4016_kazema.T.1: p_skill_brightenswordborn)
            battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'kazema_birth_01_start', sfx: 'battle.ON_ABILITY_START.char_4016_kazema.T.1' });
            origami(battle, unit, unit.s.atk);
          } else if (!sub && unit.mem.kzSub) {
            unit.mem.kzSub = false;
            battle.removeBuff(unit, 'kazema:doll');
            // (the switch back's bank, kazema_switch2normal — b_char_set — rings with the dollkeeper's own 'swap' fx:
            // professions.js DOLL_SFX; [CUSTOM 2026-12-06] named here too, it rang twice)
          }
        }, { owner: unit });
      } }],
    };
  },
};
