// [CUSTOM 2026-11-27] (owner: "where operator's range overlaps with boss's for the sliding bar animation, have both colors
// visible so its more of a blend") the boss's red hit tiles' bands are laid half a band period along the operators'
// orange ones (board3d/scene.js rangeBandShift; the 2D board: render/tiles.js stripeSegments phase), so a tile both
// light shows alternate orange and red bands — both sliding on the one texture offset — instead of red over orange.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BoardScene, RANGE_BAND_PERIOD_U, rangeBandShift } from '../../public/js/render/board3d/scene.js';
import { resolveUvTable } from '../../public/js/render/board3d/atlas.js';
import { stripeSegments } from '../../public/js/render/tiles.js';
import { LEADER_HIT_STYLE } from '../../public/js/render/app/tune.js';

function stubRenderer() {
  return {
    domElement: { addEventListener() {}, removeEventListener() {} },
    shadowMap: { enabled: true, needsUpdate: false },
    capabilities: { getMaxAnisotropy: () => 8 },
    info: { render: { calls: 0, triangles: 0 }, memory: { textures: 0, geometries: 0 } },
    setClearColor() {}, setPixelRatio() {}, setSize() {}, render() {}, dispose() {},
  };
}
const img = { width: 4, height: 4 };
const pack = () => ({ key: 'test', images: { D: img, common: img, gate: img, BG: img }, meshes: { gate: {} }, tiles: null, uv: resolveUvTable(null), materials: {} });

/** The band meshes (textured) of a scene's highlights: [{ color, us: first vertex u − x of each quad }]. */
function bands(b) {
  return b.hl.children.filter((m) => m.material.map).map((m) => {
    const pos = m.geometry.getAttribute('position'), uv = m.geometry.getAttribute('uv');
    const us = [];
    for (let i = 0; i < pos.count; i += 4) us.push(+(uv.getX(i) - pos.getX(i)).toFixed(6));
    return { color: m.material.color.getHex(), us };
  });
}

test('the second band colour lies half a band period along; the operators\' orange stays where it was', () => {
  assert.equal(RANGE_BAND_PERIOD_U, 0.5);
  assert.equal(rangeBandShift(0), 0);
  assert.equal(rangeBandShift(1), 0.25);
  const b = new BoardScene(THREE, pack(), { renderer: stubRenderer() });
  b._rangeTex = new THREE.Texture(); // the band texture as if loaded
  const range = { tiles: [[2, 2, 0], [2, 3, 0]], style: { color: 0xff9c33, fill: 0.3, line: 0.95, stripes: true } };
  const boss = { tiles: [[2, 3, 0], [2, 4, 0]], style: { ...LEADER_HIT_STYLE, stripes: true } };
  b.setHighlights([range]);
  const alone = bands(b);
  assert.deepEqual(alone, [{ color: 0xff9a2e, us: [0, 0] }], 'an operator range alone: unchanged (u = x)');
  for (const groups of [[range, boss], [boss, range]]) {
    b.setHighlights(groups);
    const got = bands(b);
    assert.equal(got.length, 2, 'one band mesh per group: no extra draw');
    const orange = got.find((x) => x.color === 0xff9a2e), red = got.find((x) => x.color === 0xff3b30);
    assert.deepEqual(orange.us, [0, 0], 'orange unshifted whatever the group order');
    assert.deepEqual(red.us, [0.25, 0.25], 'red half a band period along: its bands in orange\'s gaps');
  }
  // two orange groups (the direction wheel and a selection) keep the same bands: no fill-in of orange's gaps
  b.setHighlights([range, { ...range, tiles: [[2, 2, 0]] }]);
  for (const x of bands(b)) assert.ok(x.us.every((u) => u === 0));
  b.destroy();
});

test('2D board: the stripes of a second colour fall midway between the first\'s', () => {
  const a = stripeSegments(3, 4), h = stripeSegments(3, 4, 0.05, 1 / 3, 0.5);
  const d = (s) => s[0] - s[1]; // x − y of a stripe
  assert.ok(h.length >= a.length - 1 && h.length <= a.length + 1);
  for (let i = 0; i + 1 < a.length; i++) {
    const mid = (d(a[i]) + d(a[i + 1])) / 2;
    assert.ok(h.some((s) => Math.abs(d(s) - mid) < 1e-9), `a stripe midway between ${i} and ${i + 1}`);
  }
  assert.deepEqual(stripeSegments(3, 4, 0.05, 1 / 3, 0), a, 'phase 0: as before');
});
