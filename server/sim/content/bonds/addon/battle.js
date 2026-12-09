// server/sim/content/bonds/addon/battle.js — battle side of the 15 add-on bonds (research 02 §3.9–§3.23).
//
// Every number comes from data/bonds.json (`env_gbuff_new` buff blackboards). ATK / DEF / max HP "+X%" are 直接乘算
// (support directMods: additive with every other percentage, PRTS 盟约记录). Effects only apply to the owning
// player's units (`unit.ownerId === playerId`): two players sharing a boss / 联防 field never buff each other.
// Layer-dependent values read the LIVE layers (`battle.getPlayer(pid).bonds[id].layers`): an IN_BATTLE layer gain
// (engine `layerGain` hook, which fires before the layers are written) schedules one deferred recompute per player.
//
//   精准 preciShip     members ATK +(base_atk + atk_per_stack·L); tier 2 (3 distinct): members + RANGED operators,
//                      which also ignore power_def_penetrate DEF / power_magic_resist_penetrate RES (defIgnorePct / resIgnorePct)
//   迅捷 swiftShip     member skill end → p = min(1, base_prob + prob_per_stack·L): +normal_sp SP; L ≥ power_bond_stack_cnt:
//                      every operator's skill end rolls p again for +power_sp (members roll both, research [ASSUMED])
//   灵巧 skillfulShip  aura: members + operators on their 4 (L ≥ 40: 8) adjacent tiles ASPD +(base + per·L), once per unit;
//                      killed members keep providing it from their body tile until redeploy; retreat / forcedExit do not
//   奥术 arcaneShip    member arts damage → target arts taken ×(base + per·L) for weak_duration s; tier 2: ×power_weak_scale
//                      when the target is below hp_ratio at application. ONE instance per target whatever applies it — the
//                      two players of a pair field compete for it, the strongest wins (battle.applyStrongest, 同名效果取最高:
//                      PRTS 作战机制 "同名buff的默认叠加策略buff只能表现出一个"; 巴哈姆特 12316 first-hand: "共享型buff會跟對面搶
//                      如果對面層數比你高就不需要再特別激活直接吃他的奧術buff"). v2.5 kept one per player, so two players'
//                      instances multiplied (×5.4 × ×5.6 on a leader at ~250 layers, DESIGN §20.10). PRTS 盟约记录's own
//                      note "※同一单位仅可对同一目标同时施加1个该盟约法术伤害提升效果" (one instance per unit and target)
//                      fits it under the engine default (a newer same-named buff waits until the earlier ends, PRTS
//                      常见同名状态); strongest vs earliest is [ASSUMED]. Known deviation [ASSUMED]: an earlier revision
//                      (oldid 386936) forbade a unit re-applying while its own instance lasts; an equal hit here
//                      refreshes it to a fresh 3 s (slightly stronger). Re-measured after the 0.1.0 report
//                      "奥术盟约不生效": it works on the real and the browser path (test/sim/feedback1b-arcane.test.js);
//                      标准 never activates it (modeDataDict inactiveBondIdList)
//   坚守 steadShip     all operators max HP +(base + per·L); tier 2: 40 % of a non-member operator's damage is borne by
//                      the members on the field (split evenly, sourceless true damage — already mitigated), members’ thorns
//                      (base + per·L arts, sourceless but credited to the member hit, ≤ 1 per cd_duration per member;
//                      无来源 damage uses the chance and hits nobody, a 流失 never does — PRTS 备注 / 作战机制)
//                      + 脆弱 ×damage_scale for weak[limit] s
//   助力 deputShip     all operators DEF +(base + per·L), redeploy time ×(1 + respawn_time)
//   突袭 raidShip      [CUSTOM 2026-12-08] the game's scripts (act1autochess_bond_eff_raid and its parts; "突袭
//                      relocation" below): a PASSIVE-skill member jumps once per deployment; any other one while its
//                      skill is ready and not running with no enemy on its own tile or the one in front; an AUTO skill
//                      starting while it blocks nothing jumps it once per deployment (0.3 s later, full SP); no attack
//                      for no_attack_duration s jumps it whatever is in range (SP ratio kept). The jump: the targetable
//                      walking enemies (隐匿 ones included) in hatred order, landing on the enemy's tile or the one behind
//                      it against the member's facing, on a board of its field (Battle.onFieldBoard; #475's empty half
//                      for multiplayer boss/hidden, approved 2026-10-10; never a boss field's hand / 临时整备区 rows —
//                      community reports of 2026-10-06), grid.canStand, no operator or knocked-out body there. A real
//                      redeployment (retreat + free redeploy on the landing tile, full HP, `deploy` fires — 部署时
//                      traits); ATK/HP +(base + per·L) while its skill runs; knocked out after a jump it lies where it
//                      fell and comes back there (Battle._layBody).
//                      L ≥ power_bond_stack_cnt: every operator ASPD +power_attack_speed.
//                      Ordinary polls order candidates by remaining path distance, then id (the 0.2.3 rule). The one
//                      reselect right after a revive — knocked out, and back before the respawn timer (不屈 / 阿戈尔 /
//                      复活, or the same kill + immediate redeploy) — orders by taunt, then that distance, and jumps
//                      while the operator is not blocking. An enemy already standing on its tile counts: the 0.25 s
//                      poll runs before that tick's block pass, so the reselect refreshes contact first. A retreat,
//                      a move, a redeploy that waited out its timer, and Raid's own jump do not arm that reselect.
//   不屈 indomShip     ground operator knocked out → p = min(1, base + per·L) immediate free redeploy where it lies
//                      (the engine's rest tile); tier 2: every operator on the field +sp SP
//   协防 emptyShip     all operators phys/arts taken ×(1 − damage_resistance); members dealt ×damage_scale_normal
//                      (elite ×damage_scale_extra)
//   独行 soloShip      the member(s) ATK +atk, HP +max_hp, +sp SP on every deploy
//   绝技 suntShip      tier 1: elite operators ATK +power_atk; tier 2: elites (and their summons) SP cost ×sp_ratio
//   远见 / 奇迹 / 投资人 / 调和 have no battle effect (prep side, membership in support/index.js).
//
// Hooks registered only when a bond needs them. Priorities: `hit` −20 (坚守 redirect, after other modifiers had their
// say), `death` 10 (不屈, the bond slot of the revive/redeploy convention); everything else 0.

import { normDir, rotateOffset } from '../../../dir.js';
import { bodyKeys } from '../../../body.js';
import { isHpLoss, reserveTransfer } from '../../../attack.js';
import { BOSS_ROW_OFFSET } from '../../../constants.js';
import { GEO } from '../../../../../shared/constants.js';
import {
  num, bondRecord, buffParams, bondTier, bondLayers, isMember, isElite, isGroundOp, onField, playerOps, passiveBuff,
  fxOn, N4, N8, directMods, COLS, isFirstPeriod, isClassToken,
} from '../../support/index.js';

export const ID = Object.freeze({
  preci: 'preciShip', swift: 'swiftShip', skillful: 'skillfulShip', arcane: 'arcaneShip', stead: 'steadShip',
  deput: 'deputShip', raid: 'raidShip', indom: 'indomShip', empty: 'emptyShip', solo: 'soloShip', sunt: 'suntShip',
});
export const KEY = Object.freeze({
  preci: 'bond:preciShip', stead: 'bond:steadShip', deput: 'bond:deputShip', skillful: 'bond:skillfulShip',
  raid: 'bond:raidShip', raidAspd: 'bond:raidShip:aspd', empty: 'bond:emptyShip', emptyDmg: 'bond:emptyShip:dmg',
  solo: 'bond:soloShip', sunt: 'bond:suntShip', arcane: 'bond:arcaneShip',
});
/** Bonds whose battle values depend on layers (recomputed on in-battle gains). */
const LAYERED = new Set([ID.preci, ID.swift, ID.skillful, ID.arcane, ID.stead, ID.deput, ID.raid, ID.indom]);
const STEAD_CD = 'bond:steadShip:cd';
const AURA_POLL = 0.25;
const RAID_POLL = 0.25;
const RAID_TRIG_DELAY = 0.3; // [trig]: its first trigger (triggerInterval 0.3, waitFirstTriggerInterval)

/** 奥术 vulnerability mods for a multiplier (battle.applyStrongest). */
const arcaneMods = (v) => ({ artsTakenMul: v });

/** `env_gbuff_new` blackboard of a bond (numbers only). */
export function bondBb(bondId) {
  return buffParams(bondRecord(bondId), 'env_gbuff_new') ?? {};
}
/** 迅捷 / 不屈 proc chance p = min(1, base_prob + prob_per_stack·L). */
export const procChance = (bb, L) => Math.max(0, Math.min(1, num(bb.base_prob) + num(bb.prob_per_stack) * L));
const prob = procChance;

// =====================================================================================================================
// per-player state

function makeState(battle, p) {
  const pid = p.playerId;
  const ops = playerOps(battle, pid);
  const st = { pid, ops, tiers: {}, bb: {}, members: {} };
  for (const id of Object.values(ID)) {
    const t = bondTier(battle, pid, id);
    if (t <= 0) continue;
    st.tiers[id] = t;
    st.bb[id] = bondBb(id);
    st.members[id] = new Set(ops.filter((u) => isMember(battle, u, id)));
  }
  return st;
}
const L = (battle, st, id) => bondLayers(battle, st.pid, id);

// =====================================================================================================================
// match-long passives (re-applied on layer changes; passiveBuff replaces by key → idempotent)

function applyPassives(battle, st) {
  const t = st.tiers;
  if (t[ID.preci]) {
    const bb = st.bb[ID.preci];
    const wide = t[ID.preci] >= 2;
    const mods = directMods({ atk: num(bb.base_atk) + num(bb.atk_per_stack) * L(battle, st, ID.preci) });
    if (wide) { mods.defIgnorePct = num(bb.power_def_penetrate); mods.resIgnorePct = num(bb.power_magic_resist_penetrate); }
    for (const u of st.ops) {
      if (isFirstPeriod() ? u.def?.position === 'RANGED' : st.members[ID.preci].has(u) || (wide && u.def?.position === 'RANGED')) passiveBuff(battle, u, KEY.preci, mods);
    }
  }
  if (t[ID.stead]) {
    const bb = st.bb[ID.stead];
    const mods = directMods({ hp: num(bb.base_max_hp) + num(bb.max_hp_per_stack) * L(battle, st, ID.stead) });
    for (const u of st.ops) passiveBuff(battle, u, KEY.stead, mods);
  }
  if (t[ID.deput]) {
    const bb = st.bb[ID.deput];
    const mods = directMods({ def: num(bb.base_def) + num(bb.def_per_stack) * L(battle, st, ID.deput) }, { redeployMul: Math.max(0, 1 + num(bb.respawn_time)) });
    for (const u of st.ops) passiveBuff(battle, u, KEY.deput, mods);
  }
  if (t[ID.raid]) {
    const bb = st.bb[ID.raid];
    const lv = L(battle, st, ID.raid);
    const milestone = num(bb.power_bond_stack_cnt, Infinity);
    if (lv >= milestone) {
      const mods = { aspd: num(bb.power_attack_speed) };
      if (bb.power_cost_scale != null) mods.costMul = num(bb.power_cost_scale, 1);
      if (bb.power_respawn_time != null) mods.redeployMul = num(bb.power_respawn_time, 1);
      for (const u of st.ops) passiveBuff(battle, u, KEY.raidAspd, mods);
      if (!st.raidMilestone) { st.raidMilestone = true; for (const u of st.members[ID.raid]) if (onField(u)) { fxOn(battle, 'bondMilestone', u, KEY.raid, 'aspd'); break; } }
    }
    st.raidMods = raidMods(bb, lv);
    for (const u of st.members[ID.raid]) {
      const b = u.findBuff(KEY.raid);
      if (b) { b.mods = st.raidMods; u.markDirty(); }
    }
  }
  if (t[ID.arcane]) {
    const bb = st.bb[ID.arcane];
    const m = num(bb.base_damage_scale, 1) + num(bb.damage_scale_per_stack) * L(battle, st, ID.arcane);
    st.arcaneMul = Math.max(0, m);
    st.arcaneLowMul = Math.max(0, m * num(bb.power_weak_scale, 1));
  }
  if (t[ID.skillful]) {
    const bb = st.bb[ID.skillful];
    const lv = L(battle, st, ID.skillful);
    const v = num(bb.base_attack_speed) + num(bb.attack_speed_per_stack) * lv;
    if (!st.auraMods || st.auraMods.aspd !== v) st.auraMods = { aspd: v };
    st.auraWide = isFirstPeriod() || lv >= num(bb.power_bond_stack_cnt, Infinity);
  }
}

function raidMods(bb, lv) {
  const mods = directMods({
    atk: num(bb.base_atk) + num(bb.atk_per_stack) * lv,
    hp: num(bb.base_max_hp) + num(bb.max_hp_per_stack) * lv,
  });
  const aspd = num(bb.base_attack_speed) + num(bb.attack_speed_per_stack) * lv;
  if (aspd) mods.aspd = aspd;
  return mods;
}

/** Layer-independent passives (协防 / 独行 / 绝技), applied once. */
function applyStatic(battle, st) {
  const t = st.tiers;
  if (t[ID.empty]) {
    const bb = st.bb[ID.empty];
    const taken = Math.max(0, 1 - num(bb.damage_resistance));
    for (const u of st.ops) {
      passiveBuff(battle, u, KEY.empty, { physTakenMul: taken, artsTakenMul: taken });
      if (isFirstPeriod() || st.members[ID.empty].has(u)) {
        passiveBuff(battle, u, KEY.emptyDmg, { dmgDealtMul: num(isElite(u) ? bb.damage_scale_extra : bb.damage_scale_normal, 1) });
      }
    }
  }
  if (t[ID.solo]) {
    const bb = st.bb[ID.solo];
    const mods = directMods({ atk: num(bb.atk), hp: num(bb.max_hp) });
    for (const u of st.members[ID.solo]) passiveBuff(battle, u, KEY.solo, mods);
  }
  if (t[ID.sunt]) {
    const bb = st.bb[ID.sunt];
    const mods = directMods({ atk: num(bb.power_atk) });
    for (const u of st.ops) {
      if (!isElite(u)) continue;
      passiveBuff(battle, u, KEY.sunt, mods);
      if (t[ID.sunt] >= 2) suntSpCost(u, bb);
    }
  }
}

function suntSpCost(u, bb) {
  const sk = u && u.skill;
  if (!sk || sk.noSkill || u.mem[KEY.sunt]) return;
  u.mem[KEY.sunt] = true;
  sk.spCostMul = sk.spCostMul * num(bb.sp_ratio, 1);
}

// =====================================================================================================================
// 灵巧 aura

function updateAura(battle, st) {
  const mods = st.auraMods;
  if (!mods) return;
  const next = st.auraNext ?? (st.auraNext = new Set());
  next.clear();
  const offs = st.auraWide ? N8 : N4;
  for (const m of st.members[ID.skillful]) {
    const active = onField(m);
    // isDown also covers voluntary / forced exits since v0.1.2. Only a kill keeps the aura.
    if (!active && (m.removeReason !== 'killed' || !battle.isDown(m))) continue;
    if (active) next.add(m);
    // A knocked-out member still covers neighbours around the tile where it waits to redeploy.
    const [r, c] = active ? [m.tileR, m.tileC] : battle.restTile(m);
    for (const [dr, dc] of offs) {
      const a = battle.unitAt(r + dr, c + dc);
      if (a && a.kind === 'op' && a.ownerId === st.pid && onField(a)) next.add(a);
    }
  }
  const cur = st.aura ?? (st.aura = new Set());
  for (const u of cur) if (!next.has(u)) battle.removeBuff(u, KEY.skillful);
  for (const u of next) {
    const b = u.findBuff(KEY.skillful);
    if (!b) battle.addBuff(u, { key: KEY.skillful, mods });
    else if (b.mods !== mods) { b.mods = mods; u.markDirty(); }
  }
  st.aura = next;
  st.auraNext = cur;
}

// =====================================================================================================================
// 突袭 relocation
//
// [CUSTOM 2026-12-08] (owner: "check if raid works differently in ours … change it to how the game does it") rebuilt on
// the game's own scripts (gamedata battle/buff_template_data.json act1autochess_bond_eff_raid and its [trig] / [attack] /
// [skill] / [all] templates; the jump itself: Nodes.AutoChessRebuildCharacterOnTile.Execute in the client):
//  - a member with a PASSIVE skill (skill data skillType) jumps once per deployment, at the first poll it can — no range
//    or readiness test (the main template's PASSIVE branch: only "not carrying act1autochess_bond_eff_raid[spawn]", the
//    buff a jump puts on the operator it rebuilds — `u.mem.raidSpawnSeq` here);
//  - any other member jumps while its skill is ready (CheckCharSkillAvailable), not running (CheckCharSkillAffecting) and
//    no enemy stands on its own tile or the one in front of it (CheckHasEnemyInRange, range "1-1", not the attack range);
//  - an AUTO skill starting while the member blocks nothing and has not jumped this deployment ([trig]: ON_SKILL_START,
//    CheckBlocked → a buff whose first trigger, 0.3 s later, jumps), landing with full SP ([spawn] sp 1);
//  - no attack for no_attack_duration s ([attack] / [attacked]: the timer restarts with every attack and with the new
//    deployment a jump makes), whatever stands in range, keeping its SP ratio;
//  - its ATK / HP (+ attack speed) bonus while its skill runs ([skill]: CheckCharSkillAffecting … ON_SKILL_FINISH), not
//    from the jump.
// The jump: the targetable (not TARGET_FREE) walking enemies — a 隐匿 one too: CAMOUFLAGE is another flag the game's
// target options do not test — in hatred order (FilterUtil HATRED_DES: taunt, then the nearest to its goal); for each,
// each tile it stands on (a huge enemy's root sub-tiles), the first buildable tile of range "1-1" turned to face away
// from the member's direction: the enemy's own tile, then the one behind it — so the member lands with the enemy on its
// tile or right in front of it, facing as before. The client's rebuild spawns a new deployment of the operator
// (Character._MoveLikeRespawn).

/** #475: multiplayer boss/hidden Raid may use an absent partner's deployment half (maintainer-approved, §29.13).
 * Keep this exception local to Raid: onFieldBoard/onOwnBoard still describe actual players' deployment regions.
 */
function raidBoard(battle, r, c) {
  if (battle.onFieldBoard(r, c)) return true;
  return battle.modeId?.startsWith('mode_multi_') && (battle.kind === 'boss' || battle.kind === 'hidden')
    && r >= GEO.FIELD.r0 + BOSS_ROW_OFFSET && r <= GEO.FIELD.r1 + BOSS_ROW_OFFSET
    && c >= GEO.FIELD.c0 && c <= COLS - 1 - GEO.FIELD.c0;
}

/** The tile in front of a unit facing `dir` as [dRow, dCol] (range grid cell row 0, col 1). */
function raidFront(dir) { return rotateOffset(0, 1, normDir(dir)); }

/**
 * Landing tile [row, col] of a jump to enemy `e`, or null: for each tile its body covers, the enemy's tile itself, then
 * the tile one step back from it against the member's facing — the first one on the field rect, on a deployable board
 * of the field (raidBoard: never a boss field's hand / 临时整备区 rows, the community reports of 2026-10-06), where the
 * member's position can stand (grid.canStand: low ground for melee, high for ranged; never 深水区) and no operator,
 * knocked-out body or waiting piece is (isReservedTile — an enemy there does not stop it, as in the game's build test).
 */
function raidTile(battle, u, e) {
  const ranged = u.def?.position === 'RANGED';
  const [fr, fc] = raidFront(u.dir);
  for (const k of bodyKeys(e)) {
    const br = Math.floor(k / COLS), bc = k - br * COLS;
    for (const [r, c] of [[br, bc], [br - fr, bc - fc]]) {
      if (!battle.grid.inRect(r, c) || !raidBoard(battle, r, c) || !battle.grid.canStand(r, c, { ranged }) || battle.isReservedTile(r, c)) continue;
      return [r, c];
    }
  }
  return null;
}

/** A jump target: a living, deployed walking enemy that may be targeted (not untargetable — a 隐匿 one counts). */
function raidGroundEnemy(e) {
  return !!(e && e.alive && e.deployed && !e.hidden && !e.isFlying && !e.s.flags.untargetable);
}

/** An enemy on the member's own tile or the one in front of it (range "1-1", CheckHasEnemyInRange). */
function raidEnemyAhead(battle, u) {
  const [fr, fc] = raidFront(u.dir);
  const own = u.tileR * COLS + u.tileC, ahead = (u.tileR + fr) * COLS + (u.tileC + fc);
  for (const e of battle.enemies) {
    if (!e.alive || !e.deployed || e.hidden) continue;
    for (const k of bodyKeys(e)) if (k === own || k === ahead) return true;
  }
  return false;
}

/** The jump candidates in hatred order: highest taunt, then the least path left to its goal, then stable id. */
function raidTargets(battle) {
  const list = battle.enemies.filter(raidGroundEnemy);
  const dist = new Map(list.map((e) => [e, num(battle.remainingDistance ? battle.remainingDistance(e) : 0)]));
  list.sort((a, b) => num(b.s.taunt) - num(a.s.taunt) || dist.get(a) - dist.get(b) || a.id - b.id);
  return list;
}

/** The member's skill type of the skill data: 'PASSIVE' | 'AUTO' | 'MANUAL'. */
function raidSkillType(u) {
  const sk = u.skill;
  if (!sk || sk.noSkill) return null;
  if (sk.kind === 'passive') return 'PASSIVE';
  return String(sk.def?.skillType ?? 'MANUAL').toUpperCase();
}

function raidPoll(battle, st) {
  const bb = st.bb[ID.raid];
  const idle = num(bb.no_attack_duration, isFirstPeriod() ? Infinity : 10);
  let list = null;
  for (const u of st.members[ID.raid]) {
    if (!onField(u) || !u.canAct) continue;
    const sk = u.skill;
    const type = raidSkillType(u);
    const jumped = u.mem.raidSpawnSeq === u.deploySeq;
    let how = null;   // 'keep' (SP ratio kept) | 'full' (SP to full, [spawn] sp 1)
    if (type === 'PASSIVE') { if (!jumped) how = 'full'; }
    else if (sk && !sk.noSkill && sk.ready && !sk.active && !raidEnemyAhead(battle, u)) how = 'full';
    if (!how && u.mem.raidTrigSeq === u.deploySeq) {
      if (!sk?.active) u.mem.raidTrigSeq = 0;
      else if (battle.time >= u.mem.raidTrigAt - 1e-9) how = 'full';
    }
    if (!how) {
      const since = Math.max(u.lastAttackAt ?? -Infinity, u.deployedAt ?? -Infinity);
      if (battle.time - since >= idle - 1e-9) how = 'keep';
    }
    if (!how) continue;
    list ??= raidTargets(battle);
    for (const e of list) {
      const tile = raidTile(battle, u, e);
      if (!tile) continue;
      list = null;   // the retreat / redeploy (部署时 effects) may change the enemies: the next member re-sorts
      const res = raidRedeploy(battle, u, tile[0], tile[1], how === 'full');
      if (!res) break;
      u.mem.raidTrigSeq = 0;
      if (res === 'raid') {
        u.mem.raidSpawnSeq = u.deploySeq;
        fxOn(battle, 'blink', u, KEY.raid, 'relocate', { target: e.id });
      }
      break;
    }
  }
}

/**
 * "保留技力立即再部署": retreat the unit and redeploy it for free on (r, c) with its SP / charges kept (engine redeploy
 * `tile` + `keepSp`: restored before the `deploy` handlers run; the board tile stays its home); `fullSp`: then filled
 * (the skill-ready / passive / AUTO-skill jumps' [spawn] sp 1). Should the landing fail (only content refusing it), the
 * unit goes straight back to its home tile (never stranded off the field). Returns 'raid' | 'home' | false.
 */
function raidRedeploy(battle, u, r, c, fullSp) {
  battle.retreat(u, { reason: 'raid' });
  if (u.alive) return false;
  const res = battle.redeploy(u, { free: true, tile: [r, c], keepSp: true }) ? 'raid'
    : battle.redeploy(u, { free: true, keepSp: true }) ? 'home' : false;
  if (res && fullSp && u.skill && !u.skill.noSkill && u.skill.kind !== 'passive' && !u.skill.active) u.skill.setSpTotal(u.skill.spCost * u.skill.maxCharges);
  return res;
}

// =====================================================================================================================
// install

export function install(battle) {
  if (!battle || !Array.isArray(battle.players) || !battle.players.length) return;
  const states = [];
  for (const p of battle.players) {
    const st = makeState(battle, p);
    if (Object.keys(st.tiers).length) states.push(st);
  }
  if (!states.length) return;
  const byPid = Object.create(null);
  for (const st of states) { byPid[st.pid] = st; applyPassives(battle, st); applyStatic(battle, st); }
  const has = (id, tier = 1) => states.some((st) => (st.tiers[id] ?? 0) >= tier);
  // [CUSTOM] (owner's request 2026-11-24) a token of an operator class (外勤医疗's 预备干员-医疗 / Touch, spawned at battle
  // start) is reached by the alliances' global buffs like an operator (support isClassToken): it joins `ops` — the
  // "所有干员" / "所有远程干员" passives — and no member set (it has no bonds)
  battle.on('deploy', ({ unit: u }) => {
    const st = u && isClassToken(u) ? byPid[u.ownerId] : null;
    if (!st || st.ops.includes(u)) return;
    st.ops.push(u);
    applyPassives(battle, st);
    applyStatic(battle, st);
  });

  if (states.some((st) => st.tiers[ID.preci] >= 2 && num(st.bb[ID.preci]?.silence) > 0)) {
    battle.on('attack', ({ attacker, targets }) => {
      const st = attacker && byPid[attacker.ownerId];
      if (!st || st.tiers[ID.preci] < 2 || attacker.def?.position !== 'RANGED') return;
      const duration = num(st.bb[ID.preci]?.silence);
      if (duration > 0) for (const target of targets) if (target?.side === 'enemy' && target.alive) battle.applyStatus(target, 'silence', { duration, source: attacker });
    });
  }

  // live layers
  if (states.some((st) => Object.keys(st.tiers).some((id) => LAYERED.has(id)))) {
    battle.on('layerGain', (c) => {
      const st = byPid[c.playerId];
      if (!st || !st.tiers[c.bondId] || !LAYERED.has(c.bondId) || st.pending) return;
      st.pending = true;
      battle.after(0, () => {
        st.pending = false;
        applyPassives(battle, st);
        if (st.tiers[ID.skillful]) updateAura(battle, st);
      });
    });
  }

  // 灵巧 aura (deploy / death immediately, relocations through a cheap poll)
  if (has(ID.skillful)) {
    const aura = states.filter((st) => st.tiers[ID.skillful]);
    const refresh = (pid) => { for (const st of aura) if (pid == null || st.pid === pid) updateAura(battle, st); };
    battle.on('battleStart', () => refresh(null));
    battle.on('deploy', (c) => { if (c.unit && c.unit.kind === 'op' && byPid[c.unit.ownerId]?.tiers[ID.skillful]) refresh(c.unit.ownerId); });
    battle.on('death', (c) => { if (c.unit && c.unit.kind === 'op' && byPid[c.unit.ownerId]?.tiers[ID.skillful]) refresh(c.unit.ownerId); });
    battle.every(AURA_POLL, () => refresh(null));
  }

  // 突袭
  if (has(ID.raid)) {
    const raid = states.filter((st) => st.tiers[ID.raid] && st.members[ID.raid].size);
    if (raid.length) {
      const stOfMember = (u) => (u ? raid.find((st) => st.members[ID.raid].has(u)) : null);
      battle.every(RAID_POLL, () => { for (const st of raid) raidPoll(battle, st); });
      // [CUSTOM 2026-12-08] [trig]: an AUTO skill starting while the member blocks nothing and has not jumped in this
      // deployment — the jump comes at its first trigger, 0.3 s later, if the skill still runs (raidPoll)
      battle.on('skillStart', (c) => {
        const u = c.unit;
        if (!stOfMember(u) || raidSkillType(u) !== 'AUTO' || u.mem.raidSpawnSeq === u.deploySeq) return;
        if (u.blocking?.some((e) => e.alive && e.blockedBy === u)) return;
        u.mem.raidTrigSeq = u.deploySeq;
        u.mem.raidTrigAt = battle.time + RAID_TRIG_DELAY;
      });
      // [CUSTOM 2026-12-08] [skill]: the ATK / HP (+ attack speed) bonus while the member's skill runs
      battle.on('skillStart', (c) => {
        const st = stOfMember(c.unit);
        if (st && st.raidMods) battle.addBuff(c.unit, { key: KEY.raid, mods: st.raidMods });
      });
      battle.on('skillEnd', (c) => { if (stOfMember(c.unit)) battle.removeBuff(c.unit, KEY.raid); });
      // a passive skill is on from its deployment without a skillStart
      const passiveOn = (u) => { const st = stOfMember(u); if (st && st.raidMods && u.skill?.kind === 'passive' && u.skill.active) battle.addBuff(u, { key: KEY.raid, mods: st.raidMods }); };
      battle.on('deploy', (c) => passiveOn(c.unit));
      for (const st of raid) for (const u of st.members[ID.raid]) if (onField(u)) passiveOn(u);
    }
  }

  // 迅捷
  if (has(ID.swift)) {
    battle.on('skillEnd', (c) => {
      const u = c.unit;
      if (!u || (u.kind !== 'op' && !isClassToken(u)) || c.reason === 'death' || !u.alive || !u.skill) return;
      const st = byPid[u.ownerId];
      if (!st || !st.tiers[ID.swift]) return;
      const bb = st.bb[ID.swift];
      const lv = L(battle, st, ID.swift);
      const p = prob(bb, lv);
      let gained = 0;
      if (st.members[ID.swift].has(u) && battle.rng() < p) gained += u.skill.gainSp(num(bb.normal_sp), 'bond');
      if (lv >= num(bb.power_bond_stack_cnt, Infinity) && battle.rng() < p) gained += u.skill.gainSp(num(bb.power_sp), 'bond');
      if (gained > 0) {
        fxOn(battle, 'sp', u, 'bond:swiftShip', 'proc', { n: gained });
        // [CUSTOM] (alliance audit 2026-11-18) the game's own effect of the restore (act1autochess_bond_eff_swift:
        // CreateEffect bond_charge_battle_01 on the operator, battle/prefabs/effects/bond.ab)
        battle.fx('ofx', { x: u.x, y: u.y, id: u.id, on: u.id, name: 'bond_charge_battle_01' });
      }
    });
  }

  // 独行 (SP on every deploy) / 绝技 (summons of elites)
  const soloOrSunt = has(ID.solo) || has(ID.sunt, 2);
  if (soloOrSunt) {
    battle.on('deploy', (c) => {
      const u = c.unit;
      if (!u || (u.kind !== 'op' && u.kind !== 'token')) return;
      const st = byPid[u.ownerId];
      if (!st) return;
      if (u.kind === 'op' && st.tiers[ID.solo] && st.members[ID.solo].has(u) && u.skill) {
        const n = num(st.bb[ID.solo].sp);
        if (n > 0) u.skill.gainSp(n, 'init');
      }
      if (u.kind === 'token' && (st.tiers[ID.sunt] ?? 0) >= 2 && isElite(u.ownerUnit)) suntSpCost(u, st.bb[ID.sunt]);
    });
  }

  // 不屈 (PRTS 卫戍协议：盟约 下半/PRTS盟约记录, its 修正: "地面干员被击倒、撤退、切换<替身>与<本体>时，有(18+0.4×层数)%概率立刻
  // 重新部署"; "※“立刻重新部署”的实现方式为：令受益者下次部署的再部署时间和费用归零"; owner's decision 2026-10-04 to follow it).
  // Rolls on a knock-out ('killed') and on a 撤退 ('retreat' — 史尔特尔's 余烬, 耀骑士临光 S2, 伊内丝 S3 … — and 行商's
  // 'merchant' withdrawal): a hit redeploys it at once, free, where it lies (engine rest tile, §22.15). Not on the 突袭
  // retreat ('raid': it redeploys at once and free anyway — the zeroed next deployment would change nothing [ASSUMED: no
  // roll]) nor on the 联防 forced exit (FORCED_EXIT: the battle's setup, not a 撤退 — §19.3). A 傀儡师 switch (hook
  // `dollSwap`, to the 替身 and back) rolls too; she stays on the field, so a hit only zeroes her NEXT deployment: the
  // next time she leaves the field (knocked out, withdrawn) she is back at once and free (`u.mem.indomFreeDeploy`)
  // [ASSUMED: one such deployment at a time, spent by her next deployment whatever brings it]. Tier 2 (+sp SP to every
  // operator on the field) stays a knock-out effect: its own line ("地面干员被击倒时使场上所有干员技力+5") was not corrected.
  // Both lines take a 地面干员 = a melee-position operator on any tile (support isGroundOp: 歌蕾蒂娅 on a 高台 counts, a
  // ranged operator on a melee tile does not — community report 「不屈盟约效果高台干员也错误的吃到了」, 0.1.3).
  if (has(ID.indom)) {
    const INDOM_EXITS = new Set(['killed', 'retreat', 'merchant']);
    const stOf = (u) => { const st = isGroundOp(u) ? byPid[u.ownerId] : null; return st && st.tiers[ID.indom] ? st : null; };
    battle.on('death', (c) => {
      const u = c.unit;
      const banked = !!(u && u.mem && u.mem.indomFreeDeploy);
      if (!INDOM_EXITS.has(c.reason) || !(stOf(u) || (banked && u.kind === 'op'))) return;
      const st = stOf(u);
      const bb = st ? st.bb[ID.indom] : null;
      if (st && c.reason === 'killed' && st.tiers[ID.indom] >= 2) {
        const sp = num(bb.sp);
        if (sp > 0) for (const o of st.ops) if (onField(o) && o.skill) o.skill.gainSp(sp, 'bond');
      }
      if (u.alive || u.removed || u.mem[ID.indom] === battle.time) return;
      if (banked || (st && battle.rng() < prob(bb, L(battle, st, ID.indom)))) {
        u.mem[ID.indom] = battle.time;
        if (battle.redeploy(u, { free: true })) fxOn(battle, 'revive', u, 'bond:indomShip', 'redeploy');
      }
    }, { priority: 10 });
    battle.on('dollSwap', ({ unit: u }) => {
      const st = stOf(u);
      if (!st || !u.alive || u.mem.indomFreeDeploy) return;
      if (battle.rng() < prob(st.bb[ID.indom], L(battle, st, ID.indom))) u.mem.indomFreeDeploy = true;
    });
    // the zeroed deployment is the next one, whatever brings it (this redeploy, the 阿戈尔 revive, the 突袭 jump …)
    battle.on('deploy', ({ unit: u }) => { if (u && u.mem && u.mem.indomFreeDeploy) u.mem.indomFreeDeploy = false; });
  }

  // 坚守 (tier 2) redirect + thorns, 奥术 vulnerability
  const stead = has(ID.stead, 2);
  const arcane = has(ID.arcane);
  if (stead) {
    battle.on('hpDamage', (c) => {
      const t = c.target, dmg = c.dmg;
      if (!t || t.side !== 'ally' || (t.kind !== 'op' && !isClassToken(t)) || dmg.tags?.includes('bond:stead:share')) return;
      const st = byPid[t.ownerId];
      if (!st || (st.tiers[ID.stead] ?? 0) < 2 || st.members[ID.stead].has(t)) return;
      const members = [...st.members[ID.stead]].filter(onField);
      if (!members.length) return;
      const ratio = Math.max(0, Math.min(1, num(st.bb[ID.stead].damage_resistance)));
      reserveTransfer(c, ratio, 'bond:stead:share', (amount, tags) => {
        for (const m of members) {
          battle.dealDamage({ source: null, target: m, amount: amount / members.length,
            type: 'true', dodgeMode: 'ignore', calculation: 'resolved', tags });
          // [CUSTOM] (alliance audit 2026-11-18) the share's official hit effect (act1autochess_bond_eff_stead[other]:
          // AutoChessDamageSplit _hitEffectKey bond_shield_buff_hit) [ASSUMED: on each member bearing a part]
          if (m.alive) battle.fx('ofx', { x: m.x, y: m.y, id: m.id, on: m.id, name: 'bond_shield_buff_hit' });
        }
      });
    }, { priority: -2000 }); // [ASSUMED] existing parallel-share contract with Skadi; research 12.
  }
  if (stead || arcane) {
    battle.on('damaged', (c) => {
      const t = c.target, dmg = c.dmg;
      if (!t || !dmg) return;
      if (t.side === 'ally') {
        if (!stead || t.kind !== 'op') return;
        const st = byPid[t.ownerId];
        if (!st || (st.tiers[ID.stead] ?? 0) < 2) return;
        // a 流失 never uses a thorn chance (PRTS 作战机制 "生命流失不会触发反伤"); 无来源 damage does, hitting nobody (备注
        // "可被无来源伤害消耗反伤机会")
        if (dmg.tags?.includes('bond:stead:share') || dmg.steadThorn || c.type === 'element' || isHpLoss(dmg) || !st.members[ID.stead].has(t)) return;
        const bb = st.bb[ID.stead];
        // Season one has damage sharing, without a retaliation clause: emit no zero-damage hit either.
        if (bb.base_damage_value == null && bb.damage_value_per_stack == null) return;
        const last = t.mem[STEAD_CD] ?? -Infinity;
        if (battle.time - last < num(bb.cd_duration) - 1e-9) return;
        t.mem[STEAD_CD] = battle.time;
        const src = c.source;
        if (!src || src.side !== 'enemy' || !src.alive) return;
        // "伤害来源受到(850+10×L)点法术伤害": 无来源 (no attacker multipliers, hooks see no source) but credited to the
        // member hit — its player's stats and shared-pool tally count it, like an element burst (v2.5: no credit at all,
        // up to 19 % of a co-op leader's pool and 88 % of a solo one went unattributed, DESIGN §20.10)
        const d = battle.makeDamage({ amount: num(bb.base_damage_value) + num(bb.damage_value_per_stack) * L(battle, st, ID.stead), type: 'arts', canDodge: false, sourceless: true });
        d.steadThorn = true;
        battle.dealDamage(t, src, d);
        if (src.alive && bb.damage_scale != null) battle.applyStatus(src, 'fragile', { duration: num(bb['weak[limit]'], 5), value: num(bb.damage_scale, 1) - 1, source: t });
        return;
      }
      if (!arcane || c.type !== 'arts' || t.side !== 'enemy' || !t.alive) return;
      const src = c.source;
      if (!src || src.kind !== 'op') return;
      const st = byPid[src.ownerId];
      if (!st || !st.tiers[ID.arcane] || !st.members[ID.arcane].has(src)) return;
      const bb = st.bb[ID.arcane];
      const low = st.tiers[ID.arcane] >= 2 && t.hpRatio < num(bb.hp_ratio);
      // one 奥术 instance per target, the strongest (both players of a pair field included): see the header
      battle.applyStrongest(t, KEY.arcane, { duration: num(bb.weak_duration, 3), value: low ? st.arcaneLowMul : st.arcaneMul, mods: arcaneMods, source: src });
    });
  }
}
