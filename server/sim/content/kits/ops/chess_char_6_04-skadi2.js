// server/sim/content/kits/ops/chess_char_6_04-skadi2.js — 浊心斯卡蒂 (char_1012_skadi2) kit, tier 6.
// Conventions of the tier-6 kits: ../shared/tier6.js; kit contract and rules: ../README.md.

import { reserveTransfer } from '../../../attack.js';
import { installInjuryAura } from '../shared/injury.js';
import { aggregateMods } from '../../../buffs.js';
import { COLS } from '../../../constants.js';
import { bardRegen } from '../../../professions.js';
import { startCountdown } from '../../tokens.js';
import {
  num, bv, tbb, tdesc, moduleBb, parseN, live, enemiesIn, isTok, onDefaultSkill, selectedSkill, aura,
} from '../shared/tier6.js';
import { abyssalOf } from '../shared/tier5.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * 深海猎人 (character_table groupId "abyssal" — checked against the official table; data/chess.json has no group id): the
 * list of the loaded data (../shared/tier5.js abyssalOf), by charId only.
 */
export const isAbyssal = (u) => abyssalOf().has(u?.def?.charId);

/**
 * 鼓舞 (ba.inspire "获得额外附加的基础属性加成（同类属性取最高）"): +`val` ATK after the target's own multipliers (flat
 * compensated), strongest source wins. Units flagged `mem.noInspire` (浊心斯卡蒂 "自身不受鼓舞影响") never receive it.
 */
function inspire(battle, target, val, src, stat = 'atk') {
  if (!(val > 0) || !live(target) || target.mem.noInspire) return;
  const key = stat === 'def' ? 'inspire:def' : 'inspire';
  const cur = target.findBuff(key);
  if (cur && cur.data && cur.data.src !== src.id && cur.data.val > val && cur.timeLeft > 0.1) return;
  const { add, mul } = aggregateMods(target.buffs.filter((b) => b.key !== key));
  const f = stat === 'def'
    ? Math.max(0, 1 + (add.defPct ?? 0)) * (mul.defMul ?? 1)
    : Math.max(0, 1 + (add.atkPct ?? 0)) * (mul.atkMul ?? 1);
  const flat = f > 1e-6 ? val / f : val;
  battle.addBuff(target, { key, mods: stat === 'def' ? { defFlat: flat } : { atkFlat: flat }, duration: 0.75, refresh: 'replace', source: src, visible: true, data: { src: src.id, val } });
}

// ------------------------------------------------------------------------------------------------------------------
// 浊心斯卡蒂 chess_char_6_04 (吟游者) — S3 "潮涌，潮枯"; 远古血亲 (海嗣); 捕食习性; module 蜕化的残迹

function skadi2(bb, chess, def) {
  const t1 = tbb(def, 1), mod = moduleBb(chess), tb = def?.traitBb || {};
  const isDef = onDefaultSkill(chess), sid = selectedSkill(chess, def);
  const tokId = def?.talents?.[0]?.tokenKey || (chess?.tokens || [])[0] || 'token_10017_skadi2_dedant';
  const auraRatio = num(tb['attack@atk_to_hp_recovery_ratio'], 0.1);
  // S1 / S2 raise the trait ("特性效果提高至N%") while they run; S3 (default) turns it into the tide. The trait is a
  // 生命回复速度 buff on the allies, not a heal (PRTS 分支特性信息 吟游者; professions.js bardRegen)
  const skillRatio = num(bb['attack@atk_to_hp_recovery_ratio'], auraRatio);
  const seaborns = (battle, unit) => battle.allyUnits.filter((t) => isTok(t, tokId, unit) && live(t));
  const covered = (battle, unit, toks) => { // allies inside her range ∪ the seaborns' ranges
    const set = new Set(battle.alliesInGrid(unit));
    for (const t of toks) for (const a of battle.alliesInGrid(t)) set.add(a);
    for (const t of toks) set.delete(t);
    return [...set];
  };
  const inCover = (battle, unit, a) => {
    const k = a.tileR * COLS + a.tileC;
    if (unit.rangeKeySet?.has(k)) return true;
    return seaborns(battle, unit).some((t) => t.rangeKeySet?.has(k));
  };
  // [CUSTOM 2026-12-04] (owner: "Audit skadi alter thoroughly") S3 on the skill's own clock, as the install's buffs run
  // it (skchr_skadi2_3 / sktok_skadi2_3; global-metadata enums): the enemies in her range take skadi2_s_3[damage]
  // (AdvancedApplyDamage PURE atk_scale) every 1 s from 0.9 s after the start, each 海嗣's range its own copy from 0.85 s
  // after the 海嗣 joins (an enemy in both is hit by both: "自身与海嗣造成的伤害可叠加"), and she bleeds
  // periodic_damage_by_hp_ratio[skip_modifier] (DamageViaMaxHpRatio PURE hp_ratio of her max HP, `_isUndeadable: false`)
  // every 1 s from 0.95 s — a 流失 that CAN knock her out: 20 × 5 % over the 20 s skill is her whole max HP, so S3 needs
  // healing ("一定要为她配上足够的医疗"). Until this audit: a 0.5 s battle-wide pulse not aligned to the start, and the
  // drain stopped at 1 HP.
  const startTide = (battle, unit) => {
    const sk = unit.skill;
    if (!sk || !isDef) return;
    const act = sk.activations;
    const running = () => live(unit) && sk.active && sk.activations === act;
    const loop = (first, fn, more = () => true) => {
      const step = () => { if (!running() || !more()) return; fn(); battle.after(1, step, { owner: unit }); };
      battle.after(first, step, { owner: unit });
    };
    const hit = (src) => {
      const dmg = unit.s.atk * num(bb.atk_scale);
      // ('noHitFx': skadi2_s_3[damage] is AdvancedApplyDamage IS_CONTINUOUS with no CreateEffect — no hit effect, client)
      if (dmg > 0) for (const e of enemiesIn(battle, src)) battle.dealDamage(unit, e, { amount: dmg, type: 'true', isSkill: true, tags: ['skill', 'tide', 'noHitFx'] });
    };
    loop(0.9, () => hit(unit));
    loop(0.95, () => {
      const loss = unit.s.maxHp * num(bb.hp_ratio);
      if (loss > 0) battle.loseHp(unit, loss, { source: unit, silent: true });
    });
    const joined = new Set();
    const joinSeaborns = () => {
      for (const t of seaborns(battle, unit)) {
        const key = `${t.id}:${t.deploySeq}`, seq = t.deploySeq;
        if (joined.has(key)) continue;
        joined.add(key);
        loop(0.85, () => hit(t), () => live(t) && t.deploySeq === seq);
      }
    };
    unit.mem.tide = { act, seaborns: joinSeaborns };
    joinSeaborns();
  };
  const skills = {
    // S1 同归殊途之吟 (SP_FULL): full self heal, max HP +max_hp, trait attack@atk_to_hp_recovery_ratio, and
    // damage_resistance of the damage taken by every ally of her (+ 海嗣) range is transferred to her (install)
    skchr_skadi2_1: {
      kind: 'duration',
      mods: { hpPct: num(bb.max_hp) },
      // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the full heal draws nothing generic (`nofx`): the skill's own
      // effects play on her as it starts (bindings skchr_skadi2_1 aura skadi2_skill_01_buff / skadi2_skill_01_buff_02)
      onStart({ battle, unit }) { unit.hp = unit.s.maxHp; battle.fx('heal', { x: unit.x, y: unit.y, id: unit.id, nofx: true }); },
    },
    // S2 同葬无光之愿 (toggle): 鼓舞 ATK / DEF = atk / def × her ATK / DEF on every other ally of her (+ 海嗣) range,
    // trait attack@atk_to_hp_recovery_ratio (trait pulse). 自动触发 with effects on her allies only (nothing to target):
    // on as soon as it is ready (SP_FULL, like 魔王 S1 往昔萦绕身旁); until 0.2.0 the data's DEFAULT left it off until an
    // enemy came into her (or a 海嗣's) range.
    skchr_skadi2_2: { kind: 'toggle', trigger: 'SP_FULL' },
  };
  return {
    skills,
    skill: {
      kind: 'duration', // 鼓舞 runs in the trait pulse below ("特性变为…"); the damage and the drain on the skill's own clock
      onStart({ battle, unit }) { battle.fx('tide', { x: unit.x, y: unit.y, id: unit.id }); startTide(battle, unit); },
    },
    trait: {
      install(battle, unit) { // replaces the bard aura: 生命回复速度 normally, tide (true damage + 鼓舞 + self drain) during S3
        unit.mem.noInspire = true; // 自身不受鼓舞影响
        const isInspire = (b) => b.key === 'inspire' || b.status === 'inspire' || b.key.startsWith('inspire:') || b.key.endsWith(':inspire');
        // "海嗣的攻击范围视为自身攻击范围的延伸": an enemy in a 海嗣's range also satisfies her DEFAULT trigger
        if (unit.skill) unit.skill.addTriggerRange(() => seaborns(battle, unit));
        battle.every(0.5, () => {
          if (!live(unit)) return; // the continuous trait (including its skill conversion) survives stun
          for (let i = unit.buffs.length - 1; i >= 0; i--) if (isInspire(unit.buffs[i])) battle.removeBuff(unit, unit.buffs[i]);
          const toks = seaborns(battle, unit);
          const allies = covered(battle, unit, toks);
          const sk = unit.skill;
          const on = !!(sk && sk.active);
          if (on && isDef) {
            const val = unit.s.atk * num(bb.atk);
            for (const a of allies) if (a !== unit) inspire(battle, a, val, unit);
            if (unit.mem.tide && unit.mem.tide.act === sk.activations) unit.mem.tide.seaborns(); // a 海嗣 deployed mid-skill
            return;
          }
          if (on && sid === 'skchr_skadi2_2') {
            const va = unit.s.atk * num(bb.atk), vd = unit.s.def * num(bb.def);
            for (const a of allies) if (a !== unit) { inspire(battle, a, va, unit); inspire(battle, a, vd, unit, 'def'); }
          }
          // the trait over her range ∪ the 海嗣' ranges, refreshed every pulse (it lapses 0.75 s after the last one)
          const v = unit.s.atk * (on ? skillRatio : num(unit.profile?.auraRatio, auraRatio));
          for (const a of allies) bardRegen(battle, unit, a, v, 0.75);
        }, { owner: unit });
      },
    },
    install(battle, unit) {
      // PRTS S1: -2000, after barriers; the transferred share is HP loss, not a second damage instance.
      if (sid === 'skchr_skadi2_1') {
        const share = clamp(num(bb.damage_resistance), 0, 1);
        unit.mem.skadiTransferShare = share;
        battle.on('hpDamage', (ctx) => {
          const t = ctx.target;
          if (!(share > 0) || !(ctx.amount > 0) || !t || t === unit || t.side !== 'ally' || t.kind === 'device'
            || ctx.dmg.tags?.includes('transfer') || !live(unit) || !unit.skill?.active || !inCover(battle, unit, t)) return;
          // 同类效果取最高: choose the strongest covering S1; equal values use stable unit order.
          if (battle.allyUnits.some((u) => u !== unit && u !== t && live(u) && u.skill?.active
            && (u.mem.skadiTransferShare > share || (u.mem.skadiTransferShare === share && u.id < unit.id))
            && inCover(battle, u, t))) return;
          if (ctx.skadiTransferred) return;
          ctx.skadiTransferred = true;
          reserveTransfer(ctx, share, 'transfer', (amount, tags) => {
            battle.dealHPLose({ source: ctx.source, credit: ctx.credit, target: unit, amount,
              type: 'true', origin: ctx.dmg, tags });
          });
          // [CUSTOM 2026-12-04] (owner: "Not just server side, client vfx sfx timings") skadi2_s_1[protect] on each hit it
          // splits: CreateEffect skadi2_skill_01_hit on her (BUFF_SOURCE) and skadi2_skill_01_hit_02 on the ally (BUFF_OWNER)
          battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'skadi2_skill_01_hit' });
          battle.fx('ofx', { x: t.x, y: t.y, id: unit.id, on: t.id, name: 'skadi2_skill_01_hit_02' });
        }, { owner: unit, priority: -2000 });
      }
      // PRTS 伤害减免: per-type strongest flat reduction, at the aura buff's acquisition position.
      const flat = -num(mod.damage_resistance);
      if (flat > 0) {
        installInjuryAura(battle, unit, {
          key: `skadi2:reduction:${unit.id}`,
          covers: target => target.side === 'ally' && target.kind !== 'device' && live(target)
            && live(unit) && unit.skill?.active && inCover(battle, unit, target),
          // one name for every 浊心斯卡蒂's aura: two of them covering a unit keep only the stronger (PRTS 伤害减免)
          effect: { damageReduction: { phys: flat, arts: flat }, reductionGroup: 'skadi2:reduction' },
        });
      }
    },
    talents: [
      { install(battle, unit) { // 远古血亲: the seaborn is an inert range extension with a limited life
        // [CUSTOM 2026-12-04] (owner: "Not just server side, client vfx sfx timings") the 海嗣's look follows her skill as
        // the game's skadi2_s[trigger_token] runs it: while a skill of hers runs, each 海嗣 casts its hidden sktok_skadi2_N
        // ("Skill": its Skill clip once), whose switch_mode puts it in its mode S<N> (no range look; its Default mode
        // keeps token_skadi2_buff_01_range) and whose Aura loops token_skadi2_skill_0N_buff on it; the skill's end
        // (InterruptTokenSkill) takes both back. Sent as an 'ofx' with the mode as its `form` (render/units.js FORMS,
        // ofx battle.js _formMode, render/app.js CLIP_ON_FX).
        const skillNo = () => (isDef ? 3 : sid === 'skchr_skadi2_1' ? 1 : sid === 'skchr_skadi2_2' ? 2 : 0);
        const seaKey = (t) => `skadi2:sea:${t.id}:${t.deploySeq}`;
        const seaSync = (t, on) => {
          const n = on ? skillNo() : 0;
          if (!n || !live(t)) {
            if (t.mem.skadiSea) { t.mem.skadiSea = 0; t.form = null; battle.fx('ofx', { x: t.x, y: t.y, id: t.id, key: seaKey(t), stop: true, form: null }); }
            return;
          }
          if (t.mem.skadiSea === n) return;
          t.mem.skadiSea = n;
          t.form = `S${n}`;
          battle.fx('ofx', { x: t.x, y: t.y, id: t.id, on: t.id, name: `token_skadi2_skill_0${n}_buff`, key: seaKey(t), form: t.form });
        };
        battle.on('skillStart', ({ unit: u }) => { if (u === unit) for (const t of seaborns(battle, unit)) seaSync(t, true); }, { owner: unit });
        battle.on('skillEnd', ({ unit: u }) => { if (u === unit) for (const t of seaborns(battle, unit)) seaSync(t, false); }, { owner: unit });
        battle.on('deploy', ({ unit: t }) => {
          if (!isTok(t, tokId, unit)) return;
          if (t.profile) t.profile.noAttack = true;
          t.mem.skadiSea = 0;
          if (unit.skill?.active) battle.after(0, () => seaSync(t, true), { owner: t }); // a 海嗣 deployed mid-skill
          const dur = num(t.def?.talents?.[0]?.bb?.duration, parseN(tdesc(def, 0), /持续(\d+(?:\.\d+)?)秒/, 25));
          const seq = t.deploySeq, r = t.tileR, c = t.tileC;
          startCountdown(battle, t, dur); // a countdown summon: 无敌, 禁疗, its bar = the life left (content/tokens.js)
          // [CUSTOM 2026-12-04] (owner: "Audit skadi alter thoroughly") her passive skadi2_c[die_to_kill_token]: on her
          // finish (ON_OWNER_FINISH — knocked out or withdrawn) KillTokens removes her 海嗣; until this audit it stayed
          // out its 25 s / 30 s life with nobody to extend. Its redeploy waits for her (`again` below needs her live).
          battle.on('death', (ctx) => {
            if (ctx.unit === unit && t.alive && t.deploySeq === seq) battle.retreat(t, { reason: 'expired', permanent: true });
            if (ctx.unit === t && t.deploySeq === seq) seaSync(t, false); // its skill look leaves with it
          }, { owner: t });
          battle.after(dur, () => {
            if (!t.alive || t.deploySeq !== seq) return;
            battle.retreat(t, { reason: 'expired', permanent: true });
            const wait = num(t.base.respawnTime, 30), cost = num(t.base.cost, 0);
            let tries = 0;
            const again = () => {
              if (battle.finished || tries++ > 300) return;
              const ps = battle.getPlayer(unit.ownerId);
              if (!live(unit) || !ps || ps.dp + 1e-9 < cost || battle.unitAt(r, c)) { battle.after(1, again, { owner: unit }); return; }
              battle.addDp(unit.ownerId, -cost);
              if (!battle.spawnToken(unit, tokId, r, c)) { battle.addDp(unit.ownerId, cost); battle.after(1, again, { owner: unit }); }
            };
            battle.after(wait, again, { owner: unit });
          }, { owner: t });
        }, { owner: unit });
      } },
      { install(battle, unit) { // 捕食习性 (module 新生代: ATK 9 / 20 %, DEF +8 %, +3 SP per op deployed in range) + module (≥2 other ops in range: ATK +8 %)
        const a1 = num(t1['skadi2_e_003_t_2[atk][1].atk'], bv(t1, 'skadi2_t_2[atk][1].atk', 0));
        const a2 = num(t1['skadi2_e_003_t_2[atk][2].atk'], bv(t1, 'skadi2_t_2[atk][2].atk', a1));
        const d1 = num(t1['skadi2_e_003_t_2[def].def']), sp = num(t1.sp);
        const mCnt = num(mod.cnt, Infinity), mAtk = num(mod.atk);
        aura(battle, unit, 0.5, () => {
          const toks = seaborns(battle, unit);
          const ops = covered(battle, unit, toks).filter((a) => a !== unit && a.kind === 'op');
          const val = ops.some(isAbyssal) ? a2 : ops.length ? a1 : 0;
          const own = battle.alliesInGrid(unit).filter((a) => a !== unit && a.kind === 'op').length;
          const total = val + (own >= mCnt ? mAtk : 0);
          const dPct = ops.length ? d1 : 0;
          if (total > 0 || dPct > 0) battle.addBuff(unit, { key: 'skadi2:predator', mods: { atkPct: total, defPct: dPct }, duration: 0.75, refresh: 'replace' });
          // [CUSTOM 2026-12-04] (owner: "Not just server side, client vfx sfx timings") with a 深海猎人 covered the game's
          // skadi2_t_2 makes skadi2_t_2[atk][2] on her, whose effect skadi2_buff_01_eye shows while it holds (bindings
          // talentFx; the client's 'tfx')
          if (ops.some(isAbyssal)) battle.addBuff(unit, { key: 'skadi2:eye', official: 'skadi2_t_2[atk][2]', duration: 0.75, refresh: 'extend' });
        });
        // "我方干员部署于自身或海嗣范围内后，自身立刻获得3点技力"
        if (sp > 0) battle.on('deploy', ({ unit: u }) => {
          if (!u || u === unit || u.kind !== 'op' || u.side !== 'ally' || !live(unit) || !unit.skill) return;
          if (inCover(battle, unit, u)) unit.skill.gainSp(sp, 'talent');
        }, { owner: unit });
      } },
    ],
  };
}

export default {
  chess_char_6_04_a: skadi2,
};
