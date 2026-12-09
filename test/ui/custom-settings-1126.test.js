// [CUSTOM 2026-11-26] (owner) the settings: a much wider dialog, no 本土语言 switch, named render resolutions with their
// share on hover, and 动态镜头 (the camera framing a selection / turning aside for its card) under 玩法.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RESOLUTIONS } from '../../public/js/graphics.js';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../public/js/ui/gameLogic.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

// ([CUSTOM 2026-12-06] (owner: "remove 62.5 87.5 resolution options") three steps now, on the three-place switch:
// test/ui/custom-settings-1206.test.js)
test('render resolution: its steps shown as their share, no tooltip (owner 2026-11-26: "actual numbers")', () => {
  assert.deepEqual([...RESOLUTIONS], [1, 0.75, 0.5]);
  const ui = read('public/js/ui/settings.js');
  assert.match(ui, /const resolutionLabel = \(v\) => `\$\{Math\.round\(v \* 1000\) \/ 10\}%`;/);
  assert.match(ui, /choices=\$\{\[\.\.\.RESOLUTIONS\]\.reverse\(\)\.map\(\(v\) => \[v, resolutionLabel\(v\)\]\)\}/, 'lowest on the left, no tooltip');
  assert.doesNotMatch(ui, /RESOLUTION_NAMES/);
  assert.match(ui, /label=\$\{t\('渲染分辨率'\)\}/);
});


test('no 本土语言 switch; 动态镜头 on by default and read by the game screen; the dialog 11rem wide', () => {
  const ui = read('public/js/ui/settings.js');
  assert.ok(!/voice-native/.test(ui));
  assert.equal(sanitizeSettings({ voiceNative: true }).voiceNative, false);
  assert.equal(DEFAULT_SETTINGS.dynamicCamera, true);
  assert.match(ui, /<\$\{Toggle\} label=\$\{t\('动态镜头'\)\} value=\$\{s\.dynamicCamera\}/);
  assert.match(ui, /width="min\(11rem, 94vw\)"/);
  const game = read('public/js/screens/game.js');
  assert.match(game, /const focusUid = playerSettings\.dynamicCamera !== false && !drag/);
  assert.match(game, /const sideByOn = playerSettings\.dynamicCamera !== false && /);
  assert.equal(JSON.parse(read('public/i18n/en.json'))['动态镜头'], 'Dynamic Camera');
});

test('no 3D board or crowd-enemy rows: always the 3D board, always the enemy models', async () => {
  const { GFX_KEYS, GFX_DEFAULT } = await import('../../public/js/graphics.js');
  assert.ok(!GFX_KEYS.includes('board3d') && !GFX_KEYS.includes('simpleCrowd'));
  assert.ok(!('board3d' in GFX_DEFAULT) && !('simpleCrowd' in GFX_DEFAULT));
  const ui = read('public/js/ui/settings.js');
  assert.ok(!/key: 'board3d'|key: 'simpleCrowd'/.test(ui));
  assert.ok(!/simpleCrowd/.test(read('public/js/render/units.js')));
  assert.match(read('public/js/render/app.js'), /gfxOf\(settings\)\.board3d !== false/);
});

// ([CUSTOM 2026-12-06] (owner: "remove 45 90 fps options, change screen to native, remove the bracket details") was:
// Screen (its measured rate) / 45 / 60 / 90 / 120)
test('FPS limit: 60 / 120 / Native — no measured rate beside it', () => {
  const ui = read('public/js/ui/settings.js');
  assert.match(ui, /choices=\$\{FPS_CAP_CHOICES\.map\(\(n\) => \[n, n \? String\(n\) : t\('原生'\)\]\)\}/);
  assert.doesNotMatch(ui, /useScreenHz|COMMON_HZ|snapHz/);
  const en = JSON.parse(read('public/i18n/en.json'));
  assert.equal(en['原生'], 'Native');
  assert.equal(en['屏幕（{n}）'], undefined);
});

// [CUSTOM 2026-11-30] (owner: "remove snapshots, anti aliasing, eye masks, shadows, waiting enemies half rate. Add the 2
// togglables for effect and units") was: Snapshots half / above 100 fps / off
// ([CUSTOM 2026-12-01] 抗锯齿 is a row again, beside 棋盘缓存 — test/ui/custom-antialias-refresh.test.js)
test('no snapshots, eye masks, shadows or pen half-rate rows; GPU skinning and effect instancing are', async () => {
  const { GFX_FEATURES, GFX_DEFAULT } = await import('../../public/js/graphics.js');
  for (const k of ['snapshot', 'eyeMasks', 'unitShadows', 'penHalfRate']) assert.equal(GFX_FEATURES[k], undefined, k);
  // ([CUSTOM 2026-12-05] (owner: "have one toggle for GPU acceleration") GPU蒙皮 / 特效实例化 / 特效快速绘制 are one: gpuAccel)
  assert.deepEqual([...GFX_FEATURES.gpuAccel], [false, true]);
  for (const k of ['gpuSkin', 'fxInstancing', 'fxFast']) assert.equal(GFX_FEATURES[k], undefined, k);
  assert.equal(GFX_DEFAULT.gpuAccel, true);
  const app = read('public/js/render/app.js');
  assert.match(app, /function pickImpostorInterval\(\) \{[\s\S]*?return 0;\n  \}/);
  assert.match(app, /GPU_SKIN\.enabled = g\.gpuAccel !== false;\n\s+OFX_INST\.enabled = g\.gpuAccel !== false;\n\s+OFX_FAST\.enabled = g\.gpuAccel !== false;/);
  const ui = read('public/js/ui/settings.js');
  for (const k of ['snapshot', 'eyeMasks', 'unitShadows', 'penHalfRate', 'poses', 'farHalfRate', 'crowd']) assert.ok(!new RegExp(`key: '${k}'`).test(ui), k);
  assert.match(ui, /label=\$\{t\('GPU加速'\)\} testid="gfx-gpuAccel"/);
  for (const k of ['gpuSkin', 'fxInstancing', 'fxFast']) assert.ok(!new RegExp(`key: '${k}'`).test(ui), k);
  assert.doesNotMatch(read('public/js/render/ofx/player.js'), /getItem\('sp:ofxinst'\)/);
  assert.doesNotMatch(read('public/js/render/gpuSkin.js'), /getItem\('sp:gpuskin'\)/);
});

// ([CUSTOM 2026-12-06] the effects' two rows went into 省电模式: the dialog asks nothing of the server's effects any more)
test('the official operator effects are still found (assets/ofx); the dialog no longer asks', async () => {
  const { ofxAvailable } = await import('../../public/js/render/vfx/available.js');
  assert.equal(await ofxAvailable(async (url, o) => ({ ok: url === '/assets/ofx/common.json' && o?.method === 'HEAD' })), true);
  assert.doesNotMatch(read('public/js/ui/settings.js'), /fxAvailable|ofxAvailable|fxOk/);
});
