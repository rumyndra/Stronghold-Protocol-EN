// [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores") the battle models'
// clips applied and their bones posed in a worker (render/poseWorker.js; the page's side: render/poseRemote.js, and
// render/gpuSkin.js "posed in the worker" — test/render/custom-gpu-skin.test.js has the model's own part). Here: what
// both sides must agree on (render/poseShared.js: how a clip, an attachment, a skin and a track entry are named), the
// page's client — the batches, the worker that falls behind, the one that stops answering — and the wiring. That the
// worker's poses are the page's own is the side-by-side check's to say (every model of the roster through a scripted
// life on both, the numbers for the GPU compared step by step: docs/design/client.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENTRY_F, E_LOOP, E_NEXT, S_CHANGED, S_DEFER, OP_SKIN, OP_ATT, OP_SLOTS, indexData, dataSig, skinDesc, skinFrom, noteApplied, packEntries, countEntries } from '../../public/js/render/poseShared.js';
import { POSE_WORKER, poseRemote } from '../../public/js/render/poseRemote.js';
import { PERF } from '../../public/js/render/perfStats.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

class Skin {
  constructor(name) { this.name = name; this.attachments = []; this.bones = []; this.constraints = []; }
  setAttachment(si, name, a) { (this.attachments[si] || (this.attachments[si] = {}))[name] = a; }
}
function skeletonData() {
  const att = (name) => ({ name });
  const def = new Skin('default'), alt = new Skin('alt');
  def.setAttachment(0, 'body', att('body')); def.setAttachment(2, 'eye', att('eye')); def.setAttachment(2, 'eye_closed', att('eye_closed'));
  alt.setAttachment(1, 'sword', att('sword'));
  const deform = () => ({ frameVertices: [[0, 0]], slotIndex: 0 });
  const bones = [{ name: 'root' }, { name: 'arm' }];
  const ik = [{ name: 'ik' }];
  return {
    bones, slots: [{}, {}, {}], skins: [def, alt], ikConstraints: ik, transformConstraints: [], pathConstraints: [],
    animations: [{ name: 'Idle', timelines: [{ frames: [0] }, deform()] }, { name: 'Attack', timelines: [deform()] }],
  };
}

test('both sides name a clip, a deform timeline and an attachment by their place in the skeleton data', () => {
  const a = skeletonData(), b = skeletonData();
  const la = indexData(a), lb = indexData(b);
  assert.deepEqual(la.map((x) => x.name), ['body', 'eye', 'eye_closed', 'sword'], 'skin by skin, slot by slot, name by name');
  assert.deepEqual(la.map((x) => x._pid), [0, 1, 2, 3]);
  assert.equal(indexData(a), la, 'once per data');
  assert.deepEqual([a.animations[0]._pi, a.animations[1]._pi], [0, 1]);
  assert.deepEqual([a.animations[0].timelines[1]._pa, a.animations[0].timelines[1]._pt, a.animations[1].timelines[0]._pa, a.animations[1].timelines[0]._pt], [0, 1, 1, 0], 'a deform timeline: its clip and its place in it');
  assert.equal(a.animations[0].timelines[0]._pa, undefined, 'only deform timelines');
  assert.deepEqual(dataSig(a), dataSig(b), 'the same file read twice');
  b.skins[1].attachments[1].sword.name = 'spear';
  assert.notDeepEqual(dataSig(a), dataSig(b), 'another skeleton: the worker does not pose it');
  assert.equal(lb.length, 4);
});

test('a skin goes over as one of the data\'s own or as its contents; the other side rebuilds it from its own attachments', () => {
  const a = skeletonData(), b = skeletonData();
  indexData(a); const lb = indexData(b);
  assert.equal(skinDesc(a, null), null);
  assert.deepEqual(skinDesc(a, a.skins[1]), { i: 1 });
  assert.equal(skinFrom(b, { i: 1 }, Skin), b.skins[1]);
  // a skin composed on the page (SpineActor's held weapon: the base skin and another on top)
  const held = new Skin('held');
  held.setAttachment(0, 'body', a.skins[0].attachments[0].body);
  held.setAttachment(1, 'sword', a.skins[1].attachments[1].sword);
  held.bones.push(a.bones[1]); held.constraints.push(a.ikConstraints[0]);
  const desc = skinDesc(a, held);
  assert.deepEqual(desc, { e: [0, 'body', 0, 1, 'sword', 3], b: [1], c: [0, 0], name: 'held' });
  assert.deepEqual(JSON.parse(JSON.stringify(desc)), desc, 'plain data: it crosses to the worker');
  const twin = skinFrom(b, desc, Skin);
  assert.equal(twin.attachments[0].body, lb[0], 'the worker\'s own attachment objects');
  assert.equal(twin.attachments[1].sword, lb[3]);
  assert.deepEqual([twin.bones[0], twin.constraints[0]], [b.bones[1], b.ikConstraints[0]]);
});

/** A track entry as the 3.8 runtime's (the fields the snapshot carries). */
function entry(anim, o = {}) {
  return {
    animation: anim, loop: false, holdPrevious: false, next: null, mixingFrom: null, eventThreshold: 0, attachmentThreshold: 0, drawOrderThreshold: 0,
    animationStart: 0, animationEnd: 2, animationLast: -1, nextAnimationLast: -1, trackLast: -1, nextTrackLast: -1, delay: 0, trackTime: 0,
    trackEnd: Number.MAX_VALUE, alpha: 1, mixTime: 0, mixDuration: 0, interruptAlpha: 1, mixBlend: 2,
    getAnimationTime() { return this.loop ? (this.trackTime % (this.animationEnd - this.animationStart)) + this.animationStart : Math.min(this.trackTime + this.animationStart, this.animationEnd); },
    ...o,
  };
}

test('a snapshot: every track entry and those it crossfades from, numbered per model; what apply would have noted is noted here', () => {
  const d = skeletonData(); indexData(d);
  const from = entry(d.animations[0], { loop: true, trackTime: 5.5, mixDuration: 0.12 });
  const cur = entry(d.animations[1], { trackTime: 0.25, mixingFrom: from, mixTime: 0.05, mixDuration: 0.12, interruptAlpha: 0.5, next: {} });
  const st = { tracks: [cur, null, entry(d.animations[0], { delay: 1, alpha: 0.5 })] };
  assert.equal(countEntries(st), 3);
  const ids = { n: 0 }, out = new Float64Array(4 + 3 * ENTRY_F);
  assert.equal(packEntries(st, out, 4, ids), 3);
  const row = (k) => [...out.subarray(4 + k * ENTRY_F, 4 + (k + 1) * ENTRY_F)];
  // number, track, depth, clip, flags | thresholds | start, end, last, trackLast | delay, time, end, alpha | mix …
  assert.deepEqual(row(0), [1, 0, 0, 1, E_NEXT, 0, 0, 0, 0, 2, -1, -1, 0, 0.25, Number.MAX_VALUE, 1, 0.05, 0.12, 0.5, 2]);
  assert.deepEqual(row(1).slice(0, 5), [2, 0, 1, 0, E_LOOP]);
  assert.equal(row(1)[13], 5.5);
  assert.deepEqual(row(2).slice(0, 4), [3, 2, 0, 0]);
  assert.deepEqual([cur._rid, from._rid], [1, 2], 'an entry keeps its number');
  packEntries(st, out, 4, ids);
  assert.deepEqual([row(0)[0], row(1)[0], ids.n], [1, 2, 3]);
  // a clip that is not the data's own (the runtime's empty animation): not the worker's to pose
  st.tracks[1] = entry({ name: '<empty>' });
  assert.equal(packEntries(st, out, 4, ids), -1);
  st.tracks[1] = null;
  // AnimationState.apply's bookkeeping, which update reads back (a queued clip starts by trackLast): not for a delayed track
  noteApplied(st);
  assert.deepEqual([cur.nextAnimationLast, cur.nextTrackLast, from.nextAnimationLast, from.nextTrackLast], [0.25, 0.25, 1.5, 5.5]);
  assert.equal(st.tracks[2].nextTrackLast, -1);
});

/** The client with a worker that only records (and answers when told to). */
function client() {
  const posts = [];
  class FakeWorker {
    constructor(url) { this.url = String(url); FakeWorker.last = this; }
    postMessage(m) { posts.push(m); }
    terminate() { this.dead = true; }
  }
  const saved = { Worker: globalThis.Worker };
  globalThis.Worker = FakeWorker;
  POSE_WORKER.enabled = true; POSE_WORKER.broken = false; POSE_WORKER.why = '';
  const R = new (poseRemote().constructor)();
  const d = skeletonData();
  const model = (o = {}) => {
    const gs = {
      o: { skel: '/assets/spine/op/x/front/x.skel', ...o }, spine: { spineData: d, state: { tracks: [entry(d.animations[0], { loop: true })], animationsChanged: true } },
      mesh: { keysOf: (tl) => (tl === d.animations[0].timelines[1] ? new Int32Array(1) : null) },
      remoteOn: 1, rid: 0, rSeq: 0, rIds: { n: 0 }, rSnap: null, rSnapN: 0, rChanged: false, taken: [], gone: [],
      _state() { return { bones: new Float64Array(0) }; },
      _take(i32, f32, o) { this.taken.push([i32[o + 1], f32[o + 4]]); },
      _unadopt(tell) { this.gone.push(tell); this.remoteOn = 0; },
    };
    return gs;
  };
  const answer = (seq, recs = [], extra = {}) => {
    const i32 = new Int32Array(64), f32 = new Float32Array(i32.buffer);
    let o = 0;
    for (const [id, useq, v] of recs) { i32[o] = id; i32[o + 1] = useq; i32[o + 2] = 5; f32[o + 4] = v; o += 5; }
    FakeWorker.last.onmessage({ data: { t: 'f', seq, buf: i32.buffer, len: o, ev: [], bad: [], ms: 1.5, n: recs.length, ...extra } });
  };
  return { R, d, posts, model, answer, worker: () => FakeWorker.last, restore: () => { globalThis.Worker = saved.Worker; } };
}
const micro = () => new Promise((r) => queueMicrotask(r));

test('the client: a model is handed over once the worker has its skeleton; a frame\'s snapshots leave together', async () => {
  const c = client();
  try {
    const { R, posts } = c, a = c.model({ atlas: '/assets/x.atlas' }), b = c.model();
    assert.equal(R.adopt(a), false, 'the worker has not got the skeleton yet');
    assert.match(c.worker().url, /poseWorker\.js$/);
    // the skeleton is asked for once: its file, its atlas (the manifest's, else next to it), the timelines the GPU blends
    assert.equal(posts.length, 1);
    assert.deepEqual([posts[0].t, posts[0].skel, posts[0].atlas, [...posts[0].keyed]], ['data', '/assets/spine/op/x/front/x.skel', '/assets/x.atlas', [0, 1]]);
    assert.deepEqual(posts[0].sig, dataSig(c.d));
    c.worker().onmessage({ data: { t: 'data', id: posts[0].id, ok: true } });
    assert.equal(R.adopt(a), false, 'nor is its script running');
    c.worker().onmessage({ data: { t: 'ready' } });
    assert.equal(R.adopt(a), true);
    assert.equal(R.adopt(b), true);
    assert.deepEqual([a.rid, b.rid, R.stats().models], [1, 2, 2]);
    // an update of each: the entries as they are, numbered; the state's "changed" flag goes with the snapshot
    assert.equal(R.snap(a, true), true);
    assert.equal(R.snap(b, false), true);
    assert.equal(a.spine.state.animationsChanged, false);
    R.op(a, OP_ATT, 2, c.d.skins[0].attachments[2].eye);
    assert.equal(posts.length, 1, 'nothing leaves inside the frame');
    await micro();
    assert.equal(posts.length, 2);
    const m = posts[1];
    assert.deepEqual([m.t, m.seq, m.len], ['f', 1, 2 * (4 + ENTRY_F)]);
    assert.deepEqual(m.ops.map((x) => x.slice(0, 3)), [['new', 1, 1], ['new', 2, 1], [OP_ATT, 1, 2]]);
    assert.equal(m.ops[2][3], 1, 'the attachment by its number');
    const f = new Float64Array(m.snaps);
    assert.deepEqual([f[0], f[1], f[2], f[3]], [1, 1, S_CHANGED | S_DEFER, 1]);
    assert.deepEqual([f[4 + ENTRY_F], f[4 + ENTRY_F + 2]], [2, S_CHANGED]);
    // the answer: each model takes its record; the worker's time goes to the frame meter
    PERF.on = true;
    c.answer(1, [[1, 1, 0.5], [2, 1, 0.25], [9, 1, 1]]);
    PERF.on = false;
    assert.deepEqual([a.taken, b.taken], [[[1, 0.5]], [[1, 0.25]]]);
    assert.deepEqual(PERF.psw, [1.5, 3]);
    // a skin and the setup pose calls are mirrored in order
    R.op(a, OP_SKIN, c.d.skins[1]); R.op(a, OP_SLOTS);
    await micro();
    assert.deepEqual(posts[2].ops, [[OP_SKIN, 1, { i: 1 }], [OP_SLOTS, 1]]);
    assert.ok(posts[2].spare instanceof ArrayBuffer, 'the answer\'s buffer goes back for the next one');
    c.answer(2);
    // a model that goes: the worker is told; the meter's line goes with the last one
    R.remove(a); R.remove(b);
    await micro();
    assert.deepEqual(posts[3].ops, [['del', 1], ['del', 2]]);
    assert.equal(PERF.psw, null);
  } finally { c.restore(); }
});

test('the client never waits: a worker that falls behind poses fewer frames; one that stops answering gives the models back', async () => {
  const c = client();
  const realNow = performance.now.bind(performance);
  let clock = 1000;
  try {
    const { R, posts } = c, a = c.model();
    R.dataOf(a);
    c.worker().onmessage({ data: { t: 'ready' } });
    c.worker().onmessage({ data: { t: 'data', id: 1, ok: true } });
    performance.now = () => clock;
    R.adopt(a);
    // two batches unanswered: the third frame's snapshot is held, and replaced by the fourth's
    for (let i = 0; i < 4; i++) { clock += 16; a.spine.state.tracks[0].trackTime = i; a.spine.state.animationsChanged = i === 2; R.snap(a, true); await micro(); }
    assert.equal(posts.filter((m) => m.t === 'f').length, 2);
    assert.equal(R.stats().ahead, 2);
    c.answer(1, [[1, 1, 0]]);
    const sent = posts.filter((m) => m.t === 'f');
    assert.equal(sent.length, 3, 'sent as soon as an answer arrives');
    const f = new Float64Array(sent[2].snaps);
    assert.deepEqual([f[1], f[2], f[4 + 13]], [4, S_CHANGED | S_DEFER, 3], 'the latest snapshot — and a "changed" of the one dropped is kept');
    // the page slept (its frames stood still): no fault of the worker
    clock += 60000; R.snap(a, true); await micro();
    assert.equal(POSE_WORKER.broken, false);
    // frames go on and no answer comes for 3 s: every model is posed on the page again, for good
    for (let i = 0; i < 200 && !POSE_WORKER.broken; i++) { clock += 16; R.snap(a, true); await micro(); }
    assert.equal(POSE_WORKER.broken, true);
    assert.match(POSE_WORKER.why, /no answer/);
    assert.deepEqual(a.gone, [false]);
    assert.equal(c.worker().dead, true);
    assert.equal(PERF.psx, POSE_WORKER.why);
    assert.equal(R.usable(), false);
    assert.equal(R.adopt(a), false);
    // a worker whose script never starts (20 s): given up as well — the meter says so, the models were the page's all along
    POSE_WORKER.broken = false; POSE_WORKER.why = '';
    const c2 = client();
    const b = c2.model();
    assert.equal(c2.R.adopt(b), false);
    clock += 19000; assert.equal(c2.R.adopt(b), false); assert.equal(POSE_WORKER.broken, false);
    clock += 2000; assert.equal(c2.R.adopt(b), false);
    assert.deepEqual([POSE_WORKER.broken, POSE_WORKER.why, c2.worker().dead], [true, 'the worker did not start', true]);
  } finally { performance.now = realNow; POSE_WORKER.broken = false; POSE_WORKER.why = ''; PERF.psx = ''; c.restore(); }
});

test('a skeleton the worker cannot read, a model it fails on and its events', async () => {
  const c = client();
  try {
    const { R } = c, a = c.model(), heard = [];
    a.o.event = (...x) => heard.push(x);
    R.dataOf(a);
    c.worker().onmessage({ data: { t: 'ready' } });
    c.worker().onmessage({ data: { t: 'data', id: 1, ok: false, error: 'atlas 404' } });
    assert.equal(R.adopt(a), false, 'that skeleton stays on the page');
    assert.equal(POSE_WORKER.broken, false, 'the others do not');
    const b = c.model();
    b.spine.spineData = skeletonData();
    b.o.event = (...x) => heard.push(x);
    R.dataOf(b);
    c.worker().onmessage({ data: { t: 'data', id: 2, ok: true } });
    assert.equal(R.adopt(b), true);
    R.snap(b, true); await micro();
    c.answer(1, [], { ev: [[b.rid, 'OnPlayAudio', 'sword_in', 'Revive']], bad: [b.rid] });
    assert.deepEqual(heard, [['OnPlayAudio', 'sword_in', 'Revive']]);
    assert.deepEqual(b.gone, [true]);
  } finally { c.restore(); }
});

test('wired: the worker, the actor, the switch, the frame meter', () => {
  const worker = read('public/js/render/poseWorker.js'), remote = read('public/js/render/poseRemote.js'), gs = read('public/js/render/gpuSkin.js'), spine = read('public/js/render/spine.js');
  // Node has no Worker: models are posed here
  assert.equal(poseRemote().usable(), false);
  assert.match(remote, /new Worker\(new URL\('\.\/poseWorker\.js', import\.meta\.url\)\)/);
  // the worker: the runtime's own apply and world transforms on a twin, GpuSkin's own deform notes, no texture
  assert.match(worker, /importScripts\('\/vendor\/pixi\.min\.js', '\/vendor\/pixi-spine\.js'\)/);
  assert.match(worker, /await pixi\.ensurePixi\(\);/);
  assert.match(worker, /try \{ M\.state\.apply\(sk\); \} finally \{ note\.defer = false; cur = null; \}\n  sk\.updateWorldTransform\(\);/);
  assert.match(worker, /Note\.prototype\._defer = G\._defer;\n  Note\.prototype\._flush = G\._flush;/);
  assert.match(worker, /new P\.spine\.TextureAtlas\(text, \(_name, cb\) => cb\(new P\.BaseTexture\(null\)\)/);
  assert.match(worker, /another skeleton than the page\\'s/);
  // the model: the clock on the page, the snapshot to the worker; an answer older than a change made here is dropped
  assert.match(gs, /st\.update\(dt\);\n    noteApplied\(st\);/);
  assert.match(gs, /if \(useq < this\.rOpSeq\) return;/);
  assert.match(gs, /if \(this\.rOk\) this\._adopt\(\);/);
  // the actor: made with the client and its file; its skeleton changes mirrored; a clip counts as posed when its pose is in
  assert.match(spine, /remote: poseRemote\(\), skel: typeof entry\?\.skel === 'string' \? entry\.skel : ''/);
  assert.match(spine, /_setSkin\(skel, skin\) \{\n    skel\.setSkin\(skin\);\n    if \(this\.gpu\) this\.gpu\.op\(OP_SKIN, skin\);/);
  assert.match(spine, /_setAtt\(slot, att\) \{\n    slot\.setAttachment\(att\);\n    if \(this\.gpu\) this\.gpu\.op\(OP_ATT, slot\.data\.index, att\);/);
  assert.doesNotMatch(spine.replace(/_setSkin\(skel, skin\) \{\n    skel\.setSkin\(skin\);/, '').replace(/_setAtt\(slot, att\) \{\n    slot\.setAttachment\(att\);/, ''), /skel\.setSkin\(|slot\.setAttachment\(/, 'no change to the skeleton goes unmirrored');
  assert.match(spine, /this\._applied = !remote \|\| \(this\.gpu\.made\(this\._needSeq\) \? this\.gpu\.shown\(this\._needSeq\) : !posed\);/);
  // ([CUSTOM 2026-12-05] (owner: "one toggle for CPU Multi-Threading")) the switch: 画面预设 CPU多线程, on in every preset, live
  const gfx = read('public/js/graphics.js');
  assert.match(gfx, /cpuThreads: Object\.freeze\(\[false, true\]\)/);
  // ([CUSTOM 2026-12-06] no presets any more: on unless switched off — graphics.js gfxFeatures)
  assert.match(gfx, /export function gfxFeatures\(\{ powerSaver = false, hudAnim = true, gpuAccel = true, cpuThreads = true, liteFx = false \} = \{\}\)/);
  assert.match(read('public/js/render/app.js'), /POSE_WORKER\.enabled = g\.cpuThreads !== false;/);
  assert.match(read('public/js/ui/settings.js'), /<\$\{Toggle\} label=\$\{t\('CPU多线程'\)\} testid="gfx-cpuThreads" help=\$\{HELP\.cpuThreads\(\)\} value=\$\{g\.cpuThreads !== false\} onChange=\$\{\(v\) => setGfx\('cpuThreads', v\)\} \/>/);
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) assert.match(read(`public/i18n/${lang}.json`), /"CPU多线程": "[^"]+"/, lang);
  // the frame meter: the worker's time, or why the page poses
  const hud = read('public/js/render/perfHud.js');
  assert.match(hud, /`POSE worker \$\{d1\(this\.psw\[0\]\)\} ms \(\$\{r\(this\.psw\[1\]\)\}\)`/);
  assert.match(hud, /`POSE worker off: \$\{String\(this\.psx\)\.slice\(0, 60\)\}`/);
});
