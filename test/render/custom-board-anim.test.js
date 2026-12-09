// test/render/custom-board-anim.test.js — [CUSTOM 2026-11-26] (owner: "make the board update less but look mostly smooth"
// / "toggles board animation … drawn as a still image … active originium … at the peak visibility always") 设置「画面预设」
// 棋盘动画 (render/board3d/scene.js setAnimMode): 'full' as before; 'smooth' draws the board's animated parts at most
// SMOOTH_BOARD_HZ times a second (nothing in between); 'still' holds them at their most visible and caches all of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { BoardScene, SMOOTH_BOARD_HZ, GATE_TINT, PROMOTE_PEAK_T } from '../../public/js/render/board3d/scene.js';
import { parseObj } from '../../public/js/render/board3d/obj.js';
import { resolveUvTable } from '../../public/js/render/board3d/atlas.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { POWER_SAVER, GFX_FEATURES } from '../../public/js/graphics.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const stages = JSON.parse(readFileSync(path.join(ROOT, 'data/stages.json'), 'utf8'));

function stubRenderer({ antialias = false } = {}) {
  const calls = [];
  let target = null;
  return {
    calls, autoClear: true,
    domElement: { addEventListener() {}, removeEventListener() {} },
    shadowMap: { enabled: true, needsUpdate: false },
    capabilities: { getMaxAnisotropy: () => 8, isWebGL2: true },
    info: { autoReset: true, reset() {}, render: { calls: 0, triangles: 0 }, memory: { textures: 0, geometries: 0 } },
    getContext: () => ({ getContextAttributes: () => ({ antialias }), getParameter: () => 4 }),
    getDrawingBufferSize: (v) => v.set(320, 200),
    getRenderTarget: () => target, setRenderTarget(t) { target = t; },
    setClearColor() {}, setPixelRatio() {}, setSize() {},
    render(scene, camera) { calls.push({ target, layers: camera.layers.mask, blit: !!scene.children[0]?.material?.uniforms?.tDepth }); if (this.shadowMap.needsUpdate) this.shadowMap.needsUpdate = false; },
    dispose() {},
  };
}
function fakePack() {
  const img = { width: 4, height: 4 };
  const cube = parseObj(['v -50 -50 -50', 'v 50 -50 -50', 'v 50 50 -50', 'v -50 50 -50', 'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1', 'vn 0 0 -1', 'f 1/1/1 2/2/1 3/3/1 4/4/1'].join('\n'));
  return {
    key: 'test', images: { D: img, N: img, R: img, E: img, common: img, gate: img, BG: img, wind: img },
    meshes: { box: null, blower: cube, bgPlane: null, gate: { startDown: { mesh: cube }, startUp: { mesh: cube }, startBack: { mesh: cube }, endDown: { mesh: cube }, endUp: { mesh: cube } } },
    tiles: null, uv: resolveUvTable(null), materials: {},
  };
}
// a controlled clock for _draw's performance.now()
let clock = 0;
const realNow = performance.now.bind(performance);
performance.now = () => clock;
process.on('exit', () => { performance.now = realNow; });

function setup(opts) {
  const R = stubRenderer(opts);
  const board = new BoardScene(THREE, fakePack(), { renderer: R, fxaa: false });
  board._warmFor = undefined;
  board.setStage(stages.act2autochess_m01);
  board._warmFor = board.stageKey;   // (no async shader warm-up in the stub)
  const cam = presetCamera('prep', { width: 1280, height: 720 });
  return { R, board, cam };
}
// ([CUSTOM 2026-12-06] the live passes — before the gates, the gates, after — read as one 'live'; any target 'cache')
const step = (s, ms) => {
  clock += ms; s.R.calls.length = 0; s.board.render(s.cam, clock / 1000);
  const out = s.R.calls.map((c) => (c.target ? 'cache' : c.blit ? 'blit' : c.layers === (0xffffffff | 0) ? 'whole' : 'live'));
  return out.filter((x, i) => !(x === 'live' && out[i - 1] === 'live') && !(x === 'cache' && out[i - 1] === 'cache'));
};

// [CUSTOM 2026-12-06] (owner: "remove graphics preset … package … smooth board animation … into one toggle named "Power Saver"")
test('省电模式: smooth while on, full while off (no preset any more)', () => {
  assert.deepEqual([...GFX_FEATURES.boardAnim], ['still', 'smooth', 'full']);
  assert.deepEqual([POWER_SAVER.on.gfx.boardAnim, POWER_SAVER.off.gfx.boardAnim], ['smooth', 'full']);
  assert.equal(SMOOTH_BOARD_HZ, 30);
});

test('full: the live parts every frame; smooth: at most 30 a second, nothing between', () => {
  clock = 1000;
  const s = setup();
  step(s, 16); step(s, 16);                         // whole, then the cache is built
  assert.deepEqual(step(s, 16), ['blit', 'live']);
  assert.deepEqual(step(s, 16), ['blit', 'live'], 'full: every frame');
  s.board.setAnimMode('smooth');
  step(s, 16); step(s, 16);                         // (the mode change redraws whole, then rebuilds the cache)
  const drawn = [];
  for (let i = 0; i < 144; i++) drawn.push(step(s, 1000 / 144).length > 0);   // a second at 144 fps
  const n = drawn.filter(Boolean).length;
  assert.ok(n >= 26 && n <= 31, `smooth: ${n} board draws in a second at 144 fps`);
  // a camera move draws every frame
  s.cam.tx += 0.5; s.cam.update();
  assert.deepEqual(step(s, 7), ['whole']);
});

test('still: pulses at their most visible, everything cached, a still frame draws nothing', () => {
  clock = 5000;
  const s = setup();
  s.board.setAnimMode('still');
  step(s, 16); step(s, 16);
  const u = s.board.mat;
  assert.equal(u.gateStartAdd.uniforms.uAlpha.value, Math.max(...GATE_TINT.start.alpha));
  if (u.infection) assert.equal(u.infection.uniforms.uPeak.value, 1);
  if (u.mire) assert.equal(u.mire.uniforms.uPeak.value, 1);
  if (u.promote) assert.equal(u.promote.uniforms.uTime.value, PROMOTE_PEAK_T, 'the originium sheets held at their brightest');
  assert.equal(PROMOTE_PEAK_T, 1.15);
  assert.equal(s.board.meshes.gateStart.layers.mask, 2, 'the gates join the cached layer');
  const t0 = u.water ? u.water.uniforms.uTime.value : null;
  assert.deepEqual(step(s, 16), [], 'nothing on the board changes: nothing is drawn');
  assert.deepEqual(step(s, 500), []);
  if (u.water) assert.equal(u.water.uniforms.uTime.value, t0, 'the water held on one frame');
  // ([CUSTOM 2026-12-06] no leak flash any more: the official end box only glows — nothing breaks the still board)
  assert.equal(s.board.flashes, undefined);
  s.board.setAnimMode('full');
  assert.equal(u.gateStartAdd.uniforms.uAlpha.value >= 0, true);
  if (u.infection) assert.equal(u.infection.uniforms.uPeak.value, 0);
});

test('without the cache (antialiasing): smooth draws ≤ 30 a second, still only on a change', () => {
  clock = 9000;
  const s = setup({ antialias: true });
  s.board.setAnimMode('smooth');
  step(s, 16);
  let n = 0;
  for (let i = 0; i < 144; i++) if (step(s, 1000 / 144).length) n++;
  assert.ok(n >= 26 && n <= 31, `smooth without cache: ${n}`);
  s.board.setAnimMode('still');
  step(s, 16);
  assert.deepEqual(step(s, 16), []);
  s.cam.tx += 0.5; s.cam.update();
  assert.equal(step(s, 16).length, 1, 'a camera move draws the board (whole: no cache)');
});

test('wiring: the render app passes the feature to the board; no row of its own in the dialog', () => {
  const app = readFileSync(path.join(ROOT, 'public/js/render/app.js'), 'utf8');
  assert.match(app, /b\.setAnimMode\?\.\(gfxOf\(settings\)\.boardAnim\)/);
  assert.match(app, /if \(g\.boardAnim !== g0\.boardAnim\) \{ try \{ board3d\?\.setAnimMode\?\.\(g\.boardAnim\); \}/);
  const ui = readFileSync(path.join(ROOT, 'public/js/ui/settings.js'), 'utf8');
  assert.doesNotMatch(ui, /boardAnim|棋盘动画'/);
  assert.match(ui, /<\$\{Toggle\} label=\$\{t\('省电模式'\)\} testid="power-saver"[^\n]* onChange=\$\{\(v\) => updateSettings\(\{ powerSaver: v \}\)\} \/>/);
});
