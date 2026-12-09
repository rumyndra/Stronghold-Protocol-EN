// [CUSTOM 2026-11-28] (owner: "everytime click on a live 2d, the operator card opening the live2d art i think is what is
// causing a stutter") the animated illustration of a card is made ready before the tap (render/dynIllust.js
// warmDynIllust, from ui/operatorWarm.js), and the shared renderer is kept for minutes, not 20 s — a new WebGL context
// with its shaders and every texture uploaded again on nearly every open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { warmDynIllust } from '../../public/js/render/dynIllust.js';

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('warming uploads an illustration\'s textures once, before any card opens', async () => {
  const uploads = [];
  let renderers = 0;
  class Renderer { constructor() { renderers++; this.prepare = { upload: (o) => { uploads.push(o); return Promise.resolve(); } }; } destroy() {} }
  class Spine { constructor(d) { this.data = d; } destroy() { this.gone = true; } }
  const PIXI = { Renderer, spine: { Spine } };
  const data = { animations: [{ name: 'Idle' }] };
  const deps = { ensurePixi: async () => PIXI, loadSpineData: async () => data };
  const dyn = { skel: '/assets/local/dyn/illust/x/dyn_illust_x.skel' };
  assert.equal(await warmDynIllust(dyn, { deps }), true);
  assert.equal(await warmDynIllust(dyn, { deps }), true);
  assert.equal(uploads.length, 1);
  assert.ok(uploads[0] instanceof Spine && uploads[0].data === data && uploads[0].gone);
  assert.equal(renderers, 1);
  // a record without a skeleton, or a load that fails: nothing, never a throw
  assert.equal(await warmDynIllust(null, { deps }), false);
  assert.equal(await warmDynIllust({ skel: 'y.skel' }, { deps: { ...deps, loadSpineData: async () => { throw new Error('404'); } } }), false);
});

test('the shared renderer stays for minutes; the operator warm-up warms the card\'s illustration when they play', () => {
  const js = read('public/js/render/dynIllust.js');
  assert.match(js, /const IDLE_MS = 10 \* 60 \* 1000;/);
  const warm = read('public/js/ui/operatorWarm.js');
  assert.match(warm, /if \(liveArtOn\(settingsStore\.get\(\)\)\) \{/);
  // ([CUSTOM 2026-12-01] with the worker's switch: 画面预设 立绘后台绘制)
  assert.match(warm, /m\.warmDynIllust\(dyn\.dyn, \{ worker: settingsStore\.get\(\)\.gfx\?\.cpuThreads !== false \}\)/);
});

// [CUSTOM 2026-11-28] (owner: "theres some weird lines on rosmontis l2d") a page with premultiplied colour is told from a
// straight one by its half-transparent texels; (owner: "silverash alter's sword effect isn't lining up") a follower
// turns with its bone's matrix.
test('premultiplied atlas pages are recognised; a bone follower reads the bone matrix', async () => {
  const { looksPremultiplied } = await import('../../public/js/render/dynIllust.js');
  const page = (rgbOf) => { const d = new Uint8ClampedArray(4 * 400); for (let i = 0; i < 400; i++) { const a = 40 + (i % 150); const c = rgbOf(a); d.set([c, c, c, a], i * 4); } return d; };
  assert.equal(looksPremultiplied(page((a) => Math.round(a * 0.9))), true, 'colour never above alpha: premultiplied');
  assert.equal(looksPremultiplied(page(() => 230)), false, 'bright colour under low alpha: straight');
  assert.equal(looksPremultiplied(new Uint8ClampedArray(4 * 50)), false, 'too few half-transparent texels: left alone');
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../public/js/render/dynIllust.js', import.meta.url), 'utf8');
  assert.match(src, /const bm = f\.bone\.matrix; f\.h\.opts\.roll = \(yDown \? -1 : 1\) \* Math\.atan2\(bm \? bm\.b : f\.bone\.c, bm \? bm\.a : f\.bone\.a\)/);
  assert.match(src, /if \(b\.rot && st && st\.q\) \{ st\.q\[0\] = 0;/);
  assert.match(src, /await fixPmaPages\(PIXI, spineData\);[\s\S]*await fixPmaPages\(PIXI, spineData\);/);
});

// [CUSTOM 2026-11-28] (owner: "compare the normal art and the l2d art … reverse engineer the difference") the measured
// corrections: keyed by the animation's folder; 年 精英二 was 28 % too large
test('an animation that did not land on its picture is put back by its measured correction', async () => {
  const { dynFit, DYN_FIT } = await import('../../public/js/render/dynFit.js');
  const nian = dynFit({ skel: '/assets/local/dyn/illust/char_2014_nian_2/dyn_illust_char_2014_nian.skel' });
  assert.ok(nian && nian[0] > 1.2 && nian[0] < 1.35);
  assert.equal(dynFit({ skel: '/assets/local/dyn/illust/char_x_y/z.skel' }), null);
  assert.equal(dynFit(null), null);
  for (const [k, v] of Object.entries(DYN_FIT)) assert.ok(v.length === 3 && v[0] > 0.9 && v[0] < 1.35 && Math.abs(v[1]) < 0.2 && Math.abs(v[2]) < 0.2, k);
  const src = readFileSync(new URL('../../public/js/render/dynIllust.js', import.meta.url), 'utf8');
  assert.match(src, /sq = \{ x: r\.x \+ \(\(\(sq\.x - r\.x\) \/ r\.w - fx0\) \/ fs\) \* r\.w/);
});
