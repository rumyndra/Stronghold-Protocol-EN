// test/render/custom-ep-meter.test.js — [CUSTOM] (owner's request 2026-11-14) the element gauge is the game's EP meter
// (char_ep_slider / enemy_ep_slider, arts/ui/[uc]battlecommon.ab): its sprites at the prefab's place over the feet and
// size, the element's colour and icon, radial fills of the 元素值 left, the trailing back fill and the hit / break spreads.
// Run: node --test test/render/custom-ep-meter.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';

const SIZES = {
  slider_ep_back: 54, slider_ep_back_enemy: 51, slider_ep_color_enemy: 27, slider_ep_fill: 28, slider_ep_fill_back_enemy: 17,
  slider_ep_fill_enemy: 12, sprite_ep_break_hint: 33, sprite_ep_break_spread: 41, sprite_ep_color: 28, sprite_ep_dark_icon: 15,
  sprite_ep_fire_icon: 14, sprite_ep_hit_spread: 76, sprite_ep_icon: 14, sprite_ep_water_icon: 15,
};
let fake, UnitView, EP_RING, GAME_HUD_TILES, UNIT, MODEL_VS_GAME, prevImage;
const loaded = [];
before(async () => {
  fake = installFakePixi();
  prevImage = globalThis.Image;
  globalThis.Image = class {
    set src(u) { this._src = u; const n = u.split('/').pop().replace('.png', ''); this.width = this.height = SIZES[n] || 1; loaded.push(u); this.onload?.(); }
    get src() { return this._src; }
  };
  ({ UnitView, EP_RING, GAME_HUD_TILES } = await import('../../public/js/render/units.js'));
  ({ UNIT, MODEL_VS_GAME } = await import('../../public/js/render/style.js'));
});
after(() => { globalThis.Image = prevImage; fake.restore(); });

const cam = () => presetCamera('normal', { width: 1280, height: 720 });
const view = (info = {}) => new UnitView(fakeViewCtx(fake.P, { cam }),
  { id: 1, side: 'ally', kind: 'op', defId: 'char_x', tier: 3, x: 5, y: 5, maxHp: 1000, dir: 'RIGHT', ...info });
const sample = (o = {}) => ({ x: 5, y: 5, hp: 1000, maxHp: 1000, sp: 0, spMax: 0, flags: 0, anim: 0, vx: 0, vy: 0, ...o });
const step = (v, s, t = 0, n = 2) => { v.sync(sample(s), t); for (let i = 0; i < n; i++) v.update(1 / 60, cam(), t + i / 60); };

test('an operator\'s meter: the game\'s sprites over the feet at the prefab place and size, the element\'s colour and icon', () => {
  const v = view();
  try {
    step(v, { el: 'erosion', elFill: 0.25, elUntil: 0, elDur: 0 });
    const r = v._elBar;
    assert.equal(r.root.visible, true);
    assert.ok(loaded.some(u => u === '/assets/ui/battle/ep/slider_ep_back.png'));
    // [CUSTOM 2026-12-17] (owner: "Make it Match with the game's size") the game's HUD unit (GAME_HUD_TILES of a tile)
    const k = v._modelS * GAME_HUD_TILES;
    const back = r.parts.back;
    // [CUSTOM 2026-11-25] × our models' measured enlargement over the game's (style.js MODEL_VS_GAME, 370 / 320)
    assert.ok(Math.abs(back.width - 54 * 1.2 * MODEL_VS_GAME * k) < 1e-6, 'ep_back 54 units × the slider\'s 1.2 × 370 / 320');
    assert.ok(Math.abs(back.position.y - (v._feetY - 28.6 * k)) < 1e-6, '28.6 units above the game\'s HP bar centre (the feet)');
    assert.ok(Math.abs(back.alpha - 0.784) < 1e-6);
    assert.equal(r.parts.color.tint, 0x3da1ff, 'erosion\'s elementColor (0.239, 0.631, 1)');
    assert.equal(r.parts.icon.texture.width, 15, 'the water icon');
    assert.equal(r.parts.fill.visible, true);
    assert.equal(r.parts.fill.mask, r.parts.fill._mask, 'a radial mask');
    assert.ok(r.parts.fill._key.startsWith('0.750|'), 'the fill shows the 元素值 left');
  } finally { v.destroy(); }
});

test('a hit plays the spread and the back fill trails the drop', () => {
  const v = view();
  try {
    step(v, { el: 'burn', elFill: 0, elUntil: 0, elDur: 0 }, 0);
    assert.equal(v._elBar.parts.hit.visible, false);
    step(v, { el: 'burn', elFill: 0.5, elUntil: 0, elDur: 0 }, 1, 1);
    const r = v._elBar;
    assert.equal(r.parts.hit.visible, true, 'ep_hit_spread on the hit');
    assert.equal(r.parts.hit.tint, 0xff4901, 'in burn\'s colour');
    assert.ok(r.ghost > 0.5 && r.ghost < 1, 'the back fill still shows more than is left');
    for (let i = 0; i < 90; i++) v.update(1 / 60, cam(), 2 + i / 60);
    assert.equal(r.parts.hit.visible, false, 'the spread is over');
    assert.ok(Math.abs(r.ghost - 0.5) < 1e-6, 'the back fill caught up');
  } finally { v.destroy(); }
});

test('an enemy\'s meter: the smaller plain disc, its break spread on the burst and epBreakColor while cooling', () => {
  const e = view({ side: 'enemy', kind: 'enemy', defId: 'enemy_x' });
  try {
    step(e, { hp: 500, el: 'apoptosis', elFill: 0.9, elUntil: 0, elDur: 0 }, 0);
    const r = e._elBar;
    assert.equal(r.parts.icon, undefined, 'no icon on an enemy');
    assert.equal(r.parts.color.tint, 0x7c7c7c, 'dark elementColor (0.486)');
    assert.equal(r.parts.hit.visible, false);
    step(e, { hp: 500, el: 'apoptosis', elFill: 1, elUntil: 10, elDur: 10 }, 0.5, 1);
    assert.equal(r.parts.hit.visible, true, 'ep_break_spread on the burst');
    assert.equal(r.parts.hint.visible, true);
    assert.equal(r.parts.color.tint, 0x1c1c1c, 'epBreakColor (0.110) while cooling');
    const k = e._modelS * GAME_HUD_TILES;
    assert.ok(Math.abs(r.parts.back.position.y - (e._feetY - EP_RING.enemy.y * k)) < 1e-6);
    // [CUSTOM 2026-12-17] (owner: "The teal circle is very big, compared to the meter") the tight-packed colour disc at the
    // 26.89 units its pixels cover (its 51 rect's middle), under the 51 back
    const sc = k * EP_RING.scale * MODEL_VS_GAME;
    assert.ok(Math.abs(r.parts.color.width - 26.887 * sc) < 1e-6);
    assert.ok(Math.abs(r.parts.back.width - 51 * sc) < 1e-6);
  } finally { e.destroy(); }
});

test('no gauge, no meter', () => {
  const v = view();
  try {
    step(v, { el: 'burn', elFill: 0.5, elUntil: 0, elDur: 0 }, 0);
    step(v, {}, 1);
    assert.equal(v._elBar.root.visible, false);
  } finally { v.destroy(); }
});

test('one game HUD unit: the design screen\'s pixel under the official battle camera, at the screen centre', async () => {
  const { presetCamera: pc } = await import('../../public/js/render/projection.js');
  const c = pc('normal', { width: 1920, height: 1080 });
  const p = c.unproject(960, 540, 0);
  assert.ok(Math.abs(1 / c.scaleAt(p.x, p.y, 0) - GAME_HUD_TILES) < 1e-5);
});
