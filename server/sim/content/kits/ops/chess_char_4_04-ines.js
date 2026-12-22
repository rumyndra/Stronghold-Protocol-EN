// server/sim/content/kits/ops/chess_char_4_04-ines.js — 伊内丝 (char_4087_ines) kit, tier 4.
// Conventions of the tier-4 kits: ../shared/tier4.js; kit contract and rules: ../README.md.

import { bodyDist } from '../../../body.js';
import { canTargetEnemy } from '../../../targeting.js';
import { AURA, num, tbb, grid, enemiesOnRange, pulse, isSel, alt, instantKind, withDefaults } from '../shared/tier4.js';

export default withDefaults({
  // ===== 伊内丝 (agent) S2 暗夜无明 — stealth, +ATK, +1 DP & steal ASPD per attack; talents 影织 / 影哨
  //       S1 淬影突袭 (next attack: 3 s arts DoT 40 %/55 % ATK per s, not stacking, +2 DP); S3 独影归途 (passive: the
  //       first deployment leaves a 影哨 and retreats with the redeploy timer refreshed; every deployment: ATK up for
  //       the skill duration, the sentry is recalled through ≤ 4/5 enemies for 110 %/140 % phys, +1 DP per damage)
  chess_char_4_04_a: (bb, chess, def) => {
    const t0 = tbb(def, 0), t1 = tbb(def, 1);
    const tb = def.traitBb || {};
    const g = grid(def.skill?.rangeGrid);
    const step = num(bb['attack@steal_atk_speed'], 5), maxSteal = num(bb['attack@steal_atk_speed_max'], 50);
    const S3 = isSel(def, 'skchr_ines_3'), S2 = isSel(def, 'skchr_ines_2');
    const clearAspd = (battle, unit) => {
      for (const id of unit.mem.inesAspdVictims || []) { const e = battle.unitById(id); if (e) battle.removeBuff(e, `ines:aspd:${unit.id}`); }
      unit.mem.inesAspdVictims = [];
      unit.mem.inesAspd = 0;
      battle.removeBuff(unit, 'ines:aspdGain');
    };
    // 暗夜无明's steal of 5/6 ASPD from the enemy struck (ability ines_steal_attack_speed: up to steal_atk_speed_max in
    // all, kept until the skill ends — _finishTargetBuffWhenInvalid only, so what she took from an enemy that died stays)
    const steal = (battle, unit, target) => {
      const room = maxSteal - (unit.mem.inesAspd ?? 0);
      if (room <= 0) return;
      const s = Math.min(step, room);
      unit.mem.inesAspd = (unit.mem.inesAspd ?? 0) + s;
      const key = `ines:aspd:${unit.id}`;
      const cur = target.findBuff(key);
      battle.addBuff(target, { key, mods: { aspd: (cur?.mods?.aspd ?? 0) - s }, source: unit });
      if (!(unit.mem.inesAspdVictims ||= []).includes(target.id)) unit.mem.inesAspdVictims.push(target.id);
      battle.addBuff(unit, { key: 'ines:aspdGain', mods: { aspd: unit.mem.inesAspd } });
    };
    const s3Dur = num(def.skill?.duration, 11);
    // [CUSTOM 2026-12-06] 影哨's ring on her (ines_t_2[effect1] / [effect2]: ines_range_01, or ines_range_02 in her S2 mode),
    // `name` null: none — one at a time, under one key
    const ring = (battle, unit, name) => {
      const key = `ines:range:${unit.id}`;
      battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, key, stop: true });
      if (name) battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, on: unit.id, key, name });
    };
    // [CUSTOM] (owner's request 2026-11-03: no fallbacks) her 影哨 as the game draws it, not the generic summon burst: the
    // guard she leaves is projectile_chr_ines_guard (ability ines_emit_guard; _proj.json: attached, reached ines_label_01 /
    // ines_label_start_01 / ines_range_01, stop ines_skill_03_pulllabel_01) — its reached effects at the spot while it
    // stays (one sentry: the same key moves it)
    const sentryKey = (unit) => `ines:sentry:${unit.id}`;
    // ([CUSTOM 2026-12-06] owner: "i think she supposed to have a border around her attack range? check" — its ring is laid
    // the way she faced: projectile_chr_ines_guard _useSourceDirection, rangeId 2-2; `dir` turns ines_range_01, rotate
    // type FOUR_DIRECTION — it lay facing right whatever her facing)
    const placeSentry = (battle, unit) => battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, at: 'spot', key: sentryKey(unit),
      dir: unit.dir, name: ['ines_label_start_01', 'ines_label_01', 'ines_range_01'] });
    return {
      skills: alt(def, {
        skchr_ines_1: () => ({
          kind: instantKind(def),
          attack: {
            onHit({ battle, unit, target }) {
              // [CUSTOM 2026-12-06] (owner: "audit ines thoroughly against game install") skchr_ines_1's activeBuff
              // ines_s_1[damage] (buff_template_data): its ON_BUFF_START gives the DP (ModifyCost `cost`) and takes her ATK ×
              // bleed_atk_scale once (AssignAttributeToBB → bleed_value: a snapshot, not her ATK at each tick); it ticks at
              // firstTriggerInterval 0.9 s, then every 1 s (triggerInterval) for bleed_duration — 0.9 / 1.9 / 2.9 s. The DP
              // comes with the debuff, so only on a living enemy it lands on (it was given on every S1 hit before the check)
              if (!target || !target.alive || target.side !== 'enemy') return;
              battle.addDp(unit.ownerId, num(bb.cost, 2));
              const value = unit.s.atk * num(bb.bleed_atk_scale, 0.4);
              const dur = num(bb.bleed_duration, 3);
              // （不叠加）: a new one on a bleeding enemy extends it with the new snapshot (takeSnapshotWhenExtend)
              const b = battle.addBuff(target, { key: `ines:bleed:${unit.id}`, duration: dur + 1e-6, interval: 1, source: unit, visible: true, refresh: 'extend',
                data: { value },
                // ([CUSTOM 2026-12-06] owner: "fix them too" — its damage is the buff's, FixedValueDamage _attackType BUFF: no
                // skill damage, no attack)
                onTick: ({ unit: t, buff }) => battle.dealDamage(unit, t, { amount: buff?.data?.value ?? value, type: 'arts', isSkill: false, isAttack: false, tags: ['dot'] }) });
              if (b) {
                b.data.value = value;
                if (!b.data.started) { b.data.started = true; b._acc = 0.1; }   // (a new one: its first tick 0.9 s in)
              }
              // its effect on the enemy while it lasts (overrideEffectKey ines_skill_01_debuff_01)
              const fxKey = `ines:bleed:${unit.id}:${target.id}`;
              battle.fx('ofx', { x: target.x, y: target.y, id: unit.id, on: target.id, key: fxKey, stop: true });
              battle.fx('ofx', { x: target.x, y: target.y, id: unit.id, on: target.id, key: fxKey, name: 'ines_skill_01_debuff_01', dur: b ? b.timeLeft : dur });
            },
          },
        }),
        skchr_ines_3: () => ({
          kind: 'duration', duration: s3Dur, spCost: 0, spType: 'none', trigger: 'NEVER',
          onStart({ battle, unit }) {
            battle.addBuff(unit, { key: 'ines:s3', mods: { atkPct: num(bb.atk) }, visible: true });
            // [CUSTOM 2026-12-06] its ability's start sound (skchr_ines_3's 2nd ability, Normal: battle.ON_ABILITY_START.
            // skchr_ines_3.2 — p_atk_insasntback, the sentry called back); it was silent
            battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, sfx: 'battle.ON_ABILITY_START.skchr_ines_3.2' });
            // 立刻收回影哨: the sentry flies back to her and hits ≤ max_target enemies on its way (within
            // projectile_range of the segment, [ASSUMED] nearest to its start first)
            const recall = () => {
              const from = unit.mem.inesSentryAt;
              if (!unit.mem.sentry || !from) return;
              unit.mem.sentry = null;
              unit.mem.inesSentryAt = null;
              const ax = from.x, ay = from.y, bx = unit.x, by = unit.y;
              const L2 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
              const w = num(bb.projectile_range, 1.4);
              const hits = [];
              for (const e of battle.aliveEnemies()) {
                if (!canTargetEnemy(unit, e, { canHitFly: true })) continue;
                const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((e.x - ax) * (bx - ax) + (e.y - ay) * (by - ay)) / L2)) : 0;
                const d = bodyDist(e, ax + t * (bx - ax), ay + t * (by - ay));
                if (d <= w + 1e-9) hits.push({ e, t, d });
              }
              hits.sort((a, b) => a.t - b.t || a.d - b.d || a.e.id - b.e.id);
              const amount = unit.s.atk * num(bb.atk_scale, 1.1); // one projectile: ATK taken when it flies back
              // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the recall as the game draws it, not the generic beam:
              // ines_s_3 finishes the guard (its stop effect ines_skill_03_pulllabel_01 at the spot) and emits
              // projectile_chr_ines_guard_back from it — its hit ines_skill_03_label_hit_01 on each enemy struck, its reached
              // ines_skill_03_getlabel_01 / _getlabel_range_01 at her
              // [CUSTOM 2026-12-06] (owner: "audit ines thoroughly against game install") as the game flies it: the projectile
              // ([uc]projectiles projectile_chr_ines_guard_back: _speed 10 tiles/s) strikes each enemy as it passes it — the
              // hit lands at its place along the way, not all at the cast — and its flight (ines_skill_03_label_trail_01) is
              // drawn from the sentry to her (fx 'shot' from the spot; its reached effects as it arrives)
              const len = Math.sqrt(L2), speed = 10;
              battle.fx('ofx', { x: ax, y: ay, id: unit.id, key: sentryKey(unit), stop: true });
              battle.fx('ofx', { x: ax, y: ay, id: unit.id, at: 'spot', name: 'ines_skill_03_pulllabel_01' });
              battle.fx('shot', { x: bx, y: by, id: unit.id, proj: 'projectile_chr_ines_guard_back', fromX: ax, fromY: ay, t: len / speed });
              for (const { e, t } of hits.slice(0, Math.max(1, Math.floor(num(bb.max_target, 4))))) {
                battle.after(t * len / speed, () => {
                  if (!e.alive || !unit.alive) return;
                  // ([CUSTOM 2026-12-06] owner: "fix them too" — the projectile's AdvancedApplyDamage _attackType NORMAL: a normal
                  // attack's damage, not skill damage)
                  battle.dealDamage(unit, e, { amount, type: 'phys', isSkill: false, isAttack: true, tags: ['sentryRecall'] });
                  battle.fx('ofx', { x: e.x, y: e.y, id: unit.id, on: e.id, name: 'ines_skill_03_label_hit_01' });
                }, { owner: unit });
              }
            };
            // [CUSTOM 2026-12-22] (owner: "audit ines everything") 0.03 s in, not at the deployment: ines_s_3 ([uc]skills
            // skchr_ines_3 Normal) recalls it on its ON_BUFF_TRIGGER (EmitProjectileFromManagedProjectiles), triggerInterval
            // 0.03 with waitFirstTriggerInterval, once (triggerCnt 1) — and not if the buff has ended by then
            battle.after(0.03, () => { if (unit.alive && unit.deployed && unit.skill?.active) recall(); }, { owner: unit });
          },
          onEnd({ battle, unit }) { battle.removeBuff(unit, 'ines:s3'); },
        }),
      }),
      skill: {
        kind: 'duration',
        mods: { atkPct: num(bb.atk) },
        flags: { stealth: true },
        targeting: g ? { rangeGrid: g } : undefined,
        // [CUSTOM] (owner's request 2026-11-03: no fallbacks) `nofx`: the skill's own buff effects play — [uc]skills
        // skchr_ines_2 ines_s_2 → ines_skill_02_buff_01, ines_s_2[effect] → ines_skill_02_buff_02 (ofx skill())
        onStart({ battle, unit }) {
          clearAspd(battle, unit);
          battle.fx('stealth', { x: unit.x, y: unit.y, id: unit.id, nofx: true });
          // [CUSTOM 2026-12-06] (owner: "i think she supposed to have a border around her attack range? check") her ring
          // in her S2 mode: the mode's own 影哨 ability (charpack Modes/S2 Talents/2: ines_t_2) starts again in mode 1 —
          // ines_t_2[effect2], ines_range_02, the border of the S2 range; back to ines_range_01 as the skill ends
          ring(battle, unit, 'ines_range_02');
        },
        // [CUSTOM 2026-12-22] (owner: "audit ines everything") the DP and the ASPD steal are the skill buff's, per damage
        // she deals — ines_s_2 (buff_template_data): ON_OUTPUT_DAMAGE ModifyCost `cost`, ON_BEFORE_TARGET_APPLY_MODIFIER
        // IsDamage → ines_steal_attack_speed — not per attack fired (a shot whose target died on the way, or one dodged,
        // gave them): the install's 'damaged' handler, steal() below
        // [CUSTOM 2026-12-22] (owner: "audit ines everything") the DP and the ASPD steal are the skill buff's, per damage
        // she deals — ines_s_2 (buff_template_data): ON_OUTPUT_DAMAGE ModifyCost `cost`, ON_BEFORE_TARGET_APPLY_MODIFIER
        // IsDamage → ines_steal_attack_speed — not per attack fired (a shot whose target died on the way, or one dodged,
        // gave them): the install's 'damaged' handler
        onEnd({ battle, unit }) { clearAspd(battle, unit); if (unit.alive && unit.deployed) ring(battle, unit, 'ines_range_01'); },
      },
      talents: [
        { install(battle, unit) { // 影织: first damage on each enemy → bind 5 s + steal 90 ATK until it dies or Ines leaves
          // (ability ines_steal_atk _formulaType 2: the stolen ATK is a FINAL_ADDITION — after her % buffs; until r285 atkFlat)
          unit.mem.woven = new Set();
          unit.mem.atkVictims = [];
          const refresh = () => {
            unit.mem.atkVictims = unit.mem.atkVictims.filter((id) => battle.unitById(id)?.alive);
            const gain = Math.min(num(t0.steal_atk_max, Infinity), num(t0.steal_atk, 90) * unit.mem.atkVictims.length);
            if (unit.alive) { if (gain > 0) battle.addBuff(unit, { key: 'ines:atkGain', mods: { atkFinal: gain } }); else battle.removeBuff(unit, 'ines:atkGain'); }
          };
          battle.on('damaged', (c) => {
            const e = c.target;
            if (c.source !== unit || !unit.alive || e.side !== 'enemy' || c.type === 'element' || unit.mem.woven.has(e.id)) return;
            unit.mem.woven.add(e.id);
            if (!e.alive) return;
            const bound = battle.applyStatus(e, 'bind', { duration: num(t0.duration, 5), source: unit });
            battle.addBuff(e, { key: `ines:atkSteal:${unit.id}`, mods: { atkFinal: -num(t0.steal_atk, 90) }, source: unit });
            unit.mem.atkVictims.push(e.id);
            refresh();
            // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the talent's own bind effect on the enemy, not the generic
            // vanish: ines_t_1 creates ines_t_1[enemy][unmove] (overrideEffectKey ines_imprison_01, durationKey duration)
            // ([CUSTOM 2026-12-06] and its sound: the buff's audioSignal — battle.ON_BUFF_SHOW_EFFECT.ines_t_1[enemy][unmove],
            // p_imp_insasntie; it was silent)
            if (bound) battle.fx('ofx', { x: e.x, y: e.y, id: unit.id, on: e.id, name: 'ines_imprison_01', dur: num(t0.duration, 5), sfx: 'battle.ON_BUFF_SHOW_EFFECT.ines_t_1[enemy][unmove]' });
          }, { owner: unit });
          battle.on('death', (c) => {
            if (c.unit.side === 'enemy' && unit.mem.atkVictims.includes(c.unit.id)) refresh();
            if (c.unit !== unit) return;
            for (const id of unit.mem.atkVictims) { const e = battle.unitById(id); if (e) battle.removeBuff(e, `ines:atkSteal:${unit.id}`); }
            unit.mem.atkVictims = [];
            unit.mem.woven = new Set();
          }, { owner: unit });
        } },
        { install(battle, unit) { // 影哨: reveal + −30 % move speed in range; a sentry keeps it after she leaves (max 1)
          const mods = { moveMul: Math.max(0, 1 + num(t1.move_speed, -0.3)) };
          // priority 20: before 不屈's redeploy (death priority 10), whose deployment starts S3 and its recall
          battle.on('death', (c) => {
            if (c.unit !== unit || c.reason === 'expired') return;
            unit.mem.sentry = new Set(unit.baseRangeKeys || unit.rangeKeys || []);
            placeSentry(battle, unit);
          }, { owner: unit, priority: 20 });
          battle.every(AURA, () => {
            const set = new Set();
            if (unit.alive && unit.deployed) for (const k of unit.rangeKeys || []) set.add(k);
            if (unit.mem.sentry) for (const k of unit.mem.sentry) set.add(k);
            if (!set.size) return;
            for (const e of enemiesOnRange(battle, unit, set)) pulse(battle, e, `ines:sentry:${unit.id}`, mods, { flags: { reveal: true } });
          }, { owner: unit });
        } },
      ],
      install(battle, unit) {
        // [CUSTOM 2026-12-06] (owner: "audit ines thoroughly against game install") 影哨's own look on her while she is on the
        // field: ines_t_2 creates ines_t_2[effect1] (overrideEffectKey ines_range_01 — the ring her sentry also shows;
        // ines_range_02 only when the talent starts in her S2 mode, which a deployment never is) — not on S3's first
        // deployment (ines_t_2 finishes itself while ines_s_3[deck] is on her). (Registered before the S3 handler below:
        // on that first deployment `inesS3Placed` is still unset here)
        battle.on('deploy', (c) => {
          if (c.unit !== unit || c.move) return;
          if (S3 && !unit.mem.inesS3Placed) return;
          ring(battle, unit, 'ines_range_01');
        }, { owner: unit });
        battle.on('death', (c) => { if (c.unit === unit) ring(battle, unit, null); }, { owner: unit });
        if (S2) {
          // 暗夜无明 (ines_s_2): each damage she deals while it runs — +1 DP and the ASPD steal (see the skill)
          battle.on('damaged', (c) => {
            if (c.source !== unit || c.target.side !== 'enemy' || !(c.amount > 0) || c.type === 'element' || !unit.skill?.active) return;
            battle.addDp(unit.ownerId, num(bb.cost, 1));
            if (c.target.alive) steal(battle, unit, c.target);
          }, { owner: unit });
        }
        if (S3) {
          battle.on('deploy', (c) => {
            if (c.unit !== unit || c.move) return;
            if (unit.mem.inesS3Placed) {
              unit.skill.activate('deploy');
              return;
            }
            // 首次部署 only places a 影哨 and retreats; it is not a skill activation.
            // 立刻刷新再部署时间: redeploy as soon as its DP cost is affordable.
            unit.mem.inesS3Placed = true;
            battle.after(0, () => {
              if (!unit.alive || !unit.deployed) return;
              battle.retreat(unit, { reason: 'retreat' });
              unit.respawnAt = battle.time;
              placeSentry(battle, unit);
              // [CUSTOM 2026-12-06] its sound (skchr_ines_3's 1st ability, First: battle.ON_ABILITY_HIT.skchr_ines_3.1 —
              // p_imp_insasninsert, the sentry set down); it was silent
              battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, sfx: 'battle.ON_ABILITY_HIT.skchr_ines_3.1' });
            }, { owner: unit });
          }, { owner: unit });
          // where the talent's 影哨 stays (every leave but an expiry), for the recall of the next deployment
          // (priority 20: recorded before 不屈's redeploy at death priority 10 starts the next deployment's S3 and its recall)
          battle.on('death', (c) => { if (c.unit === unit && c.reason !== 'expired') unit.mem.inesSentryAt = { x: unit.x, y: unit.y }; }, { owner: unit, priority: 20 });
          // 技能期间每对一个敌人造成伤害就获得1点部署费用
          battle.on('damaged', (c) => {
            if (c.source !== unit || c.target.side !== 'enemy' || !(c.amount > 0) || c.type === 'element' || !unit.skill?.active || !(unit.skill.timeLeft > 0)) return;
            battle.addDp(unit.ownerId, num(bb.cost, 1));
          }, { owner: unit });
        }
        // module (elite): the first retreat's redeploy time is 35 % shorter
        const rt = num(tb.respawn_time, 0);
        if (!rt) return;
        battle.on('death', (c) => {
          if (c.unit !== unit || unit.mem.firstRetreatDone || !Number.isFinite(unit.respawnAt)) return;
          unit.mem.firstRetreatDone = true;
          unit.respawnAt = unit.deathAt + (unit.respawnAt - unit.deathAt) * Math.max(0, 1 + rt);
        }, { owner: unit });
      },
    };
  },
});
