// server/sim/snapshot.js — compact serialization for clients (DESIGN §8.2).
//
// b.snap  = { fieldId, t, units: [[id, x, y, hp, maxHp, sp, spMax, flags, anim]], dp, killed, total, resolved }
//   (hp of a countdown summon — unit.countdown, content/tokens.js startCountdown — is maxHp × the share of its life left)
// UnitInfo = { id, kind, side, ownerId, defId, name, tier, golden, spine, avatar, x, y, facing, dir, maxHp, motion?, boss?, uid?,
//   form?, skillIndex?, ammoSkill?, moduleId?, items?, standInFor?, diy?, skin? }  (ammoSkill = an ally whose skill is an ammo
//   magazine: the HP bar shows its rounds as cells, b.snap `ammo`; standInFor = the replaced operator's charId of a 补位
//   stand-in; diy = a 自选 piece's pick { charId, skillIndex, uniEquipId } — defId is its slot, spine / avatar the operator's;
//   skin = the owning player's chosen skinId, docs/SKINS.md — the client draws that appearance instead of the operator's,
//   falling back to the default model when it is not installed;
//   form = the unit's current model form — an enemy's, content/enemies/helpers.js setForm:
//   掠海漂移体 'crawl', 暴鸰 'bombed', 转译基底·α's forms …; a 傀儡师 fighting as its 替身 'doll', professions.js — a view built
//   after the change, a field opened mid-battle, draws it: render/units.js FORMS)
//   dir = 'UP'|'RIGHT'|'DOWN'|'LEFT' (allies: the deploy direction, sim/dir.js); facing = its horizontal sign (±1).
//   items = an ally operator's equipped item ids (absent without any).
// flags bits & anim codes come from shared/constants.js (UF / ANIM); an enemy's stealth bit = its 隐匿 is on (not while it
// is blocked or revealed, nor in the seconds after a block before it hides again — targeting.js enemyStealthed), an
// ally's = 隐匿 / 迷彩 whatever it blocks.

import { UF, ANIM } from '../../shared/constants.js';
import { DIE_ANIM_TIME, ATTACK_ANIM_TIME, DEPLOY_ANIM_TIME } from './constants.js';
import { enemyStealthed } from './targeting.js';

const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;

/** Static per-unit info sent on spawn / in m.field. */
export function unitInfo(u) {
  const d = u.def || {};
  const interval = u.s?.interval;
  const atkInterval = Number.isFinite(interval) && interval > 0 ? Math.round(interval * 1000) / 1000 : undefined;
  // Seed from the first published value, before a later buff can change the interval.
  if (u._rateSent === undefined) u._rateSent = atkInterval;
  return {
    id: u.id,
    kind: u.kind,
    side: u.side,
    ownerId: u.ownerId ?? null,
    defId: u.defId,
    name: u.name,
    tier: d.tier ?? (d.rank === 'BOSS' ? 3 : d.rank === 'ELITE' ? 2 : 1),
    golden: !!d.golden,
    // The unit's OWN attack interval in game seconds (units.js `s.interval`: bat × batPct × 100 / aspd, i.e. with the buffs
    // this record carries). The renderer stretches the attack clip over it (render/attackRate.js): without it a view started
    // from the operator's base-record guess and swung in slow motion until two attacks had been measured.
    atkInterval,
    spine: d.spine ?? d.charId ?? u.defId,
    // 皮肤 (docs/SKINS.md): the owning player's chosen skinId. `undefined` (not null) on purpose — JSON.stringify drops
    // it, so an install with no skins produces the exact same wire format as before and the §8.2 contract holds; the key
    // only appears where a skin is actually in play.
    skin: u.skin ?? undefined,
    // [CUSTOM 2026-11-28] a summon wears its summoner's outfit (skin_table tokenSkinMap): the outfit and the operator it
    // is one of — only when the summoner wears one, so the wire is unchanged without outfits
    ...(u.kind === 'token' && u.skin == null && u.ownerUnit?.skin
      ? { skin: u.ownerUnit.skin, skinOf: u.ownerUnit.def?.spine ?? u.ownerUnit.def?.charId ?? u.ownerUnit.defId } : {}),
    avatar: d.avatar ?? d.charId ?? u.defId,
    ...(d.voice ? { voice: d.voice } : {}),
    x: r2(u.x),
    y: r2(u.y),
    facing: u.facing ?? 1,
    dir: u.dir ?? 'RIGHT',
    maxHp: Math.max(1, Math.round(u.s.maxHp)),
    motion: u.motion === 'FLY' ? 'FLY' : undefined,
    boss: u.isBoss ? true : undefined,
    // the unit's current model form (an enemy's content/enemies/helpers.js setForm, a 傀儡师's 替身 — render/units.js FORMS): a
    // view built mid-battle (fieldMeta — a watched teammate's field, 联防 observers, a reconnect) starts on that clip set
    form: typeof u.form === 'string' ? u.form : undefined,
    uid: u.uid ?? undefined,
    // DESIGN §16: the equipped skill's index (the renderer / audio pick that skill's Spine clip and sound)
    skillIndex: u.side === 'ally' && Number.isInteger(d.skill?.index) ? d.skill.index : undefined,
    // the equipped skill's prefab (render/ofx: its official effects — a common skill's skcom_* prefab)
    skillPrefab: u.side === 'ally' && typeof d.skill?.id === 'string' && /^sk/.test(d.skill.id) ? d.skill.id.replace(/\[\d+\]$/, '') : undefined,
    // an ally whose skill is an ammo magazine: the renderer shows it as the segmented bar under the HP bar (b.snap `ammo`) and
    // draws no sustained skill aura for it — known from the unit's first appearance, before any snapshot or skill event
    ammoSkill: u.side === 'ally' && u.skill?.kind === 'ammo' ? true : undefined,
    // [CUSTOM 2026-12-09] a deploy-time passive (kind 'passive' with no duration, skills.js _startPassive): its buffs'
    // official effects stay on the whole battle (render/app.js skillFx / resumeSkillFx) — a view built mid-battle (a
    // watched teammate's field) starts them without a 'skill' event
    passiveSkill: u.side === 'ally' && u.skill?.kind === 'passive' && !u.skill.noSkill && !(u.skill.duration > 0) ? true : undefined,
    // [CUSTOM] (owner's report 2026-11-19: 古米 S1 threw twice) an instant / charge skill carried by the next attack (spec.attack:
    // 古米 备用军粮's heal throw): its clip is that attack's — the renderer plays no one-shot as the skill starts
    // a 过载 skill (simdata normalizeSkill `overdrive`): its running gauge is two halves (render/units.js)
    overdrive: u.side === 'ally' && u.def?.skill?.overdrive ? true : undefined,
    // [CUSTOM 2026-11-27] (owner: "charged is its own definition") a 蓄力 skill (simdata normalizeSkill `chargedTerm`, term
    // ba.charged): its stored "charges" (b.snap `charges`, still sent for the official sand-armour / stock effects) are the
    // 2× SP store — render/units.js draws no stored-charges badge for it, the SP bar's second layer instead
    chargedSkill: u.side === 'ally' && u.def?.skill?.chargedTerm && (u.skill?.maxCharges ?? 1) > 1 ? true : undefined,
    skillOnAttack: u.side === 'ally' && (u.skill?.kind === 'instant' || u.skill?.kind === 'charges') && u.skill?.spec?.attack ? true : undefined,
    // DESIGN §16: an elite ally's equipped module (uniEquipId | 'none'; display only — a teammate's unit in a shared
    // field shows its owner's module in the detail card)
    moduleId: u.side === 'ally' && d.golden && typeof d.loadout?.moduleId === 'string' ? d.loadout.moduleId : undefined,
    // an ally operator's equipped item ids (display: a 变形同构体 wearer counts for the bond it grants — the bond popup's
    // member list and the detail card's bond chips of a teammate's unit)
    items: u.side === 'ally' && u.kind === 'op' && Array.isArray(u.items) && u.items.length ? [...u.items] : undefined,
    // 补位: the replaced operator's charId when the chess fights as its stand-in (spine / avatar are the stand-in's; the
    // detail card composes the stand-in record, shared/standIn.js standInRecord)
    standInFor: u.side === 'ally' && u.kind === 'op' && typeof d.standInFor === 'string' ? d.standInFor : undefined,
    // 自选: the pick of a DIY slot's piece (the detail card composes its record, shared/diy.js diyRecord)
    diy: u.side === 'ally' && u.kind === 'op' && d.diyFor && d.loadout?.diy ? { ...d.loadout.diy } : undefined,
    // 0.2.2: an ally operator's potential below 6 and its 练度 tier (a teammate's unit shows ITS owner's numbers; absent:
    // full potential, no 练度 — a stand-in, a prototype 自选 pick)
    potential: u.side === 'ally' && u.kind === 'op' && d.loadout?.potentialIsDefault === false ? d.loadout.potential : undefined,
    cultivate: u.side === 'ally' && u.kind === 'op' && Number.isInteger(u.cultivate) ? u.cultivate : undefined,
  };
}

/** Status flag bitmask. */
export function flagsOf(u) {
  const f = u.s.flags;
  let bits = 0;
  if (u.side === 'enemy' ? !!u.blockedBy : u.blocking.length > 0) bits |= UF.BLOCKED;
  if (f.stun && !f.freeze && !f.sleep) bits |= UF.STUNNED;
  if (f.freeze) bits |= UF.FROZEN;
  // 隐匿 or 迷彩 (buffs.js camou), shown the see-through way. An ally keeps it while blocking (targeting.js
  // canTargetAlly); an enemy's 隐匿 is off while it is blocked or revealed and until it hides again after a block (PRTS
  // 作战机制 §隐匿 "在被阻挡时开关会被关掉从而失去隐匿，阻挡状态解除后3s开关重新被开启"; targeting.js enemyStealthed): a
  // blocked 逐火 余烬 is drawn solid while the team beats it, and for 3 s after it slips away
  if (u.side === 'enemy' ? (f.stealth && enemyStealthed(u)) || f.camou : f.stealth || f.camou) bits |= UF.STEALTH;
  if (u.skill && u.skill.active && u.skill.kind !== 'passive' && !u.skill.closing) bits |= UF.SKILL;   // (Skill.close)
  // [CUSTOM] an enemy kit's skill state (`skillAnim`: 重弩突袭者's 直击 charge — helpers.js ENEMY_SKILL_STATE)
  else if (u.side === 'enemy' && f.skillAnim) bits |= UF.SKILL;
  if (u.s.shield > 0 || u.buffs.some((b) => b.shieldHits > 0)) bits |= UF.SHIELD;
  if (f.invulnerable) bits |= UF.INVULN;
  if (f.cold) bits |= UF.COLD;
  if (f.sleep) bits |= UF.SLEEP;
  if (u.motion === 'FLY') bits |= UF.FLYING;
  if (f.liftoff) bits |= UF.LIFTOFF;
  // 过载: a running skill in its second gauge (the kits' unit.mem.overload — 洛洛 S2, 号角 S3 — and 号角 S2's hornS2Over)
  if (u.skill?.active && (u.mem?.overload || u.mem?.hornS2Over)) bits |= UF.OVERLOAD;
  // [CUSTOM 2026-11-26] 气流: the airflow buff's sign (content/devices.js tickAirflowAlly keeps it in mem.airAtk)
  const air = u.side === 'ally' ? u.mem?.airAtk : 0;
  if (air > 0) bits |= UF.AIR_UP; else if (air < 0) bits |= UF.AIR_DOWN;
  return bits;
}

/** Animation code. */
export function animOf(u, t) {
  if (!u.alive) return ANIM.DIE;
  if (u.s.flags.stun) return ANIM.STUN;
  if (t - u.deployedAt < DEPLOY_ANIM_TIME && u.side === 'ally') return ANIM.DEPLOY;
  if (t < (u.skillAnimUntil ?? -1)) return ANIM.SKILL;
  if (t - u.lastAttackAt < ATTACK_ANIM_TIME) return u.skill && u.skill.active && u.skill.kind !== 'passive' ? ANIM.SKILL : ANIM.ATTACK;
  if (u.side === 'enemy' && u.moving && !u.blockedBy) return ANIM.MOVE;
  return ANIM.IDLE;
}

/** Snapshot tuple for one unit. */
export function unitTuple(u, t) {
  const sk = u.skill;
  let spMax = sk && !sk.noSkill ? sk.spCost : 0;
  let sp = sk && !sk.noSkill ? sk.sp : 0;
  if (sk && sk.active && sk.isTimed) {
    // show remaining duration/ammo as a draining bar — ammo out of the activation's real total (base + bullets added:
    // 拉特兰, 逃犯引渡手续, refills; community report #35), so every bullet shortens it
    if (sk.kind === 'ammo') sp = spMax * (sk.ammoLeft / Math.max(1, sk.ammoMax || sk.ammo || 0, sk.ammoLeft));
    else if (Number.isFinite(sk.timeLeft) && sk.duration > 0) {
      if (spMax === 0) spMax = sk.duration;
      sp = spMax * (sk.timeLeft / sk.duration);
    }
  }
  // [CUSTOM 2026-11-22] a 傀儡师's 替身: the bar is her 替身's time left (professions.js dollSpan — the game's SpShowBuff)
  const ds = u.trait?.doll ? u.trait.dollSpan : null;
  if (ds && ds.until > ds.from) {
    if (spMax === 0) spMax = ds.until - ds.from;
    sp = spMax * Math.max(0, Math.min(1, (ds.until - t) / (ds.until - ds.from)));
  }
  // hp is rounded up (a living unit never shows 0) but never above the rounded max HP. A countdown summon (医疗探机, 海嗣 …:
  // content/tokens.js startCountdown) shows the share of its life left instead — its bar runs down like a timer and it
  // leaves when it is empty (community report of 2026-10-06; its HP itself never moves: 无敌, 禁疗)
  const maxHp = Math.max(1, Math.round(u.s.maxHp));
  const cd = u.alive ? u.countdown : null;
  const left = cd ? Math.max(0, Math.min(1, (cd.until - t) / Math.max(1e-9, cd.until - cd.from))) : 1;
  const hp = u.alive ? Math.min(Math.max(1, Math.ceil(cd ? maxHp * left : u.hp)), maxHp) : 0;
  return [u.id, r2(u.x), r2(u.y), hp, maxHp, r1(sp), spMax, flagsOf(u), animOf(u, t)];
}

/**
 * The optional HUD readouts of b.snap (events.js snapshot(); each only for a living, deployed, visible unit and only
 * when it has one). They ride beside the 9-field tuples — the tuple, and the SP fraction the ammo skill still puts in
 * it, stay as they are.
 *
 * `ammoView(u)` = `[rounds left, rounds in the magazine]` of a running ammo skill (whole numbers; the magazine is the
 * activation's real total — extra bullets and refills included — that unitTuple's SP fraction runs on): the segmented
 * yellow bar under the HP bar (隐现's S2 holds 14 rounds, skill_table skchr_inside_2 `attack@trigger_time`).
 */
export function ammoView(u) {
  const sk = u.skill;
  // [CUSTOM] a coin purse (琳琅诗怀雅: mem.coins / mem.coinMax) shows as the segmented bar — always with her passive
  // skills, with S3 once it runs (before that the bar charges her SP as usual)
  const cm = u.mem?.coinMax;
  if (u.side === 'ally' && cm >= 1 && sk && (sk.active || sk.kind === 'passive')) {
    const max = Math.round(cm);
    return [Math.max(0, Math.min(max, Math.round(u.mem.coins ?? 0))), max];
  }
  if (u.side !== 'ally' || !sk || !sk.active || sk.kind !== 'ammo') return null;
  const left = Math.max(0, Math.ceil(sk.ammoLeft - 1e-9));
  return [left, Math.max(1, Math.ceil((sk.ammoMax || sk.ammo || 0) - 1e-9), left)];
}

/** 琳琅诗怀雅's skill purse: zero is a balance; no purse is null. Display only. */
export function coinView(u) {
  const n = u.mem?.coins, max = u.skill?.bb?.sp;
  if (u.side !== 'ally' || !Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(max) || max < 1) return null;
  return [Math.min(n, max), max];
}

/**
 * `mysticView(u)` = `[stored attack energies, the trait's maximum]` of a 秘术师 (professions.js installMystic keeps the
 * count in `trait.stored` — the trait's storeEnergy adds one when the attack finds no target, releaseEnergy empties the
 * lot into the next one — and the cap is `profile.storeMax`: the trait's 最多3个, 4 for 深靛's MSC-X module, TUNE
 * mystic): the number under the HP bar. Zero is a count. Kits that keep a store of their own (维伊's 转置能量, 黑键's
 * elite energies) replace `storeEnergy` and never set `trait.stored`: no row. Display only.
 */
export function mysticView(u) {
  const n = u.trait?.stored, max = u.profile?.storeMax;
  if (u.side !== 'ally' || !Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(max) || max < 1) return null;
  return [Math.min(n, max), max];
}

/**
 * `wolfView(u)` = `[狼影 left, the talent's maximum]` of 伺夜's 狼群 pack (content/tokens.js wolfPack and the managed kit
 * chess_char_3_19-vigil.js keep the count in `mem.shadows` and the maximum in `mem.wolfCapacity`): the pips under the HP
 * bar. A pack in its 战术点形态 is not alive and shows nothing.
 */
/**
 * [CUSTOM] (owner's report 2026-11-03: 雪猎's bullet bar was missing — 莱伊 and the other 猎手 too) `magView(u)` = a 猎手's
 * magazine `[rounds left, rounds it holds]` (professions.js installHunter: trait.ammo, profile.ammoMax; the trait "需要消耗子弹
 * 攻击，不攻击时缓慢补充子弹"): the bullet bar under the bars. Display only.
 */
export function magView(u) {
  const t = u.trait;
  // ([CUSTOM 2026-11-27] a 猎手 is known by installHunter's `reloading` flag: the reload is an action of her attack loop now,
  // professions.js hunterTurn — was the per-second `reloadAcc` counter)
  if (u.side !== 'ally' || !t || !Number.isFinite(t.ammo) || typeof t.reloading !== 'boolean') return null;
  const max = Math.max(1, Math.round(u.profile?.ammoMax ?? 8));
  // [CUSTOM] (owner's report 2026-11-04) 3rd: 1 while it reloads (an empty magazine, or short of rounds with nobody in
  // range: professions.js hunterTurn, trait.reloading) — the client plays its Reload_Begin / _Loop / _End (_Break when an attack cuts it)
  return [Math.max(0, Math.min(max, Math.round(t.ammo))), max, t.reloading ? 1 : 0];
}

export function wolfView(u) {
  const cap = u.mem?.wolfCapacity, n = u.mem?.shadows;
  if (u.side !== 'ally' || !(cap >= 1) || !Number.isFinite(n)) return null;
  const max = Math.round(cap);
  return [Math.max(0, Math.min(max, Math.round(n))), max];
}

/**
 * `negView(u)` = the share (0.01–1) of its cap that a unit's negative-HP pool holds, null without a pool: 斩业星熊's 我执
 * (kits/ops/op-hsgma2.js sets `unit.negFill`, the pool read when the snapshot is taken) — the red bar over the drained HP
 * bar. The pool itself, and the 1-HP floor she stands on, are the sim's and are not touched.
 */
/**
 * [CUSTOM] (owner's request 2026-11-06, as the game) `shieldView(u)` = the 护盾 HP a unit holds now (the sum of its buffs'
 * live `shield`, attack/effects.js absorbing from it), rounded up to whole points; null without one. The client draws it
 * inside the HP bar as the game does (UIHudCharHpSlider.UpdatePlugin: value hp + shield over maxHp + shield). Display only.
 */
export function shieldView(u) {
  let n = 0;
  for (const b of u.buffs) if (b.shield > 0) n += b.shield;
  return n > 0 ? Math.ceil(n) : null;
}

export function negView(u) {
  if (typeof u.negFill !== 'function') return null;
  const v = u.negFill();
  return v > 0 ? Math.min(1, Math.max(0.01, r2(v))) : null;
}

/**
 * [CUSTOM] UF.NOTARGET: an ally that attacks (not a healer, nor a skill that makes no attacks of its own) and blocks
 * nothing has no enemy (nor ally target) on its attack range. Anything else: 0, so the client
 * keeps its old timing for every unit this check is not sure about.
 */
function idleBit(b, u) {
  if (!b || u.side !== 'ally' || !u.alive || !u.deployed) return 0;
  const p = u.profile;
  if (!p || p.noAttack || p.heal || p.dmgType === 'heal' || p.dmgType === 'none') return 0;
  // a running skill counts too when it attacks through the unit's own attacks (its range is the unit's rangeKeys then);
  // one with no attacks of its own (attack.noAttack: it hits by other means) keeps the old timing
  const sk = u.skill;
  if (sk && sk.active && sk.kind !== 'passive' && sk.spec?.attack?.noAttack) return 0;
  if (u.blocking && u.blocking.length) return 0;
  const keys = u.rangeKeys;
  if (!keys || !keys.length) return 0;
  if (b.enemiesInKeys(keys, u, p).length) return 0;
  if (b._allyTargets && b._allyTargets.size && b.allyTargetsInKeys(keys, u).length) return 0;
  return UF.NOTARGET;
}

/**
 * `layerView(u)` = the hit-negating 护盾 layers a unit holds (the sum of its buffs' shieldHits — 泥岩's 沃土予身), null
 * without any. Display only: render/vfx/talentfx.js shows the official effect of that many layers (mudrok_buff_03 / 02 /
 * 01_start).
 */
export function layerView(u) {
  let n = 0;
  for (const b of u.buffs) if (b.shieldHits > 0) n += b.shieldHits;
  return n >= 1 ? Math.min(999, Math.floor(n)) : null;
}

/**
 * `chargeView(u)` = `[charges stored, the skill's maximum]` of an ally whose skill stores charges (maxCharges > 1, 卡涅利安):
 * the 技能充能 the official sand armour shows (render/vfx/skillfx.js, the `[eff_cond]` buffs). Display only.
 */
export function chargeView(u) {
  const sk = u.skill;
  if (u.side !== 'ally' || !sk || sk.noSkill || !(sk.maxCharges > 1)) return null;
  return [Math.max(0, Math.min(sk.maxCharges, Math.floor(sk.charges || 0))), sk.maxCharges];
}

/**
 * `moteView(u)` = a unit's orbiting 「微尘」: `[count, wide, total, mask, ang]` (wide = the S2 半径扩大; the slots: see below), null without a ring: 魔王's T1
 * 过往尘埃 (kits/ops/chess_char_4_25-cetsyr.js and, [CUSTOM 2026-12-10] the hidden 5★'s chess_char_5_09-cetsyr.js set `unit.moteRing`, read when the snapshot is taken; at most three, six
 * while S2 runs) — display only: render/motes.js draws that many motes circling her, the sim's own mote logic (a mote
 * touching an operator, respawn after 6 s, S2 hitting enemies instead) is untouched.
 */
export function moteView(u) {
  if (typeof u.moteRing !== 'function') return null;
  const v = u.moteRing();
  if (!Array.isArray(v) || !Number.isFinite(v[0])) return null;
  const n = Math.max(0, Math.min(MOTE_MAX, Math.floor(v[0])));
  if (n <= 0) return null;
  // [CUSTOM] (owner's report 2026-11-14) + the orbit's slots: `total`, the `mask` of those out, slot 0's angle `ang`
  // (radians, col/row plane, 3 decimals) — the client draws each orb where the sim collides it
  const total = Math.max(0, Math.min(MOTE_MAX, Math.floor(Number(v[2]) || 0)));
  if (!(total > 0) || !Number.isFinite(v[3]) || !Number.isFinite(v[4])) return [n, v[1] ? 1 : 0];
  return [n, v[1] ? 1 : 0, total, v[3] & ((1 << total) - 1), Math.round(v[4] * 1000) / 1000];
}

/**
 * [CUSTOM 2026-11-26] (owner: "every unit and token that has stealth plays a stealth effect") `stealthFxView(u)` = the
 * official effect a unit's shown 隐匿 / 迷彩 (UF.STEALTH) wears, when the buff hiding it names one (`data.stealthFx`, set
 * from the game buff's overrideEffectKey: the Siracusa bond and 伪装服's common_invisible, 暴雨's zebra_buff_01, …) — the
 * latest such buff; null otherwise (the client's per-unit table: render/ofx/battle.js STEALTH_FX). Display only.
 */
export function stealthFxView(u) {
  if (!(flagsOf(u) & UF.STEALTH)) return null;
  for (let i = u.buffs.length - 1; i >= 0; i--) {
    const b = u.buffs[i], n = b.data?.stealthFx;
    if (typeof n === 'string' && n && (b.flags?.stealth || b.flags?.camou)) return n;
  }
  return null;
}

/** Upper bound of the mote count a snapshot may carry (the sim's own caps: 3, six while S2 runs). */
export const MOTE_MAX = 9;

/** Units included in a snapshot: deployed & visible, plus recently dead ones (DIE animation). */
export function snapshotUnits(units, t, b = null) {
  const out = [];
  for (const u of units) {
    if (u.hidden) continue;
    if (u.alive && u.deployed) {
      const tup = unitTuple(u, t);
      if (b && u.side === 'ally') { try { tup[7] |= idleBit(b, u); } catch { /* old timing */ } }
      out.push(tup);
      continue;
    }
    if (!u.alive && t - u.deathAt < DIE_ANIM_TIME && u.deathAt > -Infinity) out.push(unitTuple(u, t));
  }
  return out;
}
