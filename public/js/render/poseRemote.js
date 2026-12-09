// render/poseRemote.js — [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores")
// the page's side of the units' posing worker (render/poseWorker.js has the story). One worker for every battle model:
// a model (render/gpuSkin.js GpuSkin, made with `remote`) starts posed on the page; once the worker is up and has the
// model's skeleton data, the model is handed over (`adopt`: its skeleton's state goes along) and from then on each of
// its updates only advances the animation clock here and queues a snapshot of the track entries; the snapshots of a
// frame leave together when the frame's script is done (a microtask), the answer comes back between frames and is
// written into the page's skeletons (GpuSkin._take) — the pose a model shows is its clock's of one frame before.
//
// The page never waits for the worker: with MAX_AHEAD batches unanswered the next ones are held and only each model's
// latest snapshot is kept (the worker then poses fewer frames, each at its right time). A worker that does not start,
// (BOOT_MS), stops answering (STALL_MS) or fails gives every model back to the page for good (POSE_WORKER.broken; the frame
// meter says why — render/perfHud.js); a skeleton the worker cannot load, or a model it fails on, stays on the page.

import { PERF } from './perfStats.js';
import { ENTRY_F, S_CHANGED, S_DEFER, OP_SKIN, OP_ATT, indexData, dataSig, skinDesc, packEntries, countEntries } from './poseShared.js';

/** The switch (设置「画面预设」 CPU多线程 — public/js/graphics.js cpuThreads, [CUSTOM 2026-12-05]; was 角色姿势后台计算, poseWorker) and what was found out about this browser. */
export const POSE_WORKER = { enabled: true, broken: false, why: '' };

/** Batches the page may be ahead of the worker's answers. */
const MAX_AHEAD = 2;
/** The worker has batches to answer and has answered none for this long: given up. */
const STALL_MS = 3000;
/** … and its script has not started this long after it was made (the frame meter then says so). */
const BOOT_MS = 20000;
/** A skeleton data no model uses is dropped from the worker after this long. */
const DATA_IDLE_MS = 20000;
const nowMs = () => (globalThis.performance ? globalThis.performance.now() : Date.now());

class PoseRemote {
  constructor() {
    this.w = null;
    this.ready = false;
    this.models = new Map();      // id → GpuSkin
    this.datas = new Map();       // spineData → { id, state: 'load' | 'ok' | 'bad', users, idleAt, data }
    this.byId = new Map();
    this.ops = [];
    this.pending = new Set();     // models with a snapshot not yet sent
    this.nextId = 0; this.nextData = 0; this.seq = 0;
    this.ahead = 0;
    this.woke = false;
    this.lastAnswer = 0; this.lastTick = 0; this.sweptAt = 0; this.startedAt = 0;
    this.spare = null;
    this.sweepT = 0;
    this.onMsg = null;            // (a dev hook: every answer, after it was taken)
  }

  /** Can models be posed in the worker at all here (the switch, a browser with workers, nothing gone wrong)? */
  usable() {
    return POSE_WORKER.enabled && !POSE_WORKER.broken && typeof Worker === 'function' && typeof queueMicrotask === 'function';
  }

  /** The worker runs — and (live) models may be posed there. */
  up() { return this.ready && !!this.w && !POSE_WORKER.broken; }
  live() { return this.up() && POSE_WORKER.enabled; }

  _start() {
    if (this.w || !this.usable()) return;
    try {
      const w = this.w = new Worker(new URL('./poseWorker.js', import.meta.url));
      this.startedAt = nowMs();
      w.onmessage = ({ data: m }) => this._onMessage(m);
      w.onerror = (e) => this.lost((e && e.message) || 'worker error');
    } catch (e) { this.lost((e && e.message) || 'no worker'); }
  }

  /** The worker's record of a model's skeleton data (asked for on its first model), or null when it cannot have one. */
  dataOf(gs) {
    const data = gs.spine && gs.spine.spineData;
    if (!data) return null;
    let rec = this.datas.get(data);
    if (rec) return rec;
    const skel = gs.o && typeof gs.o.skel === 'string' ? gs.o.skel : '';
    if (!skel || !gs.mesh || !this.usable()) return null;
    this._start();
    if (!this.w) return null;
    // the deform timelines the GPU blends (render/gpuSkin.js SkinMesh.keysOf): the worker only notes those
    const keyed = [];
    indexData(data);
    for (const an of data.animations || []) {
      for (const tl of an.timelines || []) if (tl._pa !== undefined && gs.mesh.keysOf(tl)) keyed.push(tl._pa, tl._pt);
    }
    rec = { id: ++this.nextData, state: 'load', users: 0, idleAt: nowMs(), data, skel };
    this.datas.set(data, rec);
    this.byId.set(rec.id, rec);
    // (the atlas: the manifest's, else the file next to the skeleton — pixi-spine's own rule)
    const atlas = (gs.o && typeof gs.o.atlas === 'string' && gs.o.atlas) || skel.replace(/\.[A-Za-z0-9]+(?=$|[?#])/, '.atlas');
    this.w.postMessage({ t: 'data', id: rec.id, skel, atlas, keyed: Int32Array.from(keyed), sig: dataSig(data) });
    return rec;
  }

  /** Hand a model over (GpuSkin._update, after a pose made on the page). → whether it is the worker's now. */
  adopt(gs) {
    if (this.w && !this.ready && nowMs() - this.startedAt > BOOT_MS) { this.lost('the worker did not start'); return false; }
    const rec = this.dataOf(gs);
    if (!rec || rec.state !== 'ok' || !this.live()) return false;
    let state;
    try { state = gs._state(); } catch { state = null; }
    if (!state) return false;
    gs.rid = ++this.nextId;
    gs.rData = rec;
    this.models.set(gs.rid, gs);
    rec.users++;
    this.ops.push(['new', gs.rid, rec.id, state]);
    this._wake();
    return true;
  }

  /** A model leaves the worker (destroyed, or posed on the page again). */
  remove(gs) {
    if (!gs.rid || this.models.get(gs.rid) !== gs) return;
    this.models.delete(gs.rid);
    this.pending.delete(gs);
    const rec = gs.rData;
    if (rec && --rec.users <= 0) { rec.users = 0; rec.idleAt = nowMs(); }
    if (this.w) { this.ops.push(['del', gs.rid]); this._wake(); }
    gs.rid = 0; gs.rData = null;
    if (!this.models.size) {
      PERF.psw = null;
      // (the battle is over: no update will come by to sweep — the worker's skeletons go after their idle time)
      if (typeof setTimeout === 'function' && !this.sweepT) {
        this.sweepT = setTimeout(() => { this.sweepT = 0; if (!POSE_WORKER.broken) this._sweep(nowMs()); }, DATA_IDLE_MS + 500);
        if (this.sweepT && typeof this.sweepT.unref === 'function') this.sweepT.unref();   // (Node: a test never waits for it)
      }
    }
  }

  /** A change the page made to a handed-over model's skeleton (GpuSkin.op), mirrored in order. */
  op(gs, kind, a, b) {
    if (kind === OP_SKIN) this.ops.push([kind, gs.rid, skinDesc(gs.spine.spineData, a)]);
    else if (kind === OP_ATT) this.ops.push([kind, gs.rid, a, b && b._pid !== undefined ? b._pid : -1]);
    else this.ops.push([kind, gs.rid]);
    this._wake();
  }

  /** Queue the model's track entries as they are now (after AnimationState.update). → false: not the worker's to pose. */
  snap(gs, defer) {
    const st = gs.spine.state;
    const need = 4 + countEntries(st) * ENTRY_F;
    if (!gs.rSnap || gs.rSnap.length < need) gs.rSnap = new Float64Array(Math.max(need, 4 + 3 * ENTRY_F));
    const s = gs.rSnap;
    const n = packEntries(st, s, 4, gs.rIds);
    if (n < 0) return false;
    // (the state's "entries changed" flag is apply's to clear: here it goes with the snapshot)
    if (st.animationsChanged) { gs.rChanged = true; st.animationsChanged = false; }
    s[0] = gs.rid; s[1] = ++gs.rSeq; s[2] = (gs.rChanged ? S_CHANGED : 0) | (defer ? S_DEFER : 0); s[3] = n;
    gs.rSnapN = 4 + n * ENTRY_F;
    this.pending.add(gs);
    this._watch();
    this._wake();
    return true;
  }

  _wake() {
    if (this.woke) return;
    this.woke = true;
    queueMicrotask(() => { this.woke = false; this.flush(); });
  }

  /** Send what is queued: the operations, then each model's latest snapshot. */
  flush() {
    if (!this.up() || this.ahead >= MAX_AHEAD || (!this.ops.length && !this.pending.size)) return;
    let len = 0;
    for (const gs of this.pending) len += gs.rSnapN;
    const buf = new Float64Array(len || 1);
    let o = 0;
    for (const gs of this.pending) { buf.set(gs.rSnap.subarray(0, gs.rSnapN), o); o += gs.rSnapN; gs.rChanged = false; }
    this.pending.clear();
    const ops = this.ops;
    this.ops = [];
    const m = { t: 'f', seq: ++this.seq, ops, snaps: buf.buffer, len };
    const tr = [buf.buffer];
    if (this.spare) { m.spare = this.spare; tr.push(this.spare); this.spare = null; }
    if (this.ahead === 0) this.lastAnswer = nowMs();
    this.ahead++;
    try { this.w.postMessage(m, tr); } catch (e) { this.lost((e && e.message) || 'post failed'); }
  }

  /** Once a frame or so: has the worker stopped answering; skeleton data no model uses any more. */
  _watch() {
    const t = nowMs();
    if (t - this.lastTick < 4) return;
    if (t - this.lastTick > 500) this.lastAnswer = t;   // (the page slept: its frames stood still, not the worker)
    this.lastTick = t;
    if (this.ahead > 0 && t - this.lastAnswer > STALL_MS) { this.lost('no answer from the worker'); return; }
    if (t - this.sweptAt > 2000) this._sweep(t);
  }

  /** Skeleton data no model has used for DATA_IDLE_MS leaves the worker (its second copy of a parsed skeleton). */
  _sweep(t) {
    this.sweptAt = t;
    for (const [data, rec] of this.datas) {
      if (rec.users > 0 || rec.state === 'load' || t - rec.idleAt < DATA_IDLE_MS) continue;
      this.datas.delete(data);
      this.byId.delete(rec.id);
      if (this.w && rec.state === 'ok') this.w.postMessage({ t: 'undata', id: rec.id });
    }
  }

  _onMessage(m) {
    if (!m || POSE_WORKER.broken) return;
    if (m.t === 'ready') { this.ready = true; return; }
    if (m.t === 'broken') { this.lost(m.error || 'worker failed'); return; }
    if (m.t === 'warn') { try { console.warn('[pose worker]', m.error); } catch { /* quiet */ } return; }
    if (m.t === 'data') {
      const rec = this.byId.get(m.id);
      if (rec) { rec.state = m.ok ? 'ok' : 'bad'; rec.idleAt = nowMs(); if (!m.ok) { try { console.warn('[pose worker] a skeleton stays on the page:', rec.skel, m.error); } catch { /* quiet */ } } }
      return;
    }
    if (m.t !== 'f') return;
    const t0 = PERF.on ? nowMs() : 0;
    this.ahead = Math.max(0, this.ahead - 1);
    this.lastAnswer = nowMs();
    const i32 = new Int32Array(m.buf), f32 = new Float32Array(m.buf);
    for (let o = 0; o < m.len;) {
      const len = i32[o + 2];
      if (!(len > 0)) break;
      const gs = this.models.get(i32[o]);
      if (gs && gs.remoteOn) { try { gs._take(i32, f32, o); } catch (e) { try { console.warn('[pose worker] a model goes back to the page', e); } catch { /* quiet */ } gs._unadopt(true); } }
      o += len;
    }
    for (const e of m.ev || []) {
      const gs = this.models.get(e[0]);
      if (gs && gs.o && gs.o.event) { try { gs.o.event(e[1], e[2], e[3]); } catch { /* a sound never stops the frame */ } }
    }
    for (const id of m.bad || []) { const gs = this.models.get(id); if (gs) gs._unadopt(true); }
    this.spare = m.buf;
    if (PERF.on) { PERF.pose += nowMs() - t0; PERF.psw = [m.ms, m.n]; }
    if (this.onMsg) { try { this.onMsg(m); } catch { /* a dev hook */ } }
    this.flush();
  }

  /** The worker is given up: every model is posed on the page again, for good. */
  lost(why) {
    if (POSE_WORKER.broken) return;
    POSE_WORKER.broken = true;
    POSE_WORKER.why = String(why || 'failed').slice(0, 300);
    PERF.psx = POSE_WORKER.why;
    PERF.psw = null;
    try { console.warn('[pose worker] off:', POSE_WORKER.why); } catch { /* quiet */ }
    const w = this.w;
    this.w = null; this.ready = false;
    try { if (w) w.terminate(); } catch { /* gone */ }
    for (const gs of [...this.models.values()]) { try { gs._unadopt(false); } catch { /* the model is going */ } }
    this.models.clear(); this.pending.clear(); this.ops = []; this.datas.clear(); this.byId.clear();
    this.ahead = 0;
  }

  stats() {
    return { on: this.live(), models: this.models.size, datas: this.datas.size, ahead: this.ahead, broken: POSE_WORKER.broken, why: POSE_WORKER.why };
  }
}

let remote = null;
/** The page's one posing-worker client (its worker starts with the first model that can use it). */
export function poseRemote() {
  if (!remote) remote = new PoseRemote();
  return remote;
}
