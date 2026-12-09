// [CUSTOM 2026-12-01] (owner: "make board caching and antialiaising into options and make them mutually exclusive with one
// another") 抗锯齿 (MSAA) and 棋盘缓存 were two rows that excluded each other — [CUSTOM 2026-12-06] (owner: "remove anti aliasing
// and fxaa, fxaa is always on now" / "package … board caching … into one toggle named "Power Saver"") neither is a row any
// more: no MSAA at all, the board always smoothed by FXAA, and 棋盘缓存 one of 省电模式's (test/ui/custom-settings-1206.test.js,
// test/render/custom-board-fxaa.test.js). The engine's own cache switch (BoardScene.setCache) stays, tested below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('no 抗锯齿 feature, no refresh hint; 棋盘缓存 follows 省电模式', async () => {
  const G = await import('../../public/js/graphics.js');
  assert.equal(G.GFX_FEATURES.antialias, undefined);
  assert.equal(G.antialiasPending, undefined);
  assert.equal(G.noteLiveAntialias, undefined);
  assert.deepEqual([...G.GFX_FEATURES.boardCache], [false, true]);
  assert.deepEqual([G.POWER_SAVER.on.gfx.boardCache, G.POWER_SAVER.off.gfx.boardCache], [true, false]);
  // a saved set from the two rows: 抗锯齿 is dropped, the cache follows the switch
  const g = G.sanitizeGraphics({ graphics: 'custom', gfx: { antialias: true, boardCache: false, halfFx: true } }, false).gfx;
  assert.deepEqual([g.antialias, g.boardCache], [undefined, true]);
});

test('the renderer makes its canvases without MSAA and tells the board whether to reuse its cache; no rows, no hint', () => {
  const app = read('public/js/render/app.js');
  assert.match(app, /const aaOn = opts\.antialias === true;/);
  assert.match(app, /canvas: c3, antialias: aaOn, shadows: true,[^\n]*\n[^\n]*\n[^\n]*\n\s+reuse: gfxOf\(settings\)\.boardCache !== false,/);
  assert.match(app, /if \(g\.boardCache !== g0\.boardCache\) \{ try \{ board3d\?\.setReuse\?\.\(g\.boardCache !== false\);/);
  const ui = read('public/js/ui/settings.js');
  assert.doesNotMatch(ui, /key: 'antialias'|key: 'boardCache'|gfx-antialias-refresh|t\('需要刷新页面才能生效'\)/);
  for (const f of ['en', 'ja', 'ko', 'zh-TW']) {
    const m = JSON.parse(read(`public/i18n/${f}.json`));
    assert.ok(!m['抗锯齿'] && !m['棋盘缓存'] && !m['需要刷新页面才能生效'], f);
  }
});

test('board setCache: off draws the whole board, on brings the cache back — live', async () => {
  const { BoardScene } = await import('../../public/js/render/board3d/scene.js');
  const calls = [];
  let target = null;
  const R = {
    autoClear: true, domElement: { addEventListener() {}, removeEventListener() {} }, shadowMap: { enabled: true, needsUpdate: false },
    capabilities: { getMaxAnisotropy: () => 8, isWebGL2: true }, info: { autoReset: true, reset() {}, render: { calls: 0, triangles: 0 }, memory: { textures: 0, geometries: 0 } },
    getContext: () => ({ getContextAttributes: () => ({ antialias: false }), getParameter: () => 4 }),
    getDrawingBufferSize: (v) => v.set(320, 200), getRenderTarget: () => target, setRenderTarget(t) { target = t; },
    setClearColor() {}, setPixelRatio() {}, setSize() {},
    render(scene) { calls.push({ target, blit: !!scene.children[0]?.material?.uniforms?.tDepth }); if (this.shadowMap.needsUpdate) this.shadowMap.needsUpdate = false; },
    dispose() {},
  };
  const { parseObj } = await import('../../public/js/render/board3d/obj.js');
  const { resolveUvTable } = await import('../../public/js/render/board3d/atlas.js');
  const { presetCamera } = await import('../../public/js/render/projection.js');
  const img = { width: 4, height: 4 };
  const cube = parseObj(['v -50 -50 -50', 'v 50 -50 -50', 'v 50 50 -50', 'v -50 50 -50', 'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1', 'vn 0 0 -1', 'f 1/1/1 2/2/1 3/3/1 4/4/1'].join('\n'));
  const pack = { key: 'test', images: { D: img, N: img, R: img, E: img, common: img, gate: img, BG: img, wind: img },
    meshes: { box: null, blower: cube, bgPlane: null, gate: { startDown: { mesh: cube }, startUp: { mesh: cube }, startBack: { mesh: cube }, endDown: { mesh: cube }, endUp: { mesh: cube } } },
    tiles: null, uv: resolveUvTable(null), materials: {} };
  const stages = JSON.parse(read('data/stages.json'));
  const board = new BoardScene(THREE, pack, { renderer: R, cache: false });
  board.setStage(stages.act2autochess_m01);
  const cam = presetCamera('prep', { width: 1280, height: 720 });
  for (let i = 0; i < 4; i++) board.render(cam, i * 0.016);
  assert.equal(board._cache, null, 'off: no cache');
  assert.ok(calls.every((c) => c.target === null && !c.blit));
  board.setCache(true);
  calls.length = 0;
  for (let i = 4; i < 10; i++) board.render(cam, i * 0.016);
  assert.ok(board._cache, 'on: the cache is made');
  board.setCache(false);
  assert.equal(board._cache, undefined);
  board.render(cam, 0.5);
  assert.equal(board._cache, null);
  board.destroy();
});
