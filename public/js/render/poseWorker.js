// render/poseWorker.js — [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores")
// the units' posing worker: every battle model's clips are applied and its bones posed HERE, on another thread. The page
// (render/gpuSkin.js GpuSkin, render/poseRemote.js) keeps each model's animation clock — AnimationState.update: clip
// times, queued clips, crossfade times, all the battle code reads — and sends, per posed frame, the state's track entries
// as numbers (render/poseShared.js packEntries). Here a twin skeleton with a twin animation state gets those entries,
// AnimationState.apply and Skeleton.updateWorldTransform run (the runtime's own code — 9 parts in 10 of the posing), and
// the pose goes back: every bone's world matrix, every slot's attachment and colour, the draw order when it is not the
// setup's, the deform of each deformed slot (the two keyframes and the share between them when the GPU blends it —
// render/gpuSkin.js `_defer`, the same code — else the values) and each crossfading entry's totalAlpha (update reads
// it). The page writes that into its own skeleton, so whatever reads a bone or a slot there finds the pose, one frame
// late.
//
// The twin starts as a copy of the page's skeleton at the moment the page hands the model over (`new`: skin, bones,
// constraints, slots, deforms, draw order) and every later change the page makes to its skeleton is mirrored (`skin`,
// `slots`, `bones`, `setup`, `att`), so both sides apply the same clips to the same history.
//
// A classic worker: PIXI and pixi-spine are classic scripts (importScripts); the client's modules come by import().
// No canvas, no texture: the atlas is read for its regions only (their sizes), on blank pages.
//
// Messages in:  { t: 'data', id, skel, atlas, keyed: Int32Array (clip, timeline pairs the GPU blends), sig }
//               · { t: 'undata', id } · { t: 'f', seq, ops, snaps: ArrayBuffer (Float64), len, spare? }
//               (ops, in order, before the frame's snapshots: ['new', id, data, state] · ['del', id] · ['skin', id, desc]
//                · ['slots' | 'bones' | 'setup', id] · ['att', id, slot, attachment]; a snapshot: id, number, flags,
//                entries, then ENTRY_F numbers per entry)
// Messages out: { t: 'ready' } | { t: 'broken', error } · { t: 'data', id, ok, error? }
//               · { t: 'f', seq, buf: ArrayBuffer, len, ev: [[id, event, string, clip] …], bad: [id …], ms, n }
//               (buf, per model, 4-byte fields: id, number, length, flags | 6 per bone: a c tx b d ty | 5 per slot:
//                attachment, r g b a | the draw order (R_ORDER) | deforms: count, then slot, mode, length and — mode 1 —
//                clip, timeline, key a, key b, share, time or — mode 2 — the values | count, then entry, totalAlpha)

/* global importScripts */

const post = (m, transfer) => self.postMessage(m, transfer || []);
const errText = (e) => String((e && (e.stack || e.message)) || e).slice(0, 600);
const now = () => performance.now();

let P = null, X = null;          // PIXI; { GpuSkin, patchDeform, …poseShared }
const datas = new Map();         // id → { data, skel, Skel, State, sd, Skin, atts }
const models = new Map();        // id → { id, rec, sk, state, defs (its deform notes), ents }
let cur = null;                  // the model being applied (its events)
let ev = [];
let out = null, oi = null, of = null;   // the answer under way: its buffer as ints and as floats

/** PIXI for a thread without a document (render/dynWorker.js has the same; no canvas is ever made here). */
function workerPixi() {
  importScripts('/vendor/pixi.min.js', '/vendor/pixi-spine.js');
  const Q = self.PIXI;
  if (!Q || !Q.spine) throw new Error('PIXI / pixi-spine unavailable');
  const base = Q.settings.ADAPTER;
  Q.settings.ADAPTER = {
    ...base,
    createCanvas: (w, h) => new OffscreenCanvas(w | 0 || 1, h | 0 || 1),
    getCanvasRenderingContext2D: () => self.OffscreenCanvasRenderingContext2D,
    getWebGLRenderingContext: () => self.WebGLRenderingContext,
    getNavigator: () => self.navigator,
    getBaseUrl: () => self.location.href,
    getFontFaceSet: () => self.fonts || null,
    fetch: (url, options) => self.fetch(url, options),
  };
  try { Q.extensions.remove(Q.AccessibilityManager, Q.EventSystem); } catch { /* another build of PIXI */ }
  try { Q.Assets.setPreferences({ preferWorkers: false }); } catch { /* an older Assets */ }
  return Q;
}

const boot = (async () => {
  P = workerPixi();
  const [pixi, gs, sh] = await Promise.all([import('./app/pixi.js'), import('./gpuSkin.js'), import('./poseShared.js')]);
  await pixi.ensurePixi();   // (the client's corrections to pixi-spine's runtimes: render/app/spineFix.js)
  X = { ...sh, GpuSkin: gs.GpuSkin, patchDeform: gs.patchDeform };
  // the deform notes of a twin skeleton: GpuSkin's own code, with "the GPU blends this timeline" told by the page
  const G = gs.GpuSkin.prototype;
  Note.prototype._defer = G._defer;
  Note.prototype._flush = G._flush;
  Note.prototype.cpuDeform = G.cpuDeform;
})();

const KEYED = { keysOf: (tl) => (tl._keyed ? true : null) };
class Note {
  constructor(sk, ns) {
    this.sk = sk;
    this.mesh = KEYED;
    this.defer = false;
    this.dTl = new Array(ns).fill(null);
    this.dA = new Int32Array(ns); this.dB = new Int32Array(ns);
    this.dT = new Float32Array(ns); this.dTime = new Float64Array(ns);
    this.dFa = new Int32Array(ns); this.dFb = new Int32Array(ns);
  }
}

// ---- skeleton data --------------------------------------------------------------------------------------------------

async function loadData(m) {
  const r = await fetch(m.atlas);
  if (!r.ok) throw new Error(`atlas ${r.status}`);
  const text = await r.text();
  // (blank pages of the atlas' own sizes: the regions keep their frames, nothing is downloaded or decoded)
  const atlas = await new Promise((res, rej) => {
    try { new P.spine.TextureAtlas(text, (_name, cb) => cb(new P.BaseTexture(null)), (a) => (a ? res(a) : rej(new Error('atlas not read')))); } catch (e) { rej(e); }
  });
  const got = await P.Assets.load({ src: m.skel, data: { spineAtlas: atlas } });
  const data = got && (got.spineData || got);
  if (!data || !Array.isArray(data.animations)) throw new Error('bad spine data');
  const sig = X.dataSig(data);
  if (!Array.isArray(m.sig) || sig.length !== m.sig.length || sig.some((v, i) => v !== m.sig[i])) throw new Error('another skeleton than the page\'s');
  const k = m.keyed || [];
  for (let i = 0; i + 1 < k.length; i += 2) { const tl = data.animations[k[i]] && data.animations[k[i]].timelines[k[i + 1]]; if (tl) tl._keyed = true; }
  X.patchDeform(data);
  // (one display object per data: pixi-spine does not export its runtimes' classes, and the client's corrections are
  // installed when the first skeleton of a runtime is made — render/app/spineFix.js)
  const sp = new P.spine.Spine(data);
  const rec = {
    data, skel: m.skel, Skel: sp.skeleton.constructor, State: sp.state.constructor,
    sd: new sp.stateData.constructor(data), Skin: (data.defaultSkin || data.skins[0]).constructor, atts: X.indexData(data),
  };
  rec.Entry = sp.state.trackEntryPool.obtain().constructor;   // (the runtime's TrackEntry)
  try { sp.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
  return rec;
}

// ---- models -------------------------------------------------------------------------------------------------------

function addModel(id, dataId, s) {
  const rec = datas.get(dataId);
  if (!rec || !rec.data) return;
  const sk = new rec.Skel(rec.data);
  const state = new rec.State(rec.sd);
  const M = { id, rec, sk, state, defs: new Note(sk, sk.slots.length), ents: new Map(), spare: new Map(), Entry: rec.Entry };
  sk._gs = M.defs;
  state.addListener({
    event: (entry, e) => {
      if (cur !== M || !e || !e.data) return;
      ev.push([M.id, String(e.data.name || ''), String(e.stringValue || e.data.stringValue || ''), String((entry && entry.animation && entry.animation.name) || '')]);
    },
  });
  if (s) {
    if (s.skin) sk.setSkin(X.skinFrom(rec.data, s.skin, rec.Skin));
    const b = s.bones;
    for (let i = 0, o = 0; i < sk.bones.length && o + 6 < b.length; i++, o += 7) {
      const x = sk.bones[i];
      x.x = b[o]; x.y = b[o + 1]; x.rotation = b[o + 2]; x.scaleX = b[o + 3]; x.scaleY = b[o + 4]; x.shearX = b[o + 5]; x.shearY = b[o + 6];
    }
    const put = (list, vals, keys) => { for (let i = 0, o = 0; i < (list || []).length && vals && o < vals.length; i++) for (const k of keys) list[i][k] = vals[o++]; };
    put(sk.ikConstraints, s.ik, ['mix', 'softness', 'bendDirection', 'compress', 'stretch']);
    put(sk.transformConstraints, s.tc, ['rotateMix', 'translateMix', 'scaleMix', 'shearMix']);
    put(sk.pathConstraints, s.pc, ['position', 'spacing', 'rotateMix', 'translateMix']);
    for (let i = 0; i < sk.slots.length; i++) {
      const slot = sk.slots[i], a = s.atts[i];
      slot.attachment = a < 0 ? null : rec.atts[a] || null;
      slot.deform.length = 0;
      const c = slot.color;
      c.r = s.colors[i * 4]; c.g = s.colors[i * 4 + 1]; c.b = s.colors[i * 4 + 2]; c.a = s.colors[i * 4 + 3];
    }
    for (const [si, vals] of s.deform || []) { const df = sk.slots[si] && sk.slots[si].deform; if (df) { df.length = vals.length; for (let k = 0; k < vals.length; k++) df[k] = vals[k]; } }
    if (s.order) for (let i = 0; i < sk.drawOrder.length && i < s.order.length; i++) sk.drawOrder[i] = sk.slots[s.order[i]];
  }
  models.set(id, M);
}

function doOp(op) {
  const kind = op[0];
  if (kind === 'new') { addModel(op[1], op[2], op[3]); return; }
  const M = models.get(op[1]);
  if (!M) return;
  const sk = M.sk;
  if (kind === 'del') models.delete(op[1]);
  else if (kind === X.OP_SKIN) sk.setSkin(X.skinFrom(M.rec.data, op[2], M.rec.Skin));
  else if (kind === X.OP_SLOTS) sk.setSlotsToSetupPose();
  else if (kind === X.OP_BONES) sk.setBonesToSetupPose();
  else if (kind === X.OP_SETUP) sk.setToSetupPose();
  else if (kind === X.OP_ATT) { const slot = sk.slots[op[2]]; if (slot) slot.setAttachment(op[3] < 0 ? null : M.rec.atts[op[3]] || null); }
}

/** The model's track entries as the page's snapshot has them (`n` entries at f[p …]); `changed`: the page's flag. */
function sync(M, f, p, n, changed) {
  const st = M.state, old = M.ents, next = M.spare, anims = M.rec.data.animations;
  next.clear();
  st.tracks.length = 0;
  let prev = null;
  for (let k = 0; k < n; k++, p += X.ENTRY_F) {
    const rid = f[p];
    let e = old.get(rid);
    if (!e) {
      e = new M.Entry();
      e.timelineMode.length = 0; e.timelineHoldMix.length = 0; e.timelinesRotation.length = 0;
      e.listener = null; e.timeScale = 1; e.totalAlpha = undefined;
      e.animationLast = e.nextAnimationLast = f[p + 10];
      e.trackLast = e.nextTrackLast = f[p + 11];
      e._from = false;
      changed = true;
    } else {
      // (AnimationState.update's part for an entry that was applied)
      e.animationLast = e.nextAnimationLast;
      e.trackLast = e.nextTrackLast;
    }
    const fl = f[p + 4];
    e.trackIndex = f[p + 1];
    e.animation = anims[f[p + 3]];
    e.loop = !!(fl & X.E_LOOP); e.holdPrevious = !!(fl & X.E_HOLD_PREV);
    e.next = fl & X.E_NEXT ? e : null;   // (apply only asks whether there is one)
    e.eventThreshold = f[p + 5]; e.attachmentThreshold = f[p + 6]; e.drawOrderThreshold = f[p + 7];
    e.animationStart = f[p + 8]; e.animationEnd = f[p + 9];
    e.delay = f[p + 12]; e.trackTime = f[p + 13]; e.trackEnd = f[p + 14]; e.alpha = f[p + 15];
    e.mixTime = f[p + 16]; e.mixDuration = f[p + 17]; e.interruptAlpha = f[p + 18]; e.mixBlend = f[p + 19];
    e.mixingFrom = null; e.mixingTo = null;
    if (f[p + 2] === 0) st.tracks[e.trackIndex] = e;
    else if (prev) {
      prev.mixingFrom = e; e.mixingTo = prev;
      // (setCurrent: the rotation memory of an entry that begins to mix out starts over)
      if (!e._from) { e._from = true; e.timelinesRotation.length = 0; }
    }
    e._rid = rid;
    prev = e;
    next.set(rid, e);
  }
  // (an entry that left is dropped, not pooled: a crossfading entry may still name it — timelineHoldMix)
  for (const [rid, e] of old) if (!next.has(rid)) e.next = null;
  M.ents = next; M.spare = old;
  if (changed) st.animationsChanged = true;
}

/** Room for `n` more 4-byte fields at `o`. */
function room(o, n) {
  if (out && o + n <= oi.length) return;
  const size = Math.max(4096, (o + n) * 2);
  const b = new ArrayBuffer(size * 4);
  const i2 = new Int32Array(b);
  if (oi) i2.set(oi.subarray(0, o));
  out = b; oi = i2; of = new Float32Array(b);
}

function poseModel(M, useq, flags, f, p, n, o) {
  const sk = M.sk, note = M.defs;
  sync(M, f, p, n, !!(flags & X.S_CHANGED));
  note.defer = !!(flags & X.S_DEFER);
  cur = M;
  try { M.state.apply(sk); } finally { note.defer = false; cur = null; }
  sk.updateWorldTransform();
  const bones = sk.bones, slots = sk.slots, nb = bones.length, ns = slots.length;
  room(o, 8 + nb * 6 + ns * 6 + n * 2);
  oi[o] = M.id; oi[o + 1] = useq;
  let q = o + 4, fl = 0;
  for (let i = 0; i < nb; i++, q += 6) {
    const m = bones[i].matrix;
    of[q] = m.a; of[q + 1] = m.c; of[q + 2] = m.tx; of[q + 3] = m.b; of[q + 4] = m.d; of[q + 5] = m.ty;
  }
  for (let i = 0; i < ns; i++, q += 5) {
    const slot = slots[i], a = slot.attachment, c = slot.color;
    oi[q] = a ? (a._pid === undefined ? -2 : a._pid) : -1;
    of[q + 1] = c.r; of[q + 2] = c.g; of[q + 3] = c.b; of[q + 4] = c.a;
  }
  const order = sk.drawOrder;
  let moved = false;
  for (let i = 0; i < ns && !moved; i++) moved = order[i] !== slots[i];
  if (moved) { fl |= X.R_ORDER; for (let i = 0; i < ns; i++) oi[q++] = order[i].data.index; }
  const cnt = q++;
  let nd = 0;
  for (let i = 0; i < ns; i++) {
    const df = slots[i].deform;
    const len = df ? df.length : 0;
    if (!len) continue;
    const tl = note.dTl[i];
    room(q, 16 + len);
    oi[q] = i; oi[q + 2] = len;
    if (tl) {
      oi[q + 1] = 1; oi[q + 3] = tl._pa; oi[q + 4] = tl._pt; oi[q + 5] = note.dFa[i]; oi[q + 6] = note.dFb[i];
      of[q + 7] = note.dT[i]; of[q + 8] = note.dTime[i];
      q += 9;
    } else {
      oi[q + 1] = 2;
      q += 3;
      for (let k = 0; k < len; k++) of[q + k] = df[k];
      q += len;
    }
    nd++;
  }
  oi[cnt] = nd;
  room(q, 2 + n * 2);
  const ta = q++;
  let nt = 0;
  for (const e of M.ents.values()) if (e.mixingTo && e.totalAlpha !== undefined) { oi[q] = e._rid; of[q + 1] = e.totalAlpha; q += 2; nt++; }
  oi[ta] = nt;
  oi[o + 2] = q - o; oi[o + 3] = fl;
  return q;
}

function frame(m) {
  const t0 = now();
  for (const op of m.ops || []) { try { doOp(op); } catch (e) { post({ t: 'warn', error: errText(e) }); } }
  ev = [];
  const bad = [];
  if (m.spare && (!out || out.byteLength === 0)) { out = m.spare; oi = new Int32Array(out); of = new Float32Array(out); }
  if (!out || out.byteLength === 0) { out = null; oi = null; room(0, 4096); }
  let o = 0, n = 0;
  if (m.snaps && m.len > 0) {
    const f = new Float64Array(m.snaps, 0, m.len);
    let p = 0;
    while (p + 3 < m.len) {
      const id = f[p], useq = f[p + 1], flags = f[p + 2], ne = f[p + 3];
      p += 4;
      const M = models.get(id);
      if (M) {
        try { o = poseModel(M, useq, flags, f, p, ne, o); n++; } catch (e) { bad.push(id); models.delete(id); post({ t: 'warn', error: errText(e) }); }
      }
      p += ne * X.ENTRY_F;
    }
  }
  const buf = out;
  out = null; oi = null; of = null;
  post({ t: 'f', seq: m.seq, buf, len: o, ev, bad, ms: now() - t0, n }, [buf]);
}

function handle(m) {
  if (m.t === 'f') { frame(m); return; }
  if (m.t === 'data') {
    loadData(m).then((rec) => { datas.set(m.id, rec); post({ t: 'data', id: m.id, ok: true }); },
      (e) => post({ t: 'data', id: m.id, ok: false, error: errText(e) }));
    return;
  }
  if (m.t === 'undata') {
    const rec = datas.get(m.id);
    datas.delete(m.id);
    if (rec && ![...datas.values()].some((r) => r.skel === rec.skel)) { try { P.Assets.unload(rec.skel); } catch { /* not loaded */ } }
  }
}

boot.then(() => post({ t: 'ready' }), (e) => post({ t: 'broken', error: errText(e) }));
self.onmessage = (e) => { boot.then(() => { try { handle(e.data); } catch (err) { post({ t: 'broken', error: errText(err) }); } }, () => {}); };
