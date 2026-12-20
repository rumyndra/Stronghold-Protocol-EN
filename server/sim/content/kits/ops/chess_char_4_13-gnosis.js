// server/sim/content/kits/ops/chess_char_4_13-gnosis.js — 灵知 (char_206_gnosis) kit, tier 4.
// Conventions of the tier-4 kits: ../shared/tier4.js; kit contract and rules: ../README.md.

import { sortEnemyTargets } from '../../../targeting.js';
import {
  AURA, AURA_DUR, num, tbb, nationOf, enemiesOnRange, targetsInRange, whileDeployed, toggleBuff, skillActive, isSel,
  alt, instantKind, withDefaults,
} from '../shared/tier4.js';

/** Enemy leaders / elites (精英或领袖敌人). */
const isEliteEnemy = (e) => !!e && (e.isBoss || e.def?.rank === 'ELITE' || e.def?.rank === 'BOSS');

/**
 * [CUSTOM 2026-12-17] (owner: "Find every gnosis vfx sfx that isn't wired, and audit against game") 殊途同归's mark on each
 * 谢拉格 operator it reaches: the talent's buff gnosis_t_2[effect] (charpack char_206_gnosis.ab, gnosis_t_2_buff's wrapped
 * ability) carries overrideEffectKey `common_ resistance_01`, held while the buff holds. One mark per operator however
 * many 灵知 reach it (同名效果不叠加): battle → ally id → the ids of the 灵知 holding it.
 */
const RESIST_MARK = 'common_ resistance_01';

/**
 * [CUSTOM 2026-12-17] (owner: "Fix both") S3's FinalAttack strikes on the OnAttack of its End clip, Skill_4_End (his
 * model: char_206_gnosis, hits Skill_4_End [0.433]; [uc]skills.ab skchr_gnosis_3: begin / loop / end Skill_4_Begin /
 * _Loop / _End, FinalAttack _waitForAttackEvent, _maxAnimScale 1): game s after the skill ends.
 */
export const S3_FINAL_AT = 0.433;
const resistHolders = new WeakMap();
const markKey = (a) => `gnosis:resist:${a.id}`;

export default withDefaults({
  // ===== 灵知 (underminer) S2 零度爆发 — charges: 130 % arts + cold to all in range, charged ⇒ 2nd cold; 坚冰 / 殊途同归
  //       S1 高速思考 (next attack: 2 × 135 %/150 % arts); S3 失温症 (ASPD up, 2 targets — unfrozen first; frozen enemies
  //       in range stay frozen until the skill ends, then take 300 %/400 % arts and thaw); module UMD-Y (一号项目模型):
  //       +0.25 SP/s while an elite / leader enemy is in range
  chess_char_4_13_a: (bb, chess, def) => {
    const t0 = tbb(def, 0), t1 = tbb(def, 1);
    const tb = def.traitBb || {};
    const S3 = isSel(def, 'skchr_gnosis_3');
    const frozen = (e) => !!e.findBuff('freeze');
    return {
      skills: alt(def, {
        skchr_gnosis_1: () => ({ kind: instantKind(def), attack: { atkScale: num(bb.atk_scale, 1.35), hits: 2 } }),
        skchr_gnosis_3: () => ({
          kind: 'duration',
          mods: { aspd: num(bb.attack_speed) },
          targeting: { maxTargets: Math.max(1, Math.floor(num(bb.max_target, 2))) },
          onStart({ battle, unit }) { unit.mem.hypothermia = new Set(); battle.fx('coldWind', { x: unit.x, y: unit.y, id: unit.id }); },
          onTick({ battle, unit, skill }) {
            const H = unit.mem.hypothermia;
            if (!H) return;
            // 范围内所有敌人的冻结延长至技能结束
            for (const e of enemiesOnRange(battle, unit)) {
              const f = e.findBuff('freeze');
              if (!f) continue;
              H.add(e.id);
              if (f.timeLeft < skill.timeLeft) { f.timeLeft = skill.timeLeft; f.duration = Math.max(f.duration, skill.timeLeft); }
            }
          },
          onEnd({ battle, unit, reason }) {
            const H = unit.mem.hypothermia;
            unit.mem.hypothermia = null;
            if (!H || reason === 'death' || !unit.alive) return;
            // 技能结束时对所有冻结的敌人造成N%的法术伤害并结束冻结 (the frozen enemies of her range)
            const list = enemiesOnRange(battle, unit).filter(frozen);
            for (const id of H) { const e = battle.unitById(id); if (e && e.alive && frozen(e) && !list.includes(e)) list.push(e); }
            // [CUSTOM 2026-12-17] (owner: "Find every gnosis vfx sfx that isn't wired, and audit against game" → "Fix
            // both") the game's FinalAttack (gnosis_s_3 ON_SKILL_FINISH: InterruptCharacterAttack, TriggerAbility) waits
            // for its attack event (_waitForAttackEvent): the OnAttack of the skill's End clip Skill_4_End, S3_FINAL_AT in
            // — so it strikes then, not as the skill ends. Meanwhile the enemies it will shatter stay frozen (the freeze
            // holder c2e_freeze[holder] lasts until FinalAttack's gnosis_s_3[clear_freeze] ends it) and his own attack
            // waits (the interrupted attack)
            for (const e of list) { const f = e.findBuff('freeze'); if (f && f.timeLeft < S3_FINAL_AT + 0.05) { f.timeLeft = S3_FINAL_AT + 0.05; f.duration = Math.max(f.duration, f.timeLeft); } }
            if (!(unit.atkCd >= S3_FINAL_AT)) { unit.atkCd = S3_FINAL_AT; unit.atkCdFixed = true; }   // (a fixed wait: no interval rescale)
            battle.after(S3_FINAL_AT, () => {
              if (!unit.alive) return;
              const hit = list.filter((e) => e.alive && frozen(e));
              for (const e of hit) {
                // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the game's FinalAttack hit (skchr_gnosis_3 ability
                // FinalAttack, bindings hit gnosis_skill_03_end_hit) on each frozen enemy it shatters
                // [CUSTOM 2026-12-17] (owner: "Find every gnosis vfx sfx that isn't wired, and audit against game") with
                // its sound: FinalAttack's active buff gnosis_s_3[clear_freeze] on each enemy it hits has the audioSignal
                // gnosis_s_3_final_attack → battle.ON_BUFF_START.gnosis_s_3_final_attack (p_skill_iceprickexplo)
                battle.fx('ofx', { x: e.x, y: e.y, id: unit.id, on: e.id, name: 'gnosis_skill_03_end_hit', sfx: 'battle.ON_BUFF_START.gnosis_s_3_final_attack' });
                battle.dealDamage(unit, e, { amount: unit.s.atk * num(bb.atk_scale, 3), type: 'arts', isSkill: true, tags: ['skill', 'shatter', 'noHitFx'] });   // (its hit is gnosis_skill_03_end_hit alone)
                if (e.alive) battle.removeStatus(e, 'freeze');
              }
              // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the burst at her is the game's own: FinalAttack's cast
              // gnosis_skill_03_end (bindings skchr_gnosis_3 cast, start event 4: its attack event) — the iceSpike fx
              // stays, drawing nothing
              // ([CUSTOM 2026-12-17] and FinalAttack's own sound as it goes off — skchr_gnosis_3's extra ability 0:
              // battle.ON_ABILITY_ON.skchr_gnosis_3.extra.0, p_skill_iceprickend)
              battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'gnosis_skill_03_end', sfx: 'battle.ON_ABILITY_ON.skchr_gnosis_3.extra.0' });
              battle.fx('iceSpike', { x: unit.x, y: unit.y, id: unit.id, n: hit.length, nofx: true });
            }, { owner: unit });
          },
        }),
      }),
      install(battle, unit) {
        if (S3) {
          // 优先攻击未冻结的单位 (while S3 runs)
          battle.on('beforeAttack', (c) => {
            if (c.attacker !== unit || !skillActive(unit)) return;
            const cands = battle.enemiesInKeys(unit.rangeKeys, unit, c.profile);
            for (const e of battle.blockedTargets(unit, c.profile)) if (!cands.includes(e)) cands.push(e); // DESIGN §20.3
            if (cands.length <= 1) return;
            sortEnemyTargets(battle, unit, cands, c.profile?.priority ?? null);
            const n = Math.max(1, Math.floor((c.profile?.maxTargets || 1) + unit.s.maxTargets));
            c.targets = [...cands.filter((e) => !frozen(e)), ...cands.filter(frozen)].slice(0, n);
          }, { owner: unit, priority: 5 });
        }
        // [CUSTOM] (owner's report 2026-11-03: S2's charge sounds did not play) gnosis_s_2[eff_cond]: a first stored charge
        // starts gnosis_s_2[effect1] (its audioSignal gnosis_s_2[audio1] → p_skill_iceprickbuff2), the second effect2
        // (gnosis_s_2[audio2] → p_skill_iceprickbuff1) — the client's sounds as the count rises
        if (unit.skill?.kind === 'charges' && (unit.skill.maxCharges ?? 1) > 1) {
          let last = unit.skill.charges | 0;
          whileDeployed(battle, unit, 0.1, () => {
            const c = unit.skill.charges | 0;
            if (c > last) battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, sfx: c >= 2 ? 'battle.ON_BUFF_START.gnosis_s_2[audio2]' : 'battle.ON_BUFF_START.gnosis_s_2[audio1]' });
            last = c;
          });
        }
        const sp = num(tb.sp_recovery_per_sec, 0); // module UMD-Y
        if (sp > 0) whileDeployed(battle, unit, 0.1, () => toggleBuff(battle, unit, 'gnosis:module', enemiesOnRange(battle, unit).some(isEliteEnemy), { spRecoveryFlat: sp }));
      },
      skill: {
        kind: (def.skill?.maxCharges ?? 1) > 1 ? 'charges' : 'instant',
        onStart({ battle, unit, skill }) {
          const charged = skill.maxCharges > 1 && skill.charges + 1 >= skill.maxCharges; // cast with every charge stored
          // [CUSTOM 2026-11-27] (owner: "gnosis and viviana: audit the ambiguity against his code in game install, verify
          // whether they are exceptions or the charged effect actually consumes the minimum sp") every cast empties the SP,
          // charged or not — verified in the EN client: skchr_gnosis_2 ([uc]skills.ab) carries the during-skill buff
          // gnosis_s_2_enhance_judge, whose ON_BUFF_START (config/buff_template_holder.ab) is
          //   IfElse(CompareCharSkillAvailableCnt GE 2 → gnosis_s_2_enhance_mask + SwitchMode 2; else SwitchMode 1),
          //   ClearCharacterSp (BUFF_OWNER), FinishBuffsById gnosis_s_2[effect1] / [effect2]
          // — ClearCharacterSp sits after the IfElse, on both branches (Nodes.ClearCharacterSp._ReduceSpToZero applies
          // Modifier.NewSp(−Entity.sp)); the engine's own CastSkill.DoCast only takes ReduceSp(SkillData.spCost)
          skill.charges = 0;
          skill.sp = 0;
          unit.mem.gnosisCharged = charged;
          battle.fx('frostNova', { x: unit.x, y: unit.y, id: unit.id, charged });
        },
        // [CUSTOM 2026-12-19] (owner: "does gnosis s2 have a wind up? and does it work as intended?" → "yes") the burst is
        // the skill's own attack ability (skchr_gnosis_2, [uc]skills.ab: an attack on every target in range — the skill
        // moves him to its mode for the one cast, shared/skillAttackModes.js [2, 0, 1]): his Skill_2 (1.167 s, its
        // OnAttack at 0.433 — shared/allyAttackClips.js s[1]) played to his attack interval (FROM_ATTACK_SPEED, [0.1, −1]),
        // the burst on its strike (≈ 0.6 s at his 1.6 s), in place of an attack (skills.js activate: a SKILL-state cast
        // goes off now, the attack cooldown given back after). It landed at the press, beside his normal attacks. No
        // projectile (the ability fires none); the hit's sound is the ability's (public/js/audio.js OFFICIAL_SKILL_ATTACK)
        attack: {
          dmgType: 'arts', atkScale: num(bb.atk_scale, 1.3), allInRange: true, projectile: 'none', tags: ['skill', 'burst', 'noHitFx'],
          onEachHit({ battle, unit, target }) {
            if (!target.alive) return;
            battle.applyStatus(target, 'cold', { duration: num(bb.cold, 2.5), source: unit });
            if (unit.mem.gnosisCharged && target.alive) battle.applyStatus(target, 'cold', { duration: num(bb.cold, 2.5), source: unit });
          },
        },
      },
      talents: [
        { install(battle, unit) { // 坚冰: attacks chill 1 s; cold enemies in range fragile 25 %, frozen 50 %
          battle.on('damaged', (c) => {
            // ([CUSTOM 2026-12-19] not S2's burst, now an attack of its own: its cold is the skill's — one layer, two charged —
            // as before; the talent's on top would freeze every enemy it hits [ASSUMED: the game's 坚冰 leaves it too])
            if (c.source === unit && c.dmg?.isAttack && !c.dmg.isSplash && !c.dmg.tags?.includes('burst') && c.target.side === 'enemy' && c.target.alive) battle.applyStatus(c.target, 'cold', { duration: num(t0.cold, 1), source: unit });
          }, { owner: unit });
          whileDeployed(battle, unit, 0.1, () => {
            for (const e of enemiesOnRange(battle, unit)) {
              const f = e.s.flags;
              const m = f.freeze ? num(t0.damage_scale_freeze, 1.5) : f.cold ? num(t0.damage_scale_cold, 1.25) : 0;
              // 同名效果取最高: one 坚冰 per enemy, the strongest — two 灵知 (a pair / 联防 partner's copy) never compound
              if (m) battle.applyStrongest(e, 'gnosis:fragile', { duration: 0.15, value: m, mods: (v) => ({ dmgTakenMul: v }), source: unit });
            }
          });
        } },
        { install(battle, unit) { // 殊途同归: 10 s after deployment every 谢拉格 operator gains 抵抗 (negative status durations ×0.5)
          // engine `resist` status (applied before a new status lands, so a longer one already running is never
          // shortened; 同名效果不叠加: several 灵知 — or 流明's 抵抗 — never compound)
          const value = Math.min(1, Math.max(0, -num(t1.one_minus_status_resistance, -0.5)));
          // [CUSTOM 2026-12-17] (owner: "Find every gnosis vfx sfx that isn't wired, and audit against game") the game's
          // talent (charpack char_206_gnosis.ab): its buff gnosis_t_2 fires once after the interval and starts the infinite
          // ability gnosis_t_2_buff — its ON_ABILITY_START bank battle.ON_ABILITY_START.char_206_gnosis.T.2
          // (p_skill_iceprickbuff) as it starts, its cast effect gnosis_beidong_buff (events 2 → 3, not one-shot) held on
          // him from then on, and on each 谢拉格 operator its buff's mark (RESIST_MARK)
          let started = false;
          const held = new Set();   // the operators this 灵知 marks
          const holders = () => { let m = resistHolders.get(battle); if (!m) resistHolders.set(battle, (m = new Map())); return m; };
          const release = (a) => {
            const m = holders(), s = m.get(a.id);
            held.delete(a.id);
            if (!s) return;
            s.delete(unit.id);
            if (!s.size) { m.delete(a.id); battle.fx('ofx', { x: a.x, y: a.y, id: unit.id, key: markKey(a), stop: true }); }
          };
          whileDeployed(battle, unit, AURA, () => {
            if (battle.time - unit.deployedAt < num(t1.interval, 10) - 1e-9 || !(value > 0)) return;
            if (!started) {
              started = true;
              battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'gnosis_beidong_buff', key: `gnosis:t2:${unit.id}`, sfx: 'battle.ON_ABILITY_START.char_206_gnosis.T.2' });
            }
            for (const a of battle.allies(unit.ownerId)) {
              if (a.kind !== 'op' || nationOf(a) !== 'kjerag') continue;
              battle.applyStatus(a, 'resist', { duration: AURA_DUR, value, source: unit });
              if (held.has(a.id)) continue;
              held.add(a.id);
              const m = holders();
              const s = m.get(a.id) || new Set();
              // ([CUSTOM 2026-12-20] `marks`: the ring is the game's drawing of the 'resist' it gives — no icon of ours with it)
              if (!s.size) battle.fx('ofx', { x: a.x, y: a.y, id: unit.id, on: a.id, name: RESIST_MARK, key: markKey(a), marks: 'resist' });
              s.add(unit.id);
              m.set(a.id, s);
            }
            // (an operator gone from the field: its view takes its mark with it)
            for (const id of [...held]) { const a = battle.unitById(id); if (!a || !a.alive) release(a || { id, x: 0, y: 0 }); }
          });
          battle.on('death', (ctx) => {
            if (ctx.unit !== unit) return;
            if (started) battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, key: `gnosis:t2:${unit.id}`, stop: true });
            for (const id of [...held]) { const a = battle.unitById(id); release(a || { id, x: 0, y: 0 }); }
          }, { owner: unit });
        } },
      ],
    };
  },
});
