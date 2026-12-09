// server/sim/content/kits/ops/chess_char_2_13-tippi.js — 蒂比 (char_4191_tippi) kit, tier 2.
// Conventions of the tier-2 kits: ../shared/tier2.js; kit contract and rules: ../README.md.

import { num, talentBb, up } from '../shared/tier1.js';
import { onDefaultSkill } from '../shared/tier2.js';
import { cancelDamage, damageDodgeMode } from '../../../attack.js';

/**
 * 起飞 of 蒂比's skills (gamedata_const ba.liftoff "不阻挡地面敌人且不会被地面敌人攻击，可以阻挡飞行敌人"): the skill's flags
 * `liftoff` (no ground enemy blocked — Battle._blockerFor; 对地规避 — targeting.js evadesGround: no ground enemy selects
 * her, while what selects nobody still lands — 无视无法选择 abilities, direct picks, flying units' blasts, 无来源 damage, the
 * ticks of a debuff already on her) and `blockFly` (blocks flyers at the air radius). She stays a ground unit on her tile (PRTS 行动方式 "起飞的
 * 干员仍然是地面单位": `unit.ground` unchanged — 隐德来希's 血镰 still counts her; 地面干员 bonds / items read her position).
 */
const LIFTOFF_FLAGS = Object.freeze({ blockFly: true, liftoff: true });
/** 蒂比 take-off: the ground enemies she blocked walk on. */
function tippiTakeOff({ battle, unit }) {
  battle.releaseBlocked(unit);
  // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the game's own take-off, not the generic lift: her battle prefab's
  // S1_TakeOff / S2_TakeOff mode casts tippi_takeoff_f (its back-facing twin tippi_takeoff_b) — bindings
  // chars.char_4191_tippi.modes; the skills themselves (skchr_tippi_1 / _2) carry no effect for it
  battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'tippi_takeoff_f' });
}
/** 蒂比 landing when the airborne skill ends: the flyers she held are released. */
function tippiLand({ battle, unit }) {
  battle.releaseBlocked(unit);
  // [CUSTOM] (owner's request 2026-11-03: no fallbacks) its official landing: the S1_Landing / S2_Landing mode casts
  // tippi_land_f (back: tippi_land_b) — only while she stands (not a knock-out)
  if (unit.alive && unit.deployed) battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'tippi_land_f' });
}

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 2_13 蒂比 紧急赶场通知 (AUTO): "受到攻击后触发" is officially "受到伤害前触发" (PRTS 修正 原因 6; 备注 "在受到伤害前自动
  // 触发技能…若本次伤害为物理或法术，再将本次伤害闪避") — any incoming damage instance (an attack, a zone tick, the 源石溶剂
  // drain; never a 流失, which has no `hit`) sets it off (the kit is the only trigger: the engine rule is disabled) and a
  // physical/arts one is dodged; takes off for the duration: skill range, ATK +atk, attacks become 3 shots, blocks flying
  // (not ground) enemies. Trait "起飞后能够阻挡2个飞行敌人": flying enemies are blocked only while airborne. 片场工作指南
  // ("若最近N秒内未受伤害" — 修正 原文 攻击): if no damage for stack_time s, the next physical/arts damage is dodged (prob);
  // the timer starts on deployment, and ordinary injury restarts it even after dodge/block. A ready one-use dodge
  // is a held injury effect. Successful S2 early dodge skips all injury, retaining the talent and its running timer.
  // S1 专业喷绘技巧 (alt, DEFAULT trigger from data): takes off at once for its duration — skill range, ATK +atk, blocks
  // flyers only; no triple shot, and incoming attacks never set it off.
  // Both take off as 起飞 (LIFTOFF_FLAGS): she blocks no ground enemy and none selects her (对地规避), so a ground enemy's
  // selected damage refused on the way reaches neither target application nor injury, so neither ability triggers.
  chess_char_2_13_a: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const s2 = onDefaultSkill(chess);
    return {
      // [CUSTOM 2026-11-27] (owner: "audit tippi i think her projectile missing") her attack is a shot, not a melee
      // strike: every ability of her battle prefab fires a projectile (bindings chars.char_4191_tippi: Default Attack →
      // projectile_chr_tippi, S1 → _s1, S2 → _s2; _proj.json: a flying trail + its hit), so the hit lands when it arrives
      // and the 'atk' kind is a projectile one — the 巡空者 branch's data default (attackKind melee, projectile none) sent
      // kind 'none', which draws no projectile (render/ofx/battle.js _attackBound) and landed the damage at once. 'arrow':
      // the sim's physical shot kind; [ASSUMED] its speed (PROJECTILE_SPEEDS.arrow 14) stands for the official 10 (mv[0])
      trait: { blockFly: false, attack: 'ranged', projectile: 'arrow' },
      skill: {
        kind: 'duration', trigger: { rule: 'CUSTOM_RANGE', grid: [] }, // only the target applying-modifier handler triggers it
        mods: { atkPct: num(bb.atk) }, flags: LIFTOFF_FLAGS,
        targeting: { rangeGrid: def?.skill?.rangeGrid ?? null },
        attack: { hits: 3 },
        onStart: tippiTakeOff,
        onEnd: tippiLand,
      },
      skills: {
        skchr_tippi_1: {
          kind: 'duration', mods: { atkPct: num(bb.atk) }, flags: LIFTOFF_FLAGS,
          targeting: { rangeGrid: def?.skill?.rangeGrid ?? null },
          onStart: tippiTakeOff,
          onEnd: tippiLand,
        },
      },
      talents: [{ install(battle, unit) {
        battle.removeBuff(unit, 'trait:skywalker'); // the profession grants blockFly permanently; here only airborne
        const st = num(t.stack_time), p = num(t.prob, 1);
        const evadeKey = 'tippi:evade';
        let timer = null;
        const stop = () => { timer?.cancel(); timer = null; };
        const restart = () => {
          stop();
          if (!up(unit) || !(st > 0) || !(p > 0) || unit.findBuff(evadeKey)) return;
          // Native tippi_t[timer] gains one stack per second, first after 1 s, until stack_time.
          timer = battle.after(Math.ceil(st), () => {
            timer = null;
            if (!up(unit)) return;
            // [CUSTOM 2026-11-27] (owner: "audit tippi i think her projectile missing" — full kit audit) the held dodge shows
            // the game's own effect of tippi_t[evade] (bindings talentFx: tippi_buff_01, looping) while it is held — sent
            // from here as 陈 (op-chen3.js) does: the client's talent path does not take its 'n0' condition
            const evadeFx = `tippi:evade:${unit.id}`;
            const b = battle.addBuff(unit, { key: evadeKey, source: unit, injury(c) {
              if (c.type !== 'phys' && c.type !== 'arts') return;
              if (!c.dodge(p >= 1 ? undefined : p)) return;
              battle.removeBuff(unit, c.buff);
              restart();
            }, onRemove: () => battle.fx('ofx', { id: unit.id, key: evadeFx, stop: true }) });
            if (b) battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'tippi_buff_01', key: evadeFx });
          }, { owner: unit });
        };
        battle.addBuff(unit, { key: 'tippi:timerObserver', persist: true, allowDead: true, observeInjury: restart });
        battle.on('deploy', c => { if (c.unit === unit) restart(); }, { owner: unit });
        battle.on('death', c => { if (c.unit === unit) stop(); }, { owner: unit });
        if (up(unit)) restart();
        battle.on('damageApplying', (ctx) => {
          const { dmg } = ctx;
          if (ctx.target !== unit || !dmg || dmg.cancel || !up(unit)) return;
          const dodgeable = (dmg.type === 'phys' || dmg.type === 'arts') && damageDodgeMode(dmg) !== 'ignore';
          const sk = unit.skill;
          const dodged = s2 && sk && sk.ready && !sk.active && unit.canAct && !unit.s.flags.silence
            && sk.activate('TAKE_DAMAGE') && dodgeable;
          if (dodged) {
            const cancelled = cancelDamage(dmg, 'dodge');
            battle.fx('dodge', { x: unit.x, y: unit.y, id: unit.id });
            if (battle._hooks.dodge) battle.emit('dodge', { source: ctx.source, credit: ctx.credit, target: unit, dmg, cancelled });
          }
        }, { owner: unit });
      } }],
    };
  },
};
