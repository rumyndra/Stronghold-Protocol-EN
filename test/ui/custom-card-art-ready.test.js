// [CUSTOM 2026-11-25] (owner: "the first time operator is clicked, frame drop, and operator card art is delayed still. Find
// the reason" — "I want no art delay no lag spike" — "I just clicked a bounty and it selected a operator banner")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('cropPlan: the part of the placed picture the card mask shows, as bannerArtStyle places it', async () => {
  globalThis.document ??= { documentElement: {} };
  const { cropPlan } = await import('../../public/js/ui/gameComponents.js');
  const { bannerArtStyle } = await import('../../public/js/ui/detailPanel.js').catch(() => ({}));
  const rem = 100, boxH = 390, lay = [-0.0, -177.0, 1159.3, 1159.3];
  const p = cropPlan(lay, { rem, boxH, dpr: 3.25 });
  const U = rem / 100, W = 1.5 * 1159.3 * U;
  // ([CUSTOM 2026-11-28] 65 units left of the game's centre: BANNER_ART_SHIFT, the card's narrower plate)
  const L = U * (785 / 2 - 20 - 65 - W / U / 2), T = boxH / 2 + U * (68 + 1.5 * 177 - W / U / 2);
  // the visible box is the mask (785 units wide, the box's height) ∩ the picture
  assert.ok(Math.abs(p.dx - Math.max(0, L)) < 0.01 && Math.abs(p.dw - (Math.min(785 * U, L + W) - Math.max(0, L))) < 0.02);
  assert.ok(Math.abs(p.dy - Math.max(0, T)) < 0.01 && Math.abs(p.dh - (Math.min(boxH, T + W) - Math.max(0, T))) < 0.02);
  assert.ok(Math.abs(p.sx - (Math.max(0, L) - L) / W) < 1e-9 && Math.abs(p.sw - p.dw / W) < 1e-3);
  assert.deepEqual(p.out, [Math.round(p.dw * 3), Math.round(p.dh * 3)], '≤ 3 device px per css px');
  if (bannerArtStyle) assert.match(bannerArtStyle(lay), /left:calc\(var\(--ob-u\) \* /);
  assert.equal(cropPlan(null), null);
  assert.equal(cropPlan([5000, 0, 100, 100], { rem, boxH }), null, 'nothing of it in the mask');
});

test('the card draws the decoded crop before its first paint; the warm-up makes it; sprites warmed; no forced layout', () => {
  const gc = src('public/js/ui/gameComponents.js'), dp = src('public/js/ui/detailPanel.js'), warm = src('public/js/ui/operatorWarm.js');
  assert.match(gc, /export function CroppedArt\(/);
  assert.match(gc, /useLayoutEffect\(\(\) => \{\n\s*const c = ref\.current;/);
  assert.match(gc, /const ready = cropReady\.get\(key\);\n\s*if \(ready && ready\.width\) draw\(ready\);/);
  assert.match(dp, /placed=\$\{lay \? cropPlan\(lay\) : null\}/);
  assert.match(warm, /if \(src && plan\) await croppedArt\(src, plan\);/);
  // the root font size and the canvas box are kept, not read during a render
  assert.match(gc, /export function cardArtCssWidth\(lay = null\) \{\n\s*const rem = rootRem\(\);/);
  const app = src('public/js/render/app.js');
  assert.equal((app.match(/canvas\.getBoundingClientRect\(\)/g) || []).length, 1, 'only inside canvasRect');
  const game = src('public/js/screens/game.js');
  assert.match(game, /warmSprites\(cardSpriteUrls\(\)\);/);
  // the shared pick: no operator / tile card from a press that misses its cards
  assert.match(game, /if \(live\.current\.pickOpen\) return;\n\s*audio\.sfx\('click', \{ volume: 0\.4 \}\);/);
  assert.match(game, /live\.current = \{ pickOpen: !!sp,/);
});
