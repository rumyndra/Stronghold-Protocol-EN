// render/dynWorker.js — [CUSTOM 2026-12-01] (owner: "Can you gpu skin it and move the remaining work for l2d to separate
// core as well? This keeps l2d off main core entirely") the animated illustrations' worker: every illustration on the
// page is posed, its effect layers run and its picture drawn HERE, on another thread, with its own WebGL context. The page
// (render/dynRemote.js) only says where each canvas sits and passes the taps on.
//
// A classic worker: PIXI and pixi-spine are classic scripts (importScripts); the client's modules come by import().
//
// The canvases (OffscreenCanvas, handed over by the page):
//   - `gl`, once: the renderer's own. While exactly one illustration is mounted the page shows this very canvas in its
//     place ("direct": nothing is copied — the page's rule since 2026-11-29);
//   - one per illustration: with two or more mounted each frame is copied from the renderer's canvas into it (2D).
//
// Messages in:  { t: 'init', gl } · { t: 'mount', id, dyn, canvas, view } · { t: 'view', id, view } · { t: 'tap', id }
//               · { t: 'unmount', id } · { t: 'warm', dyn } · { t: 'perf', on } · { t: 'tick' } (a frame of the page)
//               · the picture check (a dev page): mount's `seed` / `paused`, { t: 'step', id, dts, seq } → { t: 'stepped', … }
// Messages out: { t: 'ready', gl2 } | { t: 'broken', error } · { t: 'mounted', id, interact } | { t: 'fail', id, error }
//               · { t: 'live', id, on } · { t: 'mode', direct: id | null } · { t: 'perf', pose, fx, draw, n } · { t: 'tock', n }
//
// `view` is render/dynIllust.js measureDyn's numbers (pw, ph, sx, sy, ox, oy, px, ux, uy) or null (nothing visible).

/* global importScripts */

const FRAME_MS = 1000 / 60;
/** (render/dynIllust.js: frames on time before an animation is shown; the waits) */
const SETTLE_FRAMES = 4, SETTLE_DT = 0.05, SETTLE_MAX_MS = 1200, FX_WAIT_MS = 4000;  // FX_WAIT_MS: getting one ready ahead only
const post = (m, transfer) => self.postMessage(m, transfer || []);
const errText = (e) => String((e && (e.stack || e.message)) || e).slice(0, 600);
const now = () => performance.now();

let P = null, mods = null, S = null;   // PIXI; { createDynScene, fixPmaPages }; { renderer, lib }
let glCanvas = null;
const list = new Map();                // id → inst
let raf = 0, last = 0, modePosted, perfOn = false;
const perf = { pose: 0, fx: 0, draw: 0, n: 0, at: 0 };
let stepping = false;                  // (the picture check drives the frames itself)

/** PIXI for a thread without a document: canvases are OffscreenCanvas, images are ImageBitmap, no DOM plugins. */
function workerPixi() {
  importScripts('/vendor/pixi.min.js', '/vendor/pixi-spine.js');
  const X = self.PIXI;
  if (!X || !X.spine) throw new Error('PIXI / pixi-spine unavailable');
  const base = X.settings.ADAPTER;
  X.settings.ADAPTER = {
    ...base,
    createCanvas: (w, h) => new OffscreenCanvas(w | 0 || 1, h | 0 || 1),
    getCanvasRenderingContext2D: () => self.OffscreenCanvasRenderingContext2D,
    getWebGLRenderingContext: () => self.WebGLRenderingContext,
    getNavigator: () => self.navigator,
    getBaseUrl: () => self.location.href,
    getFontFaceSet: () => self.fonts || null,
    fetch: (url, options) => self.fetch(url, options),
  };
  // (the accessibility layer and the event system build DOM nodes / listen on the document: neither has a use here)
  try { X.extensions.remove(X.AccessibilityManager, X.EventSystem); } catch { /* another build of PIXI */ }
  // a texture named by its URL: PIXI would make an <img>; here the file is fetched and decoded as an ImageBitmap
  const from = X.BaseTexture.from;
  X.BaseTexture.from = function fromInWorker(source, options) {
    if (typeof source !== 'string' || !X.ImageBitmapResource) return from.apply(this, arguments);
    const res = new X.ImageBitmapResource(source, { autoLoad: false, alphaMode: options?.alphaMode });
    const bt = new X.BaseTexture(res, options);
    Promise.resolve().then(() => res.load()).catch(() => { try { bt.emit('error', bt); } catch { /* gone */ } });
    return bt;
  };
  try { X.Assets.setPreferences({ preferWorkers: false }); } catch { /* an older Assets */ }
  return X;
}

const boot = (async () => {
  P = workerPixi();
  const [pixi, scene, pma] = await Promise.all([import('./app/pixi.js'), import('./dynScene.js'), import('./dynPma.js')]);
  await pixi.ensurePixi();   // (PIXI is here: the client's corrections to it and to pixi-spine are installed)
  mods = { createDynScene: scene.createDynScene, fixPmaPages: pma.fixPmaPages, DYN_FX_BASE: scene.DYN_FX_BASE };
})();

function renderer() {
  if (S) return S;
  if (!glCanvas) throw new Error('no canvas');
  const r = new P.Renderer({ view: glCanvas, width: 16, height: 16, backgroundAlpha: 0, antialias: true, resolution: 1, powerPreference: 'low-power' });
  S = { renderer: r, lib: null };
  return S;
}

// ---- the skeletons kept ------------------------------------------------------------------------------------------
//
// [CUSTOM 2026-12-02] (owner: "is there no way for l2d to just play smoothly without this art transition") an
// illustration that was got ready ahead (`warm`: its skeleton parsed, a scene of it built and drawn once off screen —
// every texture uploaded with its mipmaps, every shader compiled, its effect layers prepared) is shown from its first
// frame when it is mounted (`instant`: no settling — nothing is left to come late); one mounted cold waits as before
// (SETTLE_FRAMES on time) and is ready from then on. Kept: every skeleton mounted, and the KEEP last used of the rest —
// an older one is unloaded (its pages off the GPU, its files out of PIXI's caches; it was all kept for the worker's life
// before, a page of art per operator looked at).
const KEEP = (self.navigator && self.navigator.deviceMemory >= 8) ? 6 : 3;
const kept = new Map();   // skel → { dyn, p: Promise<spineData>, users, at, ready, warming }
const going = new Map();  // skel → the unload under way (a new load waits for it: PIXI frees an asset a moment later)

async function spineDataOf(dyn) {
  const g = going.get(dyn.skel);
  if (g) await g;
  const res = await P.Assets.load(dyn.skel);
  const data = res && (res.spineData || res);
  if (!data || !Array.isArray(data.animations)) throw new Error(`bad spine data: ${dyn.skel}`);
  await mods.fixPmaPages(P, data);
  return data;
}

function keptOf(dyn) {
  let e = kept.get(dyn.skel);
  if (!e) {
    e = { dyn, p: spineDataOf(dyn), users: 0, at: now(), ready: false, warming: null };
    kept.set(dyn.skel, e);
    e.p.catch(() => { if (kept.get(dyn.skel) === e) kept.delete(dyn.skel); });
  }
  e.at = now();
  return e;
}

/** Unload the skeletons beyond the KEEP last used that nothing shows. */
function trim() {
  const idle = [...kept.values()].filter((e) => !e.users && !e.warming).sort((a, b) => b.at - a.at);
  for (const e of idle.slice(KEEP)) unload(e);
}

function unload(e) {
  const dyn = e.dyn, skel = dyn.skel;
  kept.delete(skel);
  const done = e.p.then((data) => {
    // (the pages' textures off the GPU — the premultiplied ones carry a bitmap of their own: dynPma.js)
    const pages = new Set();
    for (const skin of data.skins || []) for (const per of skin.attachments || []) for (const k of Object.keys(per || {})) { const bt = per[k]?.region?.texture?.baseTexture; if (bt) pages.add(bt); }
    for (const bt of pages) { try { const b = bt.resource && (bt.resource.bitmap || bt.resource.source); bt.destroy(); if (b && typeof b.close === 'function') b.close(); } catch { /* gone */ } }
    const atlas = (typeof dyn.atlas === 'string' && dyn.atlas) || skel.replace(/\.skel$/, '.atlas');
    const files = Array.isArray(dyn.textures) && dyn.textures.length ? dyn.textures : [skel.replace(/\.skel$/, '.png')];
    const all = [P.Assets.unload(skel), P.Assets.unload(atlas)];
    // (the pages came through the loader itself — the atlas parser: assets.js unloadSpineData has the story)
    for (const u of files) { try { all.push(P.Assets.loader.unload(u)); } catch { /* not loaded */ } }
    return Promise.all(all.map((x) => Promise.resolve(x).catch(() => {})));
  }, () => {}).finally(() => { if (going.get(skel) === done) going.delete(skel); });
  going.set(skel, done);
}

/** Get an illustration ready: parsed, and a scene of it built and drawn once off screen (see above). */
async function warm(dyn) {
  if (!dyn || typeof dyn.skel !== 'string') return;
  const s = renderer();
  const e = keptOf(dyn);
  const data = await e.p;
  if (e.ready) return;
  if (!e.warming) {
    e.warming = (async () => {
      const sc = mods.createDynScene(P, s, dyn, data, { gpu: s.renderer.context.webGLVersion === 2, isLive: () => false });
      const rt = P.RenderTexture.create({ width: 64, height: 64 });
      try {
        sc.setView({ pw: 64, ph: 64, sx: 0.03, sy: 0.03, ox: 32, oy: 48, px: 3, ux: 1, uy: 1 });
        for (const t0 = now(); sc.fxWait && now() - t0 < FX_WAIT_MS;) await new Promise((r) => setTimeout(r, 30));
        // (two frames: the second draws what the first set going — the effect layers' first particles)
        for (let i = 0; i < 2; i++) { sc.update(1 / 60); sc.draw(s.renderer, rt); }
        e.ready = true;
      } finally {
        try { sc.destroy(); } catch { /* gone */ }
        try { rt.destroy(true); } catch { /* gone */ }
        e.warming = null;
      }
    })();
  }
  try { await e.warming; } finally { trim(); }
}

async function mount(m) {
  const s = renderer();
  const e = keptOf(m.dyn);
  e.users++;
  let data;
  try { data = await e.p; if (e.warming) await e.warming.catch(() => {}); } catch (err) { e.users--; throw err; }
  if (m.gone) { e.users--; e.at = now(); trim(); return; }   // (unmounted while it loaded)
  // (the picture check: the same random numbers as its other drawing, and no frame but the ones it asks for)
  if (m.seed != null) { let k = m.seed >>> 0; Math.random = () => { k = (k + 0x6D2B79F5) >>> 0; let t = k; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  if (m.paused) stepping = true;
  const inst = { id: m.id, dyn: m.dyn, canvas: m.canvas || null, ctx: null, scene: null, live: false, drawn: 0, total: 0, dead: false, kept: e, instant: e.ready && !m.paused };
  inst.scene = mods.createDynScene(P, s, m.dyn, data, {
    gpu: m.gpu !== false && s.renderer.context.webGLVersion === 2,
    isLive: () => inst.live,
    onFx: () => { inst.drawn = 0; inst.total = 0; },
  });
  inst.scene.setView(m.view);
  list.set(m.id, inst);
  post({ t: 'mounted', id: m.id, interact: inst.scene.hasInteract, gpu: !!inst.scene.gs });
  start();
}

function setLive(inst, on) {
  if (inst.live === on) return;
  inst.live = on;
  if (!on) { inst.drawn = 0; inst.total = 0; }
  post({ t: 'live', id: inst.id, on, instant: !!(on && inst.instant) });
  if (on && inst.kept) inst.kept.ready = true;   // (settled once: everything of it is on the GPU — the next mount is instant)
}

function unmount(id) {
  const inst = list.get(id);
  if (!inst) return;
  inst.dead = true;
  list.delete(id);
  try { inst.scene.destroy(); } catch { /* gone */ }
  if (inst.kept) { inst.kept.users--; inst.kept.at = now(); trim(); }
}

/** One frame of one illustration. `direct`: the renderer's canvas is the picture shown. */
function frame(inst, dt, direct) {
  const sc = inst.scene, view = sc.view;
  if (!view) { setLive(inst, false); return; }
  // ([CUSTOM 2026-12-02] (owner: "I like the doesn't play until it's ready") until it is shown its clock stands at 0:
  // it appears at the beginning of its clip — with its effect layers' — and moves from there)
  sc.update(inst.live ? dt : 0, perfOn);
  const t0 = perfOn ? now() : 0;
  const r = S.renderer;
  // (direct: the renderer is exactly the picture's size — its canvas is what is shown; copying: it only grows)
  if (direct) { if (r.width !== view.pw || r.height !== view.ph) r.resize(view.pw, view.ph); }
  else if (r.width < view.pw || r.height < view.ph) r.resize(Math.max(r.width, view.pw), Math.max(r.height, view.ph));
  sc.draw(r);
  if (!direct && inst.canvas) {
    const c = inst.canvas;
    if (c.width !== view.pw) c.width = view.pw;
    if (c.height !== view.ph) c.height = view.ph;
    const ctx = inst.ctx || (inst.ctx = c.getContext('2d'));
    ctx.clearRect(0, 0, view.pw, view.ph);
    ctx.drawImage(r.view, 0, 0, view.pw, view.ph, 0, 0, view.pw, view.ph);
  }
  if (perfOn) { perf.pose += sc.tp; perf.fx += sc.tf; perf.draw += now() - t0; }
  // (the first frames after a load come late — textures uploading, the first shader compiles: it is shown once
  // SETTLE_FRAMES frames in a row came on time; [CUSTOM 2026-12-15] (owner: "nothing shows until l2d is fully loaded")
  // an illustration with effect layers waits for all of them (or their failure), with no time limit)
  // ([CUSTOM 2026-12-02] got ready ahead: shown from its first frame drawn with its effect layers)
  if (!inst.live && inst.instant && !sc.fxWait) setLive(inst, true);
  if (!inst.live) {
    if (!inst.total) inst.total = now();
    inst.drawn = dt > 0 && dt < SETTLE_DT ? inst.drawn + 1 : 0;
    const waited = now() - inst.total;
    if (!sc.fxWait && (inst.drawn >= SETTLE_FRAMES || waited >= SETTLE_MAX_MS)) setLive(inst, true);
  }
}

let drawnFrames = 0;   // (pictures drawn since the start: the page's watch — dynRemote.js)
function frames(dt) {
  const direct = list.size === 1;
  let directId = null;
  for (const inst of [...list.values()]) {
    if (inst.dead) continue;
    try { if (inst.scene.view) drawnFrames++; frame(inst, dt, direct); if (direct) directId = inst.id; }
    catch (e) { unmount(inst.id); post({ t: 'fail', id: inst.id, error: errText(e) }); }
  }
  // (the page puts the renderer's canvas in the lone illustration's place — or takes it out — once a frame of that
  // kind has been drawn)
  if (directId !== modePosted) { modePosted = directId; post({ t: 'mode', direct: directId }); }
}

/**
 * A frame. Its clock is the worker's own frame callback — and the page's (`tick` messages, one a frame of the page) when
 * that one does not come: a browser may hold a worker's frame callbacks back while none of its canvases is shown, and
 * an illustration is not shown before its first frames are drawn.
 */
let rafAt = 0;
function tick(t) {
  raf = 0;
  if (!list.size || stepping) return;
  rafAt = now();
  raf = requestFrame(tick);
  frameAt(t);
}
function pageTick() {
  if (!list.size || stepping) return;
  const t = now();
  if (t - rafAt < 100) return;   // (its own callback is running)
  frameAt(t);
}
function frameAt(t) {
  if (t - last < FRAME_MS - 1.5) return;
  const dt = Math.min(0.1, last ? (t - last) / 1000 : 0);
  last = t;
  frames(dt);
  if (perfOn) {
    perf.n++;
    if (t - perf.at >= 500) {
      const n = Math.max(1, perf.n);
      post({ t: 'perf', pose: perf.pose / n, fx: perf.fx / n, draw: perf.draw / n, n: list.size });
      perf.pose = perf.fx = perf.draw = 0; perf.n = 0; perf.at = t;
    }
  }
}
const requestFrame = (f) => (typeof self.requestAnimationFrame === 'function' ? self.requestAnimationFrame(f) : setTimeout(() => f(now()), FRAME_MS));
function start() { if (!raf && list.size && !stepping) { last = 0; raf = requestFrame(tick); } }

/**
 * The picture check (a dev page): frames of exactly `dts` seconds, then the renderer's pixels of illustration `id`
 * (RGBA, bottom row first) — the worker's own frame loop stands still from the first step on.
 */
function step(m) {
  stepping = true;
  const inst = list.get(m.id);
  if (!inst) { post({ t: 'stepped', seq: m.seq, error: 'not mounted' }); return; }
  for (const dt of m.dts || []) frame(inst, dt, true);
  const view = inst.scene.view, r = S.renderer, gl = r.gl;
  const px = new Uint8Array(view.pw * view.ph * 4);
  r.framebuffer.bind(null);
  gl.readPixels(0, 0, view.pw, view.ph, gl.RGBA, gl.UNSIGNED_BYTE, px);
  post({ t: 'stepped', seq: m.seq, w: view.pw, h: view.ph, px, fxWait: inst.scene.fxWait, gpu: !!(inst.scene.gs && inst.scene.gs.on), stats: inst.scene.stats() }, [px.buffer]);
}

// Messages are handled in the order they come; a mount (it loads files) does not hold the others back — what comes
// for it meanwhile is kept on its message: a newer view, or that it is gone.
const pending = new Map();   // id → the mount message still loading
async function handle(m) {
  if (m.t === 'init') {
    glCanvas = m.gl;
    try { await boot; const s = renderer(); post({ t: 'ready', gl2: s.renderer.context.webGLVersion === 2 }); }
    catch (e) { post({ t: 'broken', error: errText(e) }); }
    return;
  }
  await boot;
  if (m.t === 'mount') {
    pending.set(m.id, m);
    mount(m).catch((e) => post({ t: 'fail', id: m.id, error: errText(e) })).finally(() => pending.delete(m.id));
  } else if (m.t === 'view') {
    const inst = list.get(m.id), p = pending.get(m.id);
    if (inst) inst.scene.setView(m.view); else if (p) p.view = m.view;
  } else if (m.t === 'tap') { const inst = list.get(m.id); if (inst) inst.scene.tap(); }
  else if (m.t === 'unmount') { const p = pending.get(m.id); if (p) p.gone = true; unmount(m.id); }
  else if (m.t === 'warm') warm(m.dyn).then(() => true, () => false).then((ok) => { if (m.seq) post({ t: 'warmed', seq: m.seq, ok: ok && !!kept.get(m.dyn.skel)?.ready }); });
  else if (m.t === 'tick') { try { pageTick(); } finally { post({ t: 'tock', n: drawnFrames }); } }   // (answered — with how many frames were drawn so far: the page sends the next one only then, and watches that count)
  else if (m.t === 'perf') { perfOn = !!m.on; perf.pose = perf.fx = perf.draw = 0; perf.n = 0; perf.at = now(); }
  else if (m.t === 'step') step(m);
}
self.onmessage = ({ data }) => { handle(data).catch((e) => { try { console.warn('[dyn worker]', e); } catch { /* quiet */ } }); };
