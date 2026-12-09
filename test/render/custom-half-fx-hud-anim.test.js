// [CUSTOM 2026-11-26] (owner) 设置「画面预设」 特效分辨率 (halfFx: the effect layers that do not sort with the units drawn at half
// resolution) and 界面动画 (hudAnim, was 动态头像: the avatars, the shop robot and the shop's decorative loops held still).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HalfLayer, HALF_FX_SCALE } from '../../public/js/render/halfLayer.js';
import { POWER_SAVER, GFX_KEYS, sanitizeGraphics } from '../../public/js/graphics.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

function stubP() {
  class C { constructor() { this.children = []; this.visible = true; this.renderable = true; this.parent = null; }
    addChildAt(c, i) { c.parent = this; this.children.splice(i, 0, c); } getChildIndex(c) { return this.children.indexOf(c); } destroy() {} }
  const rt = () => ({ width: 1, height: 1, baseTexture: { resolution: 1, setResolution(r) { this.resolution = r; } }, resize(w, h) { this.width = w; this.height = h; }, destroy() {} });
  return { C, P: { RenderTexture: { create: rt }, Sprite: class extends C { constructor(t) { super(); this.texture = t; } } } };
}

test('HalfLayer: on → the layer draws into a half-resolution texture (shown after it), off → the layer itself', () => {
  const { C, P } = stubP();
  const parent = new C(), layer = new C();
  parent.addChildAt(layer, 0);
  const renders = [];
  const renderer = { resolution: 2, render(obj, o) { renders.push({ obj, rt: o.renderTexture, renderable: obj.renderable }); } };
  const h = new HalfLayer(P, renderer, layer, { blend: 1 });
  h.set(true);
  assert.equal(layer.renderable, false);
  assert.equal(parent.children[1], h.sprite, 'the texture just after the layer');
  h.update(1280, 720);
  assert.equal(renders.length, 0, 'an empty layer draws nothing');
  assert.equal(h.sprite.visible, false);
  layer.children.push({ visible: true });
  h.update(1280, 720);
  assert.equal(renders.length, 1);
  assert.equal(renders[0].renderable, true, 'drawn into the texture');
  assert.equal(layer.renderable, false, 'then left out of the field pass');
  assert.equal(h.rt.baseTexture.resolution, 2 * HALF_FX_SCALE);
  assert.deepEqual([h.rt.width, h.rt.height], [1280, 720]);
  h.set(false);
  assert.equal(layer.renderable, true);
  assert.equal(h.sprite.visible, false);
});

// ([CUSTOM 2026-12-06] halfFx follows 省电模式 — no presets, no row of its own; 界面动画 is a switch in 显示)
// ([CUSTOM 2026-12-06] (owner: "half resolution effect now looks way too blurry with fsr, so just remove it from the package")
// halfFx is off with 省电模式 too: the half-resolution layers stay in the renderer, unused by the settings)
test('省电模式 and wiring: halfFx off either way; the four layers; 界面动画 replaces 动态头像 and carries a saved choice', () => {
  assert.deepEqual([POWER_SAVER.on.gfx.halfFx, POWER_SAVER.off.gfx.halfFx], [false, false]);
  assert.ok(GFX_KEYS.includes('hudAnim') && !GFX_KEYS.includes('animatedAvatars'));
  assert.equal(sanitizeGraphics({ graphics: 'custom', gfxCustom: { halfFx: false, fxStacking: false, animatedAvatars: false } }).gfx.hudAnim, false, 'a saved 动态头像 off carries over');
  assert.equal(sanitizeGraphics({ graphics: 'minimum' }).gfx.hudAnim, false, 'the 最低 preset had it off');
  assert.equal(sanitizeGraphics({}).gfx.hudAnim, true);
  const app = read('public/js/render/app.js');
  for (const l of ['ofxGround', 'ofxChar', 'layers.fxNormal', 'layers.fxAdd']) assert.match(app, new RegExp(`new HalfLayer\\(P, app\\.renderer, ${l.replace('.', '\\.')},`));
  assert.match(app, /if \(g\.halfFx !== g0\.halfFx\) syncHalfFx\(\);/);
  assert.match(app, /const on = gfxOf\(settings\)\.halfFx === true;/, '([CUSTOM 2026-12-06] the official effects always on)');
  assert.match(read('public/js/ui/playerAvatar.js'), /s\.gfx\?\.hudAnim !== false/);
  const shop = read('public/js/ui/shopBar.js');
  assert.match(shop, /if \(still\) \{ robot\.update\(0\); app\.ticker\.stop\(\); app\.render\(\); \}/);
  assert.match(read('public/css/screens/game-shop.css'), /\.sp-hud-still \.lvcard__light, \.sp-hud-still \.lvcard__scan i, \.sp-hud-still \.shopbar-tab__bubble \{ animation: none; \}/);
  const ui = read('public/js/ui/settings.js');
  assert.match(ui, /<\$\{Toggle\} label=\$\{t\('界面动画'\)\} testid="gfx-hudAnim" value=\$\{g\.hudAnim !== false\} onChange=\$\{\(v\) => setGfx\('hudAnim', v\)\} \/>/);
  assert.doesNotMatch(ui, /key: 'halfFx'|t\('官方特效分辨率'\)|N_\('官方特效分辨率'\)/);
});
