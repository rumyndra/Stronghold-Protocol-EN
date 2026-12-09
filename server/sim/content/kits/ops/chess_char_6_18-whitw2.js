// server/sim/content/kits/ops/chess_char_6_18-whitw2.js — 荒芜拉普兰德 (char_1038_whitw2) kit, tier 6.
// Conventions of the tier-6 kits: ../shared/tier6.js; kit contract and rules: ../README.md.

import { sortEnemyTargets, canTargetEnemy } from '../../../targeting.js';
import { rotateOffset } from '../../../dir.js';
import { bodyDist } from '../../../body.js';
import { num, tbb, hasBond, ANY, selectedSkill, skillGridOf, WHOLE_FIELD, bstate, aura } from '../shared/tier6.js';
import { boundedCount } from '../../../../../shared/plugins/limits.js';
import { bbCap } from '../../../../../shared/plugins/officialBounds.js';
import { hypot, sin, cos, atan2 } from '../../../detmath.js';

// ------------------------------------------------------------------------------------------------------------------
// 荒芜拉普兰德 chess_char_6_18 (驭械术师) — S3 终幕·浩劫; 头狼; 叙拉古的荣幸

/**
 * S3 终幕·浩劫's drone flight — PRTS 荒芜拉普兰德 S3 备注 "技能流程": ① for `attack@times` (1.3) s after the cast, or after
 * a drone is added ("补充浮游单元"), the drones spread evenly outward from her, one along her facing ("散开的方向始终包括
 * 自身的朝向"): 初速度 0.1, 加速度 1.9, 最大速度 2.0 — [ASSUMED] after an addition (头狼 stage 3 mid-skill) only the added
 * drone spreads, along her facing, while the others carry on; ② then each picks the target nearest to itself, ties
 * nearest to her ("距离自身最近>距离本体最近"), anywhere on the field, and flies at it: 初速度 2.0, 加速度 1.0, 最大速度
 * 4.0, restarting at 2.0 whenever its target leaves or turns unselectable on the way; ③ once there it stays on the target
 * and attacks it like a normal drone ("此状态下的攻击行为同正常浮游单元"); when that target leaves / turns unselectable it
 * reappears at a random point of the 1.5-side square around it and picks again (②). With no selectable target it circles
 * (radius 0.9, 1.0 tiles/s, counter-clockwise) with its heading as the tangent, the circle on its left. Speeds in tiles/s.
 */
const WHITW2_SPREAD = Object.freeze({ v0: 0.1, acc: 1.9, max: 2 });
const WHITW2_CHASE = Object.freeze({ v0: 2, acc: 1, max: 4 });
const WHITW2_REAPPEAR_SIDE = 1.5;
const WHITW2_ORBIT = Object.freeze({ r: 0.9, v: 1 });

function whitw2(bb, chess, def) {
  const t0 = tbb(def, 0), t1 = tbb(def, 1);
  const sid = selectedSkill(chess, def);
  const spreadTime = Math.max(0, num(bb['attack@times'], 1.3)), R = num(bb['attack@range_radius'], 0.9);
  const dmgScale = num(bb['attack@magic_atk_scale'], 1), fear = num(bb['attack@fear']), slow = num(bb['attack@move_speed']);
  // "非移动敌人": blocked, or not walking (stunned, bound, asleep, waiting, speed 0 …)
  const still = (e) => !!e.blockedBy || e.moving === false || !(e.s.moveSpeed > 0) || !!(e.s.flags.stun || e.s.flags.freeze || e.s.flags.bind || e.s.flags.sleep || e.s.flags.noMove);
  const skillGridW = skillGridOf(def);

  // ---- S3 drones (virtual: positions in unit.mem.drones, fx events for the client) --------------------------------
  const droneCount = (unit) => 1 + Math.floor(num(bb['attack@cnt'])) + ((unit.mem.wolfStage || 0) >= 3 ? 1 : 0);
  // ① `k` drones leave her evenly spread, the first along her facing (row 0 is the bottom row: angles in the (col, row)
  // plane, counter-clockwise)
  // [CUSTOM] (user report 2026-10-25: S3's drones made no sound) the official banks of the drone projectiles, by their
  // audio signal ([uc]projectiles.ab _overrideAudioSignal: projectile_chr_whitw2_funnel_s3_N → …_funnel_s3, its attack
  // on a target …_s3_N_attach → …_funnel_s3_attach): released, catching up with its target, each attack there
  const SFX_BORN = 'battle.ON_PROJECTILE_BORN.projectile_chr_whitw2_funnel_s3';
  const SFX_REACH = 'battle.ON_PROJECTILE_HIT.projectile_chr_whitw2_funnel_s3';
  const SFX_ATTACK = 'battle.ON_PROJECTILE_HIT.projectile_chr_whitw2_funnel_s3_attach';
  const releaseDrones = (battle, unit, k) => {
    if (k > 0) battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, sfx: SFX_BORN });
    const a0 = atan2(unit.fwd[0], unit.fwd[1]);
    for (let i = 0; i < k; i++) {
      const a = a0 + (2 * Math.PI * i) / k;
      unit.mem.drones.push({ x: unit.x, y: unit.y, hx: cos(a), hy: sin(a), v: WHITW2_SPREAD.v0, age: 0, phase: 'spread', t: null, cd: 0, rampId: null, ramp: 0, orbit: null });
    }
  };
  // speed v → v + acc·dt (capped); the distance covered at the mean of the two (exact under constant acceleration)
  const accelerate = (d, lim, dt) => { const v1 = Math.min(lim.max, d.v + lim.acc * dt), s = ((d.v + v1) / 2) * dt; d.v = v1; return s; };
  // ② the selectable enemy nearest to the drone, ties broken by the one nearest to her. [ASSUMED] distances are measured
  // to every enemy's position (a huge enemy's centre, its 判定中心) — the owner's decision of 2026-10-04: the centre, so
  // leader rounds stay close to 0.1.1; the sim's general convention for operator-side distance picks, the hit rectangle
  // (body.js bodyDist: targeting.js sortEnemyTargets 'nearest', 空弦's enemiesAround, 异客 / 溯光星源's chains), was
  // considered — it made a huge leader (胄, 管) the nearest enemy of every drone around it (DESIGN §22.9)
  // ([CUSTOM 2026-12-03] confirmed in the game's code — MovementSwitchControllerForWhitw2.UpdateTarget: the ability's
  // target selector's candidates, the first with the least squared distance to the drone; no other drone's target is
  // skipped, so several may chase one enemy — its trace mark stacks)
  const pickTarget = (battle, unit, d, ok) => {
    let best = null, bd = Infinity, bh = Infinity;
    for (const e of battle.enemies) {
      if (!ok(e)) continue;
      const de = hypot(e.x - d.x, e.y - d.y), dh = hypot(e.x - unit.x, e.y - unit.y);
      if (de < bd - 1e-9 || (de <= bd + 1e-9 && dh < bh - 1e-9)) { best = e; bd = de; bh = dh; }
    }
    return best;
  };
  // nothing selectable: circle counter-clockwise on its left, its heading the tangent
  const circle = (d, dt) => {
    const { r, v } = WHITW2_ORBIT;
    if (!d.orbit) d.orbit = { cx: d.x - d.hy * r, cy: d.y + d.hx * r };
    const a = atan2(d.y - d.orbit.cy, d.x - d.orbit.cx) + (v / r) * dt;
    d.x = d.orbit.cx + r * cos(a); d.y = d.orbit.cy + r * sin(a);
    d.hx = -sin(a); d.hy = cos(a);
  };
  // one tick of one drone: spread → (pick) → chase → on the target, attacking like a normal drone. [ASSUMED] its attack
  // clock runs all the time (one attack per interval of hers at most, whatever it chased in between) and its first hit
  // lands as it arrives when the clock is ready; [ASSUMED] a drone on a target sits at its position (a huge enemy's
  // centre, its 判定中心), and it reaches a huge enemy when it touches the hit rectangle. [ASSUMED] the turn rate (PRTS
  // 转向速度 1/6 per frame = attack@projectile_turn_speed × 1/30 s) is not modelled: a chasing drone heads straight at
  // its target. [ASSUMED] the fear's source is her (the enemy flees from her, not from the drone).
  const flyDrone = (battle, unit, d, dt, ok) => {
    d.cd = Math.max(0, d.cd - dt);
    if (d.phase === 'spread') {
      const s = accelerate(d, WHITW2_SPREAD, dt);
      d.x += d.hx * s; d.y += d.hy * s;
      d.age += dt;
      if (d.age + 1e-9 < spreadTime) return;
      d.phase = 'seek';
    }
    if (d.phase === 'lock' && !ok(d.t)) {
      // ③ its target left / is no longer selectable: it reappears at a random point of the square around that spot (the
      // draw taken in her facing-RIGHT frame, so a battle turned with her direction plays the same)
      const h = WHITW2_REAPPEAR_SIDE / 2;
      const [ar, ac] = rotateOffset(battle.rng.range(-h, h), battle.rng.range(-h, h), unit.dir);
      d.x = d.t.x + ac;
      d.y = d.t.y + ar;
      d.t = null; d.phase = 'seek';
    } else if (d.phase === 'chase' && !ok(d.t)) { d.t = null; d.phase = 'seek'; }
    if (d.phase === 'seek') {
      const t = pickTarget(battle, unit, d, ok);
      if (!t) { circle(d, dt); return; }
      d.t = t; d.phase = 'chase'; d.v = WHITW2_CHASE.v0; d.orbit = null;
      // PRTS: the red wolf-eye mark over the target — [CUSTOM] (owner's request 2026-11-03: no fallbacks) drawn by the game's own
      // trace mark whitw2_skill_03_mark_01 (render/ofx/battle.js _wolf, from the snapshot's drones): nothing generic (`nofx`)
      battle.fx('droneLock', { x: t.x, y: t.y, id: t.id, src: unit.id, nofx: true });
    }
    const t = d.t;
    if (d.phase === 'chase') {
      const s = accelerate(d, WHITW2_CHASE, dt);
      if (bodyDist(t, d.x, d.y) > s + 1e-9) {
        const dx = t.x - d.x, dy = t.y - d.y, L = hypot(dx, dy);
        if (L > 1e-9) { d.hx = dx / L; d.hy = dy / L; }
        d.x += d.hx * s; d.y += d.hy * s;
        return;
      }
      d.phase = 'lock'; // reached: "追上时使目标恐惧…并锁定其攻击"
      battle.fx('ofx', { x: t.x, y: t.y, id: t.id, sfx: SFX_REACH });
      if (fear > 0) battle.applyStatus(t, 'fear', { duration: fear, source: unit });
    }
    d.x = t.x; d.y = t.y;
    if (d.cd > 1e-9 || !ok(t) || !unit.alive) return; // (the fear's hooks could have knocked her out)
    d.cd = unit.s.interval;
    const f = unit.profile?.funnel || { init: 0.2, delta: 0.15, max: 1.1 };
    d.ramp = d.rampId === t.id ? Math.min(f.max, d.ramp + f.delta) : f.init;
    d.rampId = t.id;
    // (`k`: which drone — the client draws its own attach projectile's strike, projectile_chr_whitw2_funnel_s3_<k+1>_attach;
    // `t`: the enemy it strikes)
    battle.fx('drone', { x: d.x, y: d.y, id: unit.id, sfx: SFX_ATTACK, k: unit.mem.drones ? unit.mem.drones.indexOf(d) : -1, t: t.id });
    battle.dealDamage(unit, t, { amount: unit.s.atk * unit.s.atkScaleMul * d.ramp, type: 'arts', tags: ['droneAttack'] });
  };

  // [CUSTOM 2026-12-03] (owner: "Audit lappland alter s2", the owner's clip of the game) an enemy a released S2 drone has
  // locked carries the skill's buff whitw2_s_2[effect_1] — its effect whitw2_skill_02_buff_01 (the 荒芜拉普兰德 outfit's
  // dark cross with its violet crackle) hangs over it while it stays locked (client: ofx _talentHit, TARGET_BUFF_FX); no
  // mods, a look only. Marked = the enemies of `locks`; the others lose it
  const MARK = `whitw2:s2mark`, MARK_OFFICIAL = 'whitw2_s_2[effect_1]';
  const markLocks = (battle, unit, m, locks) => {
    const want = new Set(locks.filter((e) => e && e.alive));
    for (const e of m.marked) {
      if (want.has(e)) continue;
      const b = e.findBuff?.(`${MARK}:${unit.id}`);
      if (b) battle.removeBuff(e, b);
    }
    for (const e of want) if (!m.marked.has(e) || !e.findBuff?.(`${MARK}:${unit.id}`)) {
      battle.addBuff(e, { key: `${MARK}:${unit.id}`, source: unit, visible: false, official: MARK_OFFICIAL });
    }
    m.marked = want;
  };

  const skills = {
    // S1 慵怠者悲鸣: passive 浮游单元+1 (trait: one more hit per attack); toggled on: ATK +atk and the drones lock a random
    // non-moving enemy anywhere on the field (re-locking when it moves or falls; install), else her range. The toggle
    // retargets her attack; the text does not say she stops attacking, so the body and both unreleased additions stay.
    // The whole-field grid only selects those targets — no rangeId, no 攻击范围 in the text — so the card keeps her 3-1
    // (showOwnRange)
    skchr_whitw2_1: {
      kind: 'toggle',
      // [ASSUMED] her drones lock enemies only (install): 白铁's 铁钳号 alone does not open S1 / S2 (skills.js allyTargetsOk)
      allyTargets: false,
      mods: { atkPct: num(bb.atk) },
      targeting: { rangeGrid: WHOLE_FIELD, showOwnRange: true },
      onStart({ unit }) { unit.mem.lazyLock = null; },
    },
    // S2 逐猎狂飙: 浮游单元+attack@cnt, skill range, ATK +atk: every drone locks a random enemy of the range until it falls
    // (install); each drone hit ramps on its own target (trait init → max) and fears it attack@fear s with attack@prob
    skchr_whitw2_2: {
      kind: 'duration',
      allyTargets: false,
      mods: { atkPct: num(bb.atk) },
      ...(skillGridW ? { targeting: { rangeGrid: skillGridW } } : {}),
      attack: {
        hits: 1,
        // The skill names the released drones, not a second hit from her. 0 keeps the ramp inside these hits.
        // ([CUSTOM 2026-12-06] her own shot is apart from them: one 100 % hit a volley on her shot's enemy — ctx.shot below)
        funnelBodyHits: 0,
        // [CUSTOM 2026-12-03] (owner: "Audit lappland alter s2") each hit is a released drone's strike: tag 'drone' — the
        // client draws that drone's own attach strike on its target (bindings S2FunnelN → projectile_chr_whitw2_funnel_s2_N:
        // whitw2_token_hit_0N, the wolf lunging; render/ofx droneHit), not her bolt's hit
        tags: ['drone'],
        // [CUSTOM 2026-12-03] the ramp is each DRONE's (PRTS 驭械术师: 浮游单元连续攻击同一敌人时伤害提升 — back to init on
        // another target): two drones on one enemy ramp apart, and a drone moved to another enemy starts again (was one ramp
        // per enemy, shared by every drone on it). The volley's drone of each hit: m.slots, queued in beforeAttack
        funnelMul(battle, unit, target) {
          const f = unit.profile?.funnel || { init: 0.2, delta: 0.15, max: 1.1 };
          const m = unit.mem.hunt;
          if (!m) return f.init;
          const k = m.slots.get(target.id)?.shift();
          if (k == null) return f.init;
          const r = m.ramp[k];
          const v = r && r.id === target.id ? Math.min(f.max, r.v + f.delta) : f.init;
          m.ramp[k] = { id: target.id, v };
          return v;
        },
        onEachHit({ battle, unit, target, kind, shotOnly }) {
          // (the fear is the drones' — "浮游单元攻击时": not on an enemy only her own shot struck)
          if (kind !== 'main' || shotOnly || !target || !target.alive || !(num(bb['attack@fear']) > 0)) return;
          if (battle.rng() < num(bb['attack@prob'])) battle.applyStatus(target, 'fear', { duration: num(bb['attack@fear']), source: unit });
        },
      },
      onStart({ unit }) { unit.mem.hunt = { locks: [], ramp: [], slots: new Map(), marked: new Set() }; },
      onEnd({ battle, unit }) { if (unit.mem.hunt) markLocks(battle, unit, unit.mem.hunt, []); unit.mem.hunt = null; },
    },
  };
  return {
    skills,
    // S1 "被动效果：浮游单元+1": one more drone hit with every normal attack
    // [CUSTOM 2026-12-06] (owner: "her drones supposed to lock on to enemy until they cannot be targeted, but enemies walk
    // outside her range drones stop attacking" / "Match the game installs decomped code") S2: charpack char_1038_whitw2 —
    // its S2 attack M2FunnelRemoteAttack takes its targets through its drones' selectors (_alwaysUseFunnelSelector 1) and
    // every S2FunnelN keeps its current target among them (_alwaysIncludeTarget 1; S1's funnels 0 — they re-lock): a drone
    // locked on an enemy that walked out of the skill range still counts as a target, so the drones strike on (the
    // beforeAttack below keeps the lock) — on her attack clock, but with no swing or shot of hers (ai.js updateAlly: her
    // own shot is at her range only, ctx.shot below). The attack check found nobody in range before: the drones went quiet
    trait: sid === 'skchr_whitw2_1' ? { hits: 2 }
      : sid === 'skchr_whitw2_2' ? {
        heldTargets: (battle, u) => {
          const m = u.skill?.active ? u.mem.hunt : null;
          if (!m) return [];
          const prof = battle.effectiveProfile(u);
          const held = m.locks.filter((e) => e && e.alive && !e.hidden && canTargetEnemy(u, e, prof));
          m.heldVolley = held.length > 0;   // (the beforeAttack of this volley: no target of her own — no shot)
          return held;
        },
      } : null,
    install(battle, unit) {
      if (sid === 'skchr_whitw2_1') {
        battle.on('beforeAttack', (ctx) => {
          if (ctx.attacker !== unit || !unit.skill?.active) return;
          const ok = (e) => e && e.alive && !e.hidden && canTargetEnemy(unit, e, ANY);
          let L = unit.mem.lazyLock;
          if (!ok(L) || !still(L)) {
            const c = battle.enemies.filter((e) => ok(e) && still(e));
            L = unit.mem.lazyLock = c.length ? battle.rng.pick(c) : null;
          }
          if (L) { ctx.targets = [L]; return; }
          // nothing stands still: her own (initial) range
          const own = battle.enemiesInKeys(unit.baseRangeKeys || [], unit, ctx.profile);
          sortEnemyTargets(battle, unit, own, ctx.profile?.priority ?? null);
          ctx.targets = own.slice(0, 1);
        }, { owner: unit });
      }
      if (sid === 'skchr_whitw2_2') {
        battle.on('beforeAttack', (ctx) => {
          const m = unit.mem.hunt;
          if (ctx.attacker !== unit || !unit.skill?.active || !m) return;
          // [CUSTOM 2026-12-06] (owner: "I hope that doesn't mean you ignored the general attack commit rule") the targets
          // her attack committed to as it started (ai.js: taken in range at the swing's start, struck at its strike whatever
          // they did meanwhile) are hers for this attack, in range now or not — her shot first of all; a volley of held
          // locks alone (heldTargets: none of hers in range) commits none
          const heldVolley = !!m.heldVolley;
          m.heldVolley = false;
          const committed = heldVolley ? [] : (ctx.targets || []).filter((e) => e && e.alive);
          // the skill range, plus the enemies she blocks (always her targets, Battle.blockedTargets — DESIGN §20.3)
          const c = battle.enemiesInKeys(unit.rangeKeys, unit, ctx.profile);
          for (const e of battle.blockedTargets(unit, ctx.profile)) if (!c.includes(e)) c.push(e);
          for (const e of committed) if (!c.includes(e)) c.push(e);
          const n = 1 + Math.floor(boundedCount(num(bb['attack@cnt']), bbCap('attack@cnt'), 0)) + ((unit.mem.wolfStage || 0) >= 3 ? 1 : 0);
          // [CUSTOM 2026-12-03] (owner: "Audit lappland alter s2") a released drone keeps its enemy until it falls (S2
          // "浮游单元在锁定目标倒下后重新索敌") — leaving the skill range does not free it; [ASSUMED] nor does anything but
          // falling or turning unselectable (hidden, untargetable). Slot k is drone k (its own ramp, funnelMul); a free
          // drone picks from the range
          const keep = (e) => e && e.alive && !e.hidden && canTargetEnemy(unit, e, ctx.profile || ANY);
          const locks = [];
          for (let k = 0; k < n; k++) locks.push(keep(m.locks[k]) ? m.locks[k] : null);
          for (let k = 0; k < n; k++) { // loop-cap: bbCap attack@cnt; picks only from enemies already in range
            if (locks[k] || !c.length) continue;
            const free = c.filter((e) => !locks.includes(e));
            locks[k] = battle.rng.pick(free.length ? free : c);
          }
          // ([CUSTOM 2026-12-06] a drone with nothing in range to pick stays free: the others keep their enemies)
          const held = locks.filter(Boolean);
          if (!held.length) { ctx.targets = []; return; }
          m.locks = locks;
          markLocks(battle, unit, m, held);
          m.slots = new Map();
          locks.forEach((e, k) => { if (!e) return; if (!m.slots.has(e.id)) m.slots.set(e.id, []); m.slots.get(e.id).push(k); });
          ctx.targets = held;
          // [CUSTOM 2026-12-06] (owner: "SHE kept attacking the enemy that was out of range? Should only be the drones
          // attack. And her attacks are separate from the drones" / "Why would her own attack not do dmg") her own shot
          // (M2FunnelRemoteAttack's projectile_chr_whitw2_s2 at _atkScale 1, her Skill_2_Loop) goes to an enemy of her
          // range — a drone's in it first, else the one she selects — and deals her 100 % ATK hit (a normal attack);
          // with none in range she makes none, her drones strike on alone (ai.js performAttack ctx.shot, resolveHit)
          if (c.length) {
            const own = committed.find((e) => keep(e)) || held.find((e) => c.includes(e));
            if (own) ctx.shot = own;
            else { const s = c.slice(); sortEnemyTargets(battle, unit, s, ctx.profile?.priority ?? null); ctx.shot = s[0]; }
          } else ctx.shot = null;
        }, { owner: unit });
      }
    },
    // S3 终幕·浩劫: ATK +atk; 1 + attack@cnt drones (+1 from 头狼 stage 3) fly the PRTS 技能流程 (WHITW2_* above). Every
    // drone is out, so she makes no normal attack of her own (`noAttack`); a drone on its target attacks it every attack
    // interval of hers (her live ASPD; [ASSUMED] the first hit as it arrives) for ATK × its OWN funnel ramp — the trait's
    // init, +delta per hit on the same target, the cap (头狼 stage 1 raises it), back to init on a new target (PRTS 分支特性
    // 信息 驭械术师 "浮游单元攻击不同目标…时，上述的伤害立刻恢复至初始值"). That damage is arts and neither a normal attack
    // nor skill damage (PRTS S3 备注 "该技能释放的浮游单元造成的伤害不属于普通攻击/技能直接伤害", which for this skill
    // overrides the branch note "通过技能释放的浮游单元造成技能直接伤害": no 'attack' hook, isAttack / isSkill false — the
    // on-attack items skip it; it is still 普通伤害, so the 叙拉古 6 proc rolls on it, bonds/core.js siracusaRolls), and
    // 缴械 does not stop it (PRTS 驭械术师 "…不受缴械类效果
    // 制约"); [ASSUMED] nor do her stun, freeze or silence (PRTS names only 缴械) — the skill ticks on and so do the drones.
    // Around every drone (attack@range_radius): move speed attack@move_speed and, once per second, attack@magic_atk_scale
    // × ATK arts (不叠加: one hit per enemy whatever the number of drones); [ASSUMED] that area hit keeps `isSkill` (a skill
    // DoT — the 备注 speaks of 直接伤害) and is 持续伤害 (tag dot: PRTS 备注 "持续法术伤害" — no 叙拉古 6 roll, 锡人's
    // 凋敝魂灵 raises it). A knocked-out / withdrawn wolf (onEnd cleared the drones mid-tick, e.g. from a
    // kill hook) deals nothing more in that tick.
    skill: {
      kind: 'duration',
      mods: { atkPct: num(bb.atk) },
      // [CUSTOM] every drone is out, but she keeps attacking with her own hit (ATK × 100 %, no drone ramp): the owner's
      // account of the official game (was: no normal attack at all)
      attack: { noDrone: true },
      onStart({ battle, unit }) {
        unit.mem.drones = [];
        unit.mem.droneAcc = 0;
        releaseDrones(battle, unit, droneCount(unit));
        // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the released units are drawn by their official
        // projectiles (projectile_chr_whitw2_funnel_s3_N: render/ofx/battle.js _wolf) — nothing generic (`nofx`)
        battle.fx('drones', { x: unit.x, y: unit.y, id: unit.id, n: unit.mem.drones.length, nofx: true });
      },
      onTick({ battle, unit, dt }) {
        const D = unit.mem.drones;
        if (!D) return;
        const gone = () => !unit.alive || unit.mem.drones !== D;
        // 头狼 stage 3 reached while the skill runs: the extra drone is released (PRTS ① "补充浮游单元"; [ASSUMED] only it spreads)
        const add = droneCount(unit) - D.length;
        if (add > 0) { releaseDrones(battle, unit, add); battle.fx('drones', { x: unit.x, y: unit.y, id: unit.id, n: add, nofx: true }); }   // [CUSTOM] (no fallbacks) as above
        // [CUSTOM] (owner's report 2026-11-11: "it locks on to a invulnerable enemy, it should find a new target if it is
        // invulnerable") an invulnerable enemy is no target: a drone chasing / locked on one lets go and seeks another
        const ok = (e) => e && e.alive && !e.hidden && !e.s.flags.invulnerable && canTargetEnemy(unit, e, ANY);
        for (const d of D) {
          if (gone()) return;
          flyDrone(battle, unit, d, dt, ok);
        }
        if (gone()) return;
        const near = new Set();
        for (const d of D) for (const e of battle.foesInRadius(d.x, d.y, R)) if (ok(e)) near.add(e);
        if (slow) for (const e of near) battle.addBuff(e, { key: 'whitw2:slow', duration: 0.2, refresh: 'replace', mods: { moveMul: Math.max(0, 1 + slow) }, source: unit });
        unit.mem.droneAcc += dt;
        if (unit.mem.droneAcc + 1e-9 >= 1) {
          unit.mem.droneAcc -= 1;
          for (const e of near) {
            if (gone()) return;
            if (e.alive) battle.dealDamage(unit, e, { amount: unit.s.atk * dmgScale, type: 'arts', isSkill: true, tags: ['skill', 'drone', 'dot'] });
          }
          // (a drone on its target already pulses with each of its attacks)
          // [CUSTOM] only where the pulse hit someone (the client draws a claw tear there: render/drones.js)
          for (const d of D) if (d.phase !== 'lock' && battle.foesInRadius(d.x, d.y, R).some(ok)) battle.fx('drone', { x: d.x, y: d.y, id: unit.id });
        }
      },
      onEnd({ unit }) { unit.mem.drones = null; },
    },
    talents: [
      { install(battle, unit) { // 头狼
        const iv = Math.max(1, num(t0.interval, 20)), cap = num(t0.scale, 1), sil = num(t0['attack@silence_duration']);
        const baseFunnel = unit.profile?.funnel ? { ...unit.profile.funnel } : null;
        const baseHits = Math.max(1, Math.floor(num(unit.profile?.hits, 1)));
        battle.on('deploy', ({ unit: u }) => {
          if (u !== unit) return;
          unit.mem.wolfStage = 0;
          if (unit.profile) { unit.profile.hits = baseHits; if (baseFunnel) unit.profile.funnel = { ...baseFunnel }; }
        }, { owner: unit });
        aura(battle, unit, 1, () => {
          const st = Math.min(3, Math.floor((battle.time - unit.deployedAt + 1e-6) / iv));
          if (st <= (unit.mem.wolfStage || 0)) return;
          unit.mem.wolfStage = st;
          // stage 1: 伤害上限提高10% (funnel cap × scale)
          if (st >= 1 && baseFunnel && unit.profile) unit.profile.funnel = { ...baseFunnel, max: baseFunnel.max * cap };
          // stage 3: 数量+1 — one more drone hits her target with every normal attack (and S3 releases one more)
          if (st >= 3 && unit.profile) unit.profile.hits = baseHits + 1;
          // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the game shows no effect for a 头狼 stage
          // (no talentFx in the bindings, no talent prefab in whitw2.json): nothing generic (`nofx`)
          battle.fx('talent', { x: unit.x, y: unit.y, id: unit.id, name: 'alpha', stage: st, nofx: true });
        });
        // stage 2: 造成伤害时使目标特殊能力失效2秒 (= silence)
        if (sil > 0) battle.on('damaged', (ctx) => {
          if (ctx.source !== unit || (unit.mem.wolfStage || 0) < 2 || !ctx.target.alive || ctx.target.side !== 'enemy' || ctx.type === 'element') return;
          battle.applyStatus(ctx.target, 'silence', { duration: sil, source: unit });
        }, { owner: unit });
      } },
      { install(battle, unit) { // 叙拉古的荣幸: one team effect per player, the strongest copy's numbers
        const S = bstate(battle);
        S.siracusa ??= new Map();
        const cur = S.siracusa.get(unit.ownerId);
        const sp = num(t1.sp), as = num(t1.attack_speed);
        if (cur) { cur.sp = Math.max(cur.sp, sp); cur.as = Math.max(cur.as, as); return; }
        const cfg = { sp, as };
        S.siracusa.set(unit.ownerId, cfg);
        const sira = (u) => u && u.kind === 'op' && u.ownerId === unit.ownerId && hasBond(u, 'siracusaShip');
        // 初始技力+5: every (re)deployment starts with +5 SP (not on top of the SP a unite helper carries over)
        battle.on('deploy', ({ unit: u, initial }) => {
          if (!(cfg.sp > 0) || !sira(u) || !u.skill) return;
          if (initial && u.carry && Number.isFinite(u.carry.sp)) return;
          u.skill.gainSp(cfg.sp, 'talent');
        });
        // elite: 首次触发技能后攻击速度+10
        battle.on('skillStart', ({ unit: u }) => {
          if (!cfg.as || !sira(u) || u.mem.siracusaHonor === u.deploySeq) return;
          u.mem.siracusaHonor = u.deploySeq;
          battle.addBuff(u, { key: 'whitw2:honor', mods: { aspd: cfg.as } });
        });
      } },
    ],
  };
}

export default {
  chess_char_6_18_a: whitw2,
};
