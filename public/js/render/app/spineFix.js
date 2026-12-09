// public/js/render/app/spineFix.js — [CUSTOM 2026-11-28] (owner: "some of the l2d are drawn incorrectly, i saw dusk no
// face missing half body, archetto hands looks weird") corrections to pixi-spine 4.0.6's runtimes, applied once when
// PIXI is loaded (render/app/pixi.js ensurePixi). public/vendor/pixi-spine.js is copied from node_modules on every install
// (tools/vendor.mjs), so the library itself is not edited.
//
// 1. Clipping (SpineBase.update, the draw-order pass): a clip opened at every slot that ever held a clipping attachment —
//    see fixSpineClipping.
// 2. yDown (the whole client draws with settings.yDown: the runtime multiplies a root's / every bone's world y by
//    sy = −skeleton.scaleY): two places still divide by the UNflipped skeleton.scaleY, so in yDown they put a bone at the
//    mirror image of its own transform:
//      - Bone.updateWorldTransformWith, TransformMode.NoRotationOrReflection (`pc /= this.skeleton.scaleY`);
//      - IkConstraint.apply1 on such a bone (`sc = pc / skeleton.scaleY`, `pd = sa * s * skeleton.scaleY`).
//    阿尔托莉娅 至虔者荣光's forearms are NoRotationOrReflection bones bent by one-bone IKs: both her hands sat 233 skeleton
//    px off her arms.
//      - IkConstraint.apply1 on an OnlyTranslation bone aims at `target − bone` in world space, where y is flipped: the
//        bone turns to the mirror image of its target (银灰 音律联觉's left foot, 154 px off). Spine 4.0 fixed the same
//        for a flipped skeleton (`* signum(skeleton.scaleY)`).
//      - Bone.updateWorldTransformWith, TransformMode.NoScale: "is the parent reflected" is `det < 0` compared with the
//        skeleton's flips; the yDown form of the test is equivalent only while det ≠ 0. A parent scaled to exactly 0 (a
//        closed eye) is "reflected" in yDown and not in y-up: 纯烬艾雅法拉's eyelashes flipped over while she blinks.
//    Spine's own runtimes have no yDown — there the skeleton's scaleY is the y scale used throughout —
//    so the fix is that one sign: every bone of a yDown pose is the mirror image of the y-up pose (test/ui/
//    custom-spine-fix.test.js checks every bone of the illustrations). The runtimes 3.7 / 4.0 / 4.1 are patched the same
//    way when their code has the same lines (patchSpineRuntime checks the source text).
// 3. [CUSTOM 2026-11-28] (owner: "yu's l2d art's legs looks off") PathConstraint.update of the 3.7 / 3.8 runtimes: the
//    bone's angle along the path is written `if (tangents) if (tangents) r = … else if (spaces[i + 1] == 0) r = … else
//    r = atan2(dy, dx)` (minified `if(o&&(o?D=…:…:D=Math.atan2(B,F)))`) — the else branches belong to the inner `if`,
//    so for a Chain / ChainScale path (every mode but Tangent) the angle stays 0: the bone keeps its own rotation, plus
//    the offset, instead of turning along the path. 余 春日's calf (Yu_L_Calf_Line, ChainScale) then pointed the wrong
//    way and her shoe mesh, weighted to it, was pulled up the leg. Spine's own 3.8 code is put back (fixPathRuntime).

/**
 * pixi-spine opens a clip at a slot whenever `slot.currentGraphics && slot.getAttachment()` — and a slot keeps its clip
 * Graphics once it has ever held a clipping attachment. A slot whose clipping attachment an animation swaps for a mesh
 * (夕 青玉砚's right eye white: set up as the clip Xi_R_EyeWhite2, Idle keys the mesh Xi_R_EyeWhite) then "opens a clip"
 * with the mesh as its attachment: a mesh has no `endSlot`, so the clip never ends and every later slot in draw order is
 * masked by the stale polygon — her eyes, mouth and the front half of the figure went. Spine clips only while the slot's
 * attachment IS a clipping attachment (SkeletonClipping.clipStart): the slot's Graphics is hidden from that pass while
 * it holds anything else. Wraps createGraphics once; idempotent.
 */
export function fixSpineClipping(P) {
  const proto = P?.spine?.Spine?.prototype;
  const create = proto?.createGraphics;
  if (!proto || typeof create !== 'function' || proto.__clipFix) return;
  proto.__clipFix = true;
  const CLIP = P.spine.AttachmentType?.Clipping ?? 6;
  const isClip = (a) => !!a && a.type === CLIP;
  proto.createGraphics = function createGraphicsClipFix(slot, clip) {
    const g = create.call(this, slot, clip);
    let held = slot.currentGraphics;
    Object.defineProperty(slot, 'currentGraphics', {
      configurable: true,
      enumerable: true,
      get() { return isClip(typeof this.getAttachment === 'function' ? this.getAttachment() : this.attachment) ? held : null; },
      set(v) { held = v; },
    });
    return g;
  };
}

// TransformMode (the same values in every runtime): Normal, OnlyTranslation, NoRotationOrReflection, NoScale, NoScaleOrReflection
const ONLY_TRANSLATION = 1, NO_ROT = 2, NO_SCALE = 3;
const RAD = Math.PI / 180;
// The faulty lines, whatever the variables are called (the shipped bundle is minified: `m/=this.skeleton.scaleY`,
// `p=d/t.skeleton.scaleY`): a runtime without them (3.7, 4.x) is left as it is.
const BONE_FAULT = /[\w$]+\s*\/=\s*this\.skeleton\.scaleY/;
const IK_FAULT = /=\s*[\w$]+\s*\/\s*[\w$]+\.skeleton\.scaleY/;

/**
 * Bone.updateWorldTransformWith's NoScale branch for a parent whose matrix has determinant 0, in yDown, with the y-up
 * rule for the reflection (det < 0 is false at 0: reflected only when exactly one of the skeleton's scales is negative).
 * The same arithmetic as the runtime's branch.
 */
function noScaleFlatParent(bone, x, y, rotation, scaleX, scaleY, shearX, shearY) {
  bone.ax = x; bone.ay = y; bone.arotation = rotation; bone.ascaleX = scaleX; bone.ascaleY = scaleY; bone.ashearX = shearX; bone.ashearY = shearY;
  bone.appliedValid = true;
  const p = bone.parent.matrix, m = bone.matrix, sk = bone.skeleton;
  const pa = p.a, pb = p.c, pc = p.b, pd = p.d;
  const sx = sk.scaleX, sy = -sk.scaleY;
  m.tx = pa * x + pb * y + p.tx;
  m.ty = pc * x + pd * y + p.ty;
  const cos = Math.cos(rotation * RAD), sin = Math.sin(rotation * RAD);
  let za = (pa * cos + pb * sin) / sx;
  let zc = (pc * cos + pd * sin) / sy;
  let s = Math.sqrt(za * za + zc * zc);
  if (s > 1e-5) s = 1 / s;
  za *= s;
  zc *= s;
  s = Math.sqrt(za * za + zc * zc);
  if ((sk.scaleX < 0) !== (sk.scaleY < 0)) s = -s;
  const r = Math.PI / 2 + Math.atan2(zc, za);
  const zb = Math.cos(r) * s, zd = Math.sin(r) * s;
  const la = Math.cos(shearX * RAD) * scaleX, lb = Math.cos((90 + shearY) * RAD) * scaleY;
  const lc = Math.sin(shearX * RAD) * scaleX, ld = Math.sin((90 + shearY) * RAD) * scaleY;
  m.a = (za * la + zb * lc) * sx;
  m.c = (za * lb + zb * ld) * sx;
  m.b = (zc * la + zd * lc) * sy;
  m.d = (zc * lb + zd * ld) * sy;
}

/**
 * Patch one runtime's Bone / IkConstraint classes (their prototypes) for yDown. `settings`: pixi-spine's settings object
 * (its `yDown` is read at every call, as the runtime does). Only a prototype whose code carries the faulty line is
 * patched; idempotent.
 * @param {any} boneProto @param {any} ikProto @param {{ yDown?: boolean }} settings
 * @returns {{ bone: boolean, ik: boolean }} what was patched
 */
export function patchSpineRuntime(boneProto, ikProto, settings) {
  const done = { bone: false, ik: false };
  const bw = boneProto?.updateWorldTransformWith;
  if (typeof bw === 'function' && !boneProto.__yDownFix && BONE_FAULT.test(String(bw))) {
    boneProto.__yDownFix = true;
    // The faulty division is the only place the branch reads skeleton.scaleY besides `sy` (computed from it first, and
    // used for the final m.b / m.d). Running the original with scaleY negated makes that division right and `sy` the
    // wrong sign; m.b and m.d — the only values `sy` scales in that branch — are then negated back. Exact, no copy of the
    // library's code.
    boneProto.updateWorldTransformWith = function updateWorldTransformWithYDown(...args) {
      const mode = settings?.yDown && this.parent ? this.data?.transformMode : 0;
      if (mode === NO_SCALE) {
        const p = this.parent.matrix;
        if (p.a * p.d - p.c * p.b === 0) { noScaleFlatParent(this, ...args); return undefined; }
      }
      if (mode !== NO_ROT) return bw.apply(this, args);
      const sk = this.skeleton;
      const keep = sk.scaleY;
      // (a parent whose x axis is collapsed — the branch's `else`: it reads the parent's rotation from its y axis,
      // atan2(pd, pb), where pd is flipped too. The parent's d is un-flipped for the call; the bone's ty, which the
      // call makes from it before the branch, is made again)
      const p = this.parent.matrix;
      const flat = p.a * p.a + p.b * p.b <= 1e-4;
      const pd = p.d;
      sk.scaleY = -keep;
      if (flat) p.d = -pd;
      try { bw.apply(this, args); } finally { sk.scaleY = keep; p.d = pd; }
      const m = this.matrix;
      m.b = -m.b;
      m.d = -m.d;
      if (flat) m.ty = p.b * args[0] + p.d * args[1] + p.ty;
    };
    done.bone = true;
  }
  const a1 = ikProto?.apply1;
  if (typeof a1 === 'function' && !ikProto.__yDownFix && IK_FAULT.test(String(a1))) {
    ikProto.__yDownFix = true;
    // In that branch skeleton.scaleY appears twice (sc = pc / scaleY, pd = sa·s·scaleY), both standing for the flipped
    // y scale; the bone update apply1 ends with must see the real one. The scale is negated for the rotation it computes
    // and restored before that update: the update is intercepted on this bone for the duration of the call.
    ikProto.apply1 = function apply1YDown(bone, ...rest) {
      // (an OnlyTranslation bone: the target mirrored about the bone's own y — `ty` is then the y-up one; the lengths
      // the call measures are unchanged)
      if (settings?.yDown && bone?.data?.transformMode === ONLY_TRANSLATION && bone.skeleton?.scaleY > 0) {
        const [targetX, targetY, ...more] = rest;
        return a1.call(this, bone, targetX, 2 * bone.worldY - targetY, ...more);
      }
      if (!settings?.yDown || bone?.data?.transformMode !== NO_ROT || !bone.parent) return a1.call(this, bone, ...rest);
      const sk = bone.skeleton;
      const keep = sk.scaleY;
      const own = Object.prototype.hasOwnProperty.call(bone, 'updateWorldTransformWith') ? bone.updateWorldTransformWith : undefined;
      bone.updateWorldTransformWith = function restoreThenUpdate(...a) {
        sk.scaleY = keep;
        return Object.getPrototypeOf(bone).updateWorldTransformWith.apply(bone, a);
      };
      sk.scaleY = -keep;
      try { return a1.call(this, bone, ...rest); } finally {
        sk.scaleY = keep;
        if (own === undefined) delete bone.updateWorldTransformWith; else bone.updateWorldTransformWith = own;
      }
    };
    done.ik = true;
  }
  return done;
}

// PathConstraintData modes (the same values in the 3.7 / 3.8 runtimes)
const SPACING_LENGTH = 0, SPACING_PERCENT = 2, ROTATE_TANGENT = 0, ROTATE_CHAIN = 1, ROTATE_CHAINSCALE = 2, POSITION_PERCENT = 1;
const PATH_NONE = -1, PATH_BEFORE = -2, PATH_AFTER = -3, PATH_EPSILON = 0.00001;
// the faulty line: the tangent test twice, unminified or minified
const PATH_FAULT = /if\s*\(\s*tangents\s*\)\s*if\s*\(\s*tangents\s*\)|if\(([\w$]+)&&\(\1\?/;
/** Utils.setArraySize (fills new places with 0). */
function sized(arr, n) {
  if (!Array.isArray(arr)) arr = [];
  const old = arr.length;
  if (old === n) return arr;
  arr.length = n;
  for (let i = old; i < n; i++) arr[i] = 0;
  return arr;
}

/**
 * PathConstraint.update as Spine's 3.8 runtime writes it (spine-runtimes branch 3.8, spine-ts/core/src/PathConstraint.ts
 * — the runtime of the game's 3.8.99 skeletons), on a pixi-spine runtime's instance; the bones' world transforms are
 * their matrices (pixi naming: Spine's a, b, c, d, worldX, worldY are the matrix's a, c, b, d, tx, ty). Besides the angle
 * (above), the library differed from it in the spacing of a Percent + ChainScale path — the spacing stays a fraction of
 * the path (the library scaled it by the bone's length) — and of a Fixed one — scaled with the bone (left raw).
 */
function pathUpdate38() {
  const attachment = this.target.getAttachment();
  if (!attachment || typeof attachment.computeWorldVertices !== 'function' || !('constantSpeed' in attachment)) return;
  const rotateMix = this.rotateMix, translateMix = this.translateMix;
  const translate = translateMix > 0, rotate = rotateMix > 0;
  if (!translate && !rotate) return;
  const data = this.data;
  const percentSpacing = data.spacingMode === SPACING_PERCENT;
  const rotateMode = data.rotateMode;
  const tangents = rotateMode === ROTATE_TANGENT, scale = rotateMode === ROTATE_CHAINSCALE;
  const boneCount = this.bones.length, spacesCount = tangents ? boneCount : boneCount + 1;
  const bones = this.bones;
  const spaces = this.spaces = sized(this.spaces, spacesCount);
  let lengths = null;
  const spacing = this.spacing;
  if (scale || !percentSpacing) {
    if (scale) lengths = this.lengths = sized(this.lengths, boneCount);
    const lengthSpacing = data.spacingMode === SPACING_LENGTH;
    for (let i = 0, n = spacesCount - 1; i < n;) {
      const bone = bones[i];
      const setupLength = bone.data.length;
      if (setupLength < PATH_EPSILON) {
        if (scale) lengths[i] = 0;
        spaces[++i] = 0;
      } else if (percentSpacing) {
        if (scale) {
          const x = setupLength * bone.matrix.a, y = setupLength * bone.matrix.b;
          lengths[i] = Math.sqrt(x * x + y * y);
        }
        spaces[++i] = spacing;
      } else {
        const x = setupLength * bone.matrix.a, y = setupLength * bone.matrix.b;
        const length = Math.sqrt(x * x + y * y);
        if (scale) lengths[i] = length;
        spaces[++i] = ((lengthSpacing ? setupLength + spacing : spacing) * length) / setupLength;
      }
    }
  } else {
    for (let i = 1; i < spacesCount; i++) spaces[i] = spacing;
  }
  const positions = pathPositions38.call(this, attachment, spacesCount, tangents, data.positionMode === POSITION_PERCENT, percentSpacing);
  let boneX = positions[0], boneY = positions[1], offsetRotation = data.offsetRotation;
  let tip = false;
  if (offsetRotation === 0) tip = rotateMode === ROTATE_CHAIN;
  else {
    tip = false;
    const p = this.target.bone.matrix;
    offsetRotation *= p.a * p.d - p.c * p.b > 0 ? RAD : -RAD;
  }
  for (let i = 0, p = 3; i < boneCount; i++, p += 3) {
    const bone = bones[i];
    const mat = bone.matrix;
    mat.tx += (boneX - mat.tx) * translateMix;
    mat.ty += (boneY - mat.ty) * translateMix;
    const x = positions[p], y = positions[p + 1], dx = x - boneX, dy = y - boneY;
    if (scale) {
      const length = lengths[i];
      if (length !== 0) {
        const s = (Math.sqrt(dx * dx + dy * dy) / length - 1) * rotateMix + 1;
        mat.a *= s;
        mat.b *= s;
      }
    }
    boneX = x;
    boneY = y;
    if (rotate) {
      const a = mat.a, b = mat.c, c = mat.b, d = mat.d;
      let r;
      if (tangents) r = positions[p - 1];
      else if (spaces[i + 1] === 0) r = positions[p + 2];
      else r = Math.atan2(dy, dx);
      r -= Math.atan2(c, a);
      if (tip) {
        const cos = Math.cos(r), sin = Math.sin(r);
        const length = bone.data.length;
        boneX += (length * (cos * a - sin * c) - dx) * rotateMix;
        boneY += (length * (sin * a + cos * c) - dy) * rotateMix;
      } else {
        r += offsetRotation;
      }
      if (r > Math.PI) r -= Math.PI * 2;
      else if (r < -Math.PI) r += Math.PI * 2;
      r *= rotateMix;
      const cos = Math.cos(r), sin = Math.sin(r);
      mat.a = cos * a - sin * c;
      mat.c = cos * b - sin * d;
      mat.b = sin * a + cos * c;
      mat.d = sin * b + cos * d;
    }
    bone.appliedValid = false;
  }
}

function addBefore(p, temp, i, out, o) {
  const x1 = temp[i], y1 = temp[i + 1], dx = temp[i + 2] - x1, dy = temp[i + 3] - y1, r = Math.atan2(dy, dx);
  out[o] = x1 + p * Math.cos(r); out[o + 1] = y1 + p * Math.sin(r); out[o + 2] = r;
}
function addAfter(p, temp, i, out, o) {
  const x1 = temp[i + 2], y1 = temp[i + 3], dx = x1 - temp[i], dy = y1 - temp[i + 1], r = Math.atan2(dy, dx);
  out[o] = x1 + p * Math.cos(r); out[o + 1] = y1 + p * Math.sin(r); out[o + 2] = r;
}
function addCurve(p, x1, y1, cx1, cy1, cx2, cy2, x2, y2, out, o, tangents) {
  if (p === 0 || Number.isNaN(p)) { out[o] = x1; out[o + 1] = y1; out[o + 2] = Math.atan2(cy1 - y1, cx1 - x1); return; }
  const tt = p * p, ttt = tt * p, u = 1 - p, uu = u * u, uuu = uu * u;
  const ut = u * p, ut3 = ut * 3, uut3 = u * ut3, utt3 = ut3 * p;
  const x = x1 * uuu + cx1 * uut3 + cx2 * utt3 + x2 * ttt, y = y1 * uuu + cy1 * uut3 + cy2 * utt3 + y2 * ttt;
  out[o] = x; out[o + 1] = y;
  if (tangents) {
    if (p < 0.001) out[o + 2] = Math.atan2(cy1 - y1, cx1 - x1);
    else out[o + 2] = Math.atan2(y - (y1 * uu + cy1 * ut * 2 + cy2 * tt), x - (x1 * uu + cx1 * ut * 2 + cx2 * tt));
  }
}

/**
 * PathConstraint.computeWorldPositions as Spine's 3.8 runtime writes it (the same source). The library's differs for a
 * constant-speed path with a Fixed position: Spine scales that position with the path's length (`position *= pathLength
 * / path.lengths[curveCount - 1]`), the library left it raw.
 */
function pathPositions38(path, spacesCount, tangents, percentPosition, percentSpacing) {
  const target = this.target;
  let position = this.position;
  const spaces = this.spaces;
  const out = this.positions = sized(this.positions, spacesCount * 3 + 2);
  let world = null;
  const closed = path.closed;
  let verticesLength = path.worldVerticesLength, curveCount = verticesLength / 6, prevCurve = PATH_NONE;
  if (!path.constantSpeed) {
    const lengths = path.lengths;
    curveCount -= closed ? 1 : 2;
    const pathLength = lengths[curveCount];
    if (percentPosition) position *= pathLength;
    if (percentSpacing) for (let i = 1; i < spacesCount; i++) spaces[i] *= pathLength;
    world = this.world = sized(this.world, 8);
    for (let i = 0, o = 0, curve = 0; i < spacesCount; i++, o += 3) {
      const space = spaces[i];
      position += space;
      let p = position;
      if (closed) {
        p %= pathLength;
        if (p < 0) p += pathLength;
        curve = 0;
      } else if (p < 0) {
        if (prevCurve !== PATH_BEFORE) { prevCurve = PATH_BEFORE; path.computeWorldVertices(target, 2, 4, world, 0, 2); }
        addBefore(p, world, 0, out, o);
        continue;
      } else if (p > pathLength) {
        if (prevCurve !== PATH_AFTER) { prevCurve = PATH_AFTER; path.computeWorldVertices(target, verticesLength - 6, 4, world, 0, 2); }
        addAfter(p - pathLength, world, 0, out, o);
        continue;
      }
      for (;; curve++) {
        const length = lengths[curve];
        if (p > length) continue;
        if (curve === 0) p /= length;
        else { const prev = lengths[curve - 1]; p = (p - prev) / (length - prev); }
        break;
      }
      if (curve !== prevCurve) {
        prevCurve = curve;
        if (closed && curve === curveCount) {
          path.computeWorldVertices(target, verticesLength - 4, 4, world, 0, 2);
          path.computeWorldVertices(target, 0, 4, world, 4, 2);
        } else path.computeWorldVertices(target, curve * 6 + 2, 8, world, 0, 2);
      }
      addCurve(p, world[0], world[1], world[2], world[3], world[4], world[5], world[6], world[7], out, o, tangents || (i > 0 && space === 0));
    }
    return out;
  }
  // world vertices
  if (closed) {
    verticesLength += 2;
    world = this.world = sized(this.world, verticesLength);
    path.computeWorldVertices(target, 2, verticesLength - 4, world, 0, 2);
    path.computeWorldVertices(target, 0, 2, world, verticesLength - 4, 2);
    world[verticesLength - 2] = world[0];
    world[verticesLength - 1] = world[1];
  } else {
    curveCount--;
    verticesLength -= 4;
    world = this.world = sized(this.world, verticesLength);
    path.computeWorldVertices(target, 2, verticesLength, world, 0, 2);
  }
  // curve lengths
  const curves = this.curves = sized(this.curves, curveCount);
  let pathLength = 0;
  let x1 = world[0], y1 = world[1], cx1 = 0, cy1 = 0, cx2 = 0, cy2 = 0, x2 = 0, y2 = 0;
  let tmpx = 0, tmpy = 0, dddfx = 0, dddfy = 0, ddfx = 0, ddfy = 0, dfx = 0, dfy = 0;
  for (let i = 0, w = 2; i < curveCount; i++, w += 6) {
    cx1 = world[w]; cy1 = world[w + 1]; cx2 = world[w + 2]; cy2 = world[w + 3]; x2 = world[w + 4]; y2 = world[w + 5];
    tmpx = (x1 - cx1 * 2 + cx2) * 0.1875;
    tmpy = (y1 - cy1 * 2 + cy2) * 0.1875;
    dddfx = ((cx1 - cx2) * 3 - x1 + x2) * 0.09375;
    dddfy = ((cy1 - cy2) * 3 - y1 + y2) * 0.09375;
    ddfx = tmpx * 2 + dddfx;
    ddfy = tmpy * 2 + dddfy;
    dfx = (cx1 - x1) * 0.75 + tmpx + dddfx * 0.16666667;
    dfy = (cy1 - y1) * 0.75 + tmpy + dddfy * 0.16666667;
    pathLength += Math.sqrt(dfx * dfx + dfy * dfy);
    dfx += ddfx; dfy += ddfy; ddfx += dddfx; ddfy += dddfy;
    pathLength += Math.sqrt(dfx * dfx + dfy * dfy);
    dfx += ddfx; dfy += ddfy;
    pathLength += Math.sqrt(dfx * dfx + dfy * dfy);
    dfx += ddfx + dddfx; dfy += ddfy + dddfy;
    pathLength += Math.sqrt(dfx * dfx + dfy * dfy);
    curves[i] = pathLength;
    x1 = x2; y1 = y2;
  }
  if (percentPosition) position *= pathLength;
  else position *= pathLength / path.lengths[curveCount - 1];
  if (percentSpacing) for (let i = 1; i < spacesCount; i++) spaces[i] *= pathLength;
  const segments = this.segments = sized(this.segments, 10);
  let curveLength = 0;
  for (let i = 0, o = 0, curve = 0, segment = 0; i < spacesCount; i++, o += 3) {
    const space = spaces[i];
    position += space;
    let p = position;
    if (closed) {
      p %= pathLength;
      if (p < 0) p += pathLength;
      curve = 0;
    } else if (p < 0) {
      addBefore(p, world, 0, out, o);
      continue;
    } else if (p > pathLength) {
      addAfter(p - pathLength, world, verticesLength - 4, out, o);
      continue;
    }
    for (;; curve++) {
      const length = curves[curve];
      if (p > length) continue;
      if (curve === 0) p /= length;
      else { const prev = curves[curve - 1]; p = (p - prev) / (length - prev); }
      break;
    }
    if (curve !== prevCurve) {
      prevCurve = curve;
      let ii = curve * 6;
      x1 = world[ii]; y1 = world[ii + 1]; cx1 = world[ii + 2]; cy1 = world[ii + 3];
      cx2 = world[ii + 4]; cy2 = world[ii + 5]; x2 = world[ii + 6]; y2 = world[ii + 7];
      tmpx = (x1 - cx1 * 2 + cx2) * 0.03;
      tmpy = (y1 - cy1 * 2 + cy2) * 0.03;
      dddfx = ((cx1 - cx2) * 3 - x1 + x2) * 0.006;
      dddfy = ((cy1 - cy2) * 3 - y1 + y2) * 0.006;
      ddfx = tmpx * 2 + dddfx;
      ddfy = tmpy * 2 + dddfy;
      dfx = (cx1 - x1) * 0.3 + tmpx + dddfx * 0.16666667;
      dfy = (cy1 - y1) * 0.3 + tmpy + dddfy * 0.16666667;
      curveLength = Math.sqrt(dfx * dfx + dfy * dfy);
      segments[0] = curveLength;
      for (ii = 1; ii < 8; ii++) {
        dfx += ddfx; dfy += ddfy; ddfx += dddfx; ddfy += dddfy;
        curveLength += Math.sqrt(dfx * dfx + dfy * dfy);
        segments[ii] = curveLength;
      }
      dfx += ddfx; dfy += ddfy;
      curveLength += Math.sqrt(dfx * dfx + dfy * dfy);
      segments[8] = curveLength;
      dfx += ddfx + dddfx; dfy += ddfy + dddfy;
      curveLength += Math.sqrt(dfx * dfx + dfy * dfy);
      segments[9] = curveLength;
      segment = 0;
    }
    p *= curveLength;
    for (;; segment++) {
      const length = segments[segment];
      if (p > length) continue;
      if (segment === 0) p /= length;
      else { const prev = segments[segment - 1]; p = segment + (p - prev) / (length - prev); }
      break;
    }
    addCurve(p * 0.1, x1, y1, cx1, cy1, cx2, cy2, x2, y2, out, o, tangents || (i > 0 && space === 0));
  }
  return out;
}

/** Put Spine's own PathConstraint.update on a runtime whose update has the faulty line; idempotent. Returns whether patched. */
export function fixPathRuntime(pathProto) {
  const up = pathProto?.update;
  if (typeof up !== 'function' || pathProto.__pathFix || typeof pathProto.computeWorldPositions !== 'function' || !PATH_FAULT.test(String(up))) return false;
  pathProto.__pathFix = true;
  pathProto.__pathOrig = { update: up, computeWorldPositions: pathProto.computeWorldPositions };   // (diagnostics / tests)
  pathProto.update = pathUpdate38;
  pathProto.computeWorldPositions = pathPositions38;
  return true;
}

/**
 * Patch the runtime classes a Spine object's skeleton was made with, the first time a skeleton of that runtime is made
 * (pixi-spine does not export them: they are reached through the instance). Wraps Spine.createSkeleton once.
 */
export function fixSpineYDown(P) {
  const proto = P?.spine?.Spine?.prototype;
  const create = proto?.createSkeleton;
  if (!proto || typeof create !== 'function' || proto.__yDownFix) return;
  proto.__yDownFix = true;
  const settings = P.spine.settings;
  proto.createSkeleton = function createSkeletonYDownFix(...args) {
    const out = create.apply(this, args);
    try {
      const sk = this.skeleton;
      const bone = sk?.bones?.[0];
      const ik = sk?.ikConstraints?.[0];
      if (bone) patchSpineRuntime(Object.getPrototypeOf(bone), ik ? Object.getPrototypeOf(ik) : null, settings);
      // ([CUSTOM 2026-11-28] the runtime's path constraints too — fixPathRuntime)
      // (Spine 3.8's own code: for a 3.8 skeleton's runtime only — the 3.7 runtime's spacing is 3.7's)
      const path = sk?.pathConstraints?.[0];
      if (path && /^3\.8/.test(String(sk.data?.version || ''))) fixPathRuntime(Object.getPrototypeOf(path));
      // (a model of this runtime with no IK: its IK class is patched by the first one that has one)
      // the pose made in createSkeleton came before the patch: once more, now right
      if (bone && (path || sk.bones.some((b) => b.data?.transformMode > 0))) sk.updateWorldTransform();
    } catch { /* the library as it is */ }
    return out;
  };
}

/** Every correction, once. */
export function fixSpine(P) {
  fixSpineClipping(P);
  fixSpineYDown(P);
}
