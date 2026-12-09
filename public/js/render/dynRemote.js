// render/dynRemote.js — [CUSTOM 2026-12-01] (owner: "Can you gpu skin it and move the remaining work for l2d to separate
// core as well? This keeps l2d off main core entirely") the page's side of the animated illustrations' worker
// (render/dynWorker.js). The worker poses, runs the effect layers of and draws every illustration; here is only what
// needs the page: where a canvas sits (render/dynIllust.js measureDyn, every PLACE_EVERY frames), which canvas is shown,
// the taps, the still picture's cue (`onLive`).
//
// The canvases: the worker's renderer draws into ONE canvas made here and handed over once (`view`); while exactly one
// illustration is mounted that canvas itself is put in its place (nothing is copied — the page's own rule since
// 2026-11-29); with two or more each has its own canvas, handed over at its mount, and the worker copies into it. The
// worker says which (`mode`) once it has drawn a frame of that kind, so the swap shows no empty canvas.
//
// Anything that keeps the worker from working — no OffscreenCanvas, no WebGL 2 there, a script that fails — marks it
// broken for the page's life: mountDynIllust then draws on the page as it always did (render/dynIllust.js).

import { PERF } from './perfStats.js';

/** The switch (设置「画面预设」 CPU多线程 — public/js/graphics.js cpuThreads, [CUSTOM 2026-12-05]; was 立绘后台绘制, l2dWorker) and what was found out about this browser. */
export const DYN_WORKER = { enabled: true, broken: false, why: '', watchMs: 6000 };

const PLACE_EVERY = 12;
/** The worker (its WebGL context and everything loaded into it) goes when no illustration used it for this long. */
const IDLE_MS = 10 * 60 * 1000;
/** A worker that has not answered its start, a mount that has not answered, by then: given up (the page draws). */
const BOOT_MS = 20000, MOUNT_MS = 30000;
/**
 * A mounted illustration with something of it on screen and not shown yet, while the worker has drawn no picture at all
 * for this long: the worker is not drawing — given up, the page draws (owner 2026-12-02: "I don't see l2d in operator
 * loadout", Hermit on the phone, the still picture stayed — where the worker's pictures do not come the still picture
 * must not be all there is).
 * DYN_WORKER.watchMs.
 */
/** Illustrations whose frames failed in the worker before it is given up altogether. */
const FAILS_MAX = 2;

let W = null;      // { worker, view, list: Map<id, inst>, ready: Promise, direct: id|null, raf, n, idle, perf }
let seq = 0;

/** Can the illustrations be drawn in a worker here (as far as the page can tell before trying)? */
export function dynWorkerUsable() {
  return DYN_WORKER.enabled && !DYN_WORKER.broken && typeof Worker === 'function' && typeof OffscreenCanvas === 'function'
    && typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function';
}

function broken(why) {
  DYN_WORKER.broken = true;
  DYN_WORKER.why = String(why || '').slice(0, 300);
  PERF.l2x = DYN_WORKER.why || 'failed';   // (the frame meter says so: render/perfHud.js)
  try { console.warn('[dyn illust] worker off:', DYN_WORKER.why); } catch { /* quiet */ }
  const w = W;
  W = null;
  if (!w) return;
  clearTimeout(w.idle);
  if (w.raf) cancelAnimationFrame(w.raf);
  PERF.l2w = null;
  // (a mount still waiting for its answer has it now: it failed)
  for (const a of [...w.acks.values()]) { try { a({ t: 'fail', error: DYN_WORKER.why }); } catch { /* gone */ } }
  w.acks.clear();
  try { w.worker.terminate(); } catch { /* gone */ }
  try { w.view.remove(); } catch { /* gone */ }
  // (what is mounted goes back to its still picture; a place that mounts again gets the page's drawing)
  for (const inst of [...w.list.values()]) inst.lost();
}

function ensureWorker() {
  if (W) { clearTimeout(W.idle); W.idle = 0; return W; }
  const view = document.createElement('canvas');
  const worker = new Worker(new URL('./dynWorker.js', import.meta.url));
  const w = W = { worker, view, list: new Map(), ready: null, direct: null, raf: 0, n: 0, idle: 0, acks: new Map(), perf: false, ticking: false, fails: 0, drawn: 0, drawnAt: 0 };
  w.ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no answer')), BOOT_MS);
    w.onReady = (m) => { clearTimeout(timer); if (m.t === 'ready' && m.gl2) resolve(w); else reject(new Error(m.error || 'no WebGL 2 in the worker')); };
  });
  w.ready.catch((e) => { if (W === w) broken(e && e.message); });
  worker.onmessage = ({ data: m }) => onMessage(w, m);
  worker.onerror = (e) => { if (W === w) broken((e && e.message) || 'worker error'); };
  const gl = view.transferControlToOffscreen();
  worker.postMessage({ t: 'init', gl }, [gl]);
  return w;
}

function onMessage(w, m) {
  if (W !== w) return;
  if (m.t === 'tock') { w.ticking = false; if (m.n !== w.drawn) { w.drawn = m.n; w.drawnAt = performance.now(); } return; }
  if (m.t === 'ready' || m.t === 'broken') { w.onReady?.(m); return; }
  if (m.t === 'mounted' || m.t === 'fail') {
    const a = w.acks.get(m.id);
    if (a) { w.acks.delete(m.id); a(m); return; }
    // (a frame of it failed in the worker: the page draws this one — `onLost`)
    if (m.t === 'fail') {
      try { console.warn('[dyn illust] worker frame', m.error); } catch { /* quiet */ }
      const why = `frame: ${String(m.error || '').split('\n')[0]}`;
      w.list.get(m.id)?.lost();
      // (one illustration may be at fault; a second failure: the worker is)
      if (++w.fails >= FAILS_MAX) broken(why); else PERF.l2x = why;
    }
    return;
  }
  if (m.t === 'live') { w.list.get(m.id)?.setLive(!!m.on, !!m.instant); return; }
  if (m.t === 'mode') { applyMode(w, m.direct); return; }
  if (m.t === 'perf') { PERF.l2w = [m.pose, m.fx, m.draw, m.n]; return; }
  if (m.t === 'warmed') { const a = w.acks.get(`s${m.seq}`); if (a) { w.acks.delete(`s${m.seq}`); a(m); } }
}

/** The renderer's canvas in the lone illustration's place (`id`), or out of the page (null). */
function applyMode(w, id) {
  const v = w.view;
  const inst = id == null ? null : w.list.get(id);
  w.direct = inst ? id : null;
  for (const other of w.list.values()) if (other !== inst) other.canvas.style.display = '';
  if (!inst) { try { v.remove(); } catch { /* gone */ } return; }
  v.className = 'dynart__canvas';
  v.setAttribute('aria-hidden', 'true');
  v.style.position = 'absolute';
  v.style.pointerEvents = inst.interactive ? 'auto' : 'none';
  inst.style(v);
  inst.el.insertBefore(v, inst.canvas);
  inst.canvas.style.display = 'none';
  inst.vis();
}

function tick() {
  const w = W;
  if (!w) return;
  w.raf = 0;
  if (!w.list.size) return;
  w.raf = requestAnimationFrame(tick);
  if (w.n++ % PLACE_EVERY === 0) for (const inst of w.list.values()) inst.place();
  // (the worker's frames run on its own frame callback, and on this one when that does not come: dynWorker.js pageTick
  // — one tick under way at a time: a worker slower than the page is not sent a queue of them)
  if (!w.ticking) { w.ticking = true; w.worker.postMessage(TICK); }
  // the watch: something of an illustration is on screen and the worker has not shown it for WATCH_MS
  const t = performance.now();
  for (const inst of w.list.values()) {
    if (!inst.waiting()) { inst.since = 0; continue; }
    if (!inst.since) inst.since = t;
    // (not "not shown yet" — a slow device takes its time, and the worker's own rule shows it — but "no picture drawn":
    // the count of drawn pictures the worker answers each tick with has stood still that long)
    else if (t - Math.max(inst.since, w.drawnAt) > DYN_WORKER.watchMs) { broken('no picture from the worker'); return; }
  }
  // (the frame meter's line for the worker: asked for only while the meter is on)
  if (w.perf !== PERF.on) { w.perf = PERF.on; w.worker.postMessage({ t: 'perf', on: w.perf }); if (!w.perf) PERF.l2w = null; }
  if (PERF.on) PERF.l2n = w.list.size;
}

function idleSoon(w) {
  if (w.list.size || w.idle) return;
  w.idle = setTimeout(() => {
    if (W !== w || w.list.size) return;
    W = null;
    PERF.l2w = null;
    try { w.worker.terminate(); } catch { /* gone */ }
    try { w.view.remove(); } catch { /* gone */ }
  }, IDLE_MS);
  w.idle?.unref?.();
}

const TICK = Object.freeze({ t: 'tick' });

/** The scene's part of a measured view (what the worker needs; the rest is the page's). */
const sceneView = (v) => (v ? { pw: v.pw, ph: v.ph, sx: v.sx, sy: v.sy, ox: v.ox, oy: v.oy, px: v.px, ux: v.ux, uy: v.uy } : null);

/**
 * Mount an animated illustration drawn by the worker. As mountDynIllust: resolves to its disposer once it is built;
 * rejects when the worker cannot draw it (the caller then draws it on the page).
 * @param {HTMLElement} el laid out as the still picture
 * @param {object} dyn the manifest record
 * @param {{ measure: (view: any) => any, interactive?: boolean, onLive?: (on: boolean) => void, onLost?: () => void }} o
 *   `measure`: render/dynIllust.js measureDyn for this place (→ undefined: unchanged; null: nothing visible; else the
 *   view); `onLost`: the worker stopped drawing it (it failed, or was given up) — not called for the caller's own dispose
 */
// ([CUSTOM 2026-12-05] `gpu`: GPU加速 — false, the worker poses and skins it with pixi-spine's CPU path: dynWorker.js m.gpu)
export async function mountRemote(el, dyn, { measure, interactive = false, onLive = null, onLost = null, gpu = true }) {
  if (!dynWorkerUsable()) throw new Error(`no worker${DYN_WORKER.why ? `: ${DYN_WORKER.why}` : ''}`);
  const w = await ensureWorker().ready;
  if (W !== w) throw new Error('worker gone');
  const id = ++seq;
  const canvas = document.createElement('canvas');
  canvas.className = 'dynart__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  // (the first frames stay unseen: shown when the worker says the animation is live — the place then lets its still
  // picture go)
  canvas.style.visibility = 'hidden';
  el.appendChild(canvas);
  let dead = false, live = false, view = null, acked = false;   // (acked: built in the worker — the mount's promise resolved)
  const inst = {
    id, el, canvas, interactive, since: 0,
    /** Something of it is on screen and the worker has not shown it yet. */
    waiting() { return !dead && !live && !!view; },
    style(c) { if (!view) return; const s = c.style, k = view.css; s.left = k.left; s.top = k.top; s.width = k.width; s.height = k.height; },
    vis() { const v = live ? '' : 'hidden'; canvas.style.visibility = v; if (w.direct === id) w.view.style.visibility = v; },
    setLive(on, instant = false) { if (dead || on === live) return; live = on; inst.vis(); onLive?.(on, instant); },
    place() {
      if (dead) return;
      const next = measure(view);
      if (next === undefined) return;
      view = next;
      if (next) { inst.style(canvas); if (w.direct === id) inst.style(w.view); }
      w.worker.postMessage({ t: 'view', id, view: sceneView(next) });
    },
    /** The worker stopped drawing it: its still picture again, and the caller's turn (the page draws it). */
    lost() { if (dead) return; const was = acked; dispose(); if (was) { try { onLost?.(); } catch (e) { console.warn('[dyn illust]', e); } } },
  };
  const onTap = () => { if (!dead) w.worker.postMessage({ t: 'tap', id }); };
  const onDirectTap = () => { if (!dead && w.direct === id) onTap(); };
  function dispose() {
    if (dead) return;
    dead = true;
    canvas.removeEventListener('click', onTap);
    try { w.view.removeEventListener('click', onDirectTap); } catch { /* gone */ }
    if (W === w) {
      w.list.delete(id);
      w.acks.delete(id);
      if (w.direct === id) { w.direct = null; try { w.view.remove(); } catch { /* gone */ } }
      try { w.worker.postMessage({ t: 'unmount', id }); } catch { /* gone */ }
      idleSoon(w);
    }
    try { canvas.remove(); } catch { /* gone */ }
    if (live) { live = false; onLive?.(false); }
  }

  const first = measure(null);
  view = first || null;
  if (view) inst.style(canvas);
  const off = canvas.transferControlToOffscreen();
  const ack = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { w.acks.delete(id); reject(new Error('mount: no answer')); }, MOUNT_MS);
    w.acks.set(id, (m) => { clearTimeout(timer); if (m.t === 'mounted') resolve(m); else reject(new Error(m.error || 'mount failed')); });
  });
  w.list.set(id, inst);
  try {
    w.worker.postMessage({ t: 'mount', id, dyn: plain(dyn), canvas: off, view: sceneView(view), gpu: gpu !== false }, [off]);
    await ack;
  } catch (e) {
    dispose();
    throw e;
  }
  if (dead) throw new Error(`worker gone${DYN_WORKER.why ? `: ${DYN_WORKER.why}` : ''}`);
  acked = true;
  if (interactive) {
    canvas.style.pointerEvents = 'auto';
    canvas.addEventListener('click', onTap);
    w.view.addEventListener('click', onDirectTap);
  }
  if (!w.raf) { w.n = 0; w.raf = requestAnimationFrame(tick); }
  return dispose;
}

/** [CUSTOM 2026-12-02] Start the worker ahead of its first illustration (its scripts load once: a few hundred ms). */
export function bootDynWorker() {
  try { if (dynWorkerUsable()) { const w = ensureWorker(); idleSoon(w); } } catch { /* the page draws them then */ }
}

/** Get an illustration ready in the worker (its skeleton parsed, a scene of it drawn once off screen: dynWorker.js warm). Never throws. */
export async function warmRemote(dyn) {
  try {
    if (!dynWorkerUsable()) return false;
    const w = await ensureWorker().ready;
    if (W !== w) return false;
    const s = ++seq;
    await new Promise((resolve) => {
      const timer = setTimeout(() => { w.acks.delete(`s${s}`); resolve(); }, MOUNT_MS);
      w.acks.set(`s${s}`, () => { clearTimeout(timer); resolve(); });
      w.worker.postMessage({ t: 'warm', dyn: plain(dyn), seq: s });
    });
    idleSoon(w);
    return true;
  } catch {
    return false;
  }
}

/** The manifest record as plain data (what a message can carry). */
function plain(dyn) {
  const o = {};
  for (const k of ['skel', 'atlas', 'textures', 'animation', 'timeScale', 'pos', 'scale', 'unit', 'camera', 'max', 'adjust', 'fx']) if (dyn[k] !== undefined) o[k] = dyn[k];
  return JSON.parse(JSON.stringify(o));
}

/** How many illustrations the worker draws, whether it runs, why it was given up (tests, diagnostics). */
export const dynRemoteStats = () => ({ mounted: W ? W.list.size : 0, worker: !!W, direct: W ? W.direct : null, broken: DYN_WORKER.broken, why: DYN_WORKER.why });
