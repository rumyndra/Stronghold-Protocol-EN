// render/ofx/fxWorker.js — [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores")
// the battle's official effects simulated in a worker. The page's 7.7 ms a frame in a two-board boss fight (the frame
// meter, owner's phone) were the effect player's own work: every effect's clips, node matrices, particle systems and
// trails, and the writing of what they draw into the stream (stream.js). All of that runs HERE, as it is: this worker
// runs player.js's own OfxPlayer / Instance / SBatch on stand-ins for PIXI (no canvas, no GL) and hands each frame's
// stream — the vertex arrays, the record array, and a row per draw — to the page, which uploads and draws it
// (remote.js). What stays on the page is what needs the page: where an effect is (the unit it follows), its depth among
// the units, the textures and the draws themselves.
//
// In:  { t: 'frame', seq, dt, cam, flags, cmds, spare } — `cmds` in order:
//        ['play', id, key, prefab, opts, missing]   start an effect (opts: plain data; missing: textures that failed)
//        ['set', id, state, line]                   where it is now (remote.js Front.state)
//        ['stop' | 'release' | 'kill', id] · ['fade', id, s] · ['advance', id, s] · ['hold', id, on]
//        ['node', id, index, 't' | 'q' | 's', k, value]   a node's own transform set by the caller
//        ['seed', n]                                (the picture check) the random numbers from here on
//      { t: 'doc', key } — an effect document about to be played from: loaded here too, answered { t: 'doc', key, ok }
//      { t: 'doc', key, base, sk, map } — one the page made (an outfit's: player.js skinDocOf): made here the same way
// Out: { t: 'frame', seq, … } — see pack(); { t: 'ready' } once; { t: 'doc', key, ok }; { t: 'broken', error }.

import { OfxLibrary, OfxPlayer, OFX_INST, OFX_FAST, GROUND_N, skinDocOf } from './player.js';
import { Camera } from '../projection.js';

const post = (m, transfer) => globalThis.postMessage(m, transfer || []);
const errText = (e) => String((e && (e.stack || e.message)) || e).slice(0, 600);

// ---- PIXI's stand-ins: what player.js touches of it on the stream path ----
function standIn() {
  class Container {
    constructor() { this.children = []; this.zIndex = 0; this.visible = true; this.parent = null; this.sortableChildren = false; }
    addChild(c) { this.children.push(c); c.parent = this; return c; }
    destroy() { const p = this.parent; if (p) { const i = p.children.indexOf(this); if (i >= 0) p.children.splice(i, 1); this.parent = null; } }
  }
  class Matrix { constructor() { this.a = 1; this.b = 0; this.c = 0; this.d = 1; this.tx = 0; this.ty = 0; } }
  class Resource {}
  const white = { texName: '', baseTexture: { texName: '' } };
  return {
    Container, Matrix, Resource, Texture: { WHITE: white },
    Program: { from: () => ({}) }, State: { for2d: () => ({ blendMode: 0 }) },
    BLEND_MODES: { ADD: 1, NORMAL: 0, ERASE: 26 }, TYPES: { FLOAT: 5126 }, FORMATS: { RGBA: 6408 }, ALPHA_MODES: { NPM: 0 },
    WRAP_MODES: { REPEAT: 10497, CLAMP: 33071 }, MIPMAP_MODES: { OFF: 0 }, SCALE_MODES: { NEAREST: 0 },
  };
}
// (a renderer the stream takes for a WebGL 2 one; nothing of it is ever called: nothing is drawn here)
const standInRenderer = () => ({ gl: { ONE: 1, ZERO: 0, ONE_MINUS_SRC_ALPHA: 771, createVertexArray() {} }, state: { blendModes: [] }, context: { webGLVersion: 2 }, batch: {}, shader: {}, texture: {}, geometry: {}, CONTEXT_UID: 1 });

const P = standIn();
const lib = new OfxLibrary(P, standInRenderer());
const layers = { char: new P.Container(), ground: new P.Container(), units: new P.Container() };
OFX_FAST.enabled = true;
const player = new OfxPlayer(P, lib, layers, { stream: true });
player.stackRule = false;   // (the page decides which copy fades: remote.js)
const stream = player.stream;

// textures: names (the page has the pictures). One that failed to load there is none here either (matUniforms).
const missing = new Set();
const texes = new Map();
lib.texture = (name) => {
  let e = texes.get(name);
  if (!e) { e = { tex: missing.has(name) ? null : { texName: name, baseTexture: { texName: name } }, ready: true }; texes.set(name, e); }
  return e;
};
lib.ready = () => true;
lib.prepare = () => Promise.resolve(true);
// the board's heights: the page has them — here only whether there are any (player.js _drawMesh: the ground test)
const GROUND = { tex: { texName: '#ground', baseTexture: { texName: '#ground' } }, n: GROUND_N };
let ground = false;
player.groundTexture = () => (ground ? GROUND : null);

// meshes by name (a batch drawn instanced tells the page which one)
const meshIds = new WeakMap();
const known = new Set();
function loadDoc(key) {
  return lib.load(key).then((doc) => {
    if (doc && !known.has(key)) { known.add(key); for (const name of Object.keys(doc.meshes || {})) { const m = doc.meshes[name]; if (m && typeof m === 'object') meshIds.set(m, name); } }
    return doc;
  });
}

const insts = new Map();      // id → Instance
const waiting = new Map();    // id → [commands] while its document loads
const cam = new Camera({});
let blockSeq = 0;
const blockIds = new WeakMap();   // a shared uniform block → { id, sent }
let workMs = 0;

function start(c) {
  const [, id, key, prefab, opts, miss] = c;
  if (miss) for (const n of miss) { missing.add(n); const e = texes.get(n); if (e) e.tex = null; }
  const inst = player.play(key, prefab, opts);
  if (!inst) { dead.push(id); return false; }
  inst._id = id; inst._key = key;
  // its batches in node order: the page knows each by its place here
  const bl = inst._bl = [];
  for (const st of inst.nodes) if (st.batch) { st.batch._k = bl.length; st.batch._told = false; st.batch._ver = -1; bl.push(st.batch); }
  insts.set(id, inst);
  return true;
}

function apply(c) {
  const t = c[0], id = c[1];
  if (t === 'seed') { let k = id >>> 0; Math.random = () => { k = (k + 0x6D2B79F5) >>> 0; let x = k; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; return; }
  const w = waiting.get(id);
  if (w) { w.push(c); return; }
  if (t === 'play') {
    if (lib.doc(c[2])) { start(c); return; }
    // (its document is not here yet: this effect's commands wait for it, in order — the others go on)
    const q = [];
    waiting.set(id, q);
    loadDoc(c[2]).then(() => { waiting.delete(id); if (!lib.doc(c[2])) dead.push(id); else if (start(c)) for (const x of q) apply(x); }).catch(() => { waiting.delete(id); dead.push(id); });
    return;
  }
  const inst = insts.get(id);
  if (!inst) return;
  if (t === 'set') {
    const s = c[2], o = inst.opts;
    o.roll = s[3]; o.flip = s[4] > 0.5; o.scale = s[5]; o.rotY = s[6]; o.rot = s[7];
    // (the frame it is placed in: 0 the operator's — no name or 'char' —, 1 the map's, 2 along a direction)
    const code = s[8] | 0;
    if (code !== (o.frame === 'map' ? 1 : o.frame === 'dir' ? 2 : 0)) o.frame = code === 1 ? 'map' : code === 2 ? 'dir' : undefined;
    if (s[9] === s[9]) o.dir = [s[9], s[10], s[11]];
    inst.fxAlpha = s[12];
    o.speed = s[13];
    o.line = c[3] || null;
    inst.move(s[0], s[1], s[2]);
  } else if (t === 'stop') inst.stop();
  else if (t === 'release') inst.release();
  else if (t === 'kill') inst.kill();
  else if (t === 'fade') inst.fade = c[2];
  else if (t === 'hold') inst.holdTrail = !!c[2];
  else if (t === 'advance') { for (let x = c[2]; x > 1e-6; x -= 1 / 30) inst.update(Math.min(1 / 30, x)); }
  else if (t === 'node') { const st = inst.nodes[c[2]]; if (st && st[c[3]]) { st[c[3]][c[4]] = c[5]; inst.touch(); } }
}
const dead = [];

// ---- the frame's stream for the page ----
const ROW_I = 10, ROW_F = 4, PP = 24, BLK = 92;   // ([CUSTOM 2026-12-04] stream.js MAT_VEC4 × 4: the UV turns added)
let rowI = new Int32Array(ROW_I * 512), rowF = new Float32Array(ROW_F * 512), rowP = new Float32Array(PP * 256), rowB = new Float32Array(BLK * 64);

/**
 * { nv, ni, nrec, pos, uv, col, c1, c2, idx, rec (ArrayBuffers, handed over), n (draws),
 *   ri: Int32Array n × [inst, k, i0, vn, p0, pn, m0, mn, clip, block] (block: a shared block's id, or −1: its own, the
 *       next 92 floats of `rb`), rf: Float32Array n × [time, alpha, gn0, gn1], rp: the particles' parameters (24 floats
 *       for each row with pn > 0, in row order), rb,
 *   blocks: [[id, Float32Array(92)]] shared blocks not sent before,
 *   made: [{ inst, k, node (0: the instance's own, 1: its back), sortKey, skip, erase, tex: [name | null × 7], mesh }]
 *       batches drawing for the first time,
 *   dead: [id] effects that ended, ms: this frame's work }
 */
function pack(seq) {
  const frame = stream.frame;
  let n = 0, np = 0, nb = 0;
  const made = [], blocks = [];
  for (const inst of insts.values()) {
    const bl = inst._bl;
    for (let k = 0; k < bl.length; k++) {
      const b = bl[k];
      if (b.frame !== frame || b.skip || (b.vn === 0 && b.pn === 0 && b.mn === 0) || !b.block) continue;
      if (!b._told) {
        b._told = true;
        made.push({ inst: inst._id, k, node: b.node === inst.back ? 1 : 0, sortKey: b.sortKey, skip: !!b.skip, erase: !!b.erase,
          tex: b.tb.map((t) => (t ? t.texName : null)), mesh: b.instM ? meshIds.get(b.instM) || null : null, doc: inst._key });
      }
      if ((n + 1) * ROW_I > rowI.length) { const a = new Int32Array(rowI.length * 2); a.set(rowI); rowI = a; const f = new Float32Array(rowF.length * 2); f.set(rowF); rowF = f; }
      let ref = -1;
      if (b.block !== b.own) {
        let e = blockIds.get(b.block);
        if (!e) { e = { id: ++blockSeq }; blockIds.set(b.block, e); blocks.push([e.id, b.block.data.slice()]); }
        ref = e.id;
      } else {
        if ((nb + 1) * BLK > rowB.length) { const a = new Float32Array(rowB.length * 2); a.set(rowB); rowB = a; }
        rowB.set(b.block.data, nb * BLK); nb++;
      }
      const o = n * ROW_I;
      rowI[o] = inst._id; rowI[o + 1] = k; rowI[o + 2] = b.i0; rowI[o + 3] = b.vn; rowI[o + 4] = b.p0; rowI[o + 5] = b.pn;
      rowI[o + 6] = b.m0; rowI[o + 7] = b.mn; rowI[o + 8] = b.clip; rowI[o + 9] = ref;
      const f = n * ROW_F;
      rowF[f] = b.time; rowF[f + 1] = b.alpha; rowF[f + 2] = b.gn0; rowF[f + 3] = b.gn1;
      if (b.pn > 0) {
        if ((np + 1) * PP > rowP.length) { const a = new Float32Array(rowP.length * 2); a.set(rowP); rowP = a; }
        rowP.set(b.pp, np * PP); np++;
      }
      n++;
    }
  }
  for (const [id, inst] of insts) if (inst.dead) { insts.delete(id); dead.push(id); }
  const ri = rowI.slice(0, n * ROW_I), rf = rowF.slice(0, n * ROW_F), rp = rowP.slice(0, np * PP), rb = rowB.slice(0, nb * BLK);
  const s = stream;
  // ([CUSTOM 2026-12-31] uc: the custom streams this frame's vertices need — stream.js OfxStream._upload: 1 custom 1, 2 custom 2)
  const m = { t: 'frame', seq, uc: (s.useC1 ? 1 : 0) | (s.useC2 ? 2 : 0), nv: s.nv, ni: s.ni, nrec: s.nrec, pos: s.pos.buffer, uv: s.uv.buffer, col: s.col.buffer, c1: s.c1.buffer, c2: s.c2.buffer,
    idx: s.idx.buffer, rec: s.rec.buffer, n, ri, rf, rp, rb, blocks, made, dead: dead.splice(0), ms: workMs, count: insts.size };
  // (the arrays' sizes, read before they go: a handed-over array has none)
  const idxN = s.idx.length, recN = s.rec.length;
  post(m, [m.pos, m.uv, m.col, m.c1, m.c2, m.idx, m.rec, ri.buffer, rf.buffer, rp.buffer, rb.buffer]);
  rearm(idxN, recN);
}

/** The stream's arrays went to the page: the ones it sent back (when still large enough), or new ones. */
const spares = [];
function rearm(idxN, recN) {
  const s = stream, cap = s.capV;
  let sp = null;
  while (spares.length) { const x = spares.pop(); if (x.pos.byteLength === cap * 8 && x.idx.byteLength >= idxN * 4 && x.rec.byteLength === recN * 4) { sp = x; break; } }
  if (sp) {
    s.pos = new Float32Array(sp.pos); s.uv = new Float32Array(sp.uv); s.col = new Float32Array(sp.col); s.c1 = new Float32Array(sp.c1); s.c2 = new Float32Array(sp.c2);
    s.idx = new Uint32Array(sp.idx); s.rec = new Float32Array(sp.rec);
  } else {
    s.pos = new Float32Array(cap * 2); s.uv = new Float32Array(cap * 2); s.col = new Float32Array(cap * 4); s.c1 = new Float32Array(cap * 4); s.c2 = new Float32Array(cap * 4);
    s.idx = new Uint32Array(idxN); s.rec = new Float32Array(recN);
  }
}

function frame(m) {
  const t0 = performance.now();
  if (m.spare) for (const x of m.spare) spares.push(x);
  const f = m.flags || {};
  OFX_INST.enabled = f.inst !== false;
  player.holdTrails = !!f.hold;
  player.lite = !!f.lite;
  // [CUSTOM 2026-12-31] (owner: "Yes all of these go into the power saving suite") 省电模式's half rate (render/animRate.js):
  // every particle's record carries its velocity — the page carries it on along it on the frames between (remote.js _coast)
  player.coast = !!f.coast;   // [CUSTOM 2026-12-07] (owner: "Sorry not low, lite") 设置「精简特效」: the effects started in this frame's commands (player.js liteOf)
  ground = !!f.ground;
  player.groundAt = ground ? () => 0 : null;
  const c = m.cam;
  if (c) { for (const k in c) cam[k] = c[k]; cam.update(); }
  for (const x of m.cmds || []) { try { apply(x); } catch (e) { try { console.warn('[fx worker] command', x && x[0], e); } catch { /* quiet */ } } }
  // (an effect whose update or draw throws is ended by the player itself: player.js OfxPlayer.update)
  player.update(m.dt, cam);
  workMs = performance.now() - t0;
  pack(m.seq);
}

globalThis.onmessage = ({ data: m }) => {
  try {
    if (m.t === 'frame') frame(m);
    // (a document the page is about to play from: fetched and prepared here too — the page waits for the answer)
    // … or one the page MADE (an outfit's: the operator's document with the outfit's effects swapped in — battle.js
    // _skinDoc): made here the same way from this worker's own two documents
    else if (m.t === 'doc' && m.base) Promise.all([loadDoc(m.base), m.sk ? loadDoc(m.sk) : null]).then(([b, s]) => { if (b) lib.docs.set(m.key, skinDocOf(b, s || null, m.map || {}, m.key)); post({ t: 'doc', key: m.key, ok: !!b }); }, () => post({ t: 'doc', key: m.key, ok: false }));
    else if (m.t === 'doc') loadDoc(m.key).then((d) => post({ t: 'doc', key: m.key, ok: !!d }), () => post({ t: 'doc', key: m.key, ok: false }));
  } catch (e) {
    post({ t: 'broken', error: errText(e) });
  }
};
post({ t: 'ready' });
