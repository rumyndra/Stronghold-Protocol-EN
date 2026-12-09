// server/sim/battle/blocking.js — Battle methods: blocking: the contact rule (block radius, capacity, fenced tiles,
// 起飞), the blocked targets of a blocker, block release and the 隐匿 switch-off after a block ends.
// Installed on Battle.prototype by server/sim/Battle.js (a method container: never instantiated; `this` is the battle).

import { ROWS, COLS, BLOCK_RADIUS_SQ, STEALTH_RESTORE } from '../constants.js';
import { canTargetEnemy, stealthOffKey } from '../targeting.js';
import { hypot } from '../detmath.js';

export class BattleBlocking {
  /**
   * Try to block enemy `e` where it stands. Returns true if it is (now) blocked. Official contact rule (constants.js
   * BLOCK_RADIUS, PRTS 游戏数据基础 §阻挡半径): the enemy's position within the blocker's block radius of the blocker's
   * centre (ground 0.7071 — the tile's circumscribed circle, reaching 0.21 tile into the side neighbours; air 0.8944;
   * devices 0.4472), and the blocker has free capacity for the enemy's block weight (and may block it at all: a unit on
   * a fenced tile blocks no ground enemy, _blockerFor). Checked every tick for every
   * unblocked enemy, moving or not, so an enemy overlapping an operator is taken over as soon as its blocker is gone or
   * the operator's capacity frees up (user playtest #5 item 4) — a stunned or frozen one too, an operator redeployed
   * onto it included (晕眩 / 冻结 hold no 不可阻挡: ai.js updateEnemy, GitHub #232). Several blockers in contact → the
   * nearest [ASSUMED], ties → the first in row-then-column scan order. The air radius grows with the blocker's
   * 阻挡半径倍率 (PRTS 游戏数据基础 "飞行阻挡半径 = 0.8944 × 阻挡半径倍率"; mod `blockRadiusScale` = 倍率 − 1: 凯尔希·思衡托's
   * 遗尘守望 / S1, +0.23); ground blocking ignores it (PRTS 数值范围 "对地面阻挡的单位不生效"). Below 1.5 tiles the 3×3 scan
   * still finds every blocker.
   * Never blocked: an enemy holding 不可阻挡 (PRTS 异常效果 BLOCK_FREE 「无法阻挡/被阻挡，自动解除阻挡」) — the flag itself
   * (恐惧 / 诱导 carry it), 浮空, and 沉睡 (SLEEPING = 无法行动+无敌+不可阻挡: a sleeper takes no block slot, DESIGN §24.9);
   * once it wakes it is blocked again only by a blocker with room.
   */
  _checkBlock(e) {
    if (e.blockedBy || e.hidden || !e.alive) return !!e.blockedBy;
    const f = e.s.flags;
    if (f.unblockable || f.levitate || f.fear || f.sleep) return false;
    const r0 = Math.round(e.y), c0 = Math.round(e.x);
    const w = e.blockWeight ?? 1;
    let u = null, bd = Infinity;
    const fly = e.isFlying;
    for (let r = r0 - 1; r <= r0 + 1; r++) {
      if (r < 0 || r >= ROWS) continue;
      for (let c = c0 - 1; c <= c0 + 1; c++) {
        // a diagonal neighbour's centre is ≥ √0.5 away: out of reach of the ground (and device) radius
        if (c < 0 || c >= COLS || (!fly && r !== r0 && c !== c0)) continue;
        const o = this._occ[r * COLS + c];
        if (!o || !this._blockerFor(o, e, w, fly)) continue;
        const d2 = (e.x - c) * (e.x - c) + (e.y - r) * (e.y - r);
        const k = fly ? 1 + (o.s.blockRadiusScale || 0) : 1;
        const r2 = o.kind === 'device' ? BLOCK_RADIUS_SQ.device : fly ? BLOCK_RADIUS_SQ.fly * k * k : BLOCK_RADIUS_SQ.ground;
        if (d2 < r2 && d2 < bd) { u = o; bd = d2; }
      }
    }
    if (!u) return false;
    e.blockedBy = u;
    u.blocking.push(e);
    e.moving = false;
    if (this.flags.blockPushBack !== false) this._placeBlocked(e, u);
    if (this._hooks.blocked) this.emit('blocked', { blocker: u, enemy: e });
    return true;
  }

  /**
   * Where a newly blocked enemy goes — the game's own rule (GameAssembly: Character._AddBlockee →
   * BlockBalancer.CalculateBlockOffset → Enemy.RegisterBlocker → _MoveToBlockPosition; user request 2026-10-17), for every
   * block (contact, a freed slot, a deployment onto it):
   * 1. the offset from the blocker's centre to the enemy, at least MIN_BLOCK_DIST_TO_TAREGT (0.5 tile) long — a nearer one
   *    is set out to 0.5 the way it lies; one exactly on the centre has no way and stays;
   * 2. when that spot is within 0.1 tile (MIN_DIST_BTW_BLOCKEES) of another enemy the blocker holds, its way turns aside:
   *    each held enemy within 0.4 (CLOSE_DIST_BTW_BLOCKEERS) pushes it off by (0.4 − distance) × 50 along their line (one
   *    within 0.1: a unit push square to its own way from the blocker), the sum's unit vector × 0.2
   *    (MERGE_FACTOR_OF_SEPARATION) is added to the way, the distance kept;
   * 3. it slides there in 0.2 s (BLOCKING_TWEEN_DURATION) — ai.js updateEnemy moves it (`blockSlide`) [ASSUMED: linear;
   *    the game's tween easing is not read]. Flyers too: the game makes no exception.
   */
  _placeBlocked(e, u) {
    const ux = u.x, uy = u.y;
    let dx = e.x - ux, dy = e.y - uy;
    const MIN = 0.5;
    const d0 = hypot(dx, dy);
    if (d0 < MIN) {
      if (d0 > 1e-6) { dx = (dx / d0) * MIN; dy = (dy / d0) * MIN; } else { dx = 0; dy = 0; }
    }
    const px = ux + dx, py = uy + dy;
    const others = u.blocking.filter((o) => o !== e && o.alive);
    const spot = (o) => (o.blockSlide ? [o.blockSlide.x1, o.blockSlide.y1] : [o.x, o.y]);   // its stable block position
    if (others.some((o) => { const [qx, qy] = spot(o); return (px - qx) ** 2 + (py - qy) ** 2 < 0.01; })) {
      let sx = 0, sy = 0;
      for (const o of others) {
        const [qx, qy] = spot(o);
        const vx = px - qx, vy = py - qy, d2 = vx * vx + vy * vy;
        if (d2 < 0.01) {
          // on top of it: square to that enemy's way from the blocker
          const wx = qy - uy, wy = -(qx - ux), wl = hypot(wx, wy);
          if (wl > 1e-9) { sx += wx / wl; sy += wy / wl; }
        } else if (d2 < 0.16) {
          const dl = Math.sqrt(d2), k = (0.4 - dl) * 50 / dl;
          sx += vx * k; sy += vy * k;
        }
      }
      const sl = hypot(sx, sy);
      if (sl > 1e-5) { sx = (sx / sl) * 0.2; sy = (sy / sl) * 0.2; } else { sx = 0; sy = 0; }
      const len = hypot(dx, dy), nx = dx + sx, ny = dy + sy, nl = hypot(nx, ny);
      if (nl > 1e-9) { dx = (nx / nl) * len; dy = (ny / nl) * len; }
    }
    const tx = ux + dx, ty = uy + dy;
    if (Math.abs(tx - e.x) < 1e-9 && Math.abs(ty - e.y) < 1e-9) return;
    e.blockSlide = { x0: e.x, y0: e.y, x1: tx, y1: ty, t: 0, dur: 0.2, by: u };
    if (e.route) e.route.pts = null;
    this.fx('displace', { x: tx, y: ty, id: e.id, dur: 0.2, keepFacing: true });
  }

  /**
   * The enemies ally `u` blocks that it may target with `profile` — always selectable by their blocker, inside its range
   * or not, whatever its facing ("可以选择且优先选择阻挡单位", PRTS 选择器; ai.js acquireTargets, the skills' DEFAULT
   * trigger). That holds for a ranged operator on a melee tile too: the user's rule after playtest #6, "阻挡了就一定要能
   * 打到" — whatever blocks an enemy can hit it, where it stands (DESIGN §20; it replaces the playtest #5 QA's melee-only
   * restriction). Only for attacks that hit enemies: a heal
   * attack never asks — it keeps selecting injured allies while its unit blocks (PRTS 卫戍协议/帮助 "对于医疗干员
   * （咒愈师分支除外），攻击目标为需要治疗的单位"; PRTS 选择器 adds only the blocked units its side can pick).
   */
  blockedTargets(u, profile) {
    const out = [];
    if (!u || !u.blocking || !u.blocking.length) return out;
    for (const e of u.blocking) if (e.blockedBy === u && canTargetEnemy(u, e, profile)) out.push(e);
    return out;
  }

  /**
   * Can ally/device `u` block enemy `e` (block weight `w`) right now — everything but the contact distance. A unit on a
   * tile ground units cannot pass blocks no ground enemy: the fenced tiles (围墙 tile_fence_bound / 围栏 tile_fence —
   * low ground, deployable, passable to flyers only) — PRTS 围墙 / 围栏 地形机制 "部署在其中的单位，若当前阻挡类型为'地面
   * 阻挡'则无法阻挡敌人". The gate reads the tile's ground passability; on the stages the fenced tiles are the only low
   * tiles ground units cannot pass. Air blocking (blockFly against flyers) stays [ASSUMED: PRTS restricts the rule to
   * 地面阻挡]. Nothing walks onto such a tile, so it matters for an enemy pushed or pulled against the fence
   * (Battle.displace stops it at the tile edge, 0.5 from the fenced unit — inside the ground block radius). An airborne
   * unit (起飞, flag `liftoff`: "不阻挡地面敌人…可以阻挡飞行敌人") blocks flyers only.
   */
  _blockerFor(u, e, w, fly = e.isFlying) {
    // flag `noNewBlock`: a unit that takes no new enemy by contact — it blocks only those content hands it (酒神's 迷狂牢笼,
    // PRTS "只在生成/刷新时判定阻挡新的敌人"); the blocks it holds go on as usual
    if (!u.alive || !u.deployed || u.hidden) return false;
    const us = u.s;
    if (us.flags.noBlock || us.flags.sleep || us.flags.noNewBlock) return false;
    if (fly && !(us.flags.blockFly || (u.profile && u.profile.blockFly))) return false;
    // ground enemies: only a ground unit that has not taken off (起飞 "不阻挡地面敌人": flag `liftoff`), standing on a tile
    // ground units can pass (not a fenced 围墙 / 围栏 tile)
    if (!fly && (!u.ground || us.flags.liftoff || this.grid.tile(u.tileR, u.tileC).pass !== 'ALL')) return false;
    const cap = us.blockCnt;
    if (cap <= 0) return false;
    let used = 0;
    const held = u.blocking;
    for (let i = 0; i < held.length; i++) used += held[i].blockWeight ?? 1;
    return used + w <= cap;
  }

  _unblock(e) {
    const bl = e.blockedBy;
    if (!bl) return;
    const i = bl.blocking.indexOf(e);
    if (i >= 0) bl.blocking.splice(i, 1);
    e.blockedBy = null;
    this._stealthSwitch(e);
  }

  /** Release every enemy blocked by ally `u` (death, retreat, block count drop, substitution…). */
  releaseBlocked(u) {
    if (!u || !u.blocking || !u.blocking.length) return;
    const was = u.blocking;
    u.blocking = [];
    for (const e of was) if (e.blockedBy === u) { e.blockedBy = null; this._stealthSwitch(e); }
  }

  /**
   * A block on enemy `e` just ended (every release goes through here: `_unblock`, `releaseBlocked`, ai.js
   * enforceBlockCapacity). Each 隐匿 source it holds stays switched off for its restore time — PRTS 作战机制 §隐匿 "对于
   * 绝大部分可隐匿的敌人而言，在被我方单位阻挡后会解除隐匿，不被阻挡的3秒后重新进入隐匿" (STEALTH_RESTORE), or the source's
   * own "（解除阻挡N秒后恢复）" (buff `data.stealthRestore`, content/enemies/helpers.js STEALTH_RESTORE_BY_KEY: 0 s / 1 s on some enemy pages) — as a
   * `stealthOff` buff per source; meanwhile it is targetable, operator splash reaches it and it is drawn solid
   * (targeting.js enemyStealthed). A new block inside the window lifts it again and its end restarts the window. Our
   * operators' 隐匿 / 迷彩 are never lifted by blocking (only enemies get here).
   */
  _stealthSwitch(e) {
    if (!e || e.side !== 'enemy' || !e.alive || !e.s.flags.stealth) return;
    for (const b of e.buffs.slice()) {
      if (!b.flags || !b.flags.stealth) continue;
      const t = Number.isFinite(b.data?.stealthRestore) ? b.data.stealthRestore : STEALTH_RESTORE;
      if (t > 0) this.addBuff(e, { key: stealthOffKey(b.key), duration: t, flags: { stealthOff: true } });
    }
  }
}
