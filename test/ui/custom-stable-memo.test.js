// [CUSTOM 2026-12-16] (owner, Samsung A34: "in prep, it struggles when clicking") ui/memo.js: a panel renders again only
// when its props change; function props are stand-ins that call the caller's latest function.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sameProps } from '../../public/js/ui/memo.js';

test('sameProps: values by identity, Sets by members, functions never a change, function ↔ null is', () => {
  const f = () => 1, g = () => 2, o = {};
  assert.ok(sameProps({ a: 1, o, on: f }, { a: 1, o, on: g }));
  assert.ok(!sameProps({ a: 1 }, { a: 2 }));
  assert.ok(!sameProps({ o }, { o: {} }), 'a new object is a change');
  assert.ok(sameProps({ s: new Set(['x', 'y']) }, { s: new Set(['y', 'x']) }));
  assert.ok(!sameProps({ s: new Set(['x']) }, { s: new Set(['y']) }));
  assert.ok(!sameProps({ on: f }, { on: null }));
  assert.ok(!sameProps({ a: 1 }, { a: 1, b: 2 }), 'a new prop');
});

test('game.js draws the shop bar through stableMemo; the bar subscribes to its own files', () => {
  const g = fs.readFileSync('public/js/screens/game.js', 'utf8');
  assert.match(g, /const ShopBarMemo = stableMemo\(ShopBar\);/);
  assert.ok(!g.includes('<${ShopBar} '), 'never the plain bar');
  const s = fs.readFileSync('public/js/ui/shopBar.js', 'utf8');
  assert.match(s, /const rev = useFilesRev\(SHOP_FILES\);/);
  assert.match(s, /<\$\{ChessCardMemo\} key=[^\n]*\n\s+rev=\$\{rev\}/);
  assert.match(s, /<\$\{ItemCardMemo\} key=[^\n]* rev=\$\{rev\}/);
});

test('the shop bar fits itself again when the analytics panel comes or goes, not on every HUD child', () => {
  const s = fs.readFileSync('public/js/ui/shopBar.js', 'utf8');
  assert.match(s, /if \(!!p !== had\) \{ had = !!p; fit\(\); \}/);
});

// [CUSTOM 2026-12-16] (owner's phone recording) the field reads its host's size only after a resize, not every frame
test('render/app.js reads the host size only when the ResizeObserver flagged it', () => {
  const a = fs.readFileSync('public/js/render/app.js', 'utf8');
  assert.match(a, /if \(vpDirty \|\| !ro\) \{ vp\.width = Math\.max\(1, host\.clientWidth \|\| 1\); vp\.height = Math\.max\(1, host\.clientHeight \|\| 1\); vpDirty = false; \}/);
  assert.match(a, /ro = new ResizeObserver\(\(\) => \{ vpDirty = true; resize\(\); \}\);/);
});

// [CUSTOM 2026-12-16] (owner: "30fps on power saving") the shop robot's rate under 省电模式, read every frame
test('the shop robot runs at 30 fps under Power Saver', () => {
  const s = fs.readFileSync('public/js/ui/shopBar.js', 'utf8');
  assert.match(s, /const ROBOT_FPS_SAVER = 30;/);
  assert.match(s, /frameDue\(st, now, settingsStore\.get\(\)\?\.powerSaver \? ROBOT_FPS_SAVER : ROBOT_FPS\)/);
  const set = fs.readFileSync('public/js/ui/settings.js', 'utf8');
  assert.match(set, /t\('· 商店机器人每秒 30 帧'\)/);
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) assert.ok(JSON.parse(fs.readFileSync(`public/i18n/${lang}.json`, 'utf8'))['· 商店机器人每秒 30 帧'], lang);
});

// [CUSTOM 2026-12-16] (owner's phone recording) the first tap on an operator built a second WebGL context for the folded
// box's robot: one canvas now, resized between the boxes
test('the shop robot keeps one canvas for both boxes', () => {
  const s = fs.readFileSync('public/js/ui/shopBar.js', 'utf8');
  assert.match(s, /const ROBOT_APPS_MAX = 1;/);
  assert.match(s, /const key = skel;/);
  assert.match(s, /try \{ kept\.place\(w, h, res\); \} catch/);
  assert.match(s, /if \(resChanged \|\| app\.renderer\.screen\.width !== bw \|\| app\.renderer\.screen\.height !== bh\) app\.renderer\.resize\(bw, bh\);/);
});

// [CUSTOM 2026-12-16] (owner's phone: a forced layout in the tap that opens a card, and the card's masked half-transparent
// picture over the moving board) the panel frame is kept per window / text size; the placed art carries its fade itself
test('the panel frame is read once per window size; the card art bakes its fade', () => {
  const g = fs.readFileSync('public/js/screens/game.js', 'utf8');
  assert.match(g, /if \(c\.v && c\.iw === iw && c\.ih === ih && c\.ts === ts\) return c\.v;/);
  const c = fs.readFileSync('public/js/ui/gameComponents.js', 'utf8');
  assert.match(c, /g\.globalCompositeOperation = 'destination-in';/);
  assert.match(c, /export const ART_FADE = Object\.freeze\(\[\[0, 1\], \[0\.55, 1\], \[0\.8, 0\.5\], \[1, 0\]\]\);/);
  const css = fs.readFileSync('public/css/screens/game-panels.css', 'utf8');
  assert.match(css, /mask-image: linear-gradient\(90deg, #000 0%, #000 55%, rgba\(0, 0, 0, \.5\) 80%, transparent 100%\)/, 'the stops it bakes are the mask\'s');
  assert.match(css, /\.dbanner__art\.is-placed:has\(> \.dbanner__img\.is-baked\):not\(\[data-dyn-live\]\):not\(\[data-dyn-hold\]\) \{\n\s+-webkit-mask-image: none; mask-image: none;/);
});
