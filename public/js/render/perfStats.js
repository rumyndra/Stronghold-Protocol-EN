// public/js/render/perfStats.js — [CUSTOM 2026-12-01] (owner: "I'm in a spot where PC tools are unavailable right now. Doing
// in game analysis is much easier") the frame meter's (render/perfHud.js) counters for the work done OUTSIDE the field's
// own loop and for what the frame hands to the browser's GPU process — to tell, on a phone with no developer tools,
// whether a busy fight is held back by posing the models, the effects, the draw calls, the UI or the network:
//   net     ms in the socket's message handler (net.js _onMessage: JSON parse, the store, the field's feeds)
//   ui      ms in the interface's render passes (Preact: every component update goes through options.debounceRendering)
//   pose    ms posing the unit models (render/gpuSkin.js GpuSkin.update: the animation state, the bones, the pose written)
//   draws   WebGL draw calls (drawElements / drawArrays) of the field's canvas and of the 3D board's
//   upKB    bytes uploaded to the GPU (buffer and texture data), in KB
//   l2p / l2f / l2d / l2n   [CUSTOM 2026-12-01] (owner: "does posing include l2d" — it did not: the animated
//           illustrations run their own frame loop, on no line of the meter) ms on this thread posing the animated
//           illustrations (render/dynIllust.js), in their effect layers, drawing (and copying) them; how many are mounted
//   l2w     the same three per frame in the illustrations' worker ([pose, fx, draw, how many] — render/dynRemote.js;
//           null when the page draws them): not this thread's time, shown beside it
//   l2x     why the illustrations' worker was given up for this page ('' while it is in use or was never tried)
//   fxw / fxx   [CUSTOM 2026-12-02] the effects' worker (render/ofx/remote.js): ms its last frame took (null: the page
//           simulates them) — not this thread's time —, and why it was given up
//   lay     [CUSTOM 2026-12-02] (owner: "Was the next optimization draw?" … "Alright start") where the field canvas's draw
//           calls go: layer name → [draw calls, ms] (countLayer: each top layer's render, its batch flushed at its edges
//           while the meter is on), and `board3d` → [the 3D board canvas's draw calls, 0]
//   psw / psx   [CUSTOM 2026-12-02] the units' posing worker (render/poseRemote.js): [ms its last batch took, how many
//           models it posed] (null: the page poses them) — not this thread's time; `pose` above is what posing still
//           costs here (the clocks, the poses written back) —, and why it was given up
// Counted only while the meter is on (PERF.on: perfStatsOn); read and reset once per frame by render/app.js (take()).

import { options as preactOptions } from '../../vendor/preact.module.js';

export const PERF = { on: false, net: 0, ui: 0, pose: 0, poses: 0, draws: 0, up: 0, lay: {}, l2p: 0, l2f: 0, l2d: 0, l2n: 0, l2w: null, l2x: '', fxw: null, fxx: '', psw: null, psx: '' };

const nowMs = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
const defer = typeof Promise === 'function' ? Promise.prototype.then.bind(Promise.resolve()) : setTimeout;
let prevDebounce;
let wrapped = [];   // [object, name, original] of the WebGL functions counted

/** Turn the counters on / off (render/app.js, with the meter). */
export function perfStatsOn(on) {
  on = !!on;
  if (on === PERF.on) return;
  PERF.on = on;
  if (on) {
    prevDebounce = preactOptions.debounceRendering;
    const base = prevDebounce || defer;
    preactOptions.debounceRendering = (cb) => base(() => {
      const t0 = nowMs();
      try { cb(); } finally { PERF.ui += nowMs() - t0; }
    });
  } else {
    preactOptions.debounceRendering = prevDebounce;
    for (const [o, n, f, was] of wrapped) { try { if (o[n] === f) { if (was) o[n] = was; else delete o[n]; } } catch { /* gone */ } }
    wrapped = [];
  }
}

/**
 * Count the draw calls and uploads of WebGL context `gl` (an instance's own functions, removed by perfStatsOn(false)).
 * `tag`: its draw calls are also counted under that name in PERF.lay ([CUSTOM 2026-12-02] the 3D board's canvas).
 */
export function countGl(gl, tag = null) {
  if (!PERF.on || !gl || gl._spPerf) return;
  gl._spPerf = true;
  const wrap = (name, bytes) => {
    const f = gl[name];
    if (typeof f !== 'function') return;
    const g = function (...a) {
      if (bytes) PERF.up += bytes(a);
      else { PERF.draws++; if (tag) (PERF.lay[tag] ||= [0, 0])[0]++; }
      return f.apply(this, a);
    };
    gl[name] = g;
    wrapped.push([gl, name, g]);
  };
  const sz = (v) => (v && v.byteLength) || 0;
  wrap('drawElements'); wrap('drawArrays'); wrap('drawElementsInstanced'); wrap('drawArraysInstanced');
  // (bufferData(target, data, usage, srcOffset, length): only `length` elements go up — the effects' shared stream,
  // render/ofx/stream.js [CUSTOM 2026-12-01])
  wrap('bufferData', (a) => (typeof a[1] === 'number' ? a[1] : a.length >= 5 && a[1] && a[1].BYTES_PER_ELEMENT ? (a[4] | 0) * a[1].BYTES_PER_ELEMENT : sz(a[1])));
  // ([CUSTOM 2026-12-31] bufferSubData(target, dstOffset, data, srcOffset, length): only `length` elements go up, the rest of
  // the array from srcOffset without it — the effects' ground-clip spans, render/ofx/stream.js _upload)
  wrap('bufferSubData', (a) => (a[2] && a[2].BYTES_PER_ELEMENT && a.length >= 4 ? (a.length >= 5 && a[4] ? a[4] | 0 : (a[2].length - (a[3] | 0))) * a[2].BYTES_PER_ELEMENT : sz(a[2])));
  const img = (a) => { const s = a[a.length - 1]; if (s && s.byteLength) return s.byteLength; const w = s && (s.width || s.videoWidth), h = s && (s.height || s.videoHeight); return w && h ? w * h * 4 : 0; };
  wrap('texImage2D', img); wrap('texSubImage2D', (a) => {
    // (texSubImage2D(target, level, x, y, w, h, format, type, data, offset): a typed array with an offset — the skin store's rows)
    if (a.length >= 9 && a[8] && a[8].BYTES_PER_ELEMENT) return (a[4] | 0) * (a[5] | 0) * 4 * a[8].BYTES_PER_ELEMENT;
    return img(a);
  });
  // (the instance's own functions: removed again by perfStatsOn(false); `_spPerf` cleared with them)
  wrapped.push([gl, '_spPerf', true]);
}

/**
 * [CUSTOM 2026-12-02] Count the draw calls and the time of PIXI container `c` (a top layer of the field) under `name`:
 * its render, while the meter is on, flushes the renderer's batch before and after it — so the calls it adds are its own
 * (a batch running across two layers is split there: a few more calls than with the meter off). Its own render function
 * on the instance; removed again by perfStatsOn(false).
 */
export function countLayer(renderer, name, c) {
  if (!PERF.on || !renderer || !c || c._spPerf) return;
  const own = Object.prototype.hasOwnProperty.call(c, 'render') ? c.render : null;
  const base = own || c.render;
  const g = function (r) {
    if (!PERF.on || !this.visible || !this.renderable) return base.call(this, r);
    const flush = () => { try { r.batch.flush(); } catch { /* meter only */ } };
    flush();
    const d0 = PERF.draws, t0 = nowMs();
    try { return base.call(this, r); } finally {
      flush();
      const L = (PERF.lay[name] ||= [0, 0]);
      L[0] += PERF.draws - d0; L[1] += nowMs() - t0;
    }
  };
  c.render = g;
  c._spPerf = true;
  wrapped.push([c, 'render', g, own], [c, '_spPerf', true]);   // (an own render of the instance is put back)
}

/** This frame's counters (and reset for the next). */
export function takePerf() {
  const r = { net: PERF.net, ui: PERF.ui, pose: PERF.pose, poses: PERF.poses, draws: PERF.draws, up: PERF.up,
    l2p: PERF.l2p, l2f: PERF.l2f, l2d: PERF.l2d, l2n: PERF.l2n, l2w: PERF.l2w, l2x: PERF.l2x, fxw: PERF.fxw, fxx: PERF.fxx, psw: PERF.psw, psx: PERF.psx, lay: PERF.lay };
  PERF.lay = {};
  PERF.net = PERF.ui = PERF.pose = PERF.draws = PERF.up = 0; PERF.poses = 0;
  PERF.l2p = PERF.l2f = PERF.l2d = 0; PERF.l2n = 0;
  return r;
}
