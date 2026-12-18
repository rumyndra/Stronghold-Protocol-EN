// server/sim/content/enemies/archetypes.js — ability archetypes of the enemy kits (split from content/enemies.js; the
// module map is in its header): stealth, splashAttack, deathBoom, refraction, float, prisoner, reborn, frontGuard,
// unbalanced, artsBarrier, husk, statue, bleed, pollution, dmgZone, skill(), blinkForward … and the archetype kits
// reused by several keys (kitEp, kitTimes …).

import { MOVE_SCALE, COLS, STEALTH_RESTORE } from '../../constants.js';
import {
  HUSK_REBIRTH, BOOM_RADIUS, POLLUTION_INTERVAL, STEALTH_RESTORE_BY_KEY, DUCK_STEALTH_RESTORE, nthOf, stOf, safe, num, T, elem, hurt,
  areaAllies, areaAlliesInTiles, zone, spawnChildren, standableSpread, remainingRoute, stepToward, setHits, hitCount, setForm, auraBuff,
  unbalancedNow, castSlot, ofxOn, ofxOff, addFxBuff, talentSfx,
} from './helpers.js';
import { hypot } from '../../detmath.js';

// ---------------------------------------------------------------------------------------------------------------
// archetypes

/**
 * 隐匿: permanent stealth. Blocked it is lifted; it hides again STEALTH_RESTORE s after the block ends, or after its own
 * "（解除阻挡N秒后恢复）" (STEALTH_RESTORE_BY_KEY → buff `data.stealthRestore`; Battle._stealthSwitch) — a 鸭爵 swap (tag
 * 'duck') no sooner than DUCK_STEALTH_RESTORE s (the owner's decision of 2026-10-07, a deliberate deviation).
 */
const stealth = () => ({
  spawn(b, e, a, ab) {
    let n = STEALTH_RESTORE_BY_KEY[ab.key];
    if (e.tag === 'duck' && (n ?? STEALTH_RESTORE) < DUCK_STEALTH_RESTORE) n = DUCK_STEALTH_RESTORE;
    b.addBuff(e, { key: 'ab:stealth', flags: { stealth: true }, persist: true, data: n != null ? { stealthRestore: n } : {} });
  },
});

/** 无法被阻挡. */
const unblockable = () => ({ spawn(b, e) { b.addBuff(e, { key: 'ab:unblockable', flags: { unblockable: true }, persist: true }); } });

/**
 * "受到伤害时开始奔跑，移动速度+N%" (鸭爵 `run.attack@move_speed`): the first damage it takes ⇒ move speed ×(1 + v) for good —
 * PRTS 鸭爵 天赋 "移动速度+400%" for v 4, PRTS 卫戍协议：盟约 下半/PRTS盟约记录 鸭爵 备注 "受伤后移动速度+300%" for the act2 v 3.
 */
// [CUSTOM] (owner's report 2026-11-03: the duck's running clip did not play) running, it switches to its 'run' form: its
// battle prefab's Graphic maps the anim key Run to the clip Run (enm_pfb: 鸭爵 Move → Move, Run → Run) — render/units.js FORMS
const runWhenHit = (v) => ({ taken(c, b, e, a) {
  if (a.on || !(v > 0)) return;
  a.on = true;
  b.addBuff(e, { key: 'ab:duckRun', persist: true, mods: { moveMul: 1 + v } });
  // ([CUSTOM 2026-12-18] its duckmi_speed_up's ON_BUFF_START sound)
  setForm(b, e, 'run', 'duckRun', { sfx: 'battle.ON_BUFF_START.duckmi_speed_up' });
} });

/**
 * 频次 (the 14 器物 keys, kitTimes): maxHp = hits = the data's max HP × the spawn's HP multiplier. The round effects reach
 * these units like any enemy (攻坚装备 / II / III leave out only 炎佑), but not 补给线 / 补给线II, whose `enemy_exclude` lists
 * exactly these 14 keys (activity_table aceffect_enemy_2 / 2_2, data/effects.json): that share (`mods.supplyHpMul`, co-op
 * 终极 R5–R15) comes out again — a 频次 enemy's death spawn inherits the parent's mods, so it travels with them. Whole hits:
 * setHits rounds [ASSUMED: no source says how a fractional count rounds]. Until 0.2.1 the count was the data's whatever
 * the difficulty (PR #272).
 */
const times = (artsOnly = false) => ({
  spawn(b, e) {
    const s = Number(e.mods && e.mods.supplyHpMul);
    setHits(e, e.base.maxHp / (Number.isFinite(s) && s > 0 ? s : 1));
    hitCount(b, e, true, artsOnly);
  },
});

/** "只能被阻挡数大于等于N的单位阻挡". */
const blockWeight = (n) => ({ spawn(b, e) { e.blockWeight = n; } });

const taunt = (n) => ({ spawn(b, e) { if (n) b.addBuff(e, { key: 'ab:taunt', mods: { taunt: n }, persist: true }); } });

const maxTargets = (n) => ({ spawn(b, e) { if (n > 1) e.profile.maxTargets = n; } });

/** Element damage on every attack hit: ATK × ratio. */
const ep = (el, ratio, sil = false) => ({ sil, dealt(c, b, e) { if (ratio > 0) elem(b, e, c.target, el, e.s.atk * ratio); } });

/** Status on every attack hit. */
const onHitStatus = (key, dur, value) => ({ dealt(c, b, e) { if (dur > 0) b.applyStatus(c.target, key, { duration: dur, source: e, value }); } });

/**
 * A normal attack that splashes around its target (PRTS: "对主目标造成…普通伤害，对溅射目标造成…溅射伤害"): 碎骨's grenade,
 * “巨大的丑东西” / “墓碑”'s unblocked ranged attack, 烹泉 / 沏虹's attack, 集团军重型火炮's shell. Its mode is fixed when the
 * attack starts (`before`): `unblocked` = only an attack begun while not blocked splashes (the others are the plain melee
 * hit at `meleeScale`). The main target takes the engine's attack at `scale` × ATK (e.profile.atkScale, a normal attack:
 * on-hit effects apply); when it lands (the main hit's 'hit', before its dodge) the others around the target take
 * `scale` × ATK as a splash — an area selection (areaAllies / areaAlliesInTiles: no 隐匿 ally, the blocker included
 * (GitHub #97), no airborne 起飞 one for a ground enemy; 迷彩 is not checked — DESIGN §22.12). `tiles` 1 = the target's tile and
 * its 8 neighbours (格子判定), else `radius` around the target (中点判定). `noAir`: "不可对空" (a flying ally — the 炎佑
 * dragon — is skipped; without it "可溅射飞行单位"). `dodge`: the splash hits may be dodged (烹泉 / 沏虹, whose PRTS 天赋 calls
 * them 法术普通伤害 — a normal attack's damage); a 溅射伤害 splash cannot. `onEach(b, e, u)` runs on every unit hit (the target
 * after its damage).
 */
// [CUSTOM 2026-11-27] (owner: "Corrupted Knight kit needs an audit") `shape` 'plus': with `tiles`, the target's cross (周围四格:
// 腐败骑士's range x-5) instead of the 3×3 box; `fxKind` null: no procedural blast (the official attack hit draws the area)
function splashAttack({ scale = 1, meleeScale = 1, unblocked = true, tiles = 0, shape = 'box', radius = 0, noAir = false, dodge = false, fxKind = 'splash', onEach = null } = {}) {
  return {
    before(c, b, e, a) {
      a.splash = !unblocked || !e.blockedBy; e.profile.atkScale = a.splash ? scale : meleeScale;
      // [CUSTOM] (owner's report 2026-11-02: 碎骨 only ever played his ranged attack) the blocked attack is the melee one
      // (碎骨's official Combat ability beside his ranged Attack): it strikes at once, no shell flying ('atk' kind 'none':
      // the client plays the model's melee clip and effects, render/ofx meleeAbility)
      if (a.np0 === undefined) a.np0 = !!e.profile.noProjectile;
      if (unblocked) e.profile.noProjectile = a.np0 || !a.splash;
    },
    hitOut(c, b, e, a) {
      const t = c.target;
      if (!a.splash || !c.dmg.isAttack || !t) return;
      // (id + shot: the attack's own splash — the client shows the official projectile's hit there instead, when it has one)
      // (a 'plus' blast: r = tiles — the client's disc of that radius is the cross; r + 0.5 would take the diagonals)
      if (fxKind) b.fx('explode', { x: t.x, y: t.y, r: tiles > 0 ? (shape === 'plus' ? tiles : tiles + 0.5) : radius, kind: fxKind, ...(tiles > 0 ? { tiles: shape } : {}), id: e.id, shot: 1 });
      const area = tiles > 0 ? areaAlliesInTiles(b, e, t.tileR, t.tileC, shape, tiles) : areaAllies(b, e, t.x, t.y, radius);
      for (const u of area) {
        if (u === t || (noAir && u.isFlying)) continue;
        hurt(b, e, u, e.s.atk * scale, c.dmg.type, { tags: ['splash'], canDodge: dodge });
        if (onEach && u.alive) onEach(b, e, u);
      }
    },
    dealt(c, b, e, a) { if (a.splash && onEach && c.target.alive) onEach(b, e, c.target); },
  };
}

/**
 * Tile keys of an enemy's path up to its next checkpoint, its own tile included (PRTS “复仇者” 冲锋 "位于自身下个检查点前的后续
 * 路径上(包含自身当前所在地块)"): the tiles its current move leg crosses — the straight segments through the leg's smoothed
 * waypoints (ai.js planLeg; the last one is the leg's checkpoint), sampled every quarter tile.
 */
function pathKeysAhead(e) {
  const keys = new Set([Math.round(e.y) * COLS + Math.round(e.x)]);
  const R = e.route;
  if (!R || !Array.isArray(R.pts)) return keys;
  let x = e.x, y = e.y;
  for (let i = R.ptIdx ?? 0; i < R.pts.length; i++) {
    const p = R.pts[i], n = Math.max(1, Math.ceil(hypot(p.x - x, p.y - y) * 4));
    for (let k = 1; k <= n; k++) keys.add(Math.round(y + ((p.y - y) * k) / n) * COLS + Math.round(x + ((p.x - x) * k) / n));
    x = p.x; y = p.y;
  }
  return keys;
}

/** "不会攻击飞行单位" (an engine candidate filter, ai.js enemyAttack: the 炎佑 dragon is a flying ally). */
const noAirTargets = () => ({ spawn(b, e) { e.profile.canTarget = (u) => !u.isFlying; } });

/**
 * 抵抗 (ba.buffres, the engine `resist` status: control durations halved, 麻痹 loses 1 stack every 5 s) + optional
 * immunities. Value from the talent's `Buff.one_minus_status_resistance` when present (−0.5 ⇒ half).
 */
const resist = (immune = []) => ({
  spawn(b, e, a, ab) {
    const v = -(T(ab, 'Buff.one_minus_status_resistance') ?? -0.5);
    b.applyStatus(e, 'resist', { source: e, value: v > 0 ? Math.min(1, v) : 0.5 });
    if (immune.length) ab.immune = new Set([...(ab.immune || []), ...immune]);
  },
});

const immuneTo = (...keys) => ({ spawn(b, e, a, ab) { ab.immune = new Set([...(ab.immune || []), ...keys]); } });

/** Every Nth attack: status on the targets ("攻击2次后，下一次攻击会晕眩目标"). */
// [CUSTOM 2026-12-18] (owner: "do them all") NTH_FX[defId]: the Nth attack's ability's own effects — `ready`, its `_effect`
// (on the enemy while the next attack is that one: 码头水手长's StunCombat enemy_hvyslr_2_attack_01_buff, 无胄盟清扫小队's
// PowerAttack enemy_mlasrt_buff_01) and `status`, the effect its _activeBuffs status wears on the unit it hits for as
// long (StunCombat's stun: enemy_hvyslr_2_buff)
export const NTH_FX = Object.freeze({
  enemy_1160_hvyslr_2: Object.freeze({ ready: 'enemy_hvyslr_2_attack_01_buff', status: 'enemy_hvyslr_2_buff' }),
  enemy_1183_mlasrt: Object.freeze({ ready: 'enemy_mlasrt_buff_01' }),
});
const nthReady = (b, e, a, n) => {
  const f = NTH_FX[e.defId];
  if (!f || !f.ready) return;
  const on = (a.n + 1) % n === 0;
  if (on === !!a.ready) return;
  a.ready = on;
  if (on) ofxOn(b, e, f.ready, { key: `nth:${e.id}` }); else ofxOff(b, e, `nth:${e.id}`);
};
const nthAttackStatus = (n, key, dur, sil = true, s = null) => ({
  sil,
  spawn(b, e, a) { a.n = 0; nthReady(b, e, a, n); },
  // the Nth attack is the skill's (display only: its slot for the client, castSlot)
  before(c, b, e, a) { if (s && (a.n + 1) % n === 0) castSlot(b, e, s); },
  attack(c, b, e, a) {
    a.n++;
    nthReady(b, e, a, n);
    if (a.n % n) return;
    const sfx = NTH_FX[e.defId]?.status;
    for (const t of c.targets) {
      if (!t.alive || !(dur > 0) || (c.targetDeployments && c.targetDeployments.get(t) !== t.deploySeq)) continue;
      b.applyStatus(t, key, { duration: dur, source: e });
      if (sfx) ofxOn(b, e, sfx, { on: t, dur });
    }
  },
  death(c, b, e) { ofxOff(b, e, `nth:${e.id}`); },
});

/** Every Nth attack deals ×scale (+ optional element). */
const nthAttackPower = (n, scale, el = null, ratio = 0, s = null) => ({
  spawn(b, e, a) { a.n = 0; a.power = false; nthReady(b, e, a, n); },
  before(c, b, e, a) { a.power = (a.n + 1) % n === 0; if (a.power && s) castSlot(b, e, s); },
  hitOut(c, b, e, a) { if (a.power && c.dmg.isAttack) c.dmg.amount *= scale; },
  dealt(c, b, e, a) { if (a.power && el && ratio > 0) elem(b, e, c.target, el, e.s.atk * ratio); },
  attack(c, b, e, a) { a.n++; nthReady(b, e, a, n); },
  death(c, b, e) { ofxOff(b, e, `nth:${e.id}`); },
});

/** Aura on other enemies within r: timed buff refreshed every iv s. */
// [CUSTOM] (owner's report 2026-11-13: "Defender-4 … should have an aura for boosting enemies defence, and enemies that
// have their defence boosted have an effect") `official`: the game's talent buff key the aura puts on its targets (御4's
// defdrn_t_defup) — the buff carries it with the aura's owner as its source ('tfx' with that source), and the client
// shows that owner's effect for it on each target (bindings talentFx: defdrn_buff_01_self; render/ofx/battle.js _talentHit)
const enemyAura = (r, key, mods, sil = true, iv = 0.5, official = null) => ({
  sil, iv,
  tick(b, e) { for (const o of b.enemiesInRadius(e.x, e.y, r)) if (o !== e) auraBuff(b, o, key, iv, mods, null, false, official ? { official, source: e } : null); },
});

/**
 * Aura on allies within r — every ally there, 隐匿 ones included: its one user, 寒霜, is PRTS's own example of an enemy
 * debuff that "无视隐匿状态起作用" (PRTS 作战机制 §隐匿与Buff的关系: "敌方寒霜的攻速下降Debuff").
 */
const allyAura = (r, key, mods, sil = true, iv = 0.5, flags = null, official = null) => ({
  sil, iv,
  tick(b, e) { for (const u of b.alliesInRadius(e.x, e.y, r)) auraBuff(b, u, key, iv, mods, flags, true, official ? { official, source: e } : null); },
});

/** Self ATK buff once HP first drops below ratio. */
// HpRatioToggleChecker (_minHpRatio 0, max = blackboard hp_ratio, _useLTForMax 0, _toggleOnce 0): on while HP ratio ≤ ratio,
// off again once healed above it (until r278: on at < ratio, for good)
// ([CUSTOM 2026-12-02] `official`: the game's buff key, for its effect — “复仇者”'s enemy_reid_atkup_effect)
const lowHpBuff = (ratio, mods, key = 'ab:lowhp', official = null) => {
  const check = (b, e, a) => {
    const want = e.hpRatio <= ratio + 1e-9;
    if (want === !!a.on) return;
    a.on = want;
    if (want) b.addBuff(e, { key, mods, persist: true, visible: true, ...(official ? { official } : {}) });
    else b.removeBuff(e, key);
  };
  return { taken(c, b, e, a) { check(b, e, a); }, tick(b, e, a) { check(b, e, a); } };
};

/** The 岁 family's DeadSpawn _randomDelayRange (enemy_1195_sfyin … enemy_1209_sfden prefabs). */
const SUI_SPAWN_RANDOM_DELAY = 0.7;

/** Death spawn ("被击倒后生成N个<X>"). SummonEnemiesFollowMyRoute: `delay` (its blackboard 'delay' / _delayTime) holds the
 *  summons back; `randomDelay` (_useRandomDelay + _randomDelayRange) delays each one by a further [0, range) s. */
function spawnLater(b, e, key, cnt, extra = {}, { delay = 0, randomDelay = 0 } = {}) {
  if (!(delay > 0) && !(randomDelay > 0)) { spawnChildren(b, e, key, cnt, extra); return; }
  const pos = extra.pos ?? [e.y, e.x], route = extra.route ?? remainingRoute(e);
  const n = Math.max(0, Math.min(20, Math.floor(cnt)));
  for (let i = 0; i < n; i++) {
    const off = n > 1 ? (i - (n - 1) / 2) * 0.2 : 0;
    const d = delay + (randomDelay > 0 ? b.rng.range(0, randomDelay) : 0);
    b.after(d, () => spawnChildren(b, e, key, 1, { ...extra, pos: standableSpread(b, e, [pos[0], pos[1] + off]), route }), { holdsBattle: true });
  }
}
const deathSpawn = (key, cnt, extra = {}, delays = {}) => ({
  death(c, b, e) { if (c.reason === 'killed' && key && cnt > 0) spawnLater(b, e, key, cnt, extra, delays); },
});

/**
 * Death explosion on the allies within r it can select (areaAllies — PRTS 高能源石虫 / 冰爆源石虫 / 卷心籽 死亡爆炸 "…无视迷彩，
 * 不可对空", no 无视无法选择: a 隐匿 ally is spared; the dead enemy blocks nobody). `noAir` (default — all three say so):
 * a flying ally (the 炎佑 dragon) is skipped; until 0.2.1 it took the blast (community report: 炎祐吃到了不该吃到的地面伤害).
 */
// [CUSTOM] (owner's report 2026-11-15) `ofx` / `sfx`: the game's own blast effect (played at the spot, from the enemy's
// effect document) and sound bank — the generic explosion is then left out (`nofx`)
const deathBoom = ({ scale, type = 'phys', r = BOOM_RADIUS, status = null, sil = true, cond = null, noAir = true, ofx = null, sfx = null }) => ({
  sil,
  death(c, b, e, a) {
    if (c.reason !== 'killed' || (cond && !cond(e, a))) return;
    const atk = e.s.atk;
    if (ofx) b.fx('ofx', { x: e.x, y: e.y, id: e.id, src: e.id, at: 'spot', name: ofx, ...(sfx ? { sfx } : {}) });
    b.fx('explode', { x: e.x, y: e.y, r, kind: 'deathBoom', id: e.id, ...(ofx ? { nofx: true } : {}) });
    for (const u of areaAllies(b, e, e.x, e.y, r)) {
      if (noAir && u.isFlying) continue;
      if (scale > 0) hurt(b, e, u, atk * scale, type);
      if (status && u.alive) b.applyStatus(u, status.key, { duration: status.dur, source: e, value: status.value });
    }
  },
});

/**
 * 折射: RES +res while not silenced. 镜膜's optional max HP bonus is permanently lost on the first silence
 * (PRTS 假想敌：镜膜, 天赋: "受沉默影响后失效，无法恢复"); its fan stays in the stopped B_* form afterwards.
 */
// ([CUSTOM 2026-12-18] `hpFx`: the game's key of its max-HP buff, for its effect until the first silence — 假想敌：镜膜's
// enemy_acrefr_refacting_hp wearing enemy_acrefr_idle_a; its 'stopped' form is its NoRef mode — render FORM_MODE_BY_ENEMY)
const refraction = (res, hpPct = 0, hpFx = null) => ({
  silAware: true,                                                    // SILENCE-flagged: silence switches it off in tick()
  spawn(b, e) { if (hpPct && hpFx) b.addBuff(e, { key: 'ab:refractHp', persist: true, official: hpFx }); },
  tick(b, e, a) {
    const on = !e.s.flags.silence;
    if (hpPct && !on && !a.hpLost) {
      a.hpLost = true;
      b.removeBuff(e, 'ab:refractHp');
      setForm(b, e, 'stopped');
    }
    if (on === a.on) return;
    a.on = on;
    // [CUSTOM] (owner's request 2026-11-04) the game's own purple 折射 effect on the enemy while it is on (its talent buff
    // enemy_refracting: bindings talentFx / mode buffs → enemy_dushdo_2_buff_01 / _03, client ofx talent) instead of the
    // stand-in status icon (no longer `visible`)
    if (on) b.addBuff(e, { key: 'ab:refraction', mods: hpPct && !a.hpLost ? { resFlat: res, hpPct } : { resFlat: res }, persist: true, official: 'enemy_refracting' });
    else b.removeBuff(e, 'ab:refraction');
  },
});

/**
 * 近地悬浮 (ba.float "无法被阻挡或近战攻击"; PRTS 术语释义: "此类效果开始时，单位强制解除阻挡，随后行动方式变为飞行（算作空中
 * 单位）… 无论飞行与否，单位只会采用地面寻路"): while floating the enemy carries the 'ab:float' buff — unblockable, an air unit for
 * every targeting / ground-only rule (flag `float` ⇒ Unit.isFlying: melee operators, 迷迭香's ground-only shots and
 * splash, ground traps and terrain skip it; ranged attacks hit it) with 失衡免疫 (`noDisplace`, "初始模式：近地悬浮，失衡
 * 免疫" on the enemies' PRTS pages) — its `motion` stays WALK, so it keeps the ground path (and 浮空 can still lift it:
 * Battle.applyStatus refuses data flyers only). Losing the float is each
 * enemy's own ability (PRTS; 缚地 "使部分近地悬浮敌人掉落" is "实为敌人自身的能力"): kitSyufo, kitParrot. 喷气人's 飞行模式 is
 * the same state for 7 s (its 'ab:takeoff' buff carries the flags; kitLeaderMisc).
 */
const FLOAT_KEY = 'ab:float';

const setFloat = (b, e, on) => {
  if (on) b.addBuff(e, { key: FLOAT_KEY, flags: { unblockable: true, float: true, noDisplace: true }, persist: true });
  else b.removeBuff(e, FLOAT_KEY);
};

const float = () => ({ spawn(b, e) { setFloat(b, e, true); } });

/** The enemies whose kit spawns them hovering (float()): the match's bot counts them as air units (bot.js fieldModel). */
export const HOVER_KEYS = Object.freeze(['enemy_2025_syufo', 'enemy_10045_parrot']);

/**
 * "生命值首次降至一半以下时，在数秒内陷入恐惧" (SelfFear; PRTS “萨科塔之翼/之眼/昂首” "生命值首次低于50%时，对自身施加持续5s的恐惧，
 * 在5s内移动速度最终提升至150%"). The fear's source is the enemy itself, so it has no 恐惧可达地块: for SelfFear.fear s it
 * flies to random points of its own tile (±0.25) at ×move_speed — the engine's 恐惧 movement (fear.js; user playtest #6
 * item 13, "小范围乱飞") — then flies on along its route.
 */
// ([CUSTOM 2026-12-18] (owner: "do them all") `runFx`: the effect its *_t[self_speed_up] wears while the speed lasts —
// enemy_hlbird_buff_01 / enemy_hlegle_buff_02 / enemy_hllevi_buff_03)
const selfFear = (ab, runFx = null) => ({
  taken(c, b, e, a) {
    if (a.done || !(e.hpRatio < 0.5)) return;
    a.done = true;
    const fear = T(ab, 'SelfFear.fear') ?? 0;
    if (fear > 0) b.applyStatus(e, 'fear', { duration: fear, source: e });
    // PRTS “萨科塔之翼/之眼”: "在5s内移动速度最终提升至150%" — move_speed 1.5 is the final multiplier
    const ms = T(ab, 'SelfFear.move_speed') ?? 0, sd = T(ab, 'SelfFear.speed_duration') ?? 0;
    const run = { key: 'ab:fearRun', duration: sd, mods: { moveMul: ms }, flags: { unblockable: true } };
    if (ms > 0 && sd > 0) { if (runFx) addFxBuff(b, e, run, runFx); else b.addBuff(e, run); }
  },
});

/**
 * Prisoners (孤岛风云: 禁锢 → 解放). The official battle prefabs (local client battle/enm_pfb_*.ab) have three modes and the
 * buff templates (buff_template_data enemy_confinement, enemy_confinement[atk_cnt], enemy_liberty_listener[warning]) move
 * between them: the 禁锢终端 starts with `confinement.times` charges; before each attack (ON_BEFORE_ATTACK — here the
 * `before` hook: an attack 麻痹 interrupts never gets there, PRTS 拳师囚犯 "在持有麻痹的情况下，攻击不计数") one is spent, and
 * the one that leaves a single charge switches it to mode R, the warning — still confined, its collar light blinking
 * orange; before the next attack it switches to mode L, 【解放】, so the times-th attack already hits freed (PRTS
 * "进行第4次攻击前，切换至解放状态"; until 0.2.0 it was freed after that attack's damage). The model follows the mode
 * (setForm: UnitInfo `form`, render/units.js FORMS): the manifest's clips are the grey confined set, 'warning' the orange
 * set, 'liberty' the red one — the 'liberate' fx carries it (a community report of 2026-10-06: they came out of the gate
 * drawn freed and never changed).
 */
function prisoner(ab, { freeAll = false } = {}) {
  const t = (k) => T(ab, k) ?? 0;
  const times = Math.max(1, Math.round(T(ab, 'confinement.times') ?? 4));
  const liberate = (b, e, a) => {
    if (a.free || !e.alive) return;
    a.free = true;
    b.removeBuff(e, 'ab:confined');
    b.addBuff(e, { key: 'ab:liberty', persist: true, visible: true, mods: {
      atkPct: t('liberty.atk'), defIgnorePct: t('liberty.def_penetrate'), resFlat: t('liberty.magic_resistance'), hpRegen: t('liberty.hp_recovery_per_sec') } });
    // (`opener`: this liberation frees the whole field — 重犯's LibertyOthersAbility, its enemy_lifbos_open_start)
    // [CUSTOM] (owner's report 2026-11-05: no sound) `sfx`: the game's bank of the 解放 buff starting,
    // battle.ON_BUFF_START.enemy_liberty[state] (audio_data: e_skill_unlock, mixer Battle_BE_NImp)
    setForm(b, e, 'liberty', 'liberate', { ...(freeAll && !stOf(b).freedAll ? { opener: 1 } : {}), sfx: LIBERTY_SFX });
    if (freeAll && !stOf(b).freedAll) {
      // "第一次解放时同时解放全场敌人"
      stOf(b).freedAll = true;
      for (const o of b.aliveEnemies()) for (const x of (o.mem.ab ? o.mem.ab.list : [])) if (x.liberate && !x.free) x.liberate(b, o, x);
    }
  };
  return {
    liberate,
    spawn(b, e, a) {
      a.n = 0; a.free = false;
      b.addBuff(e, { key: 'ab:confined', persist: true, visible: true, mods: { aspd: t('confinement.attack_speed'), defFlat: t('confinement.def') } });
    },
    before(c, b, e, a) {
      if (a.free) return;
      if (++a.n >= times) liberate(b, e, a);
      else if (a.n === times - 1) setForm(b, e, 'warning');
    },
    // [CUSTOM] (owner's report 2026-11-05: 重犯's aura played at the impact of his 4th attack, in the game it comes as the
    // swing starts) the times-th attack's swing frees it as it starts — its wind-up (ai.js: `e.swing` from the attack's
    // first frame) — so the liberation's effects, sound and red clips come with the swing and the attack lands freed, as
    // before. A swing that 麻痹 will interrupt (a stack held now) is left to `before`, which never sees it — such an
    // attack does not count (PRTS 拳师囚犯 "在持有麻痹的情况下，攻击不计数").
    tick(b, e, a) {
      if (a.free || !e.swing || a.n !== times - 1 || (e.buffs.length && e.findBuff('palsy'))) return;
      a.n++;
      liberate(b, e, a);
    },
  };
}

/** [CUSTOM] The official sound bank of a prisoner's 解放 (buff enemy_liberty[state] starting; tools/assets/unitsfx.py). */
export const LIBERTY_SFX = 'battle.ON_BUFF_START.enemy_liberty[state]';

/** Free every confined prisoner on the field (重犯's first liberation, 杰斯顿's killer form). */
function freeAllPrisoners(b) {
  for (const o of b.aliveEnemies()) for (const x of (o.mem.ab ? o.mem.ab.list : [])) if (x.liberate && !x.free) x.liberate(b, o, x);
}

/**
 * 重生 "清空自身身上除白名单外所有Buff" (PRTS 特殊机制 §重生): at a 重生 (reborn(), husk(), statue()) the enemy loses every
 * buff an operator / summon / device put on it and every source-less catalogue status (晕眩, 减速, 恐惧, 脆弱, 诱导 … —
 * buffs.js STATUS). Kept [ASSUMED: the whitelist]: its talents and traits (`persist` buffs, and what it or another enemy
 * gave it — 锏's 抵抗 is a self-applied status, enemy auras refresh every few tenths of a second anyway) and the field's
 * state buffs without a source (on-tile terrain, airflow — re-applied by position — and element burst locks). Without it
 * a 逐火 knocked out while feared (叙拉古 / 妮芙: 恐惧 makes it unblockable) stayed unblockable — so, 隐匿, untargetable —
 * as an ember until the fear ran out. 活性源石's lasting effect (devices.js touchInfection) is no field state but a timed
 * buff that outlives the tile, so it is cleared like any buff (PRTS 特殊机制 非首次标记: "如无特殊说明，也默认同常规Buff一样
 * 可被重生清除"); contact gives it again while the enemy stands on the tile. Kept, its 1 s ticks — each a hit of a husk's
 * 特殊生命值 — killed a 逐火 ember that had crossed the tile long before it could stand up (review of GitHub #33 item 6).
 */
/**
 * The end of a 重生 (PRTS 特殊机制 §重生 "重生结束时，重置自身的通用技能与当前形态的技能冷却为初始冷却"): every ability with a
 * cooldown starts again from its initial cooldown (until 0.1.1 the countdowns ran on through the 重生).
 */
function rebirthCooldowns(e) {
  for (const s of (e.mem.ab && e.mem.ab.list) || []) if (s.cd != null) s.left = num(s.icd, 0);
}

/** devices.js' lasting 活性源石 effect: a timed buff, not field state — cleared at a 重生 (rebirthCleanse). */
const INFECTION_BUFF = 'terrain:infection';

function rebirthCleanse(b, e) {
  for (const x of e.buffs.slice()) {
    if (x.persist || (x.source && x.source.side === 'enemy')) continue;
    if (x.source || x.status || x.key === INFECTION_BUFF) b.removeBuff(e, x);
  }
}

/**
 * "首次被击倒后重生 / 进入第二形态": the first knock-out is hidden (kill credit and bounty wait for the real death) and starts
 * a rebirth of `dur` s — statuses cleared (rebirthCleanse), invulnerable, untargetable, released by its blocker, inert
 * (no move / attack / skill).
 * `onKo(b, e, a)` runs at once (self-destruct, freeing prisoners …), `during(b, e, a, elapsed)` every tick of it; then the
 * enemy stands up with `hpRatio` of its max HP, `onReborn(b, e, a)` switches the form and `invincible` s of 无敌 follow.
 * `invincibleUntargetable` opts a verified enemy into hostile selection immunity for that same window (Xi, #510).
 * `a.state`: undefined → 'reborn' → 'form2'. The 'telegraph' fx of the knock-out carries `form: 'reborn'` and the 'revive'
 * fx `form: 'form2'`: models with those clip sets (render/units.js FORMS — 锏, 扎罗, “复仇者”, 杰斯顿) play them.
 */
function reborn({ dur = 0, hpRatio = 1, invincible = 0, invincibleUntargetable = false, onKo = null, during = null, onReborn = null, key = 'ab:reborn' } = {}) {
  const finish = (b, e, a) => {
    if (!e.alive || a.state !== 'reborn') return;
    a.state = 'form2';
    b.removeBuff(e, key);
    e.profile.noAttack = a.noAtk;
    if (onReborn) safe(b, e, () => onReborn(b, e, a));
    e.hp = Math.max(1, e.s.maxHp * Math.max(0, Math.min(1, hpRatio)));
    if (invincible > 0) b.addBuff(e, { key: `${key}:inv`, duration: invincible, visible: true,
      flags: { invulnerable: true, ...(invincibleUntargetable ? { untargetable: true } : {}) } });
    if (e.route) e.route.pts = null;
    e.atkCd = 0;
    rebirthCooldowns(e);
    setForm(b, e, 'form2', 'revive', { kind: 'reborn', ...talentSfx(e, 'up') });
  };
  return {
    killed(c, b, e, a) {
      if (a.state) return false;
      a.state = 'reborn';
      a.t0 = b.time;
      a.noAtk = e.profile.noAttack;
      e.unbalanceUntil = -Infinity;   // a 重生 is a forced state change: it ends a 失衡 (PRTS 失衡位移机制 「例如复活」)
      rebirthCleanse(b, e);
      e.hp = Math.min(1, e.s.maxHp);
      // [CUSTOM] (owner's report 2026-11-07: Jesselton Williams "died without reviving … and I got the coin ding for the
      // bounty") the 重生 cannot be cut short: HP loss (流失 — Battle.loseHp, which no invulnerability stops) took the last
      // HP of a unit lying in its rebirth and knocked it out for good; while the rebirth lasts nothing takes it below 1
      // (PRTS 重生: invulnerable and unselectable meanwhile) [ASSUMED for HP loss]
      if (!a.guard && typeof b.on === 'function') a.guard = b.on('fatal', (fc) => { if (fc.unit === e && a.state === 'reborn') fc.prevented = true; }, { owner: e, priority: 100 });
      if (onKo) safe(b, e, () => onKo(b, e, a));
      if (!(dur > 0)) { finish(b, e, a); return true; }
      e.profile.noAttack = true;
      b.addBuff(e, {
        key, duration: dur, visible: true, persist: true,
        flags: { invulnerable: true, untargetable: true, unblockable: true, noMove: true, stun: true },
        onTick: during ? ({ battle }) => during(battle, e, a, battle.time - a.t0) : null,
        onExpire: ({ battle }) => finish(battle, e, a),
      });
      setForm(b, e, 'reborn', 'telegraph', { r: 1, dur, kind: 'reborn', ...talentSfx(e, 'ko') });
      return true;
    },
  };
}

/** 正面减伤: phys/arts damage from allies in front of the enemy (`a.facing` side) × (1 − cut); `face` updates a.facing. */
function frontGuard(cut, face) {
  return {
    spawn(b, e, a) { a.facing = -1; a.px = e.x; },
    tick(b, e, a) { face(b, e, a); },
    hitIn(c, b, e, a) {
      const s = c.source, ty = c.dmg.type;
      if (!s || s.side !== 'ally' || (ty !== 'phys' && ty !== 'arts') || !(cut > 0)) return;
      // CheckIfSourceGridPosFaceTargetGridPos (_faceType FRONT, _faceIfSameCol NONE): grid columns — an attacker in its own
      // column is never "in front" (until r277 compared exact x)
      if ((Math.round(s.x) - Math.round(e.x)) * a.facing > 0) c.dmg.mul *= Math.max(0, 1 - cut);
    },
  };
}

/** Faces its walking direction (horizontal component; keeps the last one while standing). */
const faceMove = (b, e, a) => { const dx = e.x - a.px; if (Math.abs(dx) > 1e-6) a.facing = dx > 0 ? 1 : -1; a.px = e.x; };

/** "始终面向我方干员数量较多的方向": the side with more deployed operators (ties keep the current facing; PRTS 圆仔 "无视其可选性":
 *  隐匿 operators count). */
const faceCrowd = (b, e, a) => {
  let l = 0, r = 0;
  for (const u of b.allies()) { if (u.kind !== 'op') continue; if (u.x > e.x + 1e-6) r++; else if (u.x < e.x - 1e-6) l++; }
  if (r !== l) a.facing = r > l ? 1 : -1;
};

/**
 * 失衡 (unbalanced movement): being pushed / pulled by operators. battle.displace() has no hook, so it is detected as
 * movement beyond the enemy's own route speed between two ticks (teleport legs excluded). `onMove(b, e, a, tiles)`.
 */
function unbalanced(onMove) {
  return {
    tick(b, e, a, dt) {
      const px = a.px, py = a.py, hid = a.hid;
      a.px = e.x; a.py = e.y; a.hid = e.hidden;
      if (px == null || hid || e.hidden) return;
      const own = e.s.moveSpeed * MOVE_SCALE * dt * 1.5 + 1e-3;
      const extra = hypot(e.x - px, e.y - py) - own;
      a.lx = px; a.ly = py;                                          // where the move started (direction for onMove)
      if (extra > 0.05) onMove(b, e, a, extra);
    },
  };
}

/** An arts-only barrier ("吸收法术伤害的屏障") of `amount`; `a.left` = what is left, `refresh(b, e)` restores it.
 *  [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") `layers`: the game's barrier is that many buffs, spent in
 *  order (鼠王's mousek_shield[a] / [b] / [c], 泥岩巨像's enemy_mdrock_s_2[shield_a] / _b / _c — BlockDamage MAGICAL, each
 *  wearing its own effect): each layer is a buff of its own reporting its official key (`official`, render talent()), the
 *  total split evenly between them [ASSUMED: the game gives every layer the blackboard's `dynamic`; the sim keeps the
 *  barrier's total as before]; `hit` plays on every hit a layer blocks (BlockDamage _specifyBlockEffect), `brk` as the last
 *  one breaks (its CreateEffect); `onBroken(b, e)` then (mousek_shield_end's SwitchMode). No generic phase / break fx with
 *  layers: their effects are the game's. */
function artsBarrier(amount, { key = 'ab:artsBarrier', whileUp = null, layers = null, onBroken = null } = {}) {
  const broken = (b, e, a, c) => {
    a.left = 0;
    if (!layers) b.fx('shieldBreak', { x: e.x, y: e.y, id: e.id });
    // Remove HP-changing bonuses after the breaking instance, even if a later effect dodges its overflow.
    c.defer(() => { b.removeBuff(e, key); if (onBroken) onBroken(b, e); });
  };
  return {
    refresh(b, e, a) {
      a.left = amount;
      if (!layers) {
        b.fx('phase', { x: e.x, y: e.y, id: e.id, kind: 'artsBarrier', value: amount });
        b.addBuff(e, { key, persist: true, visible: true, mods: whileUp, injury(c) {
          if (c.type !== 'arts' || !(a.left > 0)) return;
          const take = Math.min(a.left, c.amount);
          a.left -= take;
          c.amount -= take;
          if (a.left > 1e-6) return;
          broken(b, e, a, c);
        } });
        return;
      }
      b.removeBuff(e, key);
      b.addBuff(e, { key, persist: true, visible: true, mods: whileUp });
      const n = layers.length, each = amount / n;
      layers.forEach((L, i) => {
        const lk = `${key}_${String.fromCharCode(97 + i)}`;
        b.removeBuff(e, lk);
        let left = each;
        b.addBuff(e, { key: lk, persist: true, visible: false, official: L.official || undefined, injury(c) {
          if (c.type !== 'arts' || !(left > 0) || !(c.amount > 0)) return;
          const take = Math.min(left, c.amount);
          left -= take;
          a.left = Math.max(0, a.left - take);
          c.amount -= take;
          if (L.hit) ofxOn(b, e, L.hit);
          if (left > 1e-6) return;
          left = 0;
          c.defer(() => b.removeBuff(e, lk));
          if (i === n - 1) { if (L.brk) ofxOn(b, e, L.brk); broken(b, e, a, c); }
        } });
      });
    },
    spawn(b, e, a) { if (amount > 0) a.refresh(b, e, a); },
  };
}

/**
 * "被击倒时暂时变为…，一段时间后重生" (talent Revive[Trigger]: 逐火 embers, 假想敌：再生's puppet). A knock-out of the first form is
 * no kill (credit, bounty and the kill count wait for the real death): HUSK_REBIRTH s of 重生 first — statuses cleared
 * (rebirthCleanse: a feared warrior is no unblockable ember), invulnerable, untargetable, unblockable, immobile, 失衡免疫
 * (PRTS 深池逐火战士 天赋 "被击倒后重生，持续1s，随后变为怨恨的余烬，1s内不移动且持有无敌+无法阻挡+失衡免疫"; PRTS 特殊机制 §重生) —
 * then the husk until `delay` s after that: `hits` HP of 特殊生命值机制 (every damage instance removes 1 — PRTS 特殊机制
 * §特殊生命值机制; engine flag hitCount), no attack (缴械), walking its route on — 隐匿 (`stealthy`: targetable only while
 * blocked and for 3 s after a block ends, the block the knock-out itself releases included — targeting.js
 * enemyStealthed; drawn solid meanwhile) and / or unblockable (`unblock`: 再生's 傀儡 "不可被阻挡"). Killing the husk is
 * the real death; a husk still standing after `delay` s stands up in its first form with full HP, and every later
 * knock-out starts it again ("一次又一次地站起").
 * `onHusk(b, e)` runs as the husk begins, after the 重生 ("进入此形态时": 再生's shields).
 * User report after 0.1.0 (#8): the v2.5 ember stood still, stealthed AND unblockable — nobody could ever target it.
 * fx (setForm): 'ember' {id, hits, dur, form: 'husk'} at the knock-out, 'revive' {id, form: 'revived'} when it stands
 * up (the renderer switches the model's clip set: render/units.js FORMS).
 */
// [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") `bornFx`: the effect its Prop mode's BornAnim buff wears for
// the `born` s (深池逐火战士's enemy_duskls_invincible → enemy_duskls_revive_2); `riseFx`: its RebornToDefault _effects as it
// stands up again (enemy_duskls_revive_3 / _4, 护卫's enemy_duskld_revive_1 / _2)
function husk({ hits, delay, stealthy = true, unblock = false, onHusk = null, key = 'ab:ember', born = 0, rise = 0, bornFx = null, riseFx = null }) {
  // [CUSTOM 2026-12-06] (owner: "dublinn flamechaser soldier … after a few seconds he transforms back. during this transform
  // he has an animation. i think hes supposed to be stationary during it. check the game install") the battle prefabs
  // (enm_pfb_12 enemy_1288_duskls / enemy_1292_duskld): the knock-out's 重生 plays Reborn (= Die), then the Prop mode's
  // BornAnim skill (Talents/Born → enemy_duskls_anim_trigger: TriggerEnemySkill BornAnim) plays Start under
  // enemy_duskls_invincible (abnormalFlags 无敌 / 无法阻挡 / 失衡免疫) — `born` s standing (its Start clip; PRTS "随后变为怨恨的
  // 余烬，1s内不移动且持有无敌+无法阻挡+失衡免疫"); and the way back is a second 重生 — enemy_duskls_revive_listener's
  // SwitchToRebornState (forced) plays Reborn, which the Prop mode turns into Revive, then RebornToDefault — `rise` s
  // standing (its Revive clip), 无敌 and unselectable as every 重生, its statuses cleared. Before, the ember walked through
  // its Start and stood up at once, its Revive clip played while it walked its last second
  const stand = (b, e, a) => {
    if (!e.alive || a.state !== 'husk') return;
    if (!(rise > 0)) { revive(b, e, a); return; }
    a.risingUntil = b.time + rise;
    rebirthCleanse(b, e);
    if (riseFx) ofxOn(b, e, riseFx);
    // (held a little past `rise`: revive() lifts it as it stands — a timer lands on the tick after the buff's own end)
    b.addBuff(e, { key: `${key}:rise`, duration: rise + 0.5, flags: { invulnerable: true, untargetable: true, unblockable: true, noMove: true, noDisplace: true } });
    b._unblock(e);
    b.after(rise, () => revive(b, e, a), { owner: e });
  };
  const revive = (b, e, a) => {
    if (!e.alive || a.state !== 'husk') return;
    a.state = null;
    hitCount(b, e, false);
    e.base.maxHp = a.max;
    e.markDirty();
    void e.s;
    e.hp = e.s.maxHp;
    e.profile.noAttack = a.noAtk;
    b.removeBuff(e, key);
    b.removeBuff(e, `${key}:reborn`);
    b.removeBuff(e, `${key}:rise`);
    b.removeBuff(e, `${key}:born`);
    if (e.route) e.route.pts = null;
    e.atkCd = 0;
    setForm(b, e, 'revived', 'revive');
  };
  return {
    killed(c, b, e, a) {
      // an HP loss (流失 bypasses 无敌) during the 1 s 重生 — or the 重生 back (`rise`) — cannot cut it short
      if (a.state === 'husk' && (b.time < a.rebornUntil || b.time < (a.risingUntil ?? -Infinity))) { e.hp = e.s.maxHp; return true; }
      if (a.state === 'husk' || !(hits > 0) || !(delay > 0)) return false;   // the husk's knock-out is the real death
      a.state = 'husk';
      a.rebornUntil = b.time + HUSK_REBIRTH;
      e.unbalanceUntil = -Infinity;   // a 重生 is a forced state change: it ends a 失衡 (PRTS 失衡位移机制 「例如复活」)
      a.noAtk = e.profile.noAttack;
      a.max = a.max ?? e.base.maxHp;
      rebirthCleanse(b, e);
      e.profile.noAttack = true;
      e.lastAttackAt = -Infinity;                         // the snapshot shows no attack of the fallen warrior
      setHits(e, hits);
      hitCount(b, e, true);
      b.addBuff(e, { key, visible: true, persist: true, flags: { disarm: true, ...(stealthy ? { stealth: true } : {}), ...(unblock ? { unblockable: true } : {}) } });
      b.addBuff(e, { key: `${key}:reborn`, duration: HUSK_REBIRTH, flags: { invulnerable: true, untargetable: true, unblockable: true, noMove: true, noDisplace: true } });
      // ([CUSTOM 2026-12-06] then the ember's BornAnim, `born` s: standing, 无敌, 无法阻挡, 失衡免疫 — selectable, its 隐匿 and
      // hit count on; one buff from the knock-out on, so no tick falls between the two)
      if (born > 0) b.addBuff(e, { key: `${key}:born`, duration: HUSK_REBIRTH + born, flags: { invulnerable: true, unblockable: true, noMove: true, noDisplace: true } });
      if (born > 0 && bornFx) b.after(HUSK_REBIRTH, () => { if (e.alive && a.state === 'husk') ofxOn(b, e, bornFx, { dur: born }); }, { owner: e });
      // the 重生's 无法阻挡 ends a block at once (as applyStatus does for a status): a warrior knocked out while blocked
      // leaves an ember whose 隐匿 is switched off until STEALTH_RESTORE (3) s after that block ended
      // (Battle._stealthSwitch) — ~2 s after the 1 s 重生, which stays 无敌 + untargetable — so ranged operators and
      // operator splash can finish it although its blocker took the next warrior meanwhile (players after 0.1.1: "the
      // stealth monster revives forever"). [ASSUMED] the order: the 重生's cleanse first, then the ember's 隐匿 with the
      // block-end switch (PRTS documents neither the order of 重生 vs that switch nor whether it survives the 重生)
      b._unblock(e);
      if (e.route) e.route.pts = null;
      // (the form's `dur` runs to its standing up: the client's Revive clip ends with the 重生 back)
      setForm(b, e, 'husk', 'ember', { hits, dur: HUSK_REBIRTH + delay + rise, ...talentSfx(e, 'ko') });
      b.after(HUSK_REBIRTH, () => {
        if (!e.alive || a.state !== 'husk') return;
        rebirthCooldowns(e);
        if (onHusk) onHusk(b, e);
      }, { owner: e });
      a.risingUntil = -Infinity;
      b.after(HUSK_REBIRTH + delay, () => stand(b, e, a), { owner: e });
      return true;
    },
  };
}

/**
 * 守墓石像 / 愤怒的守墓石像 (PRTS 天赋): 地面模式 — melee attacks only while blocked; the first defeat is an instant 重生
 * (statuses cleared: rebirthCleanse) to 100 % HP into 转换模式 for stone.duration s — "无法被阻挡，自缚，失衡免疫，免疫浮空。
 * 防御力增加800，法术抗性增加30", no attack [ASSUMED: PRTS lists none] — then 飞行模式, "变为飞行单位，失衡免疫": a flyer
 * no push or pull moves, whose ranged attacks (the data's 1.6 radius) deal arts damage and never target flyers; the HP is
 * not refilled again. Its pages list no 静态刚体 (data `staticBody` stays off), so the 失衡免疫 of the flight is a persistent
 * `noDisplace` buff. 浮空 is refused from the statue on (`ab.immune`; data flyers refuse it anyway). [ASSUMED] a 浮空 it
 * already carries at the knock-out runs out. fx forms 'stone' / 'fly' (its Sleep and *_2 clips, render/units.js FORMS).
 * <破碎支柱> (an event device) has no counterpart in this mode.
 */
// [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") `stoneFx` / `wakeFx`: the game's effects of the statue
// (守墓石像: its reborn ability's dugago_reborn_begin_effect — enemy_dugago _2_buff_02 — through the stone, and
// enemy_dugago_t[stone]'s CreateEffect enemy_dugago _2_start_01 as it wakes up)
function statue(ab, { stoneFx = null, wakeFx = null } = {}) {
  const dur = T(ab, 'stone.duration') ?? 0;
  return {
    spawn(b, e) { e.profile.melee = true; },
    killed(c, b, e, a, ab2) {
      if (a.done || !(dur > 0)) return false;
      a.done = true;
      a.noAtk = e.profile.noAttack;
      rebirthCleanse(b, e);                                 // "进行重生。重生瞬间完成"
      rebirthCooldowns(e);
      e.profile.noAttack = true;
      e.hp = e.s.maxHp;
      ab2.immune = new Set([...(ab2.immune || []), 'levitate']);
      setForm(b, e, 'stone', 'stone', { dur, ...talentSfx(e, 'ko') });
      if (stoneFx) ofxOn(b, e, stoneFx, { dur });
      b.addBuff(e, {
        key: 'ab:stone', duration: dur, visible: true, flags: { noMove: true, selfBound: true, unblockable: true, noDisplace: true },
        mods: { defFlat: T(ab, 'stone.def') ?? 0, resFlat: T(ab, 'stone.magic_resistance') ?? 0 },
        onExpire: ({ battle }) => {
          if (!e.alive) return;
          e.motion = 'FLY';
          Object.assign(e.profile, { noAttack: a.noAtk, melee: false, dmgType: 'arts', canTarget: (u) => !u.isFlying });
          battle.addBuff(e, { key: 'ab:flight', persist: true, flags: { noDisplace: true } });
          if (e.route) e.route.pts = null;
          setForm(battle, e, 'fly', 'revive', { kind: 'fly' });
          if (wakeFx) ofxOn(battle, e, wakeFx);
        },
      });
      return true;
    },
  };
}

/**
 * Bleeding on hit (逐腐兽): arts damage per second, removed by healing. A tick selects nobody (`ignoreSelect`): it keeps
 * hurting an ally that took off (起飞) after the bleed landed; so do the other enemy debuff DoTs (沙狱, burnDot, 淤困).
 */
// ([CUSTOM 2026-12-18] (owner: "do them all") `fx`: the effect its Combat's _activeBuffs enemy_nhstlk_talent wears on the
// bleeding unit — 逐腐兽's enemy_nhstlk_attack_buff_01)
function bleed(ab, fx = null) {
  const dmg = T(ab, 'Bleeding.attack@bleeding_damage') ?? 0, dur = T(ab, 'Bleeding.attack@duration') ?? 0;
  return {
    dealt(c, b, e) {
      if (!(dmg > 0 && dur > 0)) return;
      (fx ? (u, d) => addFxBuff(b, e, d, fx, { on: u }) : (u, d) => b.addBuff(u, d))(c.target, {
        key: 'ab:bleed', duration: dur, refresh: 'replace', interval: 1, visible: true,
        // enemy_nhstlk_t[bleeding]: NoSourceDamage MAGICAL, _isUndeadable — it never knocks the unit out (until r278 it could)
        onTick: ({ battle, unit }) => battle.dealDamage(e, unit, { amount: dmg, type: 'arts', canDodge: false, ignoreSelect: true, undeadable: true, tags: ['enemyAbility', 'bleed'] }),
      });
    },
  };
}

/**
 * 【污染秽蚀】 zone (PRTS 萨卡兹枯朽战士 / 萨卡兹枯朽战车: "范围内位于低地/高地的我方干员和召唤物每秒受到50/25点真实普通伤害
 * （可对空，无视无法选择、迷彩；同名效果不叠加）"): `low` true damage per second on low ground, `high` on high ground, to every
 * ally inside (flyers, stealthed, untargetable and airborne 起飞 ones included — `ignoreSelect`; an airborne 蒂比 stands on
 * her low tile: `low`); a unit inside several zones takes one tick per second (`mem.pollutedAt`: the last tick it took).
 */
function pollution(b, src, x, y, r, life, low, high) {
  // the client's projectile knows its source; the zone fx carries that id so the effect binding can tell a 秽蚀轰击 pool from a death pool
  zone(b, { x, y, r, life, iv: POLLUTION_INTERVAL, kind: 'pollution', id: src && src.id != null ? src.id : null, tick(units) {
    for (const u of units) {
      const v = u.ground ? low : high;
      if (!(v > 0) || b.time - (u.mem.pollutedAt ?? -Infinity) < POLLUTION_INTERVAL - 1e-6) continue;
      u.mem.pollutedAt = b.time;
      hurt(b, src, u, v, 'true', { tags: ['pollution'], ignoreSelect: true });
    }
  } });
}

/**
 * Damage zone (`amount` per tick, tagged `kind`). Unlike 【污染秽蚀】 it does not ignore 无法选择: it ticks on the allies
 * its area selection takes (areaAllies: no unblocking 隐匿, untargetable or sleeping ally; no airborne 起飞 one for a ground
 * enemy — PRTS 集团军重型火炮 【燃烧区域】 "碰撞不受迷彩制约，不可对空": 迷彩 only). A sourceless zone (`src` null: 假想敌：蚀裂's
 * 毒雾, an enemy's 死亡爆炸 with no 无视可选性 note on PRTS) selects as an effect with no selecting enemy: 隐匿 kept out, an
 * airborne 起飞 ally reached (§21.22; until 0.1.2 it took everyone inside). `noAir`: "不可对空" — a flying ally (the 炎佑
 * dragon) is skipped too (集团军重型火炮's 【燃烧区域】, since 0.1.3).
 */
function dmgZone(b, src, x, y, r, life, iv, amount, type = 'arts', kind = 'zone', el = null, elAmount = 0, { noAir = false } = {}) {
  zone(b, { x, y, r, life, iv, kind, id: src && src.id != null ? src.id : null, pick: (zx, zy, zr) => areaAllies(b, src, zx, zy, zr).filter((u) => !(noAir && u.isFlying)), tick(units) {
    for (const u of units) {
      hurt(b, src, u, amount, type, { tags: [kind] });
      if (el && elAmount > 0) elem(b, src, u, el, elAmount, { tags: [kind] });
    }
  } });
}

/**
 * A cooldown skill ability (`id` labels it for tests / other abilities). `turn`: the attack-turn fields of an attack-class
 * skill (helpers.js attackSkillOf — `atk`, `clip`, `own`; DESIGN §35.52), cast in the attack's turn instead of on its own.
 */
const skill = (s, fire, { cond = null, sil = false, cd = null, icd = null, id = null, turn = null } = {}) => (s || cd != null) && fire ? ({
  id: id ?? null, sil, cd: cd ?? s.cd, icd: icd ?? s.icd, cond, fire, sk: s || null,   // sk: its slot for the 'cast' event
  ...turn,
}) : null;

/** Blink past the blocker along the path (弑君者 / 卢西恩). Returns the start position. */
export function blinkForward(b, e, dist, { invulnerable = true, nofx = false } = {}) {
  if (unbalancedNow(b, e)) return null;                              // 失衡: 「无法…使用技能」 — no blink meanwhile
  const from = { x: e.x, y: e.y };
  const R = e.route;
  let left = dist;
  if (R && R.pts && R.ptIdx < R.pts.length) {
    let i = R.ptIdx;
    while (left > 1e-9 && i < R.pts.length) { // loop-cap: path points
      const p = R.pts[i];
      const d = hypot(p.x - e.x, p.y - e.y);
      if (d <= left) { e.x = p.x; e.y = p.y; left -= d; i++; } else { stepToward(e, p.x, p.y, left); left = 0; }
    }
  } else if (R && R.legs && R.legs[R.legIdx] && R.legs[R.legIdx].r != null) {
    const L = R.legs[R.legIdx];
    stepToward(e, L.c, L.r, dist);
  }
  // never end inside a wall
  if (!b.grid.groundPassable(Math.round(e.y), Math.round(e.x)) && e.motion !== 'FLY') { e.x = from.x; e.y = from.y; return null; }
  b.addBuff(e, { key: 'ab:blink', duration: 1, flags: { invulnerable, unblockable: true } });
  if (R) R.pts = null;
  // (`nofx`: one whose blink the game draws with an effect of its own — the client plays that, nothing generic)
  b.fx('blink', { x: e.x, y: e.y, id: e.id, fx: from.x, fy: from.y, ...(nofx ? { nofx: true } : null) });
  return from;
}

// ---------------------------------------------------------------------------------------------------------------
// kits by archetype (functions reused by several keys)

const kitEp = (el, ...keys) => (ab) => [ep(el, T(ab, ...keys) ?? 0)];

const kitStealth = () => [stealth()];

const kitTimes = (artsOnly = false) => () => [times(artsOnly), unblockable()];

const kitRefraction = (ab) => [refraction(T(ab, 'refracting.magic_resistance', 'Refracting.magic_resistance') ?? 0)];

const kitPrisoner = (freeAll = false) => (ab) => [prisoner(ab, { freeAll })];

// the 岁 family's DeadSpawn (SummonEnemiesFollowMyRoute _useRandomDelay, _randomDelayRange 0.7): each one up to 0.7 s late.
// [CUSTOM 2026-12-02] (owner: "Is the grindstone enemy using a fallback death effect when he spawns totems upon death? And
// other enemies of his type") `quiet`: no generic 'summon' burst (render fx/simfx: a teal pillar, hex ring and sparks) at
// the spot — the game shows the dying one's own death effect there (bindings dead: enemy_sfjin_die_01, enemy_sfden_die_01,
// enemy_sfhu_die_01, played by render/ofx enemyDeath) and its pieces (木制瑞印 …) arrive with no birth effect of their own
const kitDeathSpawn = (extra = []) => (ab) => [deathSpawn(ab.tS['DeadSpawn.enemy_key'], T(ab, 'DeadSpawn.cnt') ?? 0, { quiet: true }, { randomDelay: SUI_SPAWN_RANDOM_DELAY }), ...extra];

const kitStun3 = (ab) => [nthAttackStatus(nthOf(ab.sk.stuncombat), 'stun', (ab.sk.stuncombat && ab.sk.stuncombat.bb.stun) || 0, true, ab.sk.stuncombat)];

const kitSelfFear = (ab, e) => [selfFear(ab, e && SELF_FEAR_FX[e.defId])];
// ([CUSTOM 2026-12-18] the speed-up's effect of the self-fear enemies: selfFear `runFx`)
export const SELF_FEAR_FX = Object.freeze({ enemy_10083_hlbird: 'enemy_hlbird_buff_01', enemy_10084_hlegle: 'enemy_hlegle_buff_02', enemy_10085_hllevi_2: 'enemy_hllevi_buff_03' });

/** 深池逐火战士 / 精锐战士 / 护卫: knock-out ⇒ 1 s 重生 ⇒ a walking, 隐匿, disarmed 余烬 / 火灰 of prop_max_hp hits for `interval` s
 *  (PRTS 深池逐火战士 天赋: "基础最大生命值临时变为5…具有特殊生命值机制，不进行攻击，获得隐匿、缴械，10s后若未被击倒则变回战士形态并恢复所有
 *  生命"); blocking it lifts the 隐匿, so its blocker (and every operator in range) can beat it — also during the 3 s
 *  after a block ends, the warrior's own block that the knock-out releases included (Battle._stealthSwitch). */
// [CUSTOM 2026-12-06] `born` / `rise`: the ember's Start and Revive clips (assets: 深池逐火战士 1 / 1 s, 深池逐火护卫 1 / 1.2 s —
// their BornAnim and its way back, husk() above)
const EMBER_FX = Object.freeze({   // ([CUSTOM 2026-12-18] each prefab's BornAnim buff effect / RebornToDefault _effects)
  enemy_1288_duskls: { bornFx: 'enemy_duskls_revive_2', riseFx: ['enemy_duskls_revive_3', 'enemy_duskls_revive_4'] },
  enemy_1292_duskld: { riseFx: ['enemy_duskld_revive_1', 'enemy_duskld_revive_2'] },
});
const kitEmberOf = (rise) => (ab, e) => [husk({ hits: T(ab, 'Revive[Trigger].prop_max_hp'), delay: T(ab, 'Revive[Trigger].interval'), born: 1, rise,
  ...(EMBER_FX[String(e && e.defId || '').split('_').slice(0, 3).join('_')] || {}) })];
const kitEmber = kitEmberOf(1);
const kitEmberGuard = kitEmberOf(1.2);

/**
 * 萨卡兹枯朽战士 / 组长 (`enemy_1267_nhpbr`, `enemy_1267_nhpbr_2`) · death: 【污染秽蚀】 (PollutedDie; PRTS 天赋
 * "{{特殊机制|死亡爆炸}}（释放半径2.0，持续8s的【污染秽蚀】）"). These two keys are the only enemies with this ability.
 * Not this fog: 萨卡兹枯朽战车 / 尖端's 秽蚀轰击 (an attack skill, `_ignoreSilence`), 枯朽之种's self-destruct,
 * 枯朽萃聚使徒's summons, 萨卡兹枯朽前锋 / 辟路前锋's arts while in a 源石污染区, 假想敌：蚀裂's death cloud, and
 * 高能源石虫's 死亡爆炸.
 * A death while silenced creates no fog. The owner's official-play recall of 2026-10-12 (GitHub #470) is that
 * killing one that already shows the silence icon leaves no 污染秽蚀. That recall contradicts the PRTS / in-game
 * text 「不可沉默」. Both handbook lines are NORMAL ("被击倒时释放污染秽蚀…"), not SILENCE. 0.2.0 already withheld
 * the fog, from the general 死亡爆炸 line "如无特殊说明，此能力默认可沉默" and the client template
 * `projectile_on_killed` (DESIGN §25.18.2). The recorded reason is now the owner's recall, against 「不可沉默」.
 */
const kitPolluted = (ab) => [{
  sil: true,
  death(c, b, e) {
    if (c.reason !== 'killed') return;
    pollution(b, e, e.x, e.y, T(ab, 'PollutedDie.projectile_range') ?? 1, T(ab, 'PollutedDie.projectile_life_time') ?? 0,
      T(ab, 'PollutedDie.polluted_damage_low') ?? 0, T(ab, 'PollutedDie.polluted_damage_high') ?? 0);
  },
}];

// used by the other enemy modules (content/enemies.js and content/enemies/*.js)
export {
  stealth, unblockable, runWhenHit, blockWeight, taunt, maxTargets, ep, onHitStatus, splashAttack, pathKeysAhead,
  noAirTargets, resist, immuneTo, nthAttackStatus, nthAttackPower, enemyAura, allyAura, lowHpBuff, deathSpawn,
  deathBoom, refraction, setFloat, float, selfFear, freeAllPrisoners, reborn, frontGuard, faceMove, faceCrowd,
  unbalanced, artsBarrier, husk, statue, bleed, pollution, dmgZone, skill, kitEp, kitStealth, kitTimes, kitRefraction,
  kitPrisoner, kitDeathSpawn, spawnLater, SUI_SPAWN_RANDOM_DELAY, kitStun3, kitSelfFear, kitEmber, kitEmberGuard, kitPolluted,
};
