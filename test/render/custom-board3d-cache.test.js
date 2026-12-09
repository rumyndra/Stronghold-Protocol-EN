// test/render/custom-board3d-cache.test.js — [CUSTOM] (owner's request 2026-11-05: lower power) the board's static-layer
// cache (render/board3d/scene.js _draw): a still frame copies the cached static meshes and draws only the animated /
// transparent ones live; any change draws the whole board as before; multisampled contexts keep the old path.
// (The picture itself was checked in Chromium: byte-identical to the direct draw.)

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { BoardScene, GATE_TINT, GATE_COMPOSITE_FRAG } from '../../public/js/render/board3d/scene.js';
import { parseObj } from '../../public/js/render/board3d/obj.js';
import { resolveUvTable } from '../../public/js/render/board3d/atlas.js';
import { presetCamera } from '../../public/js/render/projection.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const stages = JSON.parse(readFileSync(path.join(ROOT, 'data/stages.json'), 'utf8'));

function stubRenderer({ antialias = false } = {}) {
  const calls = [];
  let target = null;
  return {
    calls,
    autoClear: true,
    domElement: { addEventListener() {}, removeEventListener() {} },
    shadowMap: { enabled: true, needsUpdate: false },
    capabilities: { getMaxAnisotropy: () => 8, isWebGL2: true },
    info: { autoReset: true, reset() {}, render: { calls: 0, triangles: 0 }, memory: { textures: 0, geometries: 0 } },
    getContext: () => ({ getContextAttributes: () => ({ antialias }), getParameter: () => 4 }),
    getDrawingBufferSize: (v) => v.set(320, 200),
    getRenderTarget: () => target,
    setRenderTarget(t) { target = t; },
    setClearColor() {}, setPixelRatio() {}, setSize() {},
    render(scene, camera) {
      calls.push({ target, layers: camera.layers.mask, autoClear: this.autoClear, blit: !!scene.children[0]?.material?.uniforms?.tDepth, scene });
      if (this.shadowMap.needsUpdate) this.shadowMap.needsUpdate = false;
    },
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

/**
 * ([CUSTOM 2026-12-06] the passes by name: <target>:<what> — targets canvas / rt / aa / glow / top / frame, what the
 * board's layer Ln, the cache's copy, fxaa, cp (a plain copy) or gates (their composite))
 */
function names(board, calls) {
  const k = board._cache;
  return calls.map((c) => {
    const t = !c.target ? 'canvas' : !k ? '?' : c.target === k.rt ? 'rt' : c.target === k.aa ? 'aa' : c.target === k.glow ? 'glow' : c.target === k.top ? 'top' : c.target === k.frame ? 'frame' : '?';
    const w = c.scene === board.scene ? (c.layers === (0xffffffff | 0) ? 'all' : `L${Math.log2(c.layers >>> 0)}`)
      : !k ? '?' : c.scene === k.scene ? 'copy' : c.scene === k.fxScene ? 'fxaa' : c.scene === k.cpScene ? 'cp' : c.scene === k.gateScene ? 'gates' : '?';
    return `${t}:${w}`;
  });
}

describe('board3d static-layer cache', () => {
  test('a still frame copies the cache and draws only the live meshes; a change draws everything', () => {
    const R = stubRenderer();
    // ([CUSTOM 2026-12-06] 棋盘边缘平滑 off here: the passes as before; with it, the next test)
    const board = new BoardScene(THREE, fakePack(), { renderer: R, fxaa: false });
    board.setStage(stages.act2autochess_m01);
    const cam = presetCamera('prep', { width: 1280, height: 720 });
    board.render(cam, 0);                      // first frame: camera synced, rebuild → whole
    assert.deepEqual(R.calls.map((c) => [c.target, c.layers]), [[null, 0xffffffff | 0]]);
    R.calls.length = 0;
    board.render(cam, 0.016);                  // still: build the cache, copy, live passes
    // ([CUSTOM 2026-12-06] the cache, then — gates on the board — its colour plainly to `aa`, the gates' glow and top drawn
    // into the cache's colour target and copied out; on the canvas: copy, the live parts before the gates, the gates, the
    // rest)
    assert.deepEqual(names(board, R.calls), ['rt:L1', 'aa:cp', 'rt:L3', 'glow:cp', 'rt:L4', 'top:cp', 'canvas:copy', 'canvas:L5', 'canvas:gates', 'canvas:L0']);
    assert.ok(R.calls[0].target.isXRRenderTarget, 'the static layer goes to the cache target');
    assert.ok(R.calls[6].autoClear && R.calls.slice(7).every((c) => !c.autoClear));
    assert.equal(R.autoClear, true);
    R.calls.length = 0;
    board.render(cam, 0.032);                  // still again: copy + live only
    assert.deepEqual(names(board, R.calls), ['canvas:copy', 'canvas:L5', 'canvas:gates', 'canvas:L0']);
    // the board tiles cached; the gates' glow (layer 3) and top (layer 4) pictures
    assert.equal(board.meshes.board.layers.mask, 2);
    assert.equal(board.meshes.gateStart.layers.mask, 8);
    assert.equal(board.meshes.gateEndAb.layers.mask, 16);
    // a camera move draws the whole board
    R.calls.length = 0;
    cam.tx += 0.5; cam.update();
    board.render(cam, 0.048);
    assert.deepEqual(R.calls.map((c) => [c.target, c.layers]), [[null, 0xffffffff | 0]]);
    // a device (shadow update) draws whole too
    R.calls.length = 0;
    board.render(cam, 0.064);
    assert.equal(names(board, R.calls).filter((n) => n.startsWith('canvas')).length, 4);
    R.calls.length = 0;
    const d = board.createDevice();
    board.render(cam, 0.08);
    assert.deepEqual(R.calls.map((c) => c.layers), [0xffffffff | 0]);
    // ([CUSTOM 2026-12-06] with a battle device shown the gates are drawn live, glow then top (the alpha-blended copies over the additive): a device in front of a box
    // must hide its glow)
    d.update(cam, { x: 3, y: 3, z: 0, size: 1, alpha: 1 });
    board.render(cam, 0.096);
    R.calls.length = 0;
    board.render(cam, 0.112);
    assert.deepEqual(names(board, R.calls), ['canvas:copy', 'canvas:L5', 'canvas:L3', 'canvas:L4', 'canvas:L0']);
    d.destroy();
    board.destroy();
  });

  // [CUSTOM 2026-12-06] (owner: "lets see what fxaa looks like") 棋盘边缘平滑: one FXAA pass into the cache's second target
  // each time the cache is drawn — the still frames after it copy the smoothed picture, no pass of their own
  test('棋盘边缘平滑: the board smoothed into aa once; the gates patched (their rectangles drawn again, smoothed back); live toggle', () => {
    const R = stubRenderer();
    const board = new BoardScene(THREE, fakePack(), { renderer: R });
    board.setStage(stages.act2autochess_m01);
    const cam = presetCamera('prep', { width: 1280, height: 720 });
    board.render(cam, 0);
    R.calls.length = 0;
    board.render(cam, 0.016);
    const c = board._cache;
    const patch = c.rects.flatMap(() => ['frame:copy', 'frame:L5', 'frame:gates', 'frame:L0', 'canvas:fxaa']);
    assert.deepEqual(names(board, R.calls), ['rt:L1', 'aa:fxaa', 'rt:L3', 'glow:cp', 'rt:L4', 'top:cp', 'canvas:copy', 'canvas:L5', 'canvas:gates', 'canvas:L0', ...patch]);
    assert.equal(c.mat.uniforms.tColor.value, c.aa.texture, 'the copy reads the smoothed colour');
    assert.equal(c.mat.uniforms.tDepth.value, c.rt.depthTexture, 'and the cache\'s own depth');
    assert.equal(c.fx.uniforms.tColor.value, c.rt.texture, 'the FXAA reads the cache again after a patch');
    assert.equal(c.fx.uniforms.uDepthGate.value, 1);
    R.calls.length = 0;
    board.render(cam, 0.032);
    assert.deepEqual(names(board, R.calls), ['canvas:copy', 'canvas:L5', 'canvas:gates', 'canvas:L0', ...patch], 'a still frame: no FXAA of the board, the gates patched');
    board.setFxaa(false);
    R.calls.length = 0;
    board.render(cam, 0.048);
    assert.deepEqual(names(board, R.calls).slice(0, 2), ['rt:L1', 'aa:cp'], 'off: the cache redrawn, copied plainly');
    assert.ok(!names(board, R.calls).some((n) => n.includes('fxaa') || n.startsWith('frame')), 'no FXAA, no patch');
    board.destroy();
  });

  // [CUSTOM 2026-12-06] the gates' glow cached as drawn (their tint is steady: the official materials' white, full alpha)
  test('the gates: drawn once at their own (steady) strength; the composite adds them as they are; one rectangle a gate', () => {
    const R = stubRenderer();
    const board = new BoardScene(THREE, fakePack(), { renderer: R, fxaa: false });
    board.setStage(stages.act2autochess_m01);
    const cam = presetCamera('prep', { width: 1280, height: 720 });
    const seen = [];
    const render = R.render.bind(R);
    R.render = (scene, camera) => { if (scene === board.scene && camera.layers.mask === 8) seen.push(board.mat.gateStartAdd.uniforms.uAlpha.value); render(scene, camera); };
    board.render(cam, 0); board.render(cam, 0.5);
    assert.deepEqual(seen, [GATE_TINT.start.alpha[0]], 'the glow drawn at its own (steady) strength');
    const k = board._cache.gm.uniforms.uK.value;
    assert.deepEqual([k.x, k.y], [1, 1], 'added as drawn');
    assert.ok(board.gateSpots.length >= 2);
    assert.match(GATE_COMPOSITE_FRAG, /outColor = vec4\(ab\.rgb \+ vec3\(g\.r \* uK\.x, g\.g \* uK\.y, g\.b \* uK\.y\) \* \(1\.0 - ab\.a\), ab\.a\);/);   // (the top over the glow)
    const gm = board._cache.gm;
    assert.deepEqual([gm.blendSrc, gm.blendDst, gm.depthTest], [THREE.OneFactor, THREE.OneMinusSrcAlphaFactor, false]);
    board.destroy();
  });

  test('a multisampled context keeps drawing the whole board (the copy would differ on edge pixels)', () => {
    const R = stubRenderer({ antialias: true });
    const board = new BoardScene(THREE, fakePack(), { renderer: R });
    board.setStage(stages.act2autochess_m01);
    const cam = presetCamera('prep', { width: 1280, height: 720 });
    for (let i = 0; i < 3; i++) board.render(cam, i * 0.016);
    assert.equal(board._cache, null);
    assert.ok(R.calls.every((c) => c.target === null && !c.blit));
    board.destroy();
  });

  test('the lit field lands on its target (no endless approach), then frames are still', () => {
    const R = stubRenderer();
    const board = new BoardScene(THREE, fakePack(), { renderer: R });
    board.setStage(stages.act2autochess_m01);
    const cam = presetCamera('prep', { width: 1280, height: 720 });
    board.setFocus({ r0: 2, r1: 5, c0: 1, c1: 8 });
    let t = 0;
    for (let i = 0; i < 400; i++) board.render(cam, (t += 0.016));
    const F = board.focus.uFocus.value;
    assert.deepEqual([F.x, F.y, F.z, F.w], [0.5, 1.5, 8.5, 5.5]);
    R.calls.length = 0;
    board.render(cam, (t += 0.016));
    assert.deepEqual(names(board, R.calls).filter((n) => n.startsWith('canvas')).slice(0, 4), ['canvas:copy', 'canvas:L5', 'canvas:gates', 'canvas:L0']);
    board.destroy();
  });
});

// [CUSTOM 2026-12-06] (owner: "it takes pretty long for the fxaa to take effect when switching camera back from viewing
// upcoming enemies") the lit field's ease lands sooner: the frames of its invisible tail drew the board whole
test('the lit field lands within FOCUS_SNAP: under a second from a 10-tile move, at any frame rate', async () => {
  const { FOCUS_SNAP } = await import('../../public/js/render/board3d/scene.js');
  assert.equal(FOCUS_SNAP, 0.2);
  for (const fps of [60, 144]) {
    const R = stubRenderer();
    const board = new BoardScene(THREE, fakePack(), { renderer: R });
    board.setStage(stages.act2autochess_m01);
    const cam = presetCamera('prep', { width: 1280, height: 720 });
    board.setFocus({ r0: 2, r1: 5, c0: 1, c1: 8 });
    let t = 0;
    for (let i = 0; i < 400; i++) board.render(cam, (t += 1 / fps));
    board.setFocus({ r0: 4.5, r1: 7.5, c0: 3.5, c1: 10.5 });   // the four edges 10 tiles off in all
    let n = 0;
    const tg = board.focusTarget, F = board.focus.uFocus.value;
    while (!(F.x === tg[0] && F.w === tg[3]) && n < 1000) { board.render(cam, (t += 1 / fps)); n++; }
    assert.ok(n / fps < 0.85, `${fps} fps: landed after ${(n / fps).toFixed(2)} s`);
    board.destroy();
  }
});

// [CUSTOM 2026-12-06] (owner: "i still see it jagged for like a second") the frames drawn whole — a camera move, the lit
// field easing — smoothed too: into the cache's `frame`, then one FXAA pass gated by that frame's depth
// ([CUSTOM 2026-12-06] (owner, on his phone: "camera movement looks choppy … looking at upcoming enemies and back") a frame
// of a camera move is drawn straight to the canvas, unsmoothed; a frame drawn whole for anything else is smoothed)
test('棋盘边缘平滑 on the frames drawn whole: into frame, then FXAA onto the canvas with frame\'s depth; off — or the camera moving: straight to the canvas', () => {
  for (const fxaa of [true, false]) {
    const R = stubRenderer();
    const board = new BoardScene(THREE, fakePack(), { renderer: R, fxaa });
    board.setStage(stages.act2autochess_m01);
    const cam = presetCamera('prep', { width: 1280, height: 720 });
    board.render(cam, 0); board.render(cam, 0.016);
    cam.tx += 0.5; cam.update();
    R.calls.length = 0;
    board.render(cam, 0.032);
    assert.deepEqual(names(board, R.calls), ['canvas:all'], 'a camera move: unsmoothed');
    board._cacheDirty = true;   // (anything else that draws the board whole: a rebuild, the focus easing in)
    R.calls.length = 0;
    board.render(cam, 0.048);
    if (fxaa) {
      assert.deepEqual(names(board, R.calls), ['frame:all', 'canvas:fxaa']);
      const fx = board._cache.fx.uniforms;
      assert.equal(fx.tColor.value, board._cache.rt.texture, 'the FXAA reads the cache again afterwards');
      assert.equal(fx.tDepth.value, board._cache.rt.depthTexture);
      assert.ok(board._cache.frame.depthTexture, 'frame keeps a depth texture for the gate');
    } else assert.deepEqual(names(board, R.calls), ['canvas:all']);
    board.destroy();
  }
});

// [CUSTOM 2026-12-06] (owner: "package … board caching … into one toggle named "Power Saver"" / "remove anti aliasing and
// fxaa, fxaa is always on now") 棋盘缓存 off is setReuse(false): nothing reused, every frame drawn whole — through the
// cache's `frame` and one FXAA pass, as any frame drawn whole; on again brings the cached picture back
test('setReuse: off draws every frame whole and smoothed; 棋盘动画 still sets its rate; on reuses the cache again', () => {
  const R = stubRenderer();
  const board = new BoardScene(THREE, fakePack(), { renderer: R, reuse: false });
  board.setStage(stages.act2autochess_m01);
  board.setAnimMode('full');
  const cam = presetCamera('prep', { width: 1280, height: 720 });
  board.render(cam, 0);
  for (const t of [0.016, 0.032, 0.048]) {
    R.calls.length = 0;
    board.render(cam, t);
    assert.deepEqual(names(board, R.calls), ['frame:all', 'canvas:fxaa'], `t ${t}`);
  }
  assert.ok(board._cache, 'the cache\'s targets stay: the smoothing runs through them');
  // back on: the still picture is drawn once more and reused
  board.setReuse(true);
  board.render(cam, 0.064);   // (the change itself: one more whole frame)
  R.calls.length = 0;
  board.render(cam, 0.08);
  assert.equal(names(board, R.calls)[0], 'rt:L1', 'the cache is drawn again');
  R.calls.length = 0;
  board.render(cam, 0.096);
  assert.ok(!names(board, R.calls).some((n) => n === 'frame:all' || n === 'rt:L1'), 'and reused');
  board.setReuse(false);
  board.render(cam, 0.112);
  R.calls.length = 0;
  board.render(cam, 0.128);
  assert.deepEqual(names(board, R.calls), ['frame:all', 'canvas:fxaa']);
  board.destroy();
});
