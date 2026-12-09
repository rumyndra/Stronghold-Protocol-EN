// server/sim/content/kits/ops/chess_char_3_11-snhunt.js — 雪猎 (char_4211_snhunt) kit, tier 3.
// Conventions of the tier-3 kits: ../shared/tier3.js; kit contract and rules: ../README.md.

import {
  num, defOf, talentBb, traitBb, selectedId, altSkills, instantKindOf, alive, fx, textCount, enemiesOn,
} from '../shared/tier3.js';
import { hypot } from '../../../detmath.js';

/**
 * [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong sound") 风雪连弩 as the game plays it (data/assets.json
 * chars.char_4211_snhunt spine: Skill_2_Begin 0.167 s — its BeastOnAttack at 0, the 裂云兽 — then Skill_2_Loop 0.667 s
 * with two OnAttack events at 0.033 / 0.2, then Skill_2_End 0.333 s): one special bullet per OnAttack — each its own
 * shot (battle.ON_ABILITY_ON.skchr_snhunt_2, p_atk_sncrbw_h), projectile_chr_snhunt_02 (10 tiles/s, _proj.json mv) and
 * impact (ON_PROJECTILE_HIT.projectile_chr_snhunt_02) — and she casts the clips instead of attacking meanwhile. Before,
 * both hits rode one invisible projectile fired at the activation while a normal arrow (p_atk_sncrbw_n) went off in
 * the same tick, cutting the skill clip: the cast looked and sounded like her normal shot.
 * `shots`: s after the activation of each bullet; `clip`: the three clips' length (no attack meanwhile [ASSUMED: the
 * game's ability holds her attack for its clips, End included]); `speed`: the bullet's flight speed (tiles/s).
 */
export const SNHUNT_S2 = Object.freeze({ shots: Object.freeze([0.167 + 0.033, 0.167 + 0.2]), clip: 0.167 + 0.667 + 0.333, speed: 10 });

export default {
  // ---- 3_11 雪猎 · 猎手 — S2 风雪连弩: instant special-bullet double shot (higher vs non-moving targets), charges;
  //      裂云一击: the skill also sends 裂云兽 (ATK% phys + cold); 精锐 module HUN-X: reload from empty adds extra rounds
  //      S1 强力击·β型: next attack ×atk_scale (a normal shot: needs a round); 裂云兽 hits the enemy it is cast on
  chess_char_3_11_a: (bb, chess, def) => {
    const d = defOf(chess, def);
    const t0 = talentBb(d, 0);
    const tb = traitBb(d);
    const sel = selectedId(chess, d);
    const S2 = 'skchr_snhunt_2';
    const s1 = num(bb.atk_scale_1, 1), s2 = num(bb.atk_scale_2, s1);
    const charges = Math.max(1, Math.floor(num(d.skill?.maxCharges, num(bb.ct, 1))));
    const shots = textCount(d.skill?.description, /(\d+|[一二两三四五])连击/, 2, 'combo');
    const still = (e) => !!(e.blockedBy || e.s.flags.stun || e.s.flags.noMove || !e.moving);
    const extra = num(tb.extra_add, 0);
    return {
      skill: {
        kind: charges > 1 ? 'charges' : 'instant',
        onStart({ battle, unit }) {
          const t = enemiesOn(battle, unit, unit.rangeKeys, 1, unit.profile)[0] ?? null;
          unit.mem.snTarget = t;
          if (!t) return;
          // [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong sound") the skill's clips, not an attack
          // (SNHUNT_S2): no normal shot meanwhile (a disarm for their length — 锡人 / 波登可's casts), a wind-up still
          // before its strike is dropped
          battle.addBuff(unit, { key: 'snhunt:s2cast', duration: SNHUNT_S2.clip, flags: { disarm: true } });
          if (unit.swing && battle.time + 1e-9 < unit.swing.at) unit.swing = null;
          fx(battle, 'volley', unit, { target: t.id, skill: 'snhunt_2' });
          const seq = unit.deploySeq;
          // one bullet per OnAttack of Skill_2_Loop (`shots` of them — 两连击; the official clip has two events, more
          // follow the second one's spacing), each with its own shot / impact banks — [CUSTOM] (owner's report
          // 2026-11-03: her S2 had no sound) named for the client, the skill's shots being no attack events
          const at = (i) => SNHUNT_S2.shots[Math.min(i, SNHUNT_S2.shots.length - 1)] + Math.max(0, i - SNHUNT_S2.shots.length + 1) * (SNHUNT_S2.shots[1] - SNHUNT_S2.shots[0]);
          for (let i = 0; i < shots; i++) { // loop-cap: textCount combo
            battle.after(at(i), () => {
              // (nothing if she left, fell or was stunned meanwhile — the ability is cut [ASSUMED]; a fallen target: the
              // first enemy of her range now)
              if (!unit.alive || !unit.deployed || unit.deploySeq !== seq || !unit.canAct) return;
              const aim = unit.mem.snTarget?.alive ? unit.mem.snTarget : (enemiesOn(battle, unit, unit.rangeKeys, 1, unit.profile)[0] ?? null);
              if (!aim) return;
              battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, sfx: 'battle.ON_ABILITY_ON.skchr_snhunt_2' });
              battle.fx('shot', { x: aim.x, y: aim.y, id: unit.id, to: aim.id, proj: 'projectile_chr_snhunt_02', t: hypot(aim.x - unit.x, aim.y - unit.y) / SNHUNT_S2.speed });
              battle.addProjectile({
                from: unit, target: aim, speed: SNHUNT_S2.speed, visual: 'arrow', source: unit,
                onHit: ({ target }) => {
                  if (target) battle.fx('ofx', { x: target.x, y: target.y, id: unit.id, sfx: 'battle.ON_PROJECTILE_HIT.projectile_chr_snhunt_02' });
                  if (!target || !target.alive) return;
                  // [CUSTOM 2026-11-27] (owner: "fix the side bugs you found" — the 雪猎 audit's finding) 'noHitFx': this
                  // bullet's effects and sound are its own (the 'shot' above: snhunt_skill_02_hit; the named impact) — no
                  // ability hit of her attack: the client draws no normal-arrow hit on it, and it takes no impact sound of
                  // a normal arrow still in flight (audio.js 'dmg' 7th 2), which then rang early and the arrow landed mute
                  battle.dealDamage(unit, target, { amount: unit.s.atk * (still(target) ? s2 : s1), type: 'phys', isSkill: true, tags: ['skill', 'snhunt', 'noHitFx'] });
                },
              });
            }, { owner: unit });
          }
        },
      },
      skills: altSkills(chess, d, bb, {
        skchr_snhunt_1: (s) => ({ kind: instantKindOf(s), attack: { atkScale: num(s.bb.atk_scale, 1) } }),
      }),
      talents: [{ install(battle, unit) {
        battle.on('skillStart', (ctx) => {
          if (ctx.unit !== unit) return;
          // S2 aims its special bullets itself (mem.snTarget); another skill is cast on the enemy about to be shot
          const t = sel === S2 || sel == null ? unit.mem.snTarget : (enemiesOn(battle, unit, unit.rangeKeys, 1, unit.profile)[0] ?? null);
          if (!t || !t.alive) return;
          // ([CUSTOM 2026-11-27] 'noHitFx' as S2's bullets: projectile_chr_snhunt_animal has no hit effect, its impact is
          // the named bank below — no normal arrow's hit / impact sound on it)
          battle.dealDamage(unit, t, { amount: unit.s.atk * num(t0.atk_scale, 1), type: 'phys', isSkill: true, tags: ['talent', 'cloudbeast', 'noHitFx'] });
          if (t.alive) battle.applyStatus(t, 'cold', { duration: num(t0.cold, 3), source: unit });
          // [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong sound") with the 裂云兽's own impact
          // (battle.ON_PROJECTILE_HIT.projectile_chr_snhunt_animal, p_imp_cldltg) — the strike was silent
          fx(battle, 'strike', t, { src: unit.id, talent: 'snhunt_beast', sfx: 'battle.ON_PROJECTILE_HIT.projectile_chr_snhunt_animal' });
        }, { owner: unit });
      } }],
      install(battle, unit) {
        // special bullets (S2 only): the skill also fires while the magazine is empty (the attack loop cannot run then)
        if (sel === S2 || sel == null) {
          battle.on('tick', () => {
            const sk = unit.skill;
            // ([CUSTOM 2026-11-27] not while disarmed — her own S2 clips (SNHUNT_S2) included: a 2nd charge waits for them)
            if (!alive(unit) || !unit.canAct || !sk || !sk.ready || sk.opCooling || unit.s.flags.silence || unit.s.flags.disarm || (unit.trait.ammo ?? 1) > 0) return;
            if (battle.enemiesInKeys(unit.baseRangeKeys || unit.rangeKeys, unit, unit.profile).length) sk.activate('DEFAULT');
          }, { owner: unit });
        }
        if (extra > 0) {
          battle.on('tick', () => {
            const a = unit.trait.ammo ?? 0;
            if (unit.mem.prevAmmo === 0 && a === 1) unit.trait.ammo = Math.min(Math.max(1, unit.profile.ammoMax ?? 8), a + extra);
            unit.mem.prevAmmo = unit.trait.ammo;
          }, { owner: unit });
        }
      },
    };
  },
};
