// [CUSTOM 2026-12-01] (owner: "Can you gpu skin it and move the remaining work for l2d to separate core as well? This
// keeps l2d off main core entirely") the animated illustrations drawn by a worker: the page's side (render/dynRemote.js)
// against a stand-in worker — which canvas is shown, the still picture's cue, the taps, giving the worker up —, the
// measuring both paths share (render/dynIllust.js measureDyn), and the wiring: the scene with the GPU skin
// (render/dynScene.js), the worker's PIXI without a document (render/dynWorker.js), the settings switch.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

// ---- a page: canvases, a worker that records what it is told ----
function fakePage() {
  const workers = [];
  class FakeWorker {
    constructor(url) { this.url = String(url); this.sent = []; this.dead = false; workers.push(this); }
    postMessage(m, transfer) { this.sent.push({ ...m, _transfer: (transfer || []).length }); }
    terminate() { this.dead = true; }
    say(m) { this.onmessage({ data: m }); }
    last(t) { return [...this.sent].reverse().find((m) => m.t === t); }
  }
  const el = (tag) => {
    const e = {
      tag, style: {}, attrs: {}, children: [], parent: null, listeners: {}, className: '',
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { c.remove?.(); c.parent = this; this.children.push(c); },
      insertBefore(c, ref) { c.remove?.(); c.parent = this; this.children.splice(this.children.indexOf(ref), 0, c); },
      remove() { if (this.parent) { this.parent.children = this.parent.children.filter((x) => x !== this); this.parent = null; } },
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
      removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); },
      click() { for (const f of this.listeners.click || []) f({}); },
      transferControlToOffscreen() { this.handed = true; return { offscreen: this }; },
    };
    return e;
  };
  const frames = [];
  const saved = {};
  const G = { Worker: FakeWorker, OffscreenCanvas: class {}, HTMLCanvasElement: class { transferControlToOffscreen() {} }, document: { createElement: el },
    requestAnimationFrame: (f) => { frames.push(f); return frames.length; }, cancelAnimationFrame: () => {} };
  for (const k of Object.keys(G)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: G[k], configurable: true, writable: true }); }
  return {
    workers, el, frames,
    pump(n = 1) { for (let i = 0; i < n; i++) { const f = frames.splice(0); for (const x of f) x(0); } },
    restore() { for (const k of Object.keys(G)) { if (saved[k]) Object.defineProperty(globalThis, k, saved[k]); else delete globalThis[k]; } },
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
// (one page for the file: the worker made by the first mount is kept between illustrations, as on a real page)
const page = fakePage();
after(() => page.restore());
const VIEW = { pw: 300, ph: 200, sx: 2, sy: 2, ox: 150, oy: 180, px: 40, ux: 0.01, uy: 0.01, x: 0, y: 0, w: 300, h: 200, sq: { x: 0, y: 0, w: 300 }, css: { left: '1px', top: '2px', width: '300px', height: '200px' } };

test('the page\'s side: one canvas handed over for the renderer, shown itself while one illustration is mounted; each illustration\'s own with two', async () => {
  {
    const { mountRemote, dynWorkerUsable, dynRemoteStats, DYN_WORKER } = await import('../../public/js/render/dynRemote.js');
    DYN_WORKER.enabled = true; DYN_WORKER.broken = false;
    assert.equal(dynWorkerUsable(), true);
    const host = page.el('span'), host2 = page.el('span');
    const lives = [];
    let view = VIEW;
    const measure = (v) => (v === view ? undefined : view);
    const p1 = mountRemote(host, { skel: 'a.skel', fx: 'a', camera: 5, secret: () => 1 }, { measure, interactive: true, onLive: (on) => lives.push(on) });
    await tick();
    const w = page.workers[0];
    assert.match(w.url, /\/public\/js\/render\/dynWorker\.js$/);
    assert.deepEqual([w.sent[0].t, w.sent[0]._transfer], ['init', 1], 'the renderer\'s canvas is handed over once, at the start');
    w.say({ t: 'ready', gl2: true });
    await tick();
    const mt = w.last('mount');
    assert.deepEqual([mt.id, mt._transfer, mt.dyn.skel, mt.dyn.fx, 'secret' in mt.dyn], [1, 1, 'a.skel', 'a', false], 'its own canvas goes with the mount; the record as plain data');
    assert.deepEqual(mt.view, { pw: 300, ph: 200, sx: 2, sy: 2, ox: 150, oy: 180, px: 40, ux: 0.01, uy: 0.01 }, 'the scene\'s part of the view');
    const canvas = host.children[0];
    assert.deepEqual([canvas.className, canvas.style.visibility, canvas.style.left, canvas.style.width, canvas.handed], ['dynart__canvas', 'hidden', '1px', '300px', true]);
    w.say({ t: 'mounted', id: 1, interact: true });
    const d1 = await p1;
    assert.deepEqual(dynRemoteStats(), { mounted: 1, worker: true, direct: null, broken: false, why: '' });
    // the worker has drawn a frame straight into its own canvas: that canvas takes the illustration's place
    w.say({ t: 'mode', direct: 1 });
    const gl = host.children[0];
    assert.notEqual(gl, canvas);
    assert.deepEqual([host.children.length, gl.className, gl.style.left, gl.style.width, gl.style.pointerEvents, canvas.style.display, gl.style.visibility], [2, 'dynart__canvas', '1px', '300px', 'auto', 'none', 'hidden']);
    // live: both shown, the place lets its still picture go
    w.say({ t: 'live', id: 1, on: true });
    assert.deepEqual([lives, gl.style.visibility, canvas.style.visibility], [[true], '', '']);
    // a tap on the shown canvas plays Interact — in the worker
    gl.click();
    assert.deepEqual(w.last('tap'), { t: 'tap', id: 1, _transfer: 0 });
    // the box moved: measured every PLACE_EVERY frames, the worker told only when it changed
    page.pump(1);
    const views0 = w.sent.filter((m) => m.t === 'view').length;
    view = { ...VIEW, pw: 320, css: { ...VIEW.css, width: '320px' } };
    page.pump(12);
    assert.equal(w.sent.filter((m) => m.t === 'view').length, views0 + 1);
    assert.deepEqual([w.last('view').view.pw, gl.style.width, canvas.style.width], [320, '320px', '320px']);
    // nothing of it visible any more: the worker hears null
    view = null;
    page.pump(12);
    assert.equal(w.last('view').view, null);
    view = VIEW;
    // a second illustration: each gets its own canvas once the worker has copied a frame into them
    const p2 = mountRemote(host2, { skel: 'b.skel', camera: 5 }, { measure: () => VIEW });
    await tick();
    w.say({ t: 'mounted', id: 2, interact: false });
    const d2 = await p2;
    assert.equal(host.children.includes(gl), true, 'not before the worker says so');
    w.say({ t: 'mode', direct: null });
    assert.deepEqual([host.children.length, host.children[0], canvas.style.display, gl.parent], [1, canvas, '', null]);
    // the first goes: the second alone → the renderer's canvas in ITS place
    d1(); d1();
    assert.deepEqual([w.last('unmount').id, host.children.length, lives], [1, 0, [true, false]]);
    w.say({ t: 'mode', direct: 2 });
    assert.deepEqual([host2.children[0], host2.children[1].style.display, gl.style.pointerEvents], [gl, 'none', 'none']);
    d2();
    assert.deepEqual([dynRemoteStats().mounted, gl.parent, w.dead], [0, null, false], 'the worker is kept for the next card (10 minutes)');
  }
});

// [CUSTOM 2026-12-02] (owner: "show nothing until its fully loaded" — "I like the doesn't play until it's ready")
test('ready ahead, kept, and nothing shown until it plays', async () => {
  const { warmRemote, bootDynWorker, DYN_WORKER } = await import('../../public/js/render/dynRemote.js');
  DYN_WORKER.enabled = true; DYN_WORKER.broken = false;
  bootDynWorker();
  const w = page.workers[0];
  assert.equal(page.workers.length, 1, 'one worker for the page');
  const wp = warmRemote({ skel: 'warm.skel', camera: 5 });
  await tick();
  const wm = w.last('warm');
  assert.equal(wm.dyn.skel, 'warm.skel');
  w.say({ t: 'warmed', seq: wm.seq, ok: true });
  assert.equal(await wp, true);
  // the worker's side, by its source: its clock at 0 until shown; the skeletons kept (the last used, by the device's
  // memory) and unloaded beyond them; the warm draws a whole scene once off screen; a ready one is shown at its first frame
  const src = read('public/js/render/dynWorker.js');
  assert.match(src, /sc\.update\(inst\.live \? dt : 0, perfOn\);/);
  assert.doesNotMatch(src, /capture\(|holdState/, 'no recorded first frame, no random numbers of its own');
  assert.match(src, /const KEEP = \(self\.navigator && self\.navigator\.deviceMemory >= 8\) \? 6 : 3;/);
  assert.match(src, /for \(const e of idle\.slice\(KEEP\)\) unload\(e\);/);
  assert.match(src, /for \(let i = 0; i < 2; i\+\+\) \{ sc\.update\(1 \/ 60\); sc\.draw\(s\.renderer, rt\); \}/);
  assert.match(src, /if \(!inst\.live && inst\.instant && !sc\.fxWait\) setLive\(inst, true\);/);
  // the place: the still picture never under an animation (held from the first paint until it plays or fails — [CUSTOM 2026-12-15] no time limit)
  const art = read('public/js/ui/dynArt.js'), css = read('public/css/components.css');
  assert.match(art, /useLayoutEffect\(\(\) => \{\n    const parent = host\.current\?\.parentElement;\n    if \(!parent \|\| !key\) return undefined;\n    parent\.setAttribute\('data-dyn-hold', ''\);/);
  assert.match(css, /\[data-dyn-hold\] > :not\(\.dynart\) \{ visibility: hidden; \}/);
  // (the first frames a device recorded in r664 are dropped)
  assert.match(read('public/js/render/dynIllust.js'), /globalThis\.indexedDB\?\.deleteDatabase\?\.\('sp-dyn-first-frames'\)/);
  // the operator detail gets its neighbours ready; the list starts the worker and readies a pressed card
  assert.match(read('public/js/screens/loadoutDetail.js'), /warmLiveArt\(chessDynArt\(m, c, \{ golden: true, skin: chosenSkin\(c\.charId, skins\), local: data\.get\('local'\) \}\)\)/);
  const list = read('public/js/screens/loadout.js');
  assert.match(list, /useEffect\(\(\) => \{ if \(tab === 'loadout'\) bootLiveArt\(\); \}, \[tab\]\);/);
  assert.match(list, /onPointerDown=\$\{onPick \? \(e\) => \{ if \(!e\.target\.closest\?\.\('button, select, input, \.lo-op__rail'\)\) warmLiveArt\(/);
});

test('a mount the worker cannot do rejects (the page then draws it); a worker that fails is given up for good', async () => {
  {
    const { mountRemote, dynWorkerUsable, dynRemoteStats, DYN_WORKER } = await import('../../public/js/render/dynRemote.js');
    const host = page.el('span');
    const p1 = mountRemote(host, { skel: 'x.skel', camera: 5 }, { measure: () => VIEW });
    await tick();
    const w = page.workers[0];
    assert.equal(page.workers.length, 1, 'the same worker as before');
    w.say({ t: 'fail', id: w.last('mount').id, error: 'bad spine data' });
    await assert.rejects(p1, /bad spine data/);
    assert.equal(host.children.length, 0, 'its canvas is taken away again');
    assert.equal(dynWorkerUsable(), true, 'one illustration failing is not the worker failing');
    // a mounted one whose frame fails later: its still picture again, and the caller is told (the page draws it)
    const lives = [];
    let lost = 0;
    const p2 = mountRemote(host, { skel: 'y.skel', camera: 5 }, { measure: () => VIEW, onLive: (on) => lives.push(on), onLost: () => lost++ });
    await tick();
    const id2 = w.last('mount').id;
    w.say({ t: 'mounted', id: id2 });
    const d2 = await p2;
    w.say({ t: 'live', id: id2, on: true });
    w.say({ t: 'fail', id: id2, error: 'TypeError: x\n at frame' });
    assert.deepEqual([lives, host.children.length, lost], [[true, false], 0, 1]);
    d2();
    assert.equal(lost, 1, 'the caller\'s own dispose is not a loss');
    assert.equal(dynWorkerUsable(), true, 'one illustration\'s frame failing is not the worker failing');
    const { PERF } = await import('../../public/js/render/perfStats.js');
    assert.equal(PERF.l2x, 'frame: TypeError: x', 'the frame meter says why');
    // the watch: something of an illustration is on screen and the worker shows nothing — given up, the caller told
    DYN_WORKER.watchMs = 5;
    const pw = mountRemote(host, { skel: 'w.skel', camera: 5 }, { measure: () => VIEW, onLost: () => lost++ });
    await tick();
    w.say({ t: 'mounted', id: w.last('mount').id });
    await pw;
    w.say({ t: 'tock' });   // (whatever tick was under way is answered)
    const ticks0 = w.sent.filter((m) => m.t === 'tick').length;
    page.pump(1);
    assert.equal(w.sent.filter((m) => m.t === 'tick').length, ticks0 + 1, 'a tick a frame of the page (the worker\'s frames run on it when its own callback does not come)');
    page.pump(3);
    assert.equal(w.sent.filter((m) => m.t === 'tick').length, ticks0 + 1, 'the next one only when the worker answered');
    w.say({ t: 'tock', n: 0 });
    page.pump(1);
    assert.equal(w.sent.filter((m) => m.t === 'tick').length, ticks0 + 2);
    // pictures are being drawn (the count moves): slow is not broken
    await new Promise((r) => setTimeout(r, 12));
    w.say({ t: 'tock', n: 3 });
    page.pump(1);
    assert.equal(DYN_WORKER.broken, false);
    // … the count stands still
    await new Promise((r) => setTimeout(r, 12));
    w.say({ t: 'tock', n: 3 });
    page.pump(1);
    assert.deepEqual([DYN_WORKER.broken, DYN_WORKER.why, lost, w.dead, PERF.l2x], [true, 'no picture from the worker', 2, true, 'no picture from the worker']);
    DYN_WORKER.broken = false; DYN_WORKER.watchMs = 6000;
    // the worker itself: a script error → off for the page's life, what waits for it fails (and is not "lost": its
    // mount rejects — the caller draws it once, not twice)
    const p3 = mountRemote(host, { skel: 'z.skel', camera: 5 }, { measure: () => VIEW, onLost: () => lost++ });
    await tick();
    const w2 = page.workers[1];
    w2.say({ t: 'ready', gl2: true });
    await tick();
    w2.onerror({ message: 'importScripts failed' });
    await assert.rejects(p3);
    assert.equal(lost, 2);
    assert.deepEqual([dynWorkerUsable(), DYN_WORKER.broken, w2.dead, dynRemoteStats().worker], [false, true, true, false]);
    await assert.rejects(mountRemote(host, { skel: 'z.skel', camera: 5 }, { measure: () => VIEW }), /no worker: importScripts failed/);
    assert.equal(page.workers.length, 2, 'no further worker is started');
    // a worker without WebGL 2 is no use either
    DYN_WORKER.broken = false;
    const p4 = mountRemote(host, { skel: 'z.skel', camera: 5 }, { measure: () => VIEW });
    await tick();
    page.workers[page.workers.length - 1].say({ t: 'ready', gl2: false });
    await assert.rejects(p4, /WebGL 2/);
    assert.equal(DYN_WORKER.broken, true);
    // the switch
    DYN_WORKER.broken = false; DYN_WORKER.enabled = false;
    assert.equal(dynWorkerUsable(), false);
    DYN_WORKER.enabled = true;
    assert.equal(dynWorkerUsable(), true);
    const W0 = globalThis.Worker;
    globalThis.Worker = undefined;
    assert.equal(dynWorkerUsable(), false, 'no Worker / OffscreenCanvas (Node, an old browser): the page draws');
    globalThis.Worker = W0;
  }
});

test('measureDyn: the visible part of the animated square, the canvas\' place, the scene\'s numbers', async () => {
  const { measureDyn, dynBox } = await import('../../public/js/render/dynIllust.js');
  const rect = (x, y, w, h) => ({ getBoundingClientRect: () => ({ left: x, top: y, width: w, height: h }), offsetWidth: w, offsetHeight: h });
  const dyn = { camera: 5, unit: 0.01, pos: [1, -2], scale: [1, 1], max: [10, 10] };
  const box = dynBox(dyn, [0, 0, 10, 10]);
  assert.deepEqual(box, { left: 0, top: 0, width: 1, height: 1 });
  const el = rect(100, 50, 400, 400), clip = rect(100, 50, 400, 300);
  const saved = { w: globalThis.innerWidth, h: globalThis.innerHeight, d: globalThis.devicePixelRatio };
  globalThis.innerWidth = 1000; globalThis.innerHeight = 800; globalThis.devicePixelRatio = 1;
  try {
    const v = measureDyn(el, clip, box, null, dyn, null);
    assert.deepEqual([v.x, v.y, v.w, v.h, v.pw, v.ph, v.res], [100, 50, 400, 300, 400, 300, 1], 'cut by the clipping ancestor');
    assert.deepEqual(v.css, { left: '0px', top: '0px', width: '400px', height: '300px' });
    // 400 px for 2 × 5 world units: 40 px a unit; a skeleton px is 0.01 units; the origin at the square's centre + pos
    assert.deepEqual([v.px, v.sx, v.sy, v.ox, v.oy, v.ux, v.uy].map((n) => +n.toFixed(6)), [40, 0.4, 0.4, 240, 280, 0.01, 0.01]);
    assert.equal(measureDyn(el, clip, box, null, dyn, v), undefined, 'the same view: nothing to do');
    assert.equal(measureDyn(el, rect(900, 900, 10, 10), box, null, dyn, v), null, 'nothing of it inside the clip');
    assert.equal(measureDyn(el, rect(900, 900, 10, 10), box, null, dyn, null), undefined, 'and it had none before');
    const moved = measureDyn(rect(110, 50, 400, 400), clip, box, null, dyn, v);
    assert.deepEqual([moved.x, moved.w, moved.css.left], [110, 390, '0px']);
  } finally { globalThis.innerWidth = saved.w; globalThis.innerHeight = saved.h; globalThis.devicePixelRatio = saved.d; }
});

test('wired: the worker first and the page as the fallback; the scene with the GPU skin; PIXI without a document; the switch', () => {
  const dyn = read('public/js/render/dynIllust.js'), scene = read('public/js/render/dynScene.js'), worker = read('public/js/render/dynWorker.js');
  // mountDynIllust / warmDynIllust: the worker when it can, else (or after it failed) the page's own drawing below
  assert.match(dyn, /if \(worker && !deps\.ensurePixi && !deps\.loadSpineData && dynWorkerUsable\(\)\) \{\s*try \{[\s\S]{0,900}cur = await mountRemote\(el, dyn, \{ measure: \(v\) => measureDyn\(el, clipEl0, box, fit, dyn, v\), interactive, onLive, onLost, gpu \}\);\s*return \(\) => \{ gone = true; cur\?\.\(\); cur = null; \};\s*\} catch \(e\) \{ console\.warn\('\[dyn illust\] worker', e\); \}\s*\}\s*return mountPage\(el, dyn, \{ clip, interactive, onLive, deps \}, box, fit\);/);
  // (the worker loses one later: the page's drawing takes its place)
  assert.match(dyn, /const onLost = \(\) => \{\s*if \(gone\) return;\s*cur = null;\s*mountPage\(el, dyn, \{ clip, interactive, onLive, deps \}, box, fit\)\.then\(\(d\) => \{ if \(gone\) d\(\); else cur = d; \}\)/);
  assert.match(worker, /else if \(m\.t === 'tick'\) \{ try \{ pageTick\(\); \} finally \{ post\(\{ t: 'tock', n: drawnFrames \}\); \} \}/);
  assert.match(worker, /try \{ if \(inst\.scene\.view\) drawnFrames\+\+; frame\(inst, dt, direct\);/);
  assert.match(worker, /if \(t - rafAt < 100\) return;/);
  assert.match(read('public/js/render/perfHud.js'), /L2D {2}worker off: \$\{String\(this\.l2x\)\.slice\(0, 60\)\}/);
  assert.match(dyn, /if \(worker && !deps\.ensurePixi && !deps\.loadSpineData && dynWorkerUsable\(\) && await warmRemote\(dyn\)\) return true;/);
  assert.match(dyn, /const next = measureDyn\(el, clipEl, box, fit, dyn, view\);/, 'the page\'s own drawing measures with the same function');
  // the scene: the GPU skin with the clips' masks and the parts; a pose it cannot draw is pixi-spine's, parts and all
  assert.match(scene, /const gs = o\.gpu \? attachGpuSkin\(PIXI, spine, \{ clip: true, seps, bias: DYN_LOD_BIAS\.v \}\) : null;/);
  assert.match(scene, /for \(const sl of spine\.skeleton\.slots\) if \(sep\.has\(sl\.data\.name\)\) seps\.add\(sl\.data\.index\);/);
  assert.match(scene, /const gpu = !!\(gs && gs\.on\);/);
  assert.match(scene, /if \(gpu\) gs\.part = parts\[i\]\.k;/);
  assert.doesNotMatch(scene, /document\.|window\./, 'no page in the scene');
  // the worker: classic scripts, canvases and images of a thread without a document, no DOM plugins
  assert.match(worker, /importScripts\('\/vendor\/pixi\.min\.js', '\/vendor\/pixi-spine\.js'\);/);
  assert.match(worker, /createCanvas: \(w, h\) => new OffscreenCanvas\(w \| 0 \|\| 1, h \| 0 \|\| 1\),/);
  assert.match(worker, /X\.extensions\.remove\(X\.AccessibilityManager, X\.EventSystem\);/);
  assert.match(worker, /new X\.ImageBitmapResource\(source, \{ autoLoad: false, alphaMode: options\?\.alphaMode \}\)/);
  assert.match(worker, /gpu: m\.gpu !== false && s\.renderer\.context\.webGLVersion === 2,/);
  assert.match(worker, /const direct = list\.size === 1;/);
  assert.match(worker, /if \(directId !== modePosted\) \{ modePosted = directId; post\(\{ t: 'mode', direct: directId \}\); \}/);
  assert.doesNotMatch(worker, /document\./);
  // the atlas pages' premultiplied check reads the page on an OffscreenCanvas there
  assert.match(read('public/js/render/dynPma.js'), /typeof OffscreenCanvas !== 'undefined' \? new OffscreenCanvas\(PMA_SIDE, PMA_SIDE\) : null;/);
  // ([CUSTOM 2026-12-05] (owner: "one toggle for CPU Multi-Threading")) the switch: 画面预设 CPU多线程, on in every preset; the places that mount and warm pass it
  const gfx = read('public/js/graphics.js');
  assert.match(gfx, /cpuThreads: Object\.freeze\(\[false, true\]\)/);
  // ([CUSTOM 2026-12-06] no presets any more: on unless switched off — graphics.js gfxFeatures)
  assert.match(gfx, /export function gfxFeatures\(\{ powerSaver = false, hudAnim = true, gpuAccel = true, cpuThreads = true, liteFx = false \} = \{\}\)/);
  assert.match(read('public/js/ui/dynArt.js'), /onLive: mark, worker: settingsStore\.get\(\)\.gfx\?\.cpuThreads !== false, gpu: settingsStore\.get\(\)\.gfx\?\.gpuAccel !== false \}\)/);
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) assert.match(read(`public/i18n/${lang}.json`), /"CPU多线程": "[^"]+"/, lang);
  // the frame meter: the worker's own times beside the page's
  assert.match(read('public/js/render/dynRemote.js'), /if \(m\.t === 'perf'\) \{ PERF\.l2w = \[m\.pose, m\.fx, m\.draw, m\.n\]; return; \}/);
  assert.match(read('public/js/render/perfHud.js'), /worker: pose \$\{d1\(this\.l2w\[0\]\)\}/);
});
