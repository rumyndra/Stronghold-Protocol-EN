// [CUSTOM] (owner's report 2026-11-13: tapping or dragging an operator makes the board choppy on a phone; "it's got
// something to do with an inefficient way of drawing") — r197:
//  • board3d setHighlights keeps its materials (no shader program deleted and recompiled per highlight change) and
//    does nothing for the same highlights asked again (the drag asks for its target tile on every pointer move);
//  • the official scene shader carries its alpha-test `discard` only in the cutout variant (a discard turns off the
//    GPU's early depth test for every opaque floor and wall).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { BoardScene } from '../../public/js/render/board3d/scene.js';
import { sceneMaterial, focusUniforms } from '../../public/js/render/board3d/materials.js';
import { resolveUvTable } from '../../public/js/render/board3d/atlas.js';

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

test('highlight changes reuse the materials; the same highlights again rebuild nothing', () => {
  const b = new BoardScene(THREE, pack(), { renderer: stubRenderer() });
  const legal = { tiles: [[2, 2, 0], [2, 3, 0]], style: { color: 0x33aaff, fill: 0.3, line: 1 } };
  const target = (c) => ({ tiles: [[3, c, 0]], style: { color: 0xffffff, fill: 0.4, line: 1 } });
  let disposed = 0;
  b.setHighlights([legal, target(4)]);
  const mats = b.hl.children.map((m) => m.material);
  for (const m of mats) m.addEventListener('dispose', () => { disposed++; });
  const meshes = [...b.hl.children];
  b.setHighlights([legal, target(4)]);
  assert.deepEqual(b.hl.children, meshes, 'same highlights: the meshes stay');
  b.setHighlights([legal, target(5)]);
  assert.equal(disposed, 0, 'no material disposed');
  assert.deepEqual(b.hl.children.map((m) => m.material), mats, 'same materials, new tiles');
  assert.notDeepEqual(b.hl.children, meshes);
  b.setHighlights([]);
  assert.equal(b.hl.children.length, 0);
  assert.equal(disposed, 0);
  b.destroy();
  assert.equal(disposed, mats.length, 'freed with the board');
});

test('a stage rebuild lays the same highlights again', () => {
  const b = new BoardScene(THREE, pack(), { renderer: stubRenderer() });
  const g = [{ tiles: [[2, 2, 0]], style: { color: 0x33aaff, fill: 0.3, line: 1 } }];
  b.setHighlights(g);
  const before = [...b.hl.children];
  b._clear();
  b.setHighlights(g);
  assert.notDeepEqual(b.hl.children, before);
  b.destroy();
});

test('the scene shader discards only in its cutout variant (same picture: the cutoff is 0 otherwise)', () => {
  const focus = focusUniforms(THREE);
  const opaque = sceneMaterial(THREE, { info: { keywords: [] } }, focus);
  const cut = sceneMaterial(THREE, { info: { keywords: ['_ALPHATEST_ON'], floats: { _Cutoff: 0.4 } } }, focus);
  const blend = sceneMaterial(THREE, { info: { keywords: ['_ALPHABLEND_ON'] } }, focus);
  assert.match(opaque.fragmentShader, /#ifdef SCENE_CUTOUT\s+if \(a\.a < uCutoff\) discard;\s+#endif/);
  assert.equal(opaque.defines.SCENE_CUTOUT, undefined);
  assert.equal(blend.defines.SCENE_CUTOUT, undefined);
  assert.equal(cut.defines.SCENE_CUTOUT, 1);
  assert.equal(opaque.uniforms.uCutoff.value, 0);
  assert.equal(blend.uniforms.uCutoff.value, 0);
});

test('a camera move does not hand the highlights to the 3D board again (render/tiles.js project)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../public/js/render/tiles.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('  project(cam, force = false) {'), src.indexOf('  setHighlights(tiles,'));
  assert.match(body, /if \(!\(this\.external && typeof this\.externalHighlights === 'function'\)\) this\._drawHighlights\(\);/);
});

// [CUSTOM 2026-12-16] (owner's phone: "board shaders chosen again: 2178/s" while a range showed) the highlights are drawn in
// one pass: three.js re-chooses the shader of a transparent double-sided material twice a draw otherwise
test('the tile highlights are single-pass materials', () => {
  const src = readFileSync(new URL('../../public/js/render/board3d/scene.js', import.meta.url), 'utf8');
  const hl = src.slice(src.indexOf('  setHighlights(groups) {'), src.indexOf('  setHighlights(groups) {') + 6000);
  assert.match(hl, /new T\.MeshBasicMaterial\(\{[\s\S]*?side: T\.DoubleSide[\s\S]*?forceSinglePass: true,/);
  assert.match(src, /const opts = \{ transparent: true, depthTest: true, depthWrite: false, side: T\.DoubleSide, fog: false, toneMapped: false, forceSinglePass: true,/);
});

// [CUSTOM 2026-12-16] (owner's phone recording: onFirstUse on the first tap) the highlight programs are used once ahead,
// into a 1 × 1 sRGB target written as the canvas is
test('the highlight programs are drawn once ahead, off the canvas', () => {
  const src = readFileSync(new URL('../../public/js/render/board3d/scene.js', import.meta.url), 'utf8');
  const w = src.slice(src.indexOf('  _warmHighlightShaders() {'), src.indexOf('  _warmHighlightShaders() {') + 4000);
  assert.match(w, /const rt = new T\.WebGLRenderTarget\(1, 1, \{ colorSpace: T\.SRGBColorSpace, depthBuffer: true \}\);\n\s+rt\.isXRRenderTarget = true;/);
  assert.match(w, /try \{ R\.setRenderTarget\(rt\); R\.render\(warm, this\.camera\); \} finally \{ R\.setRenderTarget\(prev\); warm\.remove\(g\); rt\.dispose\(\); \}/);
});
