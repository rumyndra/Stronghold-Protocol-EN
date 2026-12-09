// [CUSTOM] (owner's request 2026-11-19) the effect stack rule (render/ofx/player.js): in a crowded fight the oldest of
// STACK_MAX live copies of one prefab on one spot fades out; nothing else is touched
import test from 'node:test';
import assert from 'node:assert/strict';
import { OfxPlayer, STACK_FADE } from '../../public/js/render/ofx/player.js';

const pf = {}, other = {};
const copy = (p, x, y, t, o = {}) => ({ pf: p, dead: false, fade: -1, t, at0: [x, y], opts: { x, y, ...o } });
const stack = (list, p, opts) => OfxPlayer.prototype._stack.call({ list }, p, opts);

test('a fourth copy on the spot fades the oldest; the newer ones and other spots stay', () => {
  const a = copy(pf, 3, 7, 0.5), b = copy(pf, 3.1, 7, 0.3), c = copy(pf, 3, 7.1, 0.1), far = copy(pf, 5, 7, 0.9);
  stack([a, b, c, far], pf, { x: 3, y: 7 });
  assert.equal(a.fade, STACK_FADE);
  for (const it of [b, c, far]) assert.equal(it.fade, -1);
});

test('under STACK_MAX copies, other prefabs, loops and followed copies of another unit: nothing fades', () => {
  const a = copy(pf, 3, 7, 0.5), b = copy(pf, 3, 7, 0.3);
  stack([a, b], pf, { x: 3, y: 7 });
  assert.equal(a.fade, -1);
  const l = [copy(pf, 3, 7, 1, { loop: true }), copy(pf, 3, 7, 0.9, { loop: true }), copy(pf, 3, 7, 0.8, { loop: true }), copy(other, 3, 7, 0.7)];
  stack(l, pf, { x: 3, y: 7 });
  for (const it of l) assert.equal(it.fade, -1);
  const u1 = {}, u2 = {};
  const f = [copy(pf, 3, 7, 0.5, { follow: u1 }), copy(pf, 3, 7, 0.4, { follow: u1 }), copy(pf, 3, 7, 0.3, { follow: u1 })];
  stack(f, pf, { follow: u2 });
  for (const it of f) assert.equal(it.fade, -1);
  stack(f, pf, { follow: u1 });
  assert.equal(f[0].fade, STACK_FADE);
});

// ([CUSTOM 2026-12-06] no presets: the rule is one of 省电模式's)
test('the rule follows 设置「省电模式」 (public/js/graphics.js fxStacking): on with it, off without', async () => {
  const fs = await import('node:fs');
  const pl = fs.readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  assert.ok(pl.includes('if (this.stackRule && !opts.loop && this.list.length >= STACK_PEAK) this._stack(pf, opts);'));
  const app = fs.readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.equal(app.split('ofx.player.stackRule = gfxOf(settings).fxStacking === true;').length, 3);
  const { POWER_SAVER, gfxFeatures } = await import('../../public/js/graphics.js');
  assert.deepEqual([POWER_SAVER.on.gfx.fxStacking, POWER_SAVER.off.gfx.fxStacking], [true, false]);
  assert.deepEqual([gfxFeatures({ powerSaver: true }).fxStacking, gfxFeatures().fxStacking], [true, false]);
});
