// [CUSTOM 2026-12-06] (owner: "lets see what fxaa looks like") 棋盘边缘平滑: FXAA over the board cache's picture
// (render/board3d/scene.js), gated to the geometry's edges by the cached depth — (owner, later that day: "remove anti
// aliasing and fxaa, fxaa is always on now") no setting any more: always on, with 棋盘缓存 or without.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GFX_FEATURES, GFX_DEFAULT, sanitizeGraphics } from '../../public/js/graphics.js';
import { FXAA_FRAG } from '../../public/js/render/board3d/scene.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('no feature, no row: always on; a saved choice is dropped', () => {
  assert.equal(GFX_FEATURES.fxaa, undefined);
  assert.equal(GFX_FEATURES.antialias, undefined);
  assert.ok(!('fxaa' in GFX_DEFAULT) && !('antialias' in GFX_DEFAULT));
  const g = sanitizeGraphics({ graphics: 'custom', gfx: { fxaa: false, antialias: true, boardCache: false } }).gfx;
  assert.ok(!('fxaa' in g) && !('antialias' in g));
  const ui = read('public/js/ui/settings.js');
  assert.doesNotMatch(ui, /'fxaa'|棋盘边缘平滑'|'antialias'|t\('抗锯齿'\)|antialiasPending/);
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) assert.doesNotMatch(read(`public/i18n/${lang}.json`), /"棋盘边缘平滑"|"抗锯齿"|"需要刷新页面才能生效"/, lang);
});

test('the wiring: the board made with its smoothing on and no MSAA; 棋盘缓存 off draws every frame whole, smoothed', () => {
  const app = read('public/js/render/app.js');
  assert.match(app, /const aaOn = opts\.antialias === true;/);
  assert.doesNotMatch(app, /fxaa:|setFxaa|noteLiveAntialias/);
  assert.match(app, /reuse: gfxOf\(settings\)\.boardCache !== false,/);
  assert.match(app, /if \(g\.boardCache !== g0\.boardCache\) \{ try \{ board3d\?\.setReuse\?\.\(g\.boardCache !== false\); \}/);
  const sc = read('public/js/render/board3d/scene.js');
  assert.match(sc, /const whole = this\.opts\.reuse === false;\n\s+if \(whole && !changed && this\._wholeRests\(now\)\) return;\n\s+if \(changed \|\| whole\) \{/);
  assert.match(sc, /if \(this\.opts\.fxaa !== false && !this\._camMoved\) this\._drawWholeSmoothed\(cache, W, H\);/);
});

test('the shader: depth-gated, the contrast skip, alpha kept', () => {
  assert.match(FXAA_FRAG, /uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uInv; uniform float uDepthGate;/);
  assert.match(FXAA_FRAG, /if \(uDepthGate > 0\.5 && max\(dE, dN\) < FXAA_DEPTH \* \(1\.0 - dM\) \+ 1e-6\) \{ outColor = cM; return; \}/);
  assert.match(FXAA_FRAG, /if \(lMax - lMin < max\(FXAA_EDGE_MIN, lMax \* FXAA_EDGE\)\) \{ outColor = cM; return; \}/);
  assert.match(FXAA_FRAG, /outColor = vec4\(\(lB < lMin \|\| lB > lMax\) \? a : b, cM\.a\);/);
});

test('the cache: smoothed once when drawn, the copy reads the smoothed colour and the cache\'s own depth; live toggle', () => {
  const sc = read('public/js/render/board3d/scene.js');
  assert.match(sc, /const smooth = this\.opts\.fxaa !== false;/);
  assert.match(sc, /if \(smooth \|\| gates\) pass\(cache\.aa\);/);
  assert.match(sc, /cache\.mat\.uniforms\.tColor\.value = smooth \|\| gates \? cache\.aa\.texture : cache\.rt\.texture;/);
  assert.match(sc, /cache\.rt\.setSize\(W, H\); cache\.aa\.setSize\(W, H\); cache\.glow\.setSize\(W, H\); cache\.top\.setSize\(W, H\); cache\.frame\.setSize\(W, H\);/);
  assert.match(sc, /setFxaa\(on\) \{[\s\S]{0,200}if \(this\._cache\) this\._cache\.valid = false;/);
  assert.match(sc, /c\.aa\?\.dispose\(\); c\.fx\?\.dispose\(\);\n\s+c\.glow\?\.dispose\(\); c\.top\?\.dispose\(\); c\.cp\?\.dispose\(\); c\.gm\?\.dispose\(\); c\.frame\?\.dispose\(\);/);
});
