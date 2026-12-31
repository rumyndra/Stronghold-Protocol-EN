// [CUSTOM 2026-12-06] (owner: "in settings: remove graphics preset · remove 62.5 87.5 resolution options · remove 45 90 fps
// options, change screen to native, remove the bracket details · package 60fps idl prep, smooth board animation, board
// caching, fade extras stacking, effect resolution half … into one toggle named "Power Saver" · remove anti aliasing and
// fxaa, fxaa is always on now · remove medium text size as option … shift large extra L to medium large · all toggles use
// the style of damage numbers switch, all three options use an extended version of that switch with a left middle right
// option, clicking one will go right one and loop back to one from three · for the packaged toggles, add a question mark
// that shows the details after its name · remove show other players outfits, always on · l2d move to display … I want
// reorganized. general, display, audio, controls, advanced in this order" — and: "screen awake should be automatic detect
// device, if phone or soething always screen on, if pc then off. not in power saver package")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../../public/js/graphics.js';
import { sanitizeSettings, DEFAULT_SETTINGS, TEXT_SIZES, FPS_CAP_CHOICES } from '../../public/js/ui/gameLogic.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const ui = read('public/js/ui/settings.js');

test('no presets: nothing of them is exported, kept or shown', () => {
  for (const k of ['GFX_PRESETS', 'GFX_PRESET_IDS', 'GFX_PRESET_VIEW', 'gfxPresetPatch', 'gfxViewPatch', 'matchGfxPreset', 'defaultGfxPreset', 'antialiasPending', 'noteLiveAntialias']) assert.equal(G[k], undefined, k);
  const s = sanitizeSettings({ graphics: 'medium', gfxCustom: { halfFx: true }, gfxCustomView: { resolution: 1, fpsCap: 0, prepIdleHalf: true } }, false);
  for (const k of ['graphics', 'gfxCustom', 'gfxCustomView']) assert.equal(Object.hasOwn(s, k), false, k);
  assert.doesNotMatch(ui, /画面预设'|gfx-preset|GFX_PRESET_LABELS|gfxPresetPatch|t\('自定义'\)/);
});

// ([CUSTOM 2026-12-06] (owner: "half resolution effect now looks way too blurry with fsr, so just remove it from the package"))
test('省电模式: one switch for the four — smooth board, board cache, fading extras, the idle 60; no half-resolution effects', () => {
  // ([CUSTOM 2026-12-31] + animHalf: owner, "Yes all of these go into the power saving suite" — poses and effects at half rate)
  assert.deepEqual(G.POWER_SAVER.on, { gfx: { boardAnim: 'smooth', boardCache: true, fxStacking: true, halfFx: false, animHalf: true }, prepIdleHalf: true });
  assert.deepEqual(G.POWER_SAVER.off, { gfx: { boardAnim: 'full', boardCache: false, fxStacking: false, halfFx: false, animHalf: false }, prepIdleHalf: false });
  for (const on of [true, false]) {
    const s = sanitizeSettings({ powerSaver: on }, false);
    assert.equal(s.powerSaver, on);
    assert.deepEqual(s.gfx, { ...G.powerSaverOf(on).gfx, hudAnim: true, gpuAccel: true, cpuThreads: true, liteFx: false });
    assert.equal(s.prepIdleHalf, on);
    // flipping it in the dialog: the patch is the switch alone, the rest follows
    const flipped = sanitizeSettings({ ...s, powerSaver: !on }, false);
    assert.deepEqual([flipped.gfx.boardAnim, flipped.gfx.boardCache, flipped.gfx.fxStacking, flipped.gfx.halfFx, flipped.prepIdleHalf],
      on ? ['full', false, false, false, false] : ['smooth', true, true, false, true]);
  }
  // the four features cannot be set apart from it: a hand-edited profile is put back
  assert.deepEqual(sanitizeSettings({ powerSaver: true, gfx: { boardAnim: 'full', boardCache: false, halfFx: false, fxStacking: false }, prepIdleHalf: false }, false).gfx.boardAnim, 'smooth');
  // by default: on for a touch-first device, off on a desktop
  assert.deepEqual([sanitizeSettings({}, true).powerSaver, sanitizeSettings({}, false).powerSaver, DEFAULT_SETTINGS.powerSaver], [true, false, false]);
  assert.match(ui, /<\$\{Toggle\} label=\$\{t\('省电模式'\)\} testid="power-saver" first=\$\{true\} help=\$\{HELP\.powerSaver\(\)\} value=\$\{s\.powerSaver\} onChange=\$\{\(v\) => updateSettings\(\{ powerSaver: v \}\)\} \/>/);
});

test('an older profile: its preset, its custom set or its quality decides 省电模式; its own three switches carry over', () => {
  const ps = (raw) => sanitizeSettings(raw, false).powerSaver;
  assert.deepEqual(['minimum', 'low', 'medium', 'high', 'maximum'].map((graphics) => ps({ graphics })), [true, true, true, false, false]);
  assert.equal(ps({ graphics: 'custom', gfx: { halfFx: true, fxStacking: false } }), true);
  assert.equal(ps({ graphics: 'custom', gfx: { halfFx: false, fxStacking: true } }), true);
  assert.equal(ps({ graphics: 'custom', gfx: { halfFx: false, fxStacking: false, boardAnim: 'still' } }), false);
  assert.deepEqual([ps({ quality: 'high' }), ps({ quality: 'medium' }), ps({ quality: 'low' })], [false, true, true]);
  // a saved choice of the switch wins over all of that
  assert.equal(ps({ powerSaver: false, graphics: 'minimum' }), false);
  const s = sanitizeSettings({ graphics: 'custom', gfx: { halfFx: true, hudAnim: false, gpuAccel: false, cpuThreads: false, antialias: true, fxaa: false } }, false);
  assert.deepEqual(s.gfx, { boardAnim: 'smooth', boardCache: true, fxStacking: true, halfFx: false, animHalf: true, hudAnim: false, gpuAccel: false, cpuThreads: false, liteFx: false });
  assert.equal(sanitizeSettings({ graphics: 'minimum' }, false).gfx.hudAnim, false, 'the 最低 preset had 界面动画 off');
});

test('渲染分辨率: 50 / 75 / 100 %; 帧率上限: 60 / 120 / 原生; 文字大小: 小 / 中 / 大 — each on the three-place switch', () => {
  assert.deepEqual([...G.RESOLUTIONS], [1, 0.75, 0.5]);
  assert.deepEqual([0.875, 0.625, 0.75, 0.5, 2].map((resolution) => sanitizeSettings({ resolution }, false).resolution), [1, 0.75, 0.75, 0.5, 1]);
  assert.deepEqual([...FPS_CAP_CHOICES], [60, 120, 0]);
  assert.deepEqual([45, 90, 60, 120, 0].map((fpsCap) => sanitizeSettings({ fpsCap }, false).fpsCap), [60, 120, 60, 120, 0]);
  assert.deepEqual([...TEXT_SIZES], ['sm', 'lg', 'xl']);
  assert.deepEqual(['sm', 'md', 'lg', 'xl'].map((textSize) => sanitizeSettings({ textSize }).textSize), ['sm', 'sm', 'lg', 'xl']);
  const en = JSON.parse(read('public/i18n/en.json'));
  assert.deepEqual(['小', '中', '大', '原生'].map((k) => en[k]), ['Small', 'Medium', 'Large', 'Native']);
  for (const [name, id] of [['渲染分辨率', 'render-scale'], ['帧率上限', 'fps-cap'], ['文字大小', 'text-size']]) {
    assert.match(ui, new RegExp(`<\\$\\{Tri\\} label=\\$\\{t\\('${name}'\\)\\} testid="${id}"`), name);
  }
});

test('the three-place switch: the knob left, middle or right; a click moves one right and wraps', () => {
  const src = ui.slice(ui.indexOf('function Tri('), ui.indexOf('\n}\n', ui.indexOf('function Tri(')));
  assert.match(src, /const at = Math\.max\(0, choices\.findIndex\(\(\[v\]\) => v === value\)\);/);
  assert.match(src, /class=\$\{`set-toggle set-toggle--tri is-at-\$\{at\}`\}/);
  assert.match(src, /onClick=\$\{\(\) => onPick\(choices\[\(at \+ 1\) % choices\.length\]\[0\]\)\}/);
  // the same walk, by hand: 0 → 1 → 2 → 0
  const choices = [[0.5, '50%'], [0.75, '75%'], [1, '100%']];
  let v = 0.5; const seen = [];
  for (let i = 0; i < 4; i++) { const at = Math.max(0, choices.findIndex(([c]) => c === v)); v = choices[(at + 1) % choices.length][0]; seen.push(v); }
  assert.deepEqual(seen, [0.75, 1, 0.5, 0.75]);
  const css = read('public/css/screens/game.css');
  assert.match(css, /\.set-toggle--tri\.is-at-1 i::after \{ transform: translateX\(\.23rem\); \}/);
  assert.match(css, /\.set-toggle--tri\.is-at-2 i::after \{ transform: translateX\(\.46rem\); \}/);
});

test('every on / off setting is the one switch; only 语音语言 (four) keeps buttons', () => {
  assert.doesNotMatch(ui, /function SegRow|N_\('关'\)|N_\('开'\)/);
  assert.equal(ui.match(/class="set-seg"/g).length, 1, 'the voice dubs');
  assert.match(ui, /<div class="set-seg" role="radiogroup" aria-label=\$\{t\('语音语言'\)\} data-testid="voice-lang">/);
  for (const name of ['省电模式', '部署时收起商店', '动态镜头', '界面动画', '播放动态立绘', '显示伤害数字', '官方伤害数字', '防误触', 'GPU加速', 'CPU多线程', '精简特效']) {
    assert.match(ui, new RegExp(`<\\$\\{Toggle\\} label=\\$\\{t\\('${name}'\\)\\}`), name);
  }
});

test('the 「?」 of the packaged switches: their details in the tooltip, on hover, focus and tap', () => {
  const help = ui.slice(ui.indexOf('function Help('), ui.indexOf('\n}\n', ui.indexOf('function Help(')));
  assert.match(help, /<\$\{Tooltip\} text=\$\{text\} tap=\$\{true\} placement="top" tipClass="set-help__tip">/);
  assert.match(help, /<button type="button" class="set-help" aria-label=\$\{t\('「\{name\}」包含的内容', \{ name \}\)\}>\?<\/button>/);
  assert.equal(ui.match(/help=\$\{HELP\.\w+\(\)\}/g).length, 4, '省电模式, GPU加速, CPU多线程, 精简特效 ([CUSTOM 2026-12-07] (owner: "Sorry not low, lite"))');
  // the opening focus goes to the first switch, not to the 「?」 before it (its details would open unasked)
  assert.match(ui, /data-autofocus=\$\{first \? '' : undefined\}/);
  const packs = ['en', 'ja', 'ko', 'zh-TW'].map((l) => JSON.parse(read(`public/i18n/${l}.json`)));
  const lines = [...ui.slice(ui.indexOf('const HELP = {'), ui.indexOf('};', ui.indexOf('const HELP = {'))).matchAll(/t\('([^']+)'\)/g)].map((m) => m[1]);
  assert.equal(lines.length, 18);   // ([CUSTOM 2026-12-16] + 商店机器人每秒 30 帧: owner, "30fps on power saving"; [CUSTOM 2026-12-31] + the half rate's line)
  for (const p of packs) for (const l of lines) assert.ok(typeof p[l] === 'string' && p[l], l);
  assert.equal(packs[0]['省电模式'], 'Power Saver');
  assert.doesNotMatch(lines.join('\n'), /屏幕常亮/, 'the screen staying awake is not part of 省电模式');
});

test('the screen kept awake in fullscreen: by the device, no switch — a touch-first one yes, a desktop no', () => {
  for (const saved of [undefined, true, false]) for (const powerSaver of [undefined, true, false]) {
    assert.equal(sanitizeSettings({ fullscreenWakeLock: saved, powerSaver }, true).fullscreenWakeLock, true);
    assert.equal(sanitizeSettings({ fullscreenWakeLock: saved, powerSaver }, false).fullscreenWakeLock, false);
  }
  assert.doesNotMatch(ui, /全屏时保持屏幕常亮'|fullscreenWakeLock/);
  assert.match(read('public/js/main.js'), /useScreenWakeLock\(combatActive \|\| \(fullscreenWakeLock && fullscreenActive\)\);/, 'a battle keeps it awake on both, as before');
});

test('other players\' outfits are always shown: no switch, a saved off is not read', () => {
  assert.equal(sanitizeSettings({ otherSkins: false }).otherSkins, true);
  assert.doesNotMatch(ui, /OtherSkinsRow|显示其他玩家的皮肤'|otherSkins/);
  for (const l of ['en', 'ja', 'ko', 'zh-TW']) assert.equal(JSON.parse(read(`public/i18n/${l}.json`))['显示其他玩家的皮肤'], undefined, l);
});

test('the groups: 通用 / 显示 / 音频 / 操作 / 高级, in this order; 播放动态立绘 in 显示; the plugins and the two engine switches in 高级', () => {
  const modal = ui.slice(ui.indexOf('export function SettingsModal('));
  const at = (re) => modal.search(re);
  const groups = ['通用', '显示', '音频', '操作', '高级'].map((n) => at(new RegExp(`group\\(t\\('${n}'\\)`)));
  assert.ok(groups.every((i, k) => i > 0 && (k === 0 || i > groups[k - 1])), String(groups));
  assert.equal(modal.match(/\$\{group\(t\('/g).length, 5);
  assert.doesNotMatch(modal, /t\('玩法'\)/);
  const inGroup = (k, re) => { const i = at(re); return i > groups[k] && (k === 4 || i < groups[k + 1]); };
  for (const [k, re] of [[0, /t\('省电模式'\)/], [0, /t\('部署时收起商店'\)/], [0, /t\('动态镜头'\)/],
    [1, /t\('渲染分辨率'\)/], [1, /t\('帧率上限'\)/], [1, /t\('文字大小'\)/], [1, /t\('界面动画'\)/], [1, /t\('播放动态立绘'\)/], [1, /t\('显示伤害数字'\)/], [1, /<\$\{ScreenFitSection\} \/>/],
    [2, /t\('背景音乐'\)/], [2, /t\('语音语言'\)/], [3, /t\('防误触'\)/], [3, /<\$\{HotkeySection\}/],
    [4, /t\('GPU加速'\)/], [4, /t\('CPU多线程'\)/], [4, /<\$\{CosmeticSection\} \/>/], [4, /<\$\{UiPluginSection\} \/>/], [4, /<\$\{StorageSection\} \/>/], [4, /<\$\{DiagSection\} \/>/]]) {
    assert.ok(inGroup(k, re), `${re} in group ${k}`);
  }
  const en = JSON.parse(read('public/i18n/en.json'));
  assert.deepEqual(['通用', '显示', '音频', '操作', '高级'].map((k) => en[k]), ['General', 'Display', 'Audio', 'Controls', 'Advanced']);
});
