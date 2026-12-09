// render/pick.js — which unit the pointer is on (user playtest #4 item 1: "地上都画好了一个一个方格，点击对应方格就选中那个
// 方格的人物就行" — the ground is drawn as tiles: a press on a tile selects the unit on that tile). Pure logic (no PIXI, no
// DOM): render/app.js hands in the units and the ground under the pointer (render/projection.js pickTile, raised tops
// first, in the tiles the views are drawn on). The one rule behind every picking path — prep press / click / right-click
// and long-press detail / drag start / hover (app.js pieceAt), battle clicks and hover (battleUnitAt), the enemy preview
// pen (penUnitAt); a dragged piece (an item too) drops on the tile under the pointer (render/drag.js):
//   * prep pieces (board tiles, bench row 7, temp row 8), battle allies and the figures of the enemy pen stand on
//     tiles: the unit on the tile under the pointer. An empty tile selects nothing — a press on a unit's head where it is
//     drawn over the tile behind it is a press on that tile. Several on one tile (the pen's clusters of up to 3, a piece
//     held for a moment on an occupied tile) → the one nearest to the pointer's point on the tile, ties → the front-most.
//   * battle enemies walk between tiles: the one within ENEMY_REACH tile of the pointer — its ground position from the
//     pointer's point on the ground, or its drawn body (on screen: the upright line from its feet to its head, in its px
//     per tile), whichever is nearer, so a press on a tall enemy's / a boss's body picks it too; a flying enemy (drawn in
//     the air, over whatever tile it crosses) by its drawn body alone.
//   * a huge boss (巨型单位, data `hitArea` — the sim's hit rectangle, server/sim/body.js; user playtest #5 item 10) is
//     also picked by a press anywhere on its drawn body — its hit area on the ground (the 5 × 3 tiles under the model)
//     or the upright box from its feet to its head as wide as that area — counted as AREA_PICK tile away, so an ally
//     standing on the pressed tile, or a regular enemy near the pointer, still wins.
//   * an ally's tile and an enemy both qualify → the nearer one (distance in tiles to the pointer's point), ties → the
//     ally, then the front-most.
// (Replaces the drawn-body shapes and the 1-px render probe of v2.2, DESIGN §17.2: the player aims at the grid.)
// [CUSTOM 2026-11-27] (owner: "I remember enemy tap hitbox is a little bit bigger than their drawings? I'm not sure why.
// Decrease to 1x") the two enemy rules above now qualify a press only INSIDE the enemy's drawn box — `body.box`, the
// on-screen bounding box of its model as drawn this frame (render/units.js UnitView.drawnBox: the Spine pose's drawn
// slots through the model's transform) — no ENEMY_REACH capsule around its feet → head line, no ground radius round its
// feet and no ground hit area: a battle / pen / Final Assault leader enemy, flying or walking, a huge boss too. The
// distances above (feet on the ground, body line) only rank the enemies whose boxes overlap there; a huge boss pressed
// farther than ENEMY_REACH from them counts as AREA_PICK. No minimum size [the owner asked for exactly 1×].
// [CUSTOM 2026-11-26] (owner: "make tap banner hitbox priority operator, token, enemies (by rank like boss leader normal
// that kind of thing), tile") a unit may carry `prio` (pickPriority): among the units a press qualifies for — the rules
// above decide who qualifies — the highest `prio` wins outright; distance / front-most only break ties inside one class.
// The tile (devices, then terrain: screens/game.js tileClick) answers only when no unit qualifies.

/**
 * [CUSTOM 2026-11-26] Tap priority classes (larger wins): operator > summon / token > a bench item piece > enemy by rank
 * (boss > elite / leader > normal). Units without a class (0) keep the plain distance rule.
 */
export const PICK_PRIO = Object.freeze({ op: 50, token: 40, item: 30, boss: 23, elite: 22, enemy: 21 });
/**
 * Priority class of a unit: `info` a render UnitInfo ({ kind, side, boss?, elite?, tier? }), `rank` the enemy record's
 * rank ('BOSS' | 'ELITE' | 'NORMAL', data/enemies.json) when known.
 * @param {any} info
 * @param {string} [rank]
 */
export function pickPriority(info, rank) {
  if (!info || typeof info !== 'object') return 0;
  if (info.kind === 'device') return 0;
  const enemy = info.side === 'enemy' || info.kind === 'enemy';
  if (!enemy) {
    if (info.kind === 'token') return PICK_PRIO.token;
    if (info.kind === 'item') return PICK_PRIO.item;
    return PICK_PRIO.op;   // 'op' / 'chess' / a band map character
  }
  if (info.boss || rank === 'BOSS') return PICK_PRIO.boss;
  if (info.elite || rank === 'ELITE') return PICK_PRIO.elite;
  return PICK_PRIO.enemy;
}

/**
 * [CUSTOM 2026-11-27] No longer a reach (owner: "enemy tap hitbox is a little bit bigger than their drawings … Decrease to
 * 1x"): an enemy qualifies only inside its drawn box (`body.box`, see the header). Kept as the distance under which a huge
 * boss's press counts as its real distance rather than AREA_PICK (the tie rule between two huge bodies).
 */
export const ENEMY_REACH = 0.6;
/**
 * A press on a huge boss's drawn box farther than ENEMY_REACH from its feet / drawn body line counts as this far —
 * farther than any ally on the pressed tile (≤ √0.5) or any enemy pressed near its body, so those win ties [ASSUMED].
 */
export const AREA_PICK = 1;
/**
 * [CUSTOM 2026-11-27] Half width (tiles at its depth) of the box an enemy without a measured drawing is picked by
 * (feet → head line ± this; UnitView.bounds' 0.7-tile body) — only before its model / picture is placed.
 */
export const BODY_HALF_W = 0.35;
/** [CUSTOM 2026-11-27] The tap box of an enemy's drawn body: its measured `box`, else the feet → head line ± `hw` | BODY_HALF_W. */
export function bodyBox(b) {
  if (!b) return null;
  const B = b.box;
  if (B && [B.x0, B.x1, B.y0, B.y1].every(Number.isFinite) && B.x1 >= B.x0 && B.y1 >= B.y0) return B;
  if (!(b.s > 0) || ![b.x, b.top, b.feet].every(Number.isFinite)) return null;
  const hw = (b.hw > 0 ? b.hw : BODY_HALF_W) * b.s;
  return { x0: b.x - hw, x1: b.x + hw, y0: Math.min(b.top, b.feet), y1: Math.max(b.top, b.feet) };
}
const inRect = (B, px, py) => !!B && px >= B.x0 && px <= B.x1 && py >= B.y0 && py <= B.y1;

/**
 * World rectangle (tiles: x = col, y = row) of a hit area `{ w, h, dx, dy }` for a unit at (x, y) — the same rectangle
 * as server/sim/body.js hitRect: `w` along the columns × `h` along the rows, centred `dx` columns right / `dy` rows up.
 * @returns {{ x0: number, x1: number, y0: number, y1: number } | null}
 */
export function hitRectAt(x, y, a) {
  if (!a || !(a.w > 0) || !(a.h > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const cx = x + (Number(a.dx) || 0), cy = y + (Number(a.dy) || 0);
  return { x0: cx - a.w / 2, x1: cx + a.w / 2, y0: cy - a.h / 2, y1: cy + a.h / 2 };
}
/**
 * Board tiles ([[row, col]]) a unit at (x, y) is hit on — as server/sim/body.js bodyKeys: a huge unit (`hitArea`) every tile
 * its rectangle overlaps (open intervals: a tile only touched along an edge is not), a point unit the tile of its
 * position; clipped to the rows × cols grid (19 × 21). The Final Assault prep draws a leader's (render/app.js, report #12).
 */
export function hitTiles(x, y, a, rows = 19, cols = 21) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
  const R = hitRectAt(x, y, a);
  if (!R) { const r = Math.round(y), c = Math.round(x); return r >= 0 && r < rows && c >= 0 && c < cols ? [[r, c]] : []; }
  const r0 = Math.max(0, Math.floor(R.y0 + 0.5 + EPS)), r1 = Math.min(rows - 1, Math.ceil(R.y1 - 0.5 - EPS));
  const c0 = Math.max(0, Math.floor(R.x0 + 0.5 + EPS)), c1 = Math.min(cols - 1, Math.ceil(R.x1 - 0.5 - EPS));
  const out = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push([r, c]);
  return out;
}
const EPS = 1e-9;
const isTile = (t) => !!t && Number.isInteger(t.row) && Number.isInteger(t.col);
const onTile = (u, t) => isTile(u.tile) && isTile(t) && u.tile.row === t.row && u.tile.col === t.col;
const depthOf = (u) => (u && Number.isFinite(u.depth) ? u.depth : 0);
const prioOf = (u) => (u && Number.isFinite(u.prio) ? u.prio : 0);
/** Tiles between a unit's ground position and the pointer's point on the ground (0 when either is unknown). */
function groundDist(u, g) {
  if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y) || !Number.isFinite(u.x) || !Number.isFinite(u.y)) return 0;
  return Math.hypot(u.x - g.x, u.y - g.y);
}
/** Tiles (its px per tile) between screen point (px, py) and an enemy's drawn body — the line from its feet up to its head. */
function bodyDist(b, px, py) {
  if (!b || !(b.s > 0) || ![b.x, b.top, b.feet, px, py].every(Number.isFinite)) return Infinity;
  const y = Math.max(Math.min(b.top, b.feet), Math.min(Math.max(b.top, b.feet), py));
  return Math.hypot(px - b.x, py - y) / b.s;
}

/**
 * @typedef {{ row: number, col: number, x?: number, y?: number }} PickGround the tile under the pointer and the pointer's
 *   point on its top (world tiles: x = col, y = row), or null off the grid
 * @typedef {{ tile?: { row: number, col: number } | null, x?: number, y?: number, depth?: number, fly?: boolean,
 *   body?: { x: number, top: number, feet: number, s: number, hw?: number,
 *     box?: { x0: number, y0: number, x1: number, y1: number } | null } | null,
 *   area?: { x0: number, x1: number, y0: number, y1: number } | null }} PickUnit
 *   `tile`: the tile it stands on (null: it walks — a battle enemy); `x`, `y`: its ground position (world tiles);
 *   `body`: an enemy's drawn body on screen (px: x, head `top`, `feet`; `s` px per tile there; `hw`: a huge boss's half
 *   width in tiles; `box`: [CUSTOM 2026-11-27] its drawn model's screen box, the tap area — bodyBox); `fly`: in the air — its
 *   ground position does not count; `area`: a huge boss's hit rectangle on the ground (world tiles, hitRectAt);
 *   `depth`: draw order (larger = in front); `prio`: tap priority class (pickPriority — the higher wins outright)
 */

/**
 * The unit standing on the tile under the pointer (several → the nearest to the pointer's point, ties → the front-most).
 * @param {Array<PickUnit|null>} units
 * @param {PickGround|null} ground
 * @returns {PickUnit|null} one of `units`
 */
export function pickOnTile(units, ground) {
  if (!Array.isArray(units) || !isTile(ground)) return null;
  let best = null, bd = Infinity;
  for (const u of units) {
    if (!u || !onTile(u, ground)) continue;
    const d = groundDist(u, ground);
    // ([CUSTOM 2026-11-26] the higher tap priority first: an operator before a summon on the same tile)
    if (best && prioOf(u) !== prioOf(best)) { if (prioOf(u) > prioOf(best)) { best = u; bd = d; } continue; }
    if (d < bd - EPS || (Math.abs(d - bd) <= EPS && depthOf(u) > depthOf(best))) { best = u; bd = d; }
  }
  return best;
}

/**
 * Battle pick (see the header): allies on the tile under the pointer, enemies whose drawn box holds it; the nearer wins.
 * @param {Array<PickUnit|null>} units allies with `tile`, enemies with `tile: null` and their drawn `body`
 * @param {PickGround|null} ground
 * @param {number} px pointer on screen (enemies' drawn bodies)
 * @param {number} py
 * @returns {PickUnit|null} one of `units`
 */
export function pickBattle(units, ground, px, py) {
  if (!Array.isArray(units)) return null;
  const onGround = !!ground && Number.isFinite(ground.x) && Number.isFinite(ground.y);
  let best = null, bd = Infinity;
  const better = (u, d) => {
    // [CUSTOM 2026-11-26] (owner's tap priority) the higher class wins whatever the distance
    if (best && prioOf(u) !== prioOf(best)) return prioOf(u) > prioOf(best);
    if (d < bd - EPS) return true;
    if (Math.abs(d - bd) > EPS) return false;
    if (!!u.tile !== !!best.tile) return !!u.tile; // a tie: the ally standing there
    return depthOf(u) > depthOf(best);
  };
  for (const u of units) {
    if (!u) continue;
    let d = Infinity;
    if (u.tile) { if (onTile(u, ground)) d = groundDist(u, ground); }
    else {
      // [CUSTOM 2026-11-27] (owner: "enemy tap hitbox is a little bit bigger than their drawings … Decrease to 1x") only a
      // press inside its drawn box qualifies; the distance (to its drawn body line, or to its feet on the ground for a
      // walker) only ranks it among those it overlaps
      if (!inRect(bodyBox(u.body), px, py)) continue;
      d = bodyDist(u.body, px, py);
      if (!u.fly && onGround && Number.isFinite(u.x) && Number.isFinite(u.y)) d = Math.min(d, Math.hypot(u.x - ground.x, u.y - ground.y));
      if (!Number.isFinite(d)) d = AREA_PICK;
      // a huge boss pressed away from its feet / body line counts as AREA_PICK (an enemy pressed near its body wins a tie)
      if (u.area && !(d <= ENEMY_REACH)) d = AREA_PICK;
    }
    if (d < Infinity && better(u, d)) { best = u; bd = d; }
  }
  return best;
}
