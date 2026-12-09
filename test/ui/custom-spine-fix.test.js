// [CUSTOM 2026-11-28] (owner: "some of the l2d are drawn incorrectly, i saw dusk no face missing half body, archetto
// hands looks weird, civilight eterna doesn't loop properly has a jump cut") public/js/render/app/spineFix.js — the
// corrections to pixi-spine's clipping and to its yDown poses — and the animated illustration's looping clip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fixSpineClipping, fixSpineYDown, patchSpineRuntime, fixPathRuntime } from '../../public/js/render/app/spineFix.js';

const require = createRequire(new URL('../../package.json', import.meta.url));
let r = null, base = null;
try { r = require('@pixi-spine/runtime-3.8'); base = require('@pixi-spine/base'); } catch { /* not installed */ }
const noSpine = !r && 'pixi-spine is not installed';

// The runtime's prototypes are patched once for the whole file (the client does the same once per page).
const patched = r ? patchSpineRuntime(r.Bone.prototype, r.IkConstraint.prototype, base.settings) : null;

/** A skeleton's world pose in yDown and in y-up (the library's settings restored afterwards). */
function poses(data, apply = null) {
  const keep = base.settings.yDown;
  const pose = (yDown) => {
    base.settings.yDown = yDown;
    const sk = new r.Skeleton(data);
    sk.setToSetupPose();
    if (apply) apply(sk);
    sk.updateWorldTransform();
    return sk;
  };
  try { return { up: pose(false), down: pose(true) }; } finally { base.settings.yDown = keep; }
}
/** The largest distance between a bone of the y-up pose and the mirror image of its yDown pose (position, and axes ×100). */
function mirrorError(up, down) {
  let worst = 0;
  for (let i = 0; i < up.bones.length; i++) {
    const u = up.bones[i], w = down.bones[i];
    worst = Math.max(worst, Math.hypot(u.worldX - w.worldX, u.worldY + w.worldY),
      100 * Math.hypot(u.matrix.a - w.matrix.a, u.matrix.c - w.matrix.c, u.matrix.b + w.matrix.b, u.matrix.d + w.matrix.d));
  }
  return worst;
}
/** A small skeleton: root → arm (rotated) → forearm (NoRotationOrReflection) → hand, a one-bone IK on the forearm, a foot
 * (OnlyTranslation) under the root with a one-bone IK, and a NoScale bone under a bone scaled to 0. */
function testSkeleton() {
  const d = new r.SkeletonData();
  const bone = (name, parent, o = {}) => {
    const b = new r.BoneData(d.bones.length, name, parent);
    Object.assign(b, { length: 50, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0, transformMode: 0 }, o);
    d.bones.push(b);
    return b;
  };
  const root = bone('root', null, { length: 0 });
  const arm = bone('arm', root, { x: 10, y: 120, rotation: -140 });
  const forearm = bone('forearm', arm, { x: 50, rotation: 110, transformMode: 2 });
  bone('hand', forearm, { x: 50, rotation: 20 });
  const target = bone('target', root, { x: -60, y: 40, length: 0 });
  const foot = bone('foot', root, { x: 30, y: 10, rotation: -127, transformMode: 1 });
  bone('toe', foot, { x: 50 });
  const footTarget = bone('footTarget', root, { x: 70, y: -40, length: 0 });
  const flat = bone('flat', root, { x: -20, y: 60, scaleY: 0 });
  const lash = bone('lash', flat, { x: 5, y: 3, scaleX: 0.8, scaleY: 0.8, transformMode: 3 });
  bone('lashTip', lash, { x: 10, rotation: -70 });
  const ik = (name, b, t, order) => {
    const c = new r.IkConstraintData(name);
    Object.assign(c, { order, bones: [b], target: t, mix: 1, bendDirection: 1, softness: 0, compress: false, stretch: false, uniform: false });
    d.ikConstraints.push(c);
  };
  ik('forearmIK', forearm, target, 0);
  ik('footIK', foot, footTarget, 1);
  return d;
}

test('the runtime\'s faulty lines are found, in the module and in the shipped bundle', { skip: noSpine }, () => {
  assert.deepEqual(patched, { bone: true, ik: true });
  const vendor = new URL('../../public/vendor/pixi-spine.js', import.meta.url);
  if (existsSync(vendor)) {
    const src = readFileSync(vendor, 'utf8');
    assert.ok(/[\w$]+\s*\/=\s*this\.skeleton\.scaleY/.test(src), 'the bundle\'s Bone line');
    assert.ok(/=\s*[\w$]+\s*\/\s*[\w$]+\.skeleton\.scaleY/.test(src), 'the bundle\'s IK line');
  }
  // idempotent; a prototype without the faulty code is left alone
  assert.deepEqual(patchSpineRuntime(r.Bone.prototype, r.IkConstraint.prototype, base.settings), { bone: false, ik: false });
  const plain = { updateWorldTransformWith() { return 1; } };
  assert.deepEqual(patchSpineRuntime(plain, { apply1() {} }, base.settings), { bone: false, ik: false });
  assert.equal(plain.__yDownFix, undefined);
});

test('a yDown pose is the mirror image of the y-up pose: a non-rotating forearm, its IK, an IK foot, a closed eye', { skip: noSpine }, () => {
  const { up, down } = poses(testSkeleton());
  assert.ok(mirrorError(up, down) < 1e-4, `off by ${mirrorError(up, down)}`);
  // and the IKs did aim: the forearm's tip (the hand) and the foot point at their targets in both poses
  for (const sk of [up, down]) {
    const fa = sk.findBone('forearm'), t = sk.findBone('target');
    const aim = Math.atan2(t.worldY - fa.worldY, t.worldX - fa.worldX), dir = Math.atan2(fa.matrix.b, fa.matrix.a);
    assert.ok(Math.abs(Math.atan2(Math.sin(aim - dir), Math.cos(aim - dir))) < 1e-6);
  }
  // with the library's own settings left as they were
  assert.equal(typeof base.settings.yDown, 'boolean');
});

test('every animated illustration this install holds poses as its mirror image (a few frames of each clip)', { skip: noSpine }, () => {
  const dir = new URL('../../public/assets/local/dyn/illust/', import.meta.url);
  if (!existsSync(dir)) return;
  const loader = { newRegionAttachment: (s, n) => new r.RegionAttachment(n), newMeshAttachment: (s, n) => new r.MeshAttachment(n), newBoundingBoxAttachment: (s, n) => new r.BoundingBoxAttachment(n), newPathAttachment: (s, n) => new r.PathAttachment(n), newPointAttachment: (s, n) => new r.PointAttachment(n), newClippingAttachment: (s, n) => new r.ClippingAttachment(n) };
  const files = [];
  for (const sub of readdirSync(dir)) for (const f of readdirSync(new URL(`${sub}/`, dir))) if (f.endsWith('.skel')) files.push(new URL(`${sub}/${f}`, dir));
  // (a spread of them: the whole set takes a minute — test the named ones and every 6th)
  const named = /archet_sale_14|dusk_nian_12|svrash_ambienceSynesthesia_4|agoat2\.skel|surtr_ambienceSynesthesia_6/;
  const pick = files.filter((f, i) => named.test(f.pathname) || i % 6 === 0);
  for (const f of pick) {
    const sb = new r.SkeletonBinary(loader);
    sb.scale = 1;
    const d = sb.readSkeletonData(new Uint8Array(readFileSync(f)));
    for (const a of d.animations) {
      for (const t of [0, a.duration * 0.37]) {
        const { up, down } = poses(d, (sk) => a.apply(sk, 0, t, true, [], 1, 0, 0));
        const e = mirrorError(up, down);
        assert.ok(e < 0.01, `${f.pathname.split('/').pop()} ${a.name} @${t.toFixed(2)}: off by ${e.toFixed(2)}`);
      }
    }
  }
});

test('createSkeleton patches the runtime of the first skeleton it makes and poses it again', () => {
  const calls = [];
  class Bone { constructor(sk) { this.skeleton = sk; this.data = { transformMode: 2 }; } }
  Bone.prototype.updateWorldTransformWith = function f() { const m = 'm/=this.skeleton.scaleY'; return m; };
  class Ik {}
  Ik.prototype.apply1 = function g() { const p = 'p=d/t.skeleton.scaleY'; return p; };
  class Spine {}
  Spine.prototype.createSkeleton = function create() {
    this.skeleton = { bones: [], ikConstraints: [new Ik()], updateWorldTransform: () => calls.push('pose') };
    this.skeleton.bones.push(new Bone(this.skeleton));
    calls.push('create');
  };
  const P = { spine: { Spine, settings: { yDown: true } } };
  fixSpineYDown(P);
  fixSpineYDown(P);   // (once)
  new Spine().createSkeleton({});
  assert.deepEqual(calls, ['create', 'pose']);
  assert.equal(Bone.prototype.__yDownFix, true);
  assert.equal(Ik.prototype.__yDownFix, true);
});

test('a slot keeps clipping only while its attachment is a clipping attachment', () => {
  const CLIP = 6;
  class Spine {}
  Spine.prototype.createGraphics = function createGraphics(slot) { slot.currentGraphics = { mask: true }; return slot.currentGraphics; };
  const P = { spine: { Spine, AttachmentType: { Clipping: CLIP } } };
  fixSpineClipping(P);
  fixSpineClipping(P);
  const clip = { type: CLIP, endSlot: { name: 'end' } }, mesh = { type: 2 };
  const slot = { attachment: clip, getAttachment() { return this.attachment; } };
  const g = new Spine().createGraphics(slot, clip);
  assert.equal(slot.currentGraphics, g);
  // Idle swaps the clip for the eye's own picture: no clip opens there (pixi-spine: `slot.currentGraphics && attachment`)
  slot.attachment = mesh;
  assert.equal(slot.currentGraphics, null);
  assert.ok(!(slot.currentGraphics && slot.getAttachment()));
  slot.attachment = null;
  assert.equal(slot.currentGraphics, null);
  slot.attachment = clip;
  assert.equal(slot.currentGraphics, g);
  // the library's own writes still land
  const g2 = { mask: 2 };
  slot.currentGraphics = g2;
  assert.equal(slot.currentGraphics, g2);
});

test('the loader applies the corrections; an illustration loops its Idle clip, not the clip its prefab left selected', () => {
  const pixi = readFileSync(new URL('../../public/js/render/app/pixi.js', import.meta.url), 'utf8');
  assert.match(pixi, /import \{ fixSpine \} from '\.\/spineFix\.js'/);
  assert.equal((pixi.match(/fixSpine\(globalThis\.PIXI\)/g) || []).length, 2);
  const dyn = readFileSync(new URL('../../public/js/render/dynIllust.js', import.meta.url), 'utf8');
  assert.match(dyn, /const idle = has\('Idle'\) \? 'Idle' : has\(dyn\.animation\) \? dyn\.animation : spineData\.animations\[0\]\?\.name;/);
});

// [CUSTOM 2026-11-28] (owner: "yu's l2d art's legs looks off") the 3.8 runtime's PathConstraint.update left a Chain /
// ChainScale bone unturned (`if (tangents) if (tangents) …`) and spaced a Percent + ChainScale path by the bone's length;
// spineFix.js fixPathRuntime puts Spine's own 3.8 code back.
/** root → a bone of length 50 along +x, held by a ChainScale path from (0, 0) to (100, 100) (Percent position / spacing). */
function pathSkeleton() {
  const d = new r.SkeletonData();
  const root = new r.BoneData(0, 'root', null);
  Object.assign(root, { length: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0, transformMode: 0 });
  const calf = new r.BoneData(1, 'calf', root);
  Object.assign(calf, { length: 50, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0, transformMode: 0 });
  d.bones.push(root, calf);
  const slot = new r.SlotData(0, 'line', root);
  slot.attachmentName = 'line';
  d.slots.push(slot);
  const line = new r.PathAttachment('line');
  line.vertices = [-33, -33, 0, 0, 33, 33, 67, 67, 100, 100, 133, 133];
  line.worldVerticesLength = 12;
  line.lengths = [Math.hypot(100, 100)];
  line.closed = false;
  line.constantSpeed = false;
  const skin = new r.Skin('default');
  skin.setAttachment(0, 'line', line);
  d.skins.push(skin);
  d.defaultSkin = skin;
  const pc = new r.PathConstraintData('calf_line');
  Object.assign(pc, { order: 0, target: slot, positionMode: 1, spacingMode: 2, rotateMode: 2, offsetRotation: 0, position: 0, spacing: 1, rotateMix: 1, translateMix: 1 });
  pc.bones.push(calf);
  d.pathConstraints.push(pc);
  return d;
}
function calfPose(d) {
  const sk = new r.Skeleton(d);
  sk.setToSetupPose();
  sk.updateWorldTransform();
  const m = sk.findBone('calf').matrix;
  return { angle: Math.atan2(m.b, m.a) * 180 / Math.PI, length: Math.hypot(m.a, m.b) * 50, x: m.tx, y: m.ty };
}

test('a ChainScale path turns and stretches its bone along the path (Spine 3.8), in y-up and mirrored in yDown', { skip: noSpine }, () => {
  const proto = r.PathConstraint.prototype;
  const d = pathSkeleton();
  const keep = base.settings.yDown;
  try {
    base.settings.yDown = false;
    const before = proto.__pathFix ? null : calfPose(d);
    if (before) assert.ok(Math.abs(before.angle) < 1e-6, `the library's own code left it at ${before.angle}°`);
    if (!proto.__pathFix) assert.equal(fixPathRuntime(proto), true);
    assert.equal(fixPathRuntime(proto), false);   // (once)
    const up = calfPose(d);
    assert.ok(Math.abs(up.angle - 45) < 1e-6, `angle ${up.angle}`);
    assert.ok(Math.abs(up.length - Math.hypot(100, 100)) < 1e-3, `length ${up.length}`);
    assert.ok(Math.hypot(up.x, up.y) < 1e-6);
    base.settings.yDown = true;
    const down = calfPose(d);
    assert.ok(Math.abs(down.angle + 45) < 1e-6, `yDown angle ${down.angle}`);
  } finally { base.settings.yDown = keep; }
});

test('createSkeleton puts the path fix on a 3.8 skeleton\'s runtime only', () => {
  const make = (version) => {
    class Path {}
    Path.prototype.update = function u() { const s = 'if(o&&(o?D=w[T-1]:0))'; return s; };
    Path.prototype.computeWorldPositions = function c() { return []; };
    class Spine {}
    Spine.prototype.createSkeleton = function create() {
      this.skeleton = { data: { version }, bones: [{ data: { transformMode: 0 } }], ikConstraints: [], pathConstraints: [new Path()], updateWorldTransform() {} };
    };
    fixSpineYDown({ spine: { Spine, settings: { yDown: true } } });
    new Spine().createSkeleton({});
    return Path.prototype;
  };
  assert.equal(make('3.8.99').__pathFix, true);
  assert.equal(make('3.7.94').__pathFix, undefined);
});
