// [CUSTOM 2026-11-29] (owner's phone, same board, 70 % battery: a page ~46k frames old 67 fps, reloaded 114 fps — every
// counter in stats() equal, the same frame's JS 35 % slower) counters for what stats() could not see: live WebGL objects
// per kind, animation-frame callbacks per second, live intervals, timeouts per second, window/document listeners, DOM
// nodes, JS heap. Read through __SP_VIEW__.raw.stats().leak; each wrapper only counts, the call itself is unchanged.

const G = globalThis;
const live = { buffer: 0, texture: 0, framebuffer: 0, renderbuffer: 0, vao: 0, program: 0, shader: 0, contexts: 0 };
const rate = { raf: 0, timeouts: 0, spineUpd: 0, colors: 0 };
const per = { raf: 0, timeouts: 0, rafFns: 0, spineUpd: 0, spines: 0, colors: 0 };
const spinesSeen = new Set();
let intervals = 0, listeners = 0, t0 = 0;
const rafFns = new Set();

function roll() {
  const now = G.performance?.now?.() ?? Date.now();
  if (!t0) { t0 = now; return; }
  const dt = now - t0;
  if (dt < 1000) return;
  per.raf = Math.round((rate.raf * 1000) / dt);
  per.timeouts = Math.round((rate.timeouts * 1000) / dt);
  per.rafFns = rafFns.size;
  per.spineUpd = Math.round((rate.spineUpd * 1000) / dt);
  per.colors = Math.round((rate.colors * 1000) / dt);
  per.spines = spinesSeen.size;
  rate.raf = 0; rate.timeouts = 0; rate.spineUpd = 0; rate.colors = 0; rafFns.clear(); spinesSeen.clear(); t0 = now;
}

function wrapGl(proto) {
  if (!proto || proto._spLeak) return;
  proto._spLeak = true;
  const pair = (make, del, key) => {
    const m = proto[make], d = proto[del];
    if (typeof m !== 'function' || typeof d !== 'function') return;
    proto[make] = function (...a) { const o = m.apply(this, a); if (o) live[key]++; return o; };
    proto[del] = function (o) { if (o) live[key]--; return d.call(this, o); };
  };
  pair('createBuffer', 'deleteBuffer', 'buffer');
  pair('createTexture', 'deleteTexture', 'texture');
  pair('createFramebuffer', 'deleteFramebuffer', 'framebuffer');
  pair('createRenderbuffer', 'deleteRenderbuffer', 'renderbuffer');
  pair('createVertexArray', 'deleteVertexArray', 'vao');
  pair('createProgram', 'deleteProgram', 'program');
  pair('createShader', 'deleteShader', 'shader');
}

export function installLeakWatch() {
  if (G.__spLeakWatch) return false;
  G.__spLeakWatch = true;
  wrapGl(G.WebGL2RenderingContext?.prototype);
  wrapGl(G.WebGLRenderingContext?.prototype);
  const ext = G.OES_vertex_array_object?.prototype;
  if (ext && !ext._spLeak && typeof ext.createVertexArrayOES === 'function') {
    ext._spLeak = true;
    const m = ext.createVertexArrayOES, d = ext.deleteVertexArrayOES;
    ext.createVertexArrayOES = function () { const o = m.call(this); if (o) live.vao++; return o; };
    ext.deleteVertexArrayOES = function (o) { if (o) live.vao--; return d.call(this, o); };
  }
  const gc = G.HTMLCanvasElement?.prototype?.getContext;
  if (gc) {
    const seen = new WeakSet();
    G.HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
      const c = gc.call(this, kind, ...a);
      if (c && /webgl/.test(String(kind)) && !seen.has(c)) { seen.add(c); live.contexts++; }
      return c;
    };
  }
  const raf = G.requestAnimationFrame;
  if (typeof raf === 'function') {
    // [CUSTOM 2026-12-15] (owner, Samsung A34: the frame meter named every slow frame callback "render/leakWatch.js")
    // counted when asked for, the callback itself handed over as it is: a wrapper made every frame callback this file's
    // to the browser, hiding which code a slow one is
    G.requestAnimationFrame = function (fn) {
      rate.raf++; rafFns.add(fn); roll();
      return raf.call(G, fn);
    };
  }
  const si = G.setInterval, ci = G.clearInterval, st = G.setTimeout;
  if (typeof si === 'function') {
    const ids = new Set();
    G.setInterval = function (...a) { const id = si.apply(G, a); ids.add(id); intervals = ids.size; return id; };
    G.clearInterval = function (id) { ids.delete(id); intervals = ids.size; return ci.call(G, id); };
  }
  if (typeof st === 'function') G.setTimeout = function (...a) { rate.timeouts++; return st.apply(G, a); };
  for (const T of [G.Window?.prototype, G.Document?.prototype]) {
    if (!T) continue;
    const add = T.addEventListener, rem = T.removeEventListener;
    if (typeof add !== 'function' || T._spLeak) continue;
    T._spLeak = true;
    T.addEventListener = function (...a) { listeners++; return add.apply(this, a); };
    T.removeEventListener = function (...a) { listeners--; return rem.apply(this, a); };
  }
  return true;
}

/** (once PIXI and pixi-spine are loaded) Spine updates per second, distinct skeletons updated, PIXI colour sets per second */
function wrapPixi() {
  const P = G.PIXI;
  const S = P?.spine?.Spine?.prototype;
  if (S && !S._spLeak && typeof S.update === 'function') {
    S._spLeak = true;
    const u = S.update;
    S.update = function (dt) { rate.spineUpd++; spinesSeen.add(this); return u.call(this, dt); };
  }
  const C = P?.Color?.prototype;
  if (C && !C._spLeak && typeof C.isSourceEqual === 'function') {
    C._spLeak = true;
    const f = C.isSourceEqual;
    C.isSourceEqual = function (a, b) { rate.colors++; return f.call(this, a, b); };
  }
}

export function leakStats() {
  wrapPixi();
  roll();
  const mem = G.performance?.memory;
  return {
    gl: { ...live },
    rafPerSec: per.raf, rafFns: per.rafFns, spineUpdPerSec: per.spineUpd, spinesUpdated: per.spines, colorSetsPerSec: per.colors, timeoutsPerSec: per.timeouts, intervals, listeners,
    dom: G.document ? G.document.getElementsByTagName('*').length : 0,
    heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null,
  };
}

installLeakWatch();
