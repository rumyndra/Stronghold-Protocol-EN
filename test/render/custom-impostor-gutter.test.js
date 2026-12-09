// test/render/custom-impostor-gutter.test.js — [CUSTOM 2026-11-27] (owner: "I saw the faint line that is visible sometimes
// and moves with an enemy unit … The position relative to the enemy unit did not change at all and slides while the enemy
// walks … The line disappears when enemy disappears … on a lower spec laptop … it was much more rampant and clear. The
// line was thicker") the impostor atlas (render/impostor.js): a slot's frame sat flush with its cell, and around a cell
// the page keeps whatever an earlier packing drew there (an emptied shelf is packed again at other widths, and the page is
// cleared once). Sampled a texel past the frame — a scale a hair off the snapshot's, a fractional atlas resolution, a
// field drawn at another resolution than the atlas — the sprite showed a line of those stale pixels at its box's edge.
// Reproduced with the real PIXI in the browser (scratchpad repro: a wide unit freed, a narrower one in its shelf: a dark
// 1-texel line at the new box's edge, 100–225 stray px; none with the gutter). Here: the frame is GUTTER inside its cell,
// the eraser clears the whole cell and the mask (scissor) is the frame, so a sample up to GUTTER texels past the frame
// reads a texel this slot's own eraser cleared and nothing draws into; and render/units.js _snapImpostor puts the page's
// texel grid (not the frame's edge) on device pixels — slot phx / phy.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi } from './fakepixi.js';

let fake, ImpostorAtlas, GUTTER;
before(async () => {
  fake = installFakePixi();
  ({ ImpostorAtlas, GUTTER } = await import('../../public/js/render/impostor.js'));
});
after(() => fake.restore());

const atlas = (resolution = 1) => new ImpostorAtlas({ resolution, render() {} });
const rectOf = (s) => [s.x, s.y, s.w, s.h];
const cellOf = (s) => [s.cx, s.cy, s.cw, s.ch];

/** A page's texels at 1 per CSS px: the erasers clear their cells, then every box paints its whole frame (the worst case:
 *  a pose touching all four edges of its box) — the order of one page render (impostor.js flush). */
function paint(grid, size, slots, id) {
  for (const s of slots) for (let y = s.cy; y < s.cy + s.ch; y++) for (let x = s.cx; x < s.cx + s.cw; x++) grid[y * size + x] = 0;
  for (const s of slots) for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) grid[y * size + x] = id(s);
}
/** Texels within `g` of `s`'s frame (outside it) that hold anything: what a sample reaching past the frame could show. */
function ringInk(grid, size, s, g) {
  let n = 0;
  for (let y = s.y - g; y < s.y + s.h + g; y++) for (let x = s.x - g; x < s.x + s.w + g; x++) {
    if (x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h) continue;
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    if (grid[y * size + x]) n++;
  }
  return n;
}

describe('impostor atlas gutter (render/impostor.js GUTTER)', () => {
  test('the frame lies GUTTER px inside its cell on every side: the eraser clears the cell, the mask is the frame', () => {
    assert.ok(GUTTER >= 2, 'two texels at least: bilinear reach + the scissor rounding');
    const imp = atlas();
    const drawRect = fake.P.Graphics.prototype.drawRect;
    fake.P.Graphics.prototype.drawRect = function (x, y, w, h) { this.rect = [x, y, w, h]; return this; };
    try {
      for (const [w, h] of [[100, 110], [60, 40], [12, 12], [28, 28], [200, 300]]) {
        const s = imp.alloc(w, h);
        assert.ok(s.w >= w && s.h >= h, `the frame holds the ${w}×${h} asked for`);
        assert.deepEqual(rectOf(s), [s.cx + GUTTER, s.cy + GUTTER, s.cw - 2 * GUTTER, s.ch - 2 * GUTTER], 'frame = cell less the gutter');
        assert.equal(s.cw % 16, 0); assert.equal(s.ch % 16, 0);
        assert.deepEqual([s.eraser.x, s.eraser.y, s.eraser.width, s.eraser.height], cellOf(s), 'the eraser clears the whole cell');
        assert.deepEqual(s.mask.rect, rectOf(s), 'nothing is drawn into the gutter');
        assert.deepEqual([s.tex.frame.x, s.tex.frame.y, s.tex.frame.width, s.tex.frame.height], rectOf(s), 'the sprite shows the frame');
      }
    } finally { fake.P.Graphics.prototype.drawRect = drawRect; }
  });

  test('the reported case: a wide unit drawn and gone, a narrower one packed where it was — no stale texel next to the new frame', () => {
    const imp = atlas();
    const size = imp.sizeOf('main');
    const grid = new Uint8Array(size * size);
    const A = imp.alloc(200, 110);
    paint(grid, size, [A], () => 1);
    imp.free(A);                              // its shelf empties and is given back: the page starts over
    const B = imp.alloc(150, 110);            // the next unit's cell is narrower: A's right part stays on the page
    assert.ok(B.cx + B.cw < A.cx + A.cw, 'the scenario: B\'s cell ends inside A\'s old picture');
    paint(grid, size, [B], () => 2);
    assert.ok(grid[(B.y + 10) * size + B.cx + B.cw + 1] === 1, 'A\'s stale pixels are still on the page past B\'s cell');
    assert.equal(ringInk(grid, size, B, GUTTER), 0, 'yet the GUTTER texels around B\'s frame are clean');
  });

  test('random churn on a page (allocs, frees, shelves emptied and packed again): every live frame keeps a clean ring', () => {
    const imp = atlas();
    const size = imp.sizeOf('main');
    const grid = new Uint8Array(size * size);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const live = [];
    for (let step = 0; step < 120; step++) {   // loop-cap: a fixed number of steps
      if (live.length && rnd() < 0.45) {
        imp.free(live.splice((rnd() * live.length) | 0, 1)[0]);
      } else {
        const s = imp.alloc(20 + rnd() * 220, 20 + rnd() * 260);
        if (s) live.push(s);
      }
      // a frame: some live slots redrawn (stale content stays wherever no eraser reaches)
      const due = live.filter(() => rnd() < 0.6);
      paint(grid, size, due, (s) => 1 + (live.indexOf(s) % 250));
      for (const s of live) {
        for (const t of live) if (s !== t) {
          const apart = s.cx + s.cw <= t.cx || t.cx + t.cw <= s.cx || s.cy + s.ch <= t.cy || t.cy + t.ch <= s.cy;
          assert.ok(apart, `step ${step}: cells never overlap`);
        }
      }
      for (const s of due) assert.equal(ringInk(grid, size, s, GUTTER), 0, `step ${step}: slot ${rectOf(s)} has stale ink within ${GUTTER} px`);
    }
  });

  test('a freed cell goes back whole and is reused whole (its gutter included)', () => {
    const imp = atlas();
    const a = imp.alloc(100, 100), b = imp.alloc(100, 100);
    const cell = cellOf(a);
    imp.free(a);
    const c = imp.alloc(90, 95);
    assert.deepEqual(cellOf(c), cell, 'the freed cell, as it was');
    assert.deepEqual(rectOf(c), [cell[0] + GUTTER, cell[1] + GUTTER, cell[2] - 2 * GUTTER, cell[3] - 2 * GUTTER]);
    assert.ok(!b.freed);
  });

  test('render/units.js _snapImpostor puts the page\'s texel edges (frame origin − phx / phy) on device pixels, mirrored too', async () => {
    const { UnitView } = await import('../../public/js/render/units.js');
    const pt = () => ({ x: 0, y: 0, set(x, y) { this.x = x; this.y = y; } });
    for (const r of [1.96875, 2.25, 2.625]) for (const flip of [1, -1]) {
      const v = Object.create(UnitView.prototype);
      v.root = { position: pt() }; v.body = { position: pt() };
      v.root.position.set(321.37, 188.61); v.body.position.set(0, 0.29);
      const fx = 0.2222, fy = 0.4762;
      v.imp = { sprite: { position: pt() }, ox: 40.13, oy: 97.4, res: r, fx, fy };
      v._snapImpostor(1, flip);
      const d = v.imp.sprite.position;
      const ex = (321.37 + d.x - flip * (40.13 + fx)) * r, ey = (188.61 + 0.29 + d.y - 97.4 - fy) * r;
      assert.ok(Math.abs(ex - Math.round(ex)) < 1e-6 && Math.abs(ey - Math.round(ey)) < 1e-6, `r ${r} flip ${flip}`);
      assert.ok(Math.abs(d.x) * r <= 0.5 + 1e-9 && Math.abs(d.y) * r <= 0.5 + 1e-9, 'under half a device pixel');
    }
  });

  test('phx / phy: how far the frame starts past the texel edge before it (0 on a whole-texel grid)', () => {
    for (const r of [1, 1.5, 1.96875, 2.25, 2.625, 3]) {
      const imp = atlas(r);
      imp.alloc(30, 30); imp.alloc(50, 30);
      const s = imp.alloc(60, 40);
      for (const [v, ph] of [[s.x, s.phx], [s.y, s.phy]]) {
        assert.ok(ph >= -1e-9 && ph < 1 / r, `r ${r}: within one texel (${ph})`);
        const edge = (v - ph) * r;
        assert.ok(Math.abs(edge - Math.round(edge)) < 1e-6, `r ${r}: frame origin − phase is a texel edge (${edge})`);
      }
    }
  });
});
