// [CUSTOM 2026-11-27] (owner: "i also see theres like a gap and a vertical offset for the top bar, it should look seamless
// for both left and right sides" … "for the thin gray line i meant") the official top plate's bracket ends and mid frame
// (css/screens/game.css .ghud__fl / .ghud__fr / .ghud__fmid) placed by transform from one shared origin at 8 × size, so
// pixel snapping can't shift one piece's thin grey line against another's; their prefab rects put the lines level and the
// pieces edge to edge.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../public/css/screens/game.css', import.meta.url), 'utf8');

/** the custom properties a rule sets, e.g. vars('.ghud__fl') → { fx: 105, … } */
function vars(selector) {
  const out = {};
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const m of css.matchAll(new RegExp(`\\n${esc}(?:, [^{]*)? \\{([^}]*)\\}`, 'g'))) {
    for (const v of m[1].matchAll(/--f([xywhs]): (-?[\d.]+);/g)) out[`f${v[1]}`] = Number(v[2]);
  }
  return out;
}

test('top plate frame pieces: one origin, translate + scale from 8 × size, border-image widths in the 8 × unit', () => {
  assert.match(css, /\n\.ghud__fl, \.ghud__fr, \.ghud__fmid \{ --uk: calc\(var\(--u\) \* 8\); --fs: 1; left: 0; top: 0; width: calc\(var\(--uk\) \* var\(--fw\)\); height: calc\(var\(--uk\) \* var\(--fh\)\);/);
  assert.match(css, /transform-origin: 0 0; transform: translate\(calc\(var\(--u\) \* \(var\(--fx\) \+ var\(--fw\) \* \(1 - var\(--fs\)\) \/ 2\)\), calc\(var\(--u\) \* var\(--fy\)\)\) scale\(calc\(var\(--fs\) \/ 8\), \.125\);/);
  // ([CUSTOM 2026-12-06] the slices in percentages of the sprite — 7 × 19, 183 × 34, 54 × 24 px: 10 1 8 5, 18 0 12, 12 26 11 —
  // so they hold for ui/hdSprites.js's 4 × sharp copies too)
  assert.match(css, /border-image: var\(--s-frame-left\) 52\.632% 14\.286% 42\.105% 71\.429% fill \/ calc\(var\(--uk\) \* 10\) calc\(var\(--uk\) \* 1\) calc\(var\(--uk\) \* 8\) calc\(var\(--uk\) \* 5\) stretch;/);
  assert.match(css, /border-image: var\(--s-frame-mid-normal\) 52\.941% 0 35\.294% fill \/ calc\(var\(--uk\) \* 18\) 0 calc\(var\(--uk\) \* 12\) stretch;/);
  assert.match(css, /border-image: var\(--s-frame-mid-boss\) 50% 48\.148% 45\.833% fill \/ calc\(var\(--uk\) \* 12\) calc\(var\(--uk\) \* 26\) calc\(var\(--uk\) \* 11\) stretch;/);
  // no piece placed by left/top or flipped by a bare scaleX any more
  assert.ok(!/\.ghud__f(?:l|r|mid) \{[^}]*(?:\bleft: calc|\btop: calc|scaleX\(-1\))/.test(css));
  assert.ok(!/\.ghud\.is-boss \.ghud__f(?:l|r|mid) \{[^}]*(?:\bleft: calc|\btop: calc)/.test(css));
});

test('top plate frame pieces: the thin grey lines level across both joints, the pieces edge to edge (normal and boss)', () => {
  const base = vars('.ghud__fl');
  const fl = { ...base, ...vars('.ghud__fl') }, fr = { ...base, ...vars('.ghud__fr') }, fm = vars('.ghud__fmid');
  assert.deepEqual([fl.fx, fl.fy, fl.fw, fl.fh, fr.fx, fr.fs], [105, 18.5, 149.5, 30, 437.5, -1]);
  assert.deepEqual([fm.fx, fm.fy, fm.fw, fm.fh, fm.fs], [254.5, 4.5, 183, 51, -1]);
  // frame_left's lines: rows 1 (top slice 10) and 17 (bottom slice 8: 6 into it); frame_mid_normal's: rows 15 and 25 (bottom slice
  // 12 from row 22: 3 into it) — 1 unit a sprite pixel in every slice
  for (const end of [fl, fr]) {
    assert.equal(end.fy + 1, fm.fy + 15);
    assert.equal(end.fy + end.fh - 8 + 6, fm.fy + fm.fh - 12 + 3);
  }
  assert.equal(fl.fx + fl.fw, fm.fx);
  assert.equal(fm.fx + fm.fw, fr.fx);

  const bl = { ...fl, ...vars('.ghud.is-boss .ghud__fl') }, br = { ...fr, ...vars('.ghud.is-boss .ghud__fr') };
  const bm = { ...fm, ...vars('.ghud.is-boss .ghud__fmid') };
  // frame_mid_boss's lines: rows 8 (top slice 12) and 15 (bottom slice 11 from row 13: 2 into it)
  for (const end of [bl, br]) {
    assert.ok(Math.abs(end.fy + 1 - (bm.fy + 8)) < 1e-9, `boss top line ${end.fy + 1} vs ${bm.fy + 8}`);
    assert.ok(Math.abs(end.fy + end.fh - 8 + 6 - (bm.fy + bm.fh - 11 + 2)) < 1e-9, 'boss bottom line');
  }
  // edge to edge (up to float rounding), the outer edges where the prefab has them (105, 587)
  assert.ok(Math.abs(bl.fx + bl.fw - bm.fx) < 1e-9 && Math.abs(bm.fx + bm.fw - br.fx) < 1e-9);
  assert.deepEqual([bl.fx, Math.round((br.fx + br.fw) * 100) / 100], [105, 587]);
});
