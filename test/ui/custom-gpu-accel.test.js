// [CUSTOM 2026-12-05] (owner: "have one toggle for GPU acceleration, includes all the gpu effects skinning and stuff")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GFX_FEATURES, GFX_DEFAULT, gfxFeatures, gfxFeaturePatch, sanitizeGraphics } from '../../public/js/graphics.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

// ([CUSTOM 2026-12-06] no presets any more: its own switch, on unless switched off, whatever 省电模式 says)
test('one GPU加速 feature, on by default; a saved set carries GPU蒙皮 over; the switch keeps it across 省电模式', () => {
  assert.deepEqual([...GFX_FEATURES.gpuAccel], [false, true]);
  assert.equal(GFX_DEFAULT.gpuAccel, true);
  assert.deepEqual([gfxFeatures({ powerSaver: true }).gpuAccel, gfxFeatures({ powerSaver: true, gpuAccel: false }).gpuAccel], [true, false]);
  const g = sanitizeGraphics({ graphics: 'custom', gfxCustom: { halfFx: false, fxStacking: false, gpuSkin: false } }, false);
  assert.equal(g.gfx.gpuAccel, false);
  assert.equal(g.gfx.gpuSkin, undefined);
  // the switch: the feature alone changes; 省电模式 flipped afterwards keeps it
  const s0 = { powerSaver: false, ...sanitizeGraphics({}, false) };
  const s1 = { ...s0, ...gfxFeaturePatch(s0, 'gpuAccel', false) };
  assert.deepEqual(sanitizeGraphics(s1, false).gfx, { ...s0.gfx, gpuAccel: false });
  assert.equal(sanitizeGraphics({ ...s1, powerSaver: true }, false).gfx.gpuAccel, false);
  const ui = read('public/js/ui/settings.js');
  assert.match(ui, /<\$\{Toggle\} label=\$\{t\('GPU加速'\)\} testid="gfx-gpuAccel" help=\$\{HELP\.gpuAccel\(\)\} value=\$\{g\.gpuAccel !== false\} onChange=\$\{\(v\) => setGfx\('gpuAccel', v\)\} \/>/);
});

test('it drives the units\' GPU skin, the effects\' instancing and own renderer, and the illustrations\' GPU skin in their worker', () => {
  const app = read('public/js/render/app.js');
  for (const flag of ['GPU_SKIN', 'OFX_INST', 'OFX_FAST']) assert.match(app, new RegExp(`${flag}\\.enabled = g\\.gpuAccel !== false;`));
  assert.match(read('public/js/ui/dynArt.js'), /gpu: settingsStore\.get\(\)\.gfx\?\.gpuAccel !== false/);
  assert.match(read('public/js/render/dynIllust.js'), /interactive, onLive, onLost, gpu \}\);/);
  assert.match(read('public/js/render/dynRemote.js'), /view: sceneView\(view\), gpu: gpu !== false \}, \[off\]\);/);
  assert.match(read('public/js/render/dynWorker.js'), /gpu: m\.gpu !== false && s\.renderer\.context\.webGLVersion === 2,/);
});

// [CUSTOM 2026-12-05] (owner: "also have one toggle for CPU Multi-Threading, includes all cpu workers and stuff")
test('one CPU多线程 feature, on by default; a saved set carries 特效后台模拟 over; the old rows gone', () => {
  assert.deepEqual([...GFX_FEATURES.cpuThreads], [false, true]);
  for (const k of ['fxWorker', 'poseWorker', 'l2dWorker', 'gpuSkin', 'fxInstancing', 'fxFast']) assert.equal(GFX_FEATURES[k], undefined, k);
  assert.equal(GFX_DEFAULT.cpuThreads, true);
  const g = sanitizeGraphics({ graphics: 'custom', gfxCustom: { halfFx: false, fxStacking: false, fxWorker: false } }, false);
  assert.equal(g.gfx.cpuThreads, false);
  assert.equal(g.gfx.fxWorker, undefined);
  const ui = read('public/js/ui/settings.js');
  assert.doesNotMatch(ui, /N_\('(特效后台模拟|角色姿势后台计算|立绘后台绘制|GPU蒙皮|特效实例化|特效快速绘制)'\)/);
});

test('it drives the effects\', the poses\' and the illustrations\' workers (the battle sim worker is not a graphics choice)', () => {
  const app = read('public/js/render/app.js');
  for (const flag of ['OFX_WORKER', 'POSE_WORKER']) assert.match(app, new RegExp(`${flag}\\.enabled = g\\.cpuThreads !== false;`));
  assert.match(read('public/js/ui/dynArt.js'), /worker: settingsStore\.get\(\)\.gfx\?\.cpuThreads !== false/);
  assert.match(read('public/js/ui/operatorWarm.js'), /worker: settingsStore\.get\(\)\.gfx\?\.cpuThreads !== false/);
  assert.doesNotMatch(read('public/js/battle/simHost.js'), /cpuThreads/);
});
