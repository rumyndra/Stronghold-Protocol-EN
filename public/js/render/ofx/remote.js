// render/ofx/remote.js — [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores")
// the page's side of the effects' worker (fxWorker.js). The worker runs the effect player itself — every effect's
// clips, matrices, particle systems and trails, and the writing of the frame's stream; the page keeps what needs the
// page:
//   - RemotePlayer: an OfxPlayer the battle (battle.js) uses as it uses the plain one — play() answers at once with a
//     Front, the page's stand-in of the instance;
//   - Front: where the effect is. The unit views live on the page, so the part of an instance's update that reads the
//     unit it follows (its place, a bone or muzzle point, its facing, its alpha, whether it is still there — player.js
//     Instance._follow, run as it is on the Front) and its depth among the units (Instance._depth, on the Front's real
//     display objects) stay here; what they change goes to the worker as the effect's state (`set`);
//   - the frame: each update() posts the frame's commands, the camera and dt, and takes the newest frame the worker
//     has finished: its vertex arrays and record array become the stream's (stream.js uploads and draws them as its own),
//     its rows become the draws of stand-in batches on the Fronts' display objects — textures by name, uniform blocks
//     by id, instanced meshes by the document's mesh name.
// So an effect is drawn one frame after the worker was told — and never holds the page's frame back: when the worker
// has no new frame the last one is drawn again (nothing is uploaded), when it is behind the page sends no more than
// MAX_AHEAD frames ahead and adds the time up.
//
// The worker gone (a script error, no answer for STALL_MS): OFX_WORKER.broken for the page's life, the running effects
// end, and this player goes on as the plain OfxPlayer it extends — the same stream, simulated here.

import { OfxPlayer, OfxInstance, OFX_INST, OFX_FAST, STACK_PEAK, camRows } from './player.js';
import { POSE_RATE } from '../animRate.js';   // [CUSTOM 2026-12-31] 省电模式's half rate
import { OfxStream } from './stream.js';
import { PERF } from '../perfStats.js';

/** The switch (设置「画面预设」 CPU多线程 — public/js/graphics.js cpuThreads, [CUSTOM 2026-12-05]; was 特效后台模拟, fxWorker) and what was found out about this browser. */
export const OFX_WORKER = { enabled: true, broken: false, why: '' };

/** Frames the page may be ahead of the worker's answers. */
const MAX_AHEAD = 2;
/** The worker has frames to answer and has answered none for this long: given up. */
const STALL_MS = 4000;
/** … and its script has not even started by then (a first load on a slow connection). */
const BOOT_MS = 20000;
const ROW_I = 10, ROW_F = 4, PP = 24, BLK = 92;   // ([CUSTOM 2026-12-04] stream.js MAT_VEC4 × 4: the UV turns added)
const STATE = 14;
const _cam = new Float64Array(12);
const IP = OfxInstance.prototype;

/** Can this player's effects be simulated in a worker (the stream path, a browser with workers, the switch)? */
export function ofxWorkerUsable(P, lib) {
  return OFX_WORKER.enabled && !OFX_WORKER.broken && OFX_FAST.enabled && typeof Worker === 'function' && OfxStream.supported(P, lib);
}

/** The battle's player: the worker's where it can be, else the plain one. */
export function makeOfxPlayer(P, lib, layers) {
  lib._init();
  if (ofxWorkerUsable(P, lib)) {
    try { const p = new RemotePlayer(P, lib, layers); if (p.remote) return p; p.destroy(); } catch (e) { giveUp(e && e.message); }
  }
  return new OfxPlayer(P, lib, layers, { stream: true });
}

function giveUp(why) {
  OFX_WORKER.broken = true;
  OFX_WORKER.why = String(why || 'failed').slice(0, 300);
  PERF.fxx = OFX_WORKER.why;
  PERF.fxw = null;
  try { console.warn('[ofx] worker off:', OFX_WORKER.why); } catch { /* quiet */ }
}

/** An effect's options as plain data: what the worker's instance is made with (the functions and the unit stay here). */
function plainOpts(o) {
  const out = {};
  for (const k in o) {
    const v = o[k];
    const t = typeof v;
    if (t === 'number' || t === 'string' || t === 'boolean') out[k] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === 'number')) out[k] = v.slice();
  }
  // (a depth, whatever it is: the instance sorts with the units — its layer, and a `back` part)
  if (o.depth != null) out.depth = 0;
  return out;
}

/** The page's stand-in of an effect instance: what battle.js holds, moves and stops. */
export class Front {
  constructor(player, id, doc, pf, opts) {
    this.player = player; this.id = id; this.doc = doc; this.pf = pf; this.opts = opts;
    this.t = 0;
    this.stopping = false; this.dead = false; this.released = false;
    this.anchor = [opts.x || 0, opts.y || 0, -(opts.z || 0)];
    this.at0 = [opts.x || 0, opts.y || 0];
    this._fade = -1;
    this.follow = opts.follow || null;
    this.fxAlpha = undefined;
    this._mz = null; this._hold = false; this._gone = false; this._ended = false; this._facade = null;
    this.fast = true;
    // (as Instance: its layer, and a part behind the unit it sorts with)
    const s = player.stream;
    this.container = s.node();
    const layer = opts.frame === 'map' && !(opts.stand && opts.depth != null && player.units) ? player.ground
      : (opts.depth != null && player.units ? player.units : player.char);
    layer.addChild(this.container);
    this.back = null;
    if (layer === player.units) { this.back = s.node(); layer.addChild(this.back); }
    this.batches = [];          // the worker's batches of it, by their place there
    this._depth();
    this.sent = new Float64Array(STATE);
    this._state(this.sent);
    this.line = null;
  }

  /** The effect's state as the worker's instance takes it (fxWorker.js `set`). */
  _state(s) {
    const o = this.opts, a = this.anchor, d = o.dir;
    s[0] = a[0]; s[1] = a[1]; s[2] = -a[2];
    s[3] = o.roll || 0; s[4] = o.flip ? 1 : 0; s[5] = o.scale ?? 1; s[6] = o.rotY || 0; s[7] = o.rot || 0;
    s[8] = o.frame === 'map' ? 1 : o.frame === 'dir' ? 2 : 0;
    s[9] = d ? d[0] : NaN; s[10] = d ? d[1] : NaN; s[11] = d ? d[2] : NaN;
    s[12] = this.fxAlpha ?? 1;
    s[13] = o.speed > 0 ? o.speed : 0;
    return s;
  }

  /** A frame: where it is now (the unit it follows), its depth; what changed goes to the worker. */
  step(dt) {
    if (this.dead) return;
    dt = this._follow(dt);
    this.t += dt;
    this._depth();
    const s = this._state(_st), p = this.sent;
    let same = true;
    for (let i = 0; i < STATE; i++) if (s[i] !== p[i] && (s[i] === s[i] || p[i] === p[i])) { same = false; break; }
    // (a world-space line's two ends are the caller's, read each frame: player.js _drawLine)
    const ln = this.opts.line ? (typeof this.opts.line === 'function' ? this.opts.line() : this.opts.line) : null;
    const line = ln && ln[0] && ln[1] ? [[ln[0][0], ln[0][1], ln[0][2]], [ln[1][0], ln[1][1], ln[1][2]]] : null;
    const L = this.line;
    const lineSame = line === L || (!!line && !!L && line[0][0] === L[0][0] && line[0][1] === L[0][1] && line[0][2] === L[0][2] && line[1][0] === L[1][0] && line[1][1] === L[1][1] && line[1][2] === L[1][2]);
    if (same && lineSame) return;
    p.set(s);
    this.line = line;
    this.player.cmds.push(['set', this.id, Array.from(s), line]);
  }

  move(x, y, z) { this.anchor[0] = x; this.anchor[1] = y; this.anchor[2] = -z; }
  setDir(dir) { this.opts.dir = dir; }
  touch() {}
  stop() { if (this.stopping) return; this.stopping = true; this.player.cmds.push(['stop', this.id]); }
  release() { this.released = true; if (this.stopping) return; this.stopping = true; this.player.cmds.push(['release', this.id]); }
  kill() { this.dead = true; }
  /** (battle.js runs an effect that starts late forward) */
  update(dt) { if (dt > 0) { this.t += dt; this.player.cmds.push(['advance', this.id, dt]); } }
  /** (the stack rule: s left of its fade-out — the worker's instance fades and ends) */
  get fade() { return this._fade; }
  set fade(v) { this._fade = v; if (v >= 0) this.player.cmds.push(['fade', this.id, v]); }
  get holdTrail() { return this._hold; }
  set holdTrail(v) { this._hold = !!v; this.player.cmds.push(['hold', this.id, !!v]); }
  /**
   * The nodes' own transforms, for a caller that sets them after the start (battle.js laneWind): what is written goes
   * to the worker's instance. Read: the prefab's values.
   */
  get nodes() {
    if (this._facade) return this._facade;
    const self = this;
    const rec = (i, comp, v) => new Proxy((v || []).slice(), { set(t, k, val) { t[k] = val; if (typeof k === 'string' && /^\d+$/.test(k)) self.player.cmds.push(['node', self.id, i, comp, Number(k), val]); return true; } });
    this._facade = this.pf.nodes.map((n, i) => ({ src: n, t: rec(i, 't', n.t), q: rec(i, 'q', n.q), s: rec(i, 's', n.s) }));
    return this._facade;
  }

  destroy() {
    if (this._gone) return;
    this._gone = true;
    this.dead = true;
    if (!this._ended) this.player.cmds.push(['kill', this.id]);   // (not one the worker ended itself)
    try { this.container.destroy({ children: true }); } catch { /* gone */ }
    if (this.back) { try { this.back.destroy({ children: true }); } catch { /* gone */ } }
    this.batches.length = 0;
  }
}
Front.prototype._follow = IP._follow;
Front.prototype._depth = IP._depth;
const _st = new Float64Array(STATE);

export class RemotePlayer extends OfxPlayer {
  constructor(P, lib, layers) {
    super(P, lib, layers, { stream: true });
    this.remote = false;
    this.fronts = new Map();
    this.cmds = [];
    this.seq = 0; this.inflight = 0; this.owed = 0; this.lastAnswer = 0; this.lastUpdate = 0;
    this.sinceShow = 0;         // ([CUSTOM 2026-12-31] page seconds since the frame shown: _coast)
    this.packet = null;         // the newest frame the worker finished, not shown yet
    this.spare = [];            // array sets to hand back
    this.held = null;           // the set the stream holds
    this.blocks = new Map();    // id → { data, ver } shared uniform blocks
    this.recipes = new Map();   // documents made on the page: key → { base, sk, map }
    this.told = new Set();      // documents the worker was told of
    this.have = new Set();      // … and has
    this.nextId = 0;
    this.waiters = [];
    this.ready = false;         // the worker's script is running
    if (!this.stream) return;
    const w = this.worker = new Worker(new URL('./fxWorker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data: m }) => this._onMessage(m);
    w.onerror = (e) => this._lost((e && e.message) || 'worker error');
    this.remote = true;
    // a document the page loads (the battle loads its units' ahead of their first effect) is loaded by the worker too:
    // an effect starts when both have it
    const load = this._load0 = lib.load;
    lib.load = (key) => { this._tell(key); return load.call(lib, key); };
    for (const [key, d] of lib.docs) if (!d || d instanceof Promise || d.key === key) this._tell(key);
  }

  _tell(key) {
    if (!this.remote || this.told.has(key)) return;
    const r = this.recipes.get(key);
    // (a document the page made — an outfit's, battle.js _skinDoc: no file of that name; the worker builds its own
    // from the recipe, once it has one)
    if (!r && !/^[A-Za-z0-9_.-]+$/.test(key)) return;
    this.told.add(key);
    this.worker.postMessage(r ? { t: 'doc', key, base: r.base, sk: r.sk, map: r.map } : { t: 'doc', key });
  }

  /**
   * A document made on the page (battle.js _skinDoc: an operator's document with an outfit's effects swapped in —
   * player.js skinDocOf(base, sk, map)): how it is made, for the worker to make its own.
   */
  docRecipe(key, base, sk, map) {
    if (this.recipes.has(key)) return;
    this.recipes.set(key, { base, sk, map: JSON.parse(JSON.stringify(map)) });
    this._tell(key);
  }

  // ---- the battle's calls
  play(key, prefab, opts = {}) {
    if (!this.remote) return super.play(key, prefab, opts);
    const doc = this.lib.doc(key);
    // (the worker loads the document too: asked for with the page's own first try, an effect starts when both have it —
    // as an effect whose textures are still loading, it is not started yet)
    this._tell(key);
    if (!doc) { this.lib.load(key); return null; }
    if (!this.have.has(key)) return null;
    const pf = doc.prefabs?.[prefab];
    if (!pf) return null;
    if (!this.lib.ready(key, prefab)) { this.lib.prepare(key, prefab); return null; }
    if (this.stackRule && !opts.loop && this.list.length >= STACK_PEAK) this._stack(pf, opts);
    const id = ++this.nextId;
    const fr = new Front(this, id, doc, pf, opts);
    this.list.push(fr);
    this.fronts.set(id, fr);
    // (a texture that failed to load is none: the worker's instance is made without it, as one here would be)
    let missing = null;
    for (const name of pf._tex || []) { const e = this.lib.tex.get(name); if (e && !e.tex) (missing || (missing = [])).push(name); }
    this.cmds.push(['play', id, key, prefab, plainOpts(opts), missing]);
    return fr;
  }

  update(dt, cam) {
    if (this.remote && (!OFX_WORKER.enabled || !OFX_FAST.enabled)) this._local();   // (the switch, live)
    if (!this.remote) { super.update(dt, cam); return; }
    this._show();
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const fr = list[i];
      try { fr.step(dt); } catch (e) { if (!this._warned) { this._warned = true; console.warn('[ofx] update failed', fr.pf, e); } fr.dead = true; }
      if (fr.dead) { fr.destroy(); list.splice(i, 1); this.fronts.delete(fr.id); }
    }
    // (the particles' and instanced meshes' vertex shaders project with the camera of the frame they are drawn in)
    const s = this.stream;
    if (camRows(cam, _cam)) { s.cam.set(_cam); s.view[0] = cam.cx; s.view[1] = cam.cy; s.view[2] = cam._k; s.camVer++; }
    this.owed += dt;
    const now = performance.now();
    // (the page itself stood still — a hidden tab, a frozen app: the worker is not late for that)
    if (now - this.lastUpdate > 500) this.lastAnswer = now;
    this.lastUpdate = now;
    // [CUSTOM 2026-12-31] (owner: "What about half rate for effects too?" → "Yes all of these go into the power saving
    // suite") 省电模式's half rate (render/animRate.js): a frame that does not work the effects out asks the worker for
    // nothing — the frame's time and commands go with the next request — and draws the last frame again, carried on
    // (_coast): every batch's clock moved on (its texture scrolls, dissolves, fades), every particle along its velocity
    // in the vertex shader. Meshes, trails and lines hold their places until the next frame.
    // (carried on every frame of the half rate, a frame that asks included: the worker's answer to it comes later)
    this.sinceShow += dt;
    if (POSE_RATE.half) { this._coast(); if (!POSE_RATE.now) return; }
    if (this.inflight < MAX_AHEAD) {
      const spare = this.spare.splice(0);
      const transfer = [];
      for (const x of spare) transfer.push(x.pos, x.uv, x.col, x.c1, x.c2, x.idx, x.rec);
      if (!this.inflight) this.lastAnswer = now;
      this.inflight++;
      this.worker.postMessage({ t: 'frame', seq: ++this.seq, dt: this.owed, cmds: this.cmds, spare,
        cam: { tx: cam.tx, ty: cam.ty, tz: cam.tz, tilt: cam.tilt, dist: cam.dist, scale: cam.scale, cx: cam.cx, cy: cam.cy, sb: cam.sb, sbDir: cam.sbDir, viewH: cam.viewH, height: cam.height },
        flags: { inst: this.lib.instancing !== false && OFX_INST.enabled, hold: !!this.holdTrails, ground: typeof this.groundAt === 'function', lite: !!this.lite, coast: POSE_RATE.half } }, transfer);
      this.cmds = [];
      this.owed = 0;
    } else if (now - this.lastAnswer > (this.ready ? STALL_MS : BOOT_MS)) this._lost(this.ready ? 'no answer from the worker' : 'the worker did not start');
  }

  clear() {
    if (!this.remote) { super.clear(); return; }
    for (const fr of this.list) fr.destroy();
    this.list.length = 0;
    this.fronts.clear();
  }

  destroy() {
    this._unhook();
    try { this.worker?.terminate(); } catch { /* gone */ }
    this.worker = null;
    this.remote = false;
    super.destroy();
  }

  _unhook() { if (this._load0) { delete this.lib.load; this._load0 = null; } }

  get count() { return this.list.length; }

  // ---- the worker's frames
  _onMessage(m) {
    if (!this.remote) return;
    if (m.t === 'broken') { this._lost(m.error); return; }
    if (m.t === 'ready') { this.ready = true; this.lastAnswer = performance.now(); return; }
    if (m.t === 'doc') { if (m.ok) this.have.add(m.key); else this.told.delete(m.key); return; }
    if (m.t !== 'frame') return;
    this.inflight = Math.max(0, this.inflight - 1);
    this.lastAnswer = performance.now();
    PERF.fxw = m.ms;
    // what must not be missed, at once: new shared blocks, batches drawing for the first time, effects that ended
    for (const [id, data] of m.blocks) this.blocks.set(id, { data, ver: 0 });
    for (const c of m.made) this._made(c);
    for (const id of m.dead) { const fr = this.fronts.get(id); if (fr) { fr._ended = true; fr.dead = true; } }
    // the frame itself: only the newest is shown (one that was never shown hands its arrays back)
    if (this.packet) this.spare.push(bufs(this.packet));
    this.packet = m;
    if (!this.inflight && this.waiters.length) for (const f of this.waiters.splice(0)) f();
  }

  _made(c) {
    const fr = this.fronts.get(c.inst);
    if (!fr || fr._gone) return;
    const lib = this.lib, white = lib.white.baseTexture || lib.white;
    // [CUSTOM 2026-12-05] (owner: "something went wrong with vigil's drawings … happens rarely" — white cards and a blue
    // square at 伺夜's muzzle) the page's texture of each unit, once it is there: the worker decides an effect is ready
    // from its own copy of the library, and the page's may not have that texture yet (never asked for, or still
    // decoding) — it was then bound to white for the batch's whole life (its smoke / glow cards drawn as solid
    // squares), or, a base texture not yet valid, Pixi's bind skipped it and whatever was bound before was sampled. The
    // batch now waits (draws nothing) until every texture it reads is valid; a texture that failed to load keeps it hidden.
    const resolve = () => {
      let ok = true;
      const tb = c.tex.map((name) => {
        if (name == null) return null;
        if (name === '') return white;
        const e = lib.tex.get(name) || lib.texture(name);
        const bt = e?.tex?.baseTexture;
        if (!bt || !bt.valid) { ok = false; return white; }
        return bt;
      });
      return ok ? tb : null;
    };
    const tb0 = resolve();
    const mesh = c.mesh != null ? lib.doc(c.doc)?.meshes?.[c.mesh] || null : null;
    const b = { frame: -1, skip: c.skip || (c.mesh != null && !mesh), erase: c.erase, sortKey: c.sortKey, tb: tb0 || c.tex.map(() => null), block: null, own: null, pp: new Float32Array(PP), instM: mesh,
      i0: 0, vn: 0, p0: -1, pn: 0, m0: -1, mn: 0, time: 0, alpha: 1, clip: 0, gtex: null, gn0: 1, gn1: 1,
      retex: tb0 ? null : () => { const t = resolve(); if (!t) return false; b.tb = t; b.retex = null; return true; } };
    const node = c.node && fr.back ? fr.back : fr.container;
    node.batches.push(b);
    node.sorted = false;
    fr.batches[c.k] = b;
  }

  /** The newest finished frame becomes the stream's: its arrays, and its rows the draws of the Fronts' batches. */
  _show() {
    const m = this.packet;
    if (!m) return;
    this.packet = null;
    const s = this.stream;
    if (this.held) this.spare.push(this.held);
    this.held = bufs(m);
    s.pos = new Float32Array(m.pos); s.uv = new Float32Array(m.uv); s.col = new Float32Array(m.col); s.c1 = new Float32Array(m.c1); s.c2 = new Float32Array(m.c2);
    s.idx = new Uint32Array(m.idx); s.rec = new Float32Array(m.rec);
    s.capV = s.pos.length >> 1; s.capR = (s.rec.length >> 2);
    s.nv = m.nv; s.ni = m.ni; s.nrec = m.nrec;
    // ([CUSTOM 2026-12-31] the custom streams the worker's frame needs uploaded — stream.js OfxStream._upload; both when
    // it does not say)
    s.useC1 = m.uc === undefined || (m.uc & 1) !== 0; s.useC2 = m.uc === undefined || (m.uc & 2) !== 0;
    s.c2R.length = 0;   // (the ground-clip batches' index ranges, from the rows below)
    // ([CUSTOM 2026-12-31] _coast: how fast each batch's clock ran against the page's between its last two frames)
    const span = this.sinceShow;
    this.sinceShow = 0;
    const was = s.frame;
    s.frame++;
    s.dirty = true;
    const frame = s.frame, ri = m.ri, rf = m.rf, rp = m.rp, rb = m.rb, fronts = this.fronts;
    let np = 0, nb = 0, gt;
    for (let r = 0; r < m.n; r++) {
      const o = r * ROW_I, f = r * ROW_F;
      const pn = ri[o + 5], ref = ri[o + 9];
      const pi = pn > 0 ? np++ : -1, bi = ref < 0 ? nb++ : -1;
      const fr = fronts.get(ri[o]);
      const b = fr && fr.batches[ri[o + 1]];
      if (!b) continue;
      b.i0 = ri[o + 2]; b.vn = ri[o + 3]; b.p0 = ri[o + 4]; b.pn = pn; b.m0 = ri[o + 6]; b.mn = ri[o + 7]; b.clip = ri[o + 8];
      if (b.clip && b.vn > 0) s.c2R.push(b.i0, b.vn);
      const t1 = rf[f];
      b.rate = b.frame === was && span > 0 ? Math.min(4, Math.max(0, (t1 - b.time0) / span)) : 1;
      b.time = b.time0 = t1; b.alpha = rf[f + 1]; b.gn0 = rf[f + 2]; b.gn1 = rf[f + 3];
      if (pi >= 0) b.pp.set(rp.subarray(pi * PP, pi * PP + PP));
      if (bi >= 0) { const own = b.own || (b.own = { data: new Float32Array(BLK), ver: 0 }); own.data.set(rb.subarray(bi * BLK, bi * BLK + BLK)); own.ver++; b.block = own; }
      else { b.block = this.blocks.get(ref) || null; if (!b.block) continue; }
      if (b.clip) {
        // (the board's heights: this page's own texture of them)
        if (gt === undefined) gt = this.groundTexture() || null;
        if (!gt) continue;
        b.gtex = gt.tex.baseTexture || gt.tex;
      }
      b.frame = frame;
    }
  }

  /**
   * [CUSTOM 2026-12-31] A frame between two of the worker's (省电模式's half rate): the last frame drawn again, carried on
   * by the page seconds since it was shown (× the batch's own clock rate) — its clock, and its particles along their
   * velocity (VS_PART reads pp[23]: the seconds; a batch whose records carry no velocity keeps −1). Nothing is uploaded.
   */
  _coast() {
    const s = this.stream, frame = s.frame, span = this.sinceShow;
    for (const fr of this.list) {
      const B = fr.batches;
      for (let k = 0; k < B.length; k++) {
        const b = B[k];
        if (!b || b.frame !== frame) continue;
        const r = b.rate ?? 1, t = span * r;
        b.time = (b.time0 ?? b.time) + t;
        if (b.pn > 0 && b.pp[23] >= 0) b.pp[23] = t;
      }
    }
  }

  // ---- without the worker
  /** This player goes on as the plain one: the stream is its own again, the effects that ran in the worker end. */
  _local() {
    if (!this.remote) return;
    for (const fr of this.list) fr.destroy();
    this.list.length = 0;
    this.fronts.clear();
    this.cmds = [];
    this.packet = null; this.held = null; this.spare = [];
    this._unhook();
    try { this.worker?.terminate(); } catch { /* gone */ }
    this.worker = null;
    this.remote = false;
    PERF.fxw = null;
    const s = this.stream;
    // (whatever arrays the stream holds stay its own: it writes them from the start each frame)
    s.nv = 0; s.ni = 0; s.nrec = 0;
    for (const f of this.waiters.splice(0)) f();
  }

  _lost(why) {
    if (!this.remote) return;
    giveUp(why);
    this._local();
  }

  /** (the picture check) Resolves when the worker has answered every frame it was sent; the newest is then shown. */
  sync() {
    if (!this.remote) return Promise.resolve();
    const done = () => { this._show(); };
    if (!this.inflight) { done(); return Promise.resolve(); }
    return new Promise((resolve) => this.waiters.push(() => { done(); resolve(); }));
  }
}

const bufs = (m) => ({ pos: m.pos, uv: m.uv, col: m.col, c1: m.c1, c2: m.c2, idx: m.idx, rec: m.rec });
