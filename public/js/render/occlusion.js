// render/occlusion.js — [CUSTOM 2026-11-27] (owner: "barricade should hide part of the operator placed on the tile above,
// to show depth properly") the raised board pieces of the 3D board hide the units standing behind them.
//
// The 3D board (render/board3d) is a three.js canvas UNDER the Pixi canvas that draws the units, so no depth test runs
// between them: an operator on the tile behind a 阻隔工事 (or any raised block / device) was drawn whole over the
// barricade's front. The 2D board needs none of this — its raised rows are meshes in the depth-sorted unit layer
// (tiles.js rowDepthKey). With the 3D board on, the pieces that can hide a unit are kept here as world boxes
// (x = col, y = row, z = up — render/projection.js):
//   - raised tiles: one box per run of equal tops along a row (the official scene's real tile tops, scene-tops.json, else
//     the stage's own heights — tiles.highlightAt),
//   - the 3D scene's device models (static 阻隔工事 outside a battle, 土石结构, blowers, …: BoardScene.occluders()),
//   - the battle's device units (render/units.js DeviceView: the 3D crate of a 阻隔工事 the sim spawned) — `setDynamic`.
// Their screen silhouettes (convex hull of the 8 projected corners) are worked out at most once per camera change (on first use). A unit then
// asks `hullsFor(x, y, z, rect)`: the silhouettes of the boxes standing wholly in front of its feet (the box's far side
// y1 ≤ the unit's y — a unit on the box's own tile, beside it or in front of it is never hidden), taller than the level it
// stands on (a unit on a high-ground strip is not cut by the strip's next tile), that cross the rect of its drawn body.
// `maskPieces(rect, hulls)` = the rect minus those silhouettes as convex polygons, drawn into a Graphics mask of the
// unit's body and shadow (units.js UnitView._occlude): the barricade's pixels of the 3D canvas show through where the
// unit would have covered them. Only a unit that really overlaps a piece in front of it carries a mask (one stencil
// push each); every other unit draws and batches as before.

/** Thresholds (tiles): `minTop` = lowest top that counts as a raised piece; `stand` = how much higher than the unit's
 *  feet a piece's top must be to hide it; `merge` = the spread of tops one run may take (its box keeps the highest). */
export const OCC = Object.freeze({ minTop: 0.1, stand: 0.05, merge: 0.03 });

const P8 = { x: 0, y: 0, s: 0, depth: 0 };

/** Convex hull (Andrew's monotone chain) of flat points [x0, y0, x1, y1, …] → flat array, counter-clockwise in y-up terms. */
export function convexHull(flat) {
  const pts = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts.flat();
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper).flat();
}

/** Signed area of a flat polygon (shoelace; positive = counter-clockwise in y-up terms). */
export function polyArea(poly) {
  let a = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += poly[2 * i] * poly[2 * j + 1] - poly[2 * j] * poly[2 * i + 1];
  }
  return a / 2;
}

/**
 * Screen silhouette of a world box { x0, x1, y0, y1, z0, z1 }: { pts (convex, flat), x0, y0, x1, y1 (screen bbox) }, or
 * null when a corner is behind the camera.
 */
export function boxHull(cam, b) {
  const flat = [];
  // [CUSTOM 2026-11-29] (owner: "there's a bar of yellow at the operators feet of the top operator") a box that carries its
  // model's points (`pts3`: world x, y, z …, render/board3d/scene.js) takes their hull — the model's own silhouette, not
  // its box's: a crate whose back edge is lower than its top left a strip of floor between it and the unit it cut
  const P3 = b.pts3;
  if (P3 && P3.length >= 9) {
    for (let i = 0; i + 2 < P3.length; i += 3) {
      const p = cam.project(P3[i], P3[i + 1], P3[i + 2], P8);
      if (!(p.depth > 1e-6) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      flat.push(p.x, p.y);
    }
  } else for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [b.z0, b.z1]) {
    const p = cam.project(x, y, z, P8);
    if (!(p.depth > 1e-6) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    flat.push(p.x, p.y);
  }
  const pts = convexHull(flat);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    if (pts[i] < x0) x0 = pts[i];
    if (pts[i] > x1) x1 = pts[i];
    if (pts[i + 1] < y0) y0 = pts[i + 1];
    if (pts[i + 1] > y1) y1 = pts[i + 1];
  }
  return { pts, x0, y0, x1, y1 };
}

/** Sutherland–Hodgman against the line A→B: keeps the side where sign · cross(B − A, P − A) ≥ 0. */
function clipHalf(poly, ax, ay, bx, by, sign) {
  const out = [];
  const n = poly.length / 2;
  if (!n) return out;
  const side = (x, y) => sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax));
  let px = poly[2 * n - 2], py = poly[2 * n - 1], ps = side(px, py);
  for (let i = 0; i < n; i++) {
    const cx = poly[2 * i], cy = poly[2 * i + 1], cs = side(cx, cy);
    if (cs >= 0) {
      if (ps < 0) { const t = ps / (ps - cs); out.push(px + (cx - px) * t, py + (cy - py) * t); }
      out.push(cx, cy);
    } else if (ps >= 0) {
      const t = ps / (ps - cs); out.push(px + (cx - px) * t, py + (cy - py) * t);
    }
    px = cx; py = cy; ps = cs;
  }
  return out;
}

/** Convex polygon `piece` minus convex polygon `hull` → disjoint convex pieces (flat arrays; slivers < 0.25 px² dropped). */
export function subtractConvex(piece, hull) {
  const n = hull.length / 2;
  if (n < 3) return [piece];
  const orient = polyArea(hull) >= 0 ? 1 : -1;
  const out = [];
  let rest = piece;
  for (let i = 0; i < n && rest.length >= 6; i++) {
    const j = (i + 1) % n;
    const ax = hull[2 * i], ay = hull[2 * i + 1], bx = hull[2 * j], by = hull[2 * j + 1];
    const outside = clipHalf(rest, ax, ay, bx, by, -orient);
    if (outside.length >= 6 && Math.abs(polyArea(outside)) > 0.25) out.push(outside);
    rest = clipHalf(rest, ax, ay, bx, by, orient);
  }
  return out;
}

/** Rect { x0, y0, x1, y1 } minus every hull (flat convex polygons) → convex pieces covering what stays visible. */
export function maskPieces(rect, hulls) {
  let pieces = [[rect.x0, rect.y0, rect.x1, rect.y0, rect.x1, rect.y1, rect.x0, rect.y1]];
  for (const h of hulls) {
    const next = [];
    for (const p of pieces) for (const q of subtractConvex(p, h)) next.push(q);
    pieces = next;
    if (!pieces.length) break;
  }
  return pieces;
}

/**
 * Raised-tile boxes of a board: each row's runs of neighbouring tiles whose tops (topAt(r, c), tiles) agree within
 * OCC.merge and rise above OCC.minTop → [{ x0, x1, y0, y1, z0: 0, z1 }].
 */
export function tileBoxes(topAt, rows = 19, cols = 21) {
  const out = [];
  for (let r = 0; r < rows; r++) {
    let run = null, lo = 0;
    for (let c = 0; c <= cols; c++) {
      const z = c < cols ? Number(topAt(r, c)) : NaN;
      const raised = Number.isFinite(z) && z > OCC.minTop;
      if (run && (!raised || Math.max(run.z1, z) - Math.min(lo, z) > OCC.merge)) { out.push(run); run = null; }
      if (raised && !run) { run = { x0: c - 0.5, x1: c + 0.5, y0: r - 0.5, y1: r + 0.5, z0: 0, z1: z }; lo = z; }
      else if (raised) { run.x1 = c + 0.5; run.z1 = Math.max(run.z1, z); lo = Math.min(lo, z); }
    }
  }
  return out;
}

/** The pieces that can hide units, their silhouettes per camera, and the lookup per unit (see header). */
export class Occluders {
  constructor() {
    this.enabled = false;        // render/app.js: on while the 3D board draws the board
    this.static = [];            // world boxes of the board (tiles + scene devices)
    this.dyn = new Map();        // key (a DeviceView) → world box
    this.gen = 0;                // bumped whenever a box changes (UnitView redraws its mask)
    this._cv = -1; this._cam = null; this._gen = -1;
    this.list = [];              // [{ b, h }] for the current camera (prepare)
  }
  /** `topAt(r, c)` (optional): the drawn top of a tile — a unit's level is never below its own tile's drawn top (the
   *  bench pads of an official scene are drawn higher than the pieces' standing height). */
  setStatic(boxes, topAt = null) { this.static = Array.isArray(boxes) ? boxes : []; this.topAt = typeof topAt === 'function' ? topAt : null; this.gen++; }
  /** A device unit's box (null: gone). Unchanged boxes do not bump `gen`. */
  setDynamic(key, box) {
    const old = this.dyn.get(key);
    if (!box) { if (old) { this.dyn.delete(key); this.gen++; } return; }
    if (old && old.x0 === box.x0 && old.x1 === box.x1 && old.y0 === box.y0 && old.y1 === box.y1 && old.z0 === box.z0 && old.z1 === box.z1) return;
    this.dyn.set(key, { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1, z0: box.z0, z1: box.z1, pts3: box.pts3 || null });
    this.gen++;
  }
  /** The boxes for `cam`, each { b, h }: its silhouette `h` (boxHull) is worked out on first use and kept until the
   *  camera or a box changes — most boxes stand behind every unit and are never projected. */
  prepare(cam) {
    if (cam === this._cam && cam.version === this._cv && this.gen === this._gen) return this.list;
    this._cam = cam; this._cv = cam.version; this._gen = this.gen;
    const list = [];
    for (const b of this.static) list.push({ b, h: undefined });
    for (const b of this.dyn.values()) list.push({ b, h: undefined });
    this.list = list;
    return list;
  }
  /** The silhouette of a prepare() entry (null: behind the camera). */
  hullOf(cam, o) { if (o.h === undefined) o.h = boxHull(cam, o.b); return o.h; }
  /**
   * Silhouettes (flat convex polygons) of the boxes in front of a unit whose feet are at world (x, y, z), crossing its
   * screen rect { x0, y0, x1, y1 }.
   */
  hullsFor(cam, x, y, z, rect) {
    if (!this.enabled) return [];
    const out = [];
    const own = this.topAt ? Number(this.topAt(Math.round(y), Math.round(x))) : NaN;
    const lv = Number.isFinite(own) && own > z ? own : z;
    for (const o of this.prepare(cam)) {
      const b = o.b;
      if (b.y1 > y + 1e-6 || b.z1 <= lv + OCC.stand) continue;
      const h = this.hullOf(cam, o);
      if (!h || h.x1 <= rect.x0 || h.x0 >= rect.x1 || h.y1 <= rect.y0 || h.y0 >= rect.y1) continue;
      out.push(h.pts);
    }
    return out;
  }
}
