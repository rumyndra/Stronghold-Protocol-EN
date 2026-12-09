// [CUSTOM] (owner's report 2026-11-07: "operators range hud is hidden when its at the bottom … the grids look completely off
// when there is a ranged tile or a border wall tile")
//  * with the 3D board the tile highlights are drawn in its scene (board3d/scene.js setHighlights: on each tile's drawn top,
//    hidden behind the blocks in front) — render/tiles.js hands them over instead of drawing them over every block;
//  * the range groups skip the bench / temp rows (7–8) only in prep: in battle those are map tiles below the field, and
//    the game lights every map tile of a range (render/app.js drawHighlight).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TileField } from '../../public/js/render/tiles.js';

test('an external (3D) board gets the highlight groups with each tile\'s height; nothing is drawn in Pixi', () => {
  const tf = Object.create(TileField.prototype);
  let cleared = 0, got = null;
  Object.assign(tf, {
    hlGfx: { clear() { cleared++; }, lineStyle() { throw new Error('drawn in Pixi'); } },
    rowSurfaces: new Map(), highlights: new Map(), external: true, cam: {},
    heightAt: (r, c) => (r === 12 ? 0.3 : 0),
    externalHighlights: (g) => { got = g; },
  });
  tf.setHighlights([[12, 3], [8, 3]], { color: 0xff9c33, fill: 0.3, line: 0.95 }, 'selRange');
  assert.equal(cleared, 1);
  assert.deepEqual(got.map((g) => g.tiles), [[[12, 3, 0.3], [8, 3, 0]]]);
  assert.equal(got[0].style.color, 0xff9c33);
  tf.clearHighlights('selRange');
  assert.deepEqual(got, []);
});

test('range previews light the bench row too (no bench-row filter); the 3D board is wired to the highlights', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  // [CUSTOM] (owner's report 2026-11-09 "operators range should display over the bottom tiles") the game lights every map
  // tile of the range, the bench row below the board included
  assert.doesNotMatch(app, /r !== GEO\.HAND_ROW && r !== GEO\.TEMP_ROW/);
  // [CUSTOM] (owner's report 2026-11-08) one striped look on both boards, placement and selection alike
  assert.match(app, /tiles\.setHighlights\(t, style, key, \{ stripes: range && key !== 'rangeStand' \}\);/);
  assert.match(app, /stripesUnder\(\) \{ return !destroyed; \},/);
  assert.match(app, /tiles\.externalHighlights = \(groups\) => \{ try \{ board3d\?\.setHighlights\(groups\); \}/);
  const scene = readFileSync(new URL('../../public/js/render/board3d/scene.js', import.meta.url), 'utf8');
  assert.match(scene, /setHighlights\(groups\) \{/);
  assert.match(scene, /depthTest: true, depthWrite: false/);
  assert.match(scene, /if \(st\.stripes\) stripe\.push/);
  assert.match(scene, /RANGE_TEX_URL = '\/assets\/ui\/battle\/sprite_attack_range\.png'/);
  const wheel = readFileSync(new URL('../../public/js/ui/facingWheel.js', import.meta.url), 'utf8');
  assert.match(wheel, /\$\{g && !viewStripes\(view\) \?/);
});
