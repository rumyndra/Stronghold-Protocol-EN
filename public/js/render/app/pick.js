// public/js/render/app/pick.js — prep-piece facing and the pick record of a view.

import { hitRectAt } from '../pick.js';

const PIECE_DIRS = new Set(['UP', 'RIGHT', 'DOWN', 'LEFT']);

/** Stored facing of a prep piece (m.private board pieces carry `dir`; bench pieces have none ⇒ undefined). */
const pieceDirOf = (piece) => (typeof piece?.dir === 'string' && PIECE_DIRS.has(piece.dir.toUpperCase()) ? piece.dir.toUpperCase() : undefined);

/**
 * A view as a render/pick.js unit, or null when it cannot be picked (gone, faded out, dead): standing on the display
 * tile it is drawn on, or — `walks` (battle enemies) — by its ground position and its drawn body (feet to head, on
 * screen; a flying one by its body alone).
 */
// [CUSTOM 2026-11-26] (owner: "make tap banner hitbox priority operator, token, enemies (by rank …), tile") `prio`: the
// unit's tap priority class (render/pick.js pickPriority), carried into the pick record
// [CUSTOM 2026-12-01] (owner: "Why does hitboxes fallback to cpu") `pt`: the pressed / hovered canvas point — a unit whose
// loose box (the boxes of the clips it plays, grown by LOOSE_PAD of its height: UnitView.drawnBox(true)) is nowhere near
// it keeps that box, which fails the test exactly as its drawn box would, and its pose is never walked
const LOOSE_PAD = 0.25;   // (a pose between the clip's samples reached 13 % of the model's height past its box: 海霓 Skill_1)
function pickUnitOf(v, walks = false, hitArea = null, prio = 0, pt = null) {
  // a knocked-out operator lying on its tile waiting to redeploy (b.snap `down`, user playtest #4 item 9) is on that tile
  // too: a press there selects it; other dead / dying views are gone
  if (!v || v.destroyed || (v.alive === false && !v.down)) return null;
  if (Number.isFinite(v.alpha) && v.alpha < 0.05) return null;
  const sc = v.screen;
  const body = walks && sc && sc.s > 0 && !v.culled ? { x: sc.x, top: Number.isFinite(sc.top) ? sc.top : sc.y, feet: sc.y, s: sc.s } : null;
  const tile = walks ? null : { row: Math.round(v.y), col: Math.round(v.x) };
  // a huge boss (data `hitArea`): its hit area on the ground and a body box as wide as it are pickable (render/pick.js)
  const area = walks && !v.flying ? hitRectAt(v.x, v.y, hitArea) : null;
  if (area && body) body.hw = hitArea.w / 2;
  // [CUSTOM 2026-11-27] (owner: "enemy tap hitbox is a little bit bigger than their drawings … Decrease to 1x") its tap
  // area: the box of the model as drawn this frame (render/units.js UnitView.drawnBox), on screen
  if (body && typeof v.drawnBox === 'function') {
    const L = pt ? v.drawnBox(true) : null;
    if (L && L.loose) {
      const p = (L.y1 - L.y0) * LOOSE_PAD;
      const near = pt.x >= L.x0 - p && pt.x <= L.x1 + p && pt.y >= L.y0 - p && pt.y <= L.y1 + p;
      body.box = near ? v.drawnBox() || null : L;
    } else body.box = v.drawnBox() || null;
  }
  return { tile, x: v.x, y: v.y, fly: walks && !!v.flying, body, area, depth: v.root && !v.root.destroyed ? v.root.zIndex : 0, prio: Number.isFinite(prio) ? prio : 0, ref: v };
}

export { pieceDirOf, pickUnitOf };
