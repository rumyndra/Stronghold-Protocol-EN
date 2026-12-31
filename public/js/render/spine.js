// render/spine.js — Spine battle chibi wrapper + animation state machine (research 07 §5.4–5.5, ASSETS.md Roles).
//
// SpineActor owns one PIXI.spine.Spine built from cached skeleton data (assets.spine LRU; the instance never
// owns the atlas, so destroying it never frees shared textures). Animation roles come from the manifest
// (`anims`: idle, deploy, attack{begin,loop,end}, attackDown, skill{begin,loop,end,idle}, die, move, stun).
//
// Driving (units.js calls these; the sim is authoritative, the actor only visualises):
//   setBase('idle'|'move'|'stun')        the resting state from the snapshot anim code
//   attack(interval, once)                one attack happened now (b.ev 'atk'): consumes its wind-up or starts at
//                                         OnAttack, once; operator timeScale = loopDuration / interval;
//                                         `once` (a one-off cast, style.js PROJ[kind].once — 暴鸰's bomb drop): the
//                                         clip plays once at its own speed, then base; `clipPerAttack` (enemies,
//                                         GitHub #58): every attack plays the clip once — at its own speed, faster
//                                         only when the attacks come quicker than the clip —, then base (Move while
//                                         the sim walks it: it stands for that clip, server/sim/ai.js attackStand)
//   setSkill(on)                          skill begin once, then the loop for the whole skill when the clip is a
//                                         begin/loop/end set with no idle of its own (DESIGN §34.4: 白面鸮 S2 holds
//                                         Skill_Loop through every heal). An attack during that skill plays the skill's
//                                         own attack clip when the skeleton has one (焰影苇草 Skill_3_Attack), or that
//                                         loop when it has OnAttack (送葬人 S2: scaled to the interval, strikePose on
//                                         that frame), then the loop again. A loop with no OnAttack is not restarted.
//                                         A stun returns to the held loop; Begin waits until the stun ends if the skill
//                                         turned on during it. A skill with an
//                                         idle clip of its own (skill.idle, not its loop) stands in that idle between
//                                         attacks and plays its loop only on attacks (community report #23: 折桠's S2
//                                         jump). End on stop. A skill clip with NEITHER a Begin nor an own Idle
//                                         (德克萨斯 剑雨 and the other 58 instant skills: anims.skill {begin:null,
//                                         loop:'Skill', end:null}) plays that clip once for its own length: an instant
//                                         skill's flag is off again within the same 0.5 s window (sim skills.js), so
//                                         without this the actor fell through to its idle and played no skill clip at
//                                         all (player report).
//   deploy()                              'Start' once, then base
//   die()                                 die clip once (callers fade out afterwards); a skeleton without one holds its
//                                         idle clip's first frame (GitHub issue #25: the attack loop went on)
//   stunned (setBase('stun'))             stun clip, or the current track frozen at timeScale 0
//   setForm(roles, change, end)           another clip set of the skeleton (an enemy's mode, a 傀儡师's 替身), after a change clip
//                                         (no attack cuts the change clip short); `end` = { clip, in, roles? }: a
//                                         closing clip timed to end `in` s from now (a 重生's last clip ends with the
//                                         重生), landing in `roles`
//   update(dt)                            advances the skeleton (autoUpdate is off: one clock for everything); a
//                                         model frozen before it was ever posed (built while stunned without a stun
//                                         clip, or dead without a death or idle clip) shows its clip's first frame,
//                                         never its setup pose (GitHub #542: the impostor box covers the clips only)
//   poseHeld()                            true while the pose cannot change (render/units.js then neither re-poses nor
//                                         redraws the model, only advances `clock`)
//   clipBounds(names)                     skeleton-space bounds of those clips (sampled once per skeleton data, see
//                                         "clip bounds" below; render/units.js sizes the impostor box from them)
// Each attack plays its clip once, then the end clip (if any) and base — except a skill that holds its loop
// (begin/loop/end and no idle of its own: the loop stays up, and a dedicated attack clip returns to that loop) and a
// skill with its own idle clip (those attacks go straight back to that idle). The skill's end clip closes the skill,
// not each attack while it runs.

import { officialClipSpeed, clipLimits } from '../../../shared/animScale.js';
import { attachGpuSkin } from './gpuSkin.js';   // [CUSTOM 2026-11-29] the GPU draws the pose
import { poseRemote } from './poseRemote.js';   // [CUSTOM 2026-12-02] the units' posing worker
import { OP_SKIN, OP_SLOTS, OP_ATT } from './poseShared.js';

/**
 * [CUSTOM 2026-12-20] A model's clip blends (`entry.mix`, tools/local-extract/extract.py spine_mix: `d` the default
 * seconds, `p` [[from, to, seconds], …]) set on its AnimationStateData; a model without (the web models, a model that
 * blends nothing) blends nothing: the game's defaultMix is 0 on every model read so far. Pairs naming a clip the
 * skeleton lacks are skipped (`names`). The blends this file once gave its own changes (0.05–0.15 s: a swing, a death, a
 * reload, a skill's begin) went with it: every change blends as the model says.
 */
export function applySpineMix(stateData, entry, names) {
  const mix = entry && typeof entry.mix === 'object' ? entry.mix : null;
  const d = mix && Number.isFinite(mix.d) && mix.d > 0 ? mix.d : 0;
  stateData.defaultMix = d;
  for (const row of (mix && Array.isArray(mix.p) ? mix.p : [])) {
    if (!Array.isArray(row) || row.length < 3 || !(row[2] > 0)) continue;
    const [from, to, t] = row;
    if (names && (!names.has(from) || !names.has(to))) continue;
    stateData.setMix(from, to, t);
  }
}

/** [CUSTOM 2026-11-27] The model id of a manifest Spine entry (its skeleton's folder: /assets/spine/op/char_4139_papyrs/…), or null. */
const modelOfEntry = (entry) => {
  const m = /\/((?:char|token)_[0-9a-z]+_[0-9a-z]+)/i.exec(String(entry?.skel || ''));
  return m ? m[1] : null;
};
/**
 * [CUSTOM 2026-12-15] (owner: "vigil's s3 … alternates between three different shot poses") models whose lettered
 * attack clips (Skill3_Attack_A / _B / _C) are alternates played in turn (SpineActor._attackClip), checked against the game.
 */
export const ROTATING_ATTACKS = new Set(['char_427_vigil']);
const clampN = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Longest wind-up compression (× the rhythm speed) when the look-ahead is shorter than the natural wind-up. */
export const MAX_WIND_SPEEDUP = 2.5;

/**
 * [CUSTOM] (user report 2026-10-14) Skills whose loop clip runs non-stop at its own speed for the whole skill — the
 * attacks keep their own rhythm in the sim but do not restart or slow the clip: 星熊 S3 力之锯 spins her shield from
 * Skill_Begin to Skill_End (the official look), instead of one slow spin per attack. Model id → skill slots (0-based).
 */
export const CONTINUOUS_SKILL_LOOP = Object.freeze({ char_136_hsguma: Object.freeze([2]) });

/**
 * [CUSTOM] (user request 2026-10-14) Resting clip while the equipped skill is not running, by model and skill slot
 * (0-based): 安洁莉娜 holds her staff level (Idle_Charge) between her S2 / S3, whose trait lets her attack only during
 * the skill; her S1 build attacks normally and keeps the plain Idle.
 */
export const IDLE_BY_SKILL = Object.freeze({ char_291_aglina: Object.freeze({ 1: 'Idle_Charge', 2: 'Idle_Charge' }) });

/** Floor for the one-shot window of a skill clip with no Begin / own Idle (a very short clip still gets frames). */
const SKILL_CLIP_MIN = 0.2;

/**
 * Attack clip timing (pure). `loopDur` / `hit` are clip seconds (strike frame at `hit`), `interval` and `lead` game
 * seconds. The clip plays at `ts = loopDur / interval` (one loop per attack); started `lead` before the attack it
 * reaches the strike frame on time: from `start = hit − lead·ts` at `ts` when little of the wind-up is lost,
 * otherwise from (nearly) the beginning at up to MAX_WIND_SPEEDUP × ts (`tsWind`).
 * @returns {{ ts: number, tsWind: number, start: number }}
 */
export function windUpPlan(loopDur, hit, interval, lead, official = null) {
  // [CUSTOM] (owner's request 2026-11-19) the game's own speed of the clip when its prefab gives limits (shared/animScale.js)
  const ts = official > 0 ? official : clampN(loopDur / Math.max(0.08, interval), 0.35, 4);
  const L = Math.max(0, lead);
  let start = Math.max(0, hit - L * ts), tsWind = ts;
  if (start > hit * 0.15 && L > 0) {
    tsWind = Math.min(ts * MAX_WIND_SPEEDUP, hit / L);
    start = Math.max(0, hit - L * tsWind);
  }
  return { ts, tsWind, start };
}

/** A clipping attachment (pixi-spine AttachmentType.Clipping = 6). */
const isClip = (a) => !!a && (a.type === 6 || a.constructor?.name === 'ClippingAttachment' || ('endSlot' in a && 'vertices' in a && !('uvs' in a)));

/** Whether any skin of the skeleton data has a clipping attachment. */
export function hasClipping(data) {
  try {
    for (const skin of data?.skins || []) {
      const list = typeof skin.getAttachments === 'function' ? skin.getAttachments() : [];
      for (const e of list) if (isClip(e && e.attachment)) return true;
    }
  } catch { /* unknown runtime shape: assume none */ }
  return false;
}

/**
 * Is (x, y) inside the polygon of `n` points `pts` (flat [x0, y0, x1, y1, …])? Ray casting (PR #384 by @Convey123).
 */
/**
 * PIXI texture of a named attachment of a slot in a pixi-spine skeleton (null without one). The region pixi-spine
 * prepared (`RegionAttachment.region.texture`, already rotated / trimmed to the atlas frame) is preferred; an atlas
 * region without one is cut out of its page's base texture.
 * @param {any} spineData pixi-spine skeleton data (`spine.spineData`)
 * @param {string} slotName slot name, e.g. 'C_Eff_Moire_B'
 * @param {string} attachmentName attachment name, e.g. 'C_Eff_Moire_B'
 * @param {any} [PIXI] the PIXI namespace (defaults to globalThis.PIXI)
 * @returns {any} a PIXI Texture, or null
 */
export function attachmentTexture(spineData, slotName, attachmentName, PIXI = globalThis.PIXI) {
  try {
    const i = spineData?.slots?.findIndex((s) => s.name === slotName) ?? -1;
    const skin = spineData?.skins?.[0];
    const att = i >= 0 && typeof skin?.getAttachment === 'function' ? skin.getAttachment(i, attachmentName) : null;
    const region = att?.region;
    if (!region || !PIXI?.Texture) return null;
    if (region.texture) return region.texture;              // pixi-spine's own cut (rotated regions included)
    const page = region.page;
    const base = page?.baseTexture;
    if (!base || region.rotate || !PIXI.Rectangle) return null;
    const w = base.width || page.width || 0, h = base.height || page.height || 0;
    if (!w || !h) return null;
    return new PIXI.Texture(base, new PIXI.Rectangle(Math.round(region.u * w), Math.round(region.v * h), region.width, region.height));
  } catch { return null; }
}

export function pointInPolygon(x, y, pts, n) {
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The eyelid fallback's cut (SpineActor._eyeMaskFallback, GitHub #647): a covered slot is hidden when less than
 * CLIP_HIDE_SHARE of its drawn area lies inside the clip polygon, kept when at least CLIP_KEEP_SHARE does, and in
 * between its centre decides (the 0.2.2 rule, GitHub #177). [ASSUMED] both shares.
 */
const CLIP_HIDE_SHARE = 0.25, CLIP_KEEP_SHARE = 0.5;

/**
 * World geometry of what a slot draws, into `buf.v` (grown to fit): a vertex attachment's world vertices (a mesh), else
 * a region's quad — its attachment rectangle (width × height × scale, rotated, at x / y) through the bone, corners in
 * order. Returns the number of floats written, 0 when nothing is measurable. pixi-spine keeps a bone's world transform
 * in `bone.matrix` (a PIXI Matrix, whose b / c are spine's c / b); spine-ts's a…d / worldX / worldY are read only when
 * there is no matrix — 0.2.2 read those alone, undefined on pixi-spine's bones, so no region was ever measured.
 */
function drawnVerts(slot, att, buf) {
  const n = att.worldVerticesLength | 0;
  if (n >= 2 && typeof att.computeWorldVertices === 'function') {
    if (buf.v.length < n) buf.v = new Float32Array(n);
    att.computeWorldVertices(slot, 0, n, buf.v, 0, 2);
    return n;
  }
  const b = slot.bone;
  if (att.region === undefined || !b || !Number.isFinite(att.x) || !Number.isFinite(att.y) || !(att.width > 0) || !(att.height > 0)) return 0;
  const m = b.matrix;
  const a = m ? m.a : b.a, bb = m ? m.c : b.b, c = m ? m.b : b.c, d = m ? m.d : b.d, tx = m ? m.tx : b.worldX, ty = m ? m.ty : b.worldY;
  const hw = (att.width * (Number.isFinite(att.scaleX) ? att.scaleX : 1)) / 2, hh = (att.height * (Number.isFinite(att.scaleY) ? att.scaleY : 1)) / 2;
  const rad = ((att.rotation || 0) * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const v = buf.v;
  for (let q = 0; q < 4; q++) {
    const px = q === 0 || q === 3 ? -hw : hw, py = q < 2 ? -hh : hh;
    const lx = px * cs - py * sn + att.x, ly = px * sn + py * cs + att.y;
    v[q * 2] = a * lx + bb * ly + tx; v[q * 2 + 1] = c * lx + d * ly + ty;
  }
  return 8;
}

/** Twice the signed area of the polygon of `n` points `p` (flat). */
function area2(p, n) {
  let s = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) s += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
  return s;
}

/**
 * Area of the polygon `poly` (`pn` points) inside the convex polygon `win` (`wn` points): Sutherland–Hodgman with the
 * clip polygon as the subject, so a concave one is measured exactly (the bridge edges a concave subject leaves along the
 * window's border add no area). `buf.a` / `buf.b` are scratch buffers, grown to fit (each pass at most doubles the points).
 */
function clippedArea(poly, pn, win, wn, buf) {
  const w2 = area2(win, wn);
  if (!(Math.abs(w2) > 1e-9)) return 0;
  const sg = w2 > 0 ? 1 : -1, cap = pn * 2 * 2 ** wn;
  if (buf.a.length < cap) { buf.a = new Float64Array(cap); buf.b = new Float64Array(cap); }
  let src = buf.a, dst = buf.b, m = pn;
  for (let i = 0; i < pn * 2; i++) src[i] = poly[i];
  for (let e = 0; e < wn && m >= 3; e++) {
    const ax = win[e * 2], ay = win[e * 2 + 1], k = (e + 1) % wn, ex = win[k * 2] - ax, ey = win[k * 2 + 1] - ay;
    let o = 0;
    for (let i = 0; i < m; i++) {
      const j = i + 1 < m ? i + 1 : 0;
      const px = src[i * 2], py = src[i * 2 + 1], qx = src[j * 2], qy = src[j * 2 + 1];
      const dp = sg * (ex * (py - ay) - ey * (px - ax)), dq = sg * (ex * (qy - ay) - ey * (qx - ax));
      if (dp >= 0) { dst[o++] = px; dst[o++] = py; }
      if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); dst[o++] = px + (qx - px) * t; dst[o++] = py + (qy - py) * t; }
    }
    m = o >> 1;
    const s = src; src = dst; dst = s;
  }
  return m >= 3 ? Math.abs(area2(src, m)) / 2 : 0;
}

/**
 * Does the eyelid fallback hide covered slot `slot` (drawing `att`) under the clip polygon `poly` of `pn` (≥ 3) points?
 * By the share of its drawn area inside the polygon — what the stencil would keep: each mesh triangle (a region: its
 * quad) clips the polygon — and in the middle band (CLIP_HIDE_SHARE … CLIP_KEEP_SHARE), or when no area is measurable
 * (a path, a collapsed mesh), by its centre (mesh: the mean of its vertices; region: its quad's centre).
 */
function clipHides(slot, att, buf, poly, pn) {
  const n = drawnVerts(slot, att, buf);
  if (!n) return false;
  const v = buf.v, tri = att.triangles;
  let total = 0, inside = 0;
  if ((att.worldVerticesLength | 0) < 2) { total = Math.abs(area2(v, 4)) / 2; inside = clippedArea(poly, pn, v, 4, buf); }
  else if (tri && tri.length >= 3) {
    const w = buf.w;
    for (let k = 0; k + 2 < tri.length; k += 3) {
      const i0 = tri[k] * 2, i1 = tri[k + 1] * 2, i2 = tri[k + 2] * 2;
      if (i0 + 1 >= n || i1 + 1 >= n || i2 + 1 >= n) continue;
      w[0] = v[i0]; w[1] = v[i0 + 1]; w[2] = v[i1]; w[3] = v[i1 + 1]; w[4] = v[i2]; w[5] = v[i2 + 1];
      const a = Math.abs(area2(w, 3)) / 2;
      if (!(a > 0)) continue;
      total += a;
      inside += clippedArea(poly, pn, w, 3, buf);
    }
  }
  const share = total > 1e-6 ? inside / total : NaN;
  if (share < CLIP_HIDE_SHARE) return true;
  if (share >= CLIP_KEEP_SHARE) return false;
  let cx = 0, cy = 0;
  for (let k = 0; k < n; k += 2) { cx += v[k]; cy += v[k + 1]; }
  cx /= n >> 1; cy /= n >> 1;
  return Number.isFinite(cx) && Number.isFinite(cy) && !pointInPolygon(cx, cy, poly, pn);
}

// ---- clip bounds (GitHub #542) ------------------------------------------------------------------------------------
// What a skeleton can draw, in skeleton space (pixi-spine's y-down world; rects are [x0, y0, x1, y1]): each clip, sampled
// once per skeleton data and shared by every actor built from it (the setup pose is never shown: SpineActor.update poses
// even a model frozen before its first update at its clip's first frame). render/units.js sizes a unit's
// impostor slot from the clips the unit plays — a slot sized from the first pose drawn (plus a margin) cut 野鬃's idle
// flag and 浊心斯卡蒂's head in her S3 flight, and 598 of the roster's 681 skeletons play a clip that leaves a slot sized
// that way from their idle's first frame. A clip is posed on a scratch skeleton of the same runtime (never an actor's
// own) CLIP_SAMPLE_HZ times a second, at most CLIP_SAMPLE_MAX + 1 times (a longer clip is sampled more sparsely); every
// slot that is drawn (alpha > 0) counts — a region with its whole attachment rectangle (the atlas trim only makes the
// drawn sprite smaller), a mesh with its world vertices. (Skeleton.getBounds() cannot be used: pixi-spine never computes
// the RegionAttachment offsets it reads, its sprites do not need them.) Requests are queued; `stepClipBounds(ms)`, called
// by render/app.js once per frame, samples within that time budget: the clips a unit plays take ≈ 9 ms per skeleton on
// the current roster (53 ms at most), so a model is measured a few frames after it loads, long before a crowd needs its
// impostor. [ASSUMED] the rate, the cap and the budget (a pose between two samples is covered by the box's padding,
// units.js IMP_BOX, and anything past it is cut by the atlas slot's scissor, never left behind). A record is queued only
// while an actor uses its skeleton data: when the last one is destroyed (a model swap, a battlefield torn down) its pending
// clips and its scratch skeleton are dropped — nothing holds a skeleton the Spine store let go, and nothing stale is
// measured ahead of the next scene's models —, and a later actor queues what was never measured again. A clip whose
// sampling throws is recorded as not measurable (false): units.js draws it directly while it plays, never as empty.
export const CLIP_SAMPLE_HZ = 60;
export const CLIP_SAMPLE_MAX = 48;
export const CLIP_BOUNDS_BUDGET_MS = 2.5;
const ATT_REGION = 0, ATT_MESH = 2;      // pixi-spine AttachmentType
const boundsOf = new WeakMap();          // skeleton data → { data, Skeleton, skel, rects: Map<clip, rect|null|false>, todo, job, users, failed }
const boundsQueue = [];                  // records with clips still to sample, oldest request first
const nowMs = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
const emptyRect = () => [Infinity, Infinity, -Infinity, -Infinity];
const rectOk = (r) => !!r && Number.isFinite(r[0]) && Number.isFinite(r[1]) && Number.isFinite(r[2]) && Number.isFinite(r[3]) && r[0] <= r[2] && r[1] <= r[3];

/**
 * Grow `r` by everything `skel` draws in its current pose (see "clip bounds"); `buf.v` is a scratch vertex buffer.
 * `wv` ([CUSTOM 2026-12-01]): a mesh's world vertices from somewhere else than the runtime (render/gpuSkin.js
 * GpuSkin.worldVertices: its deform straight from the noted keyframes).
 */
function poseRect(skel, r, buf, wv = null) {
  const grow = (x, y) => { if (x < r[0]) r[0] = x; if (x > r[2]) r[2] = x; if (y < r[1]) r[1] = y; if (y > r[3]) r[3] = y; };
  for (const slot of skel.drawOrder) {
    const bone = slot.bone;
    if (!bone || bone.active === false) continue;
    const att = typeof slot.getAttachment === 'function' ? slot.getAttachment() : slot.attachment;
    if (!att || (slot.color ? slot.color.a : 1) * (att.color ? att.color.a : 1) <= 0.004) continue;
    if (att.type === ATT_MESH && typeof att.computeWorldVertices === 'function') {
      const n = att.worldVerticesLength | 0;
      if (n < 2) continue;
      if (buf.v.length < n) buf.v = new Float32Array(n);
      const v = buf.v;
      if (wv) wv(slot, att, v); else att.computeWorldVertices(slot, 0, n, v, 0, 2);
      for (let k = 0; k < n; k += 2) grow(v[k], v[k + 1]);
    } else if (att.type === ATT_REGION && bone.matrix) {
      // the attachment rectangle (width × height × scale, rotated, at x / y) through the bone (a PIXI matrix)
      const m = bone.matrix;
      const hw = (att.width * att.scaleX) / 2, hh = (att.height * att.scaleY) / 2;
      const rad = (att.rotation * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
      for (let q = 0; q < 4; q++) {
        const px = q === 0 || q === 3 ? -hw : hw, py = q < 2 ? -hh : hh;
        const lx = px * c - py * s + att.x, ly = px * s + py * c + att.y;
        grow(m.a * lx + m.c * ly + m.tx, m.b * lx + m.d * ly + m.ty);
      }
    }
  }
  return r;
}

/** The scratch skeleton of a bounds record (made on demand, dropped once its queued clips are sampled). */
function scratchSkeleton(rec) {
  if (rec.skel) return rec.skel;
  const Skeleton = rec.Skeleton;
  if (typeof Skeleton !== 'function' || Skeleton === Object) throw new Error('no Spine runtime');
  const skel = new Skeleton(rec.data);
  if (!Array.isArray(skel.drawOrder) || typeof skel.setToSetupPose !== 'function' || typeof skel.updateWorldTransform !== 'function') throw new Error('no Spine runtime');
  rec.skel = skel;
  return skel;
}

/** The bounds record of skeleton data `data`; `failed` when this runtime cannot be posed here (tried at once). */
function boundsRecord(data, Skeleton) {
  let rec = boundsOf.get(data);
  if (rec) return rec;
  rec = { data, Skeleton, skel: null, rects: new Map(), todo: [], job: null, users: 0, failed: false, buf: { v: new Float32Array(256) } };
  try {
    const skel = scratchSkeleton(rec);
    skel.setToSetupPose();
    skel.updateWorldTransform();
  } catch {
    rec.failed = true;
    rec.skel = null;
  }
  boundsOf.set(data, rec);
  return rec;
}

/**
 * Start sampling clip `name`: { name, anim, d, n, i, r } (posed at t = d·i/n for i = 0…n; `r` grows), or null when the
 * skeleton has no such clip.
 */
function startClip(rec, name) {
  const anim = typeof rec.data.findAnimation === 'function' ? rec.data.findAnimation(name) : null;
  if (!anim || typeof anim.apply !== 'function') return null;
  const d = Number.isFinite(anim.duration) && anim.duration > 0 ? anim.duration : 0;
  const n = d > 0 ? Math.min(CLIP_SAMPLE_MAX, Math.max(1, Math.ceil(d * CLIP_SAMPLE_HZ))) : 0;
  scratchSkeleton(rec).setToSetupPose();
  return { name, anim, d, n, i: 0, r: emptyRect() };
}

/**
 * Queue clips `names` of skeleton data `data` (pixi-spine runtime class `Skeleton`) for sampling — those neither sampled
 * nor queued yet — and return its record (`rects`, `failed`).
 */
export function requestClipBounds(data, Skeleton, names) {
  const rec = boundsRecord(data, Skeleton);
  if (rec.failed) return rec;
  let added = false;
  for (const n of names) {
    if (typeof n === 'string' && !rec.rects.has(n) && !rec.todo.includes(n) && !(rec.job && rec.job.name === n)) { rec.todo.push(n); added = true; }
  }
  if (added && !boundsQueue.includes(rec)) boundsQueue.push(rec);
  else if (!boundsQueue.includes(rec)) rec.skel = null;   // nothing to sample: no scratch skeleton kept
  return rec;
}

/**
 * One actor more (+1, SpineActor.clipBounds) or less (−1, SpineActor.destroy) measures record `rec`; with none left, the
 * record leaves the queue with its pending clips (todo and the clip in progress) and its scratch skeleton — a later actor
 * queues what was never measured again (a todo left behind would read as queued and never be measured).
 */
function useBounds(rec, delta) {
  rec.users = Math.max(0, rec.users + delta);
  if (rec.users > 0) return;
  const i = boundsQueue.indexOf(rec);
  if (i >= 0) boundsQueue.splice(i, 1);
  rec.todo.length = 0;
  rec.job = null;
  rec.skel = null;
}

/**
 * Sample queued clips for up to `budgetMs` (render/app.js calls it once per frame): pose after pose, a clip resumed on the
 * next call when the budget runs out inside it; at least one pose per call.
 * @returns {number} clips finished
 */
export function stepClipBounds(budgetMs = CLIP_BOUNDS_BUDGET_MS) {
  if (!boundsQueue.length) return 0;
  const end = nowMs() + budgetMs;
  let finished = 0, posed = 0;
  while (boundsQueue.length) {
    const rec = boundsQueue[0];
    if (!rec.job) {
      const name = rec.todo.shift();
      if (name === undefined) { boundsQueue.shift(); rec.skel = null; continue; }
      let broken = false;
      try { rec.job = startClip(rec, name); } catch { rec.job = null; broken = true; }
      // no such clip: it never plays (null); a clip that could not be set up: not measurable (false)
      if (!rec.job) { rec.rects.set(name, broken ? false : null); finished++; continue; }
    }
    const j = rec.job;
    try {
      const skel = scratchSkeleton(rec);
      while (j.i <= j.n) {
        const t = j.n ? (j.d * j.i) / j.n : 0;
        j.anim.apply(skel, t, t, false, null, 1, 0, 0);   // MixBlend.setup, MixDirection.mixIn: the clip's own pose at t
        skel.updateWorldTransform();
        poseRect(skel, j.r, rec.buf);
        j.i++;
        posed++;
        if (nowMs() >= end) break;
      }
    } catch { j.i = j.n + 1; j.broken = true; }
    if (j.i > j.n) {
      // a pose that threw: the clip is not measurable (false) — drawn directly while it plays, not taken as empty
      rec.rects.set(j.name, j.broken ? false : rectOk(j.r) ? j.r : null);
      rec.job = null;
      finished++;
    }
    if (posed && nowMs() >= end) break;
  }
  return finished;
}

/** Clips still waiting to be sampled, the one in progress included (dev / tests). */
export function pendingClipBounds() { return boundsQueue.reduce((s, r) => s + r.todo.length + (r.job ? 1 : 0), 0); }

/**
 * [CUSTOM] Clip choices the manifest got the wrong way round. 缪尔赛思's 流形 (token_10030_mlyss_wtrman; its skin model
 * has a bubble clip set — Idle_1, Attack, Start, Die, Stun — and two figure sets A_* / B_*): the manifest stood it as a
 * figure (A_Idle) and attacked with the bubble (Attack). It now rests as the bubble and attacks as the figure.
 */
const ROLE_FIX = [
  // [CUSTOM] 安洁莉娜: the manifest pairs her clips by number, but her S1 (速充) attacks with the plain Attack clip and her
  // S3 (反重力) with the Skill1 set (user test on the bench) — swap skill slots 0 and 2
  {
    match: /char_291_aglina/,
    need: ['Skill1_Begin', 'Skill1_Loop', 'Attack'],
    // (user report 2026-10-30, again) set, not swapped: a later manifest build gave both slots the plain Attack, and the
    // swap of two equal slots changed nothing — S3 attacked with her S1 clip
    roles: (a) => {
      const sk = a.skills || {};
      const skills = { ...sk,
        0: { begin: null, loop: 'Attack', end: null, via: 'attack', index: 0, idle: null },
        2: { begin: 'Skill1_Begin', loop: 'Skill1_Loop', end: 'Skill1_End', index: 2, idle: null } };
      return { ...a, skills, skill: a.skill && a.skill.index === 0 ? skills['0'] : a.skill && a.skill.index === 2 ? skills['2'] : a.skill };
    },
  },
  // [CUSTOM] (owner's reference video 2026-11-14) 歌蕾蒂娅 S3: she opens with Skill_3_Startup, holds her hand out in
  // Skill_3_Chant for the whole skill (the bindings' S3 mode: Idle → Skill_3_Chant, and no attack of its own) and ends
  // with Skill_3_Begin, the sword raised as the whirlpool closes (its OnAttack: the 捕网), then Skill_3_Loop once before
  // she is back to normal — not Begin → Loop → End
  {
    match: /char_474_glady/,
    need: ['Skill_3_Startup', 'Skill_3_Chant', 'Skill_3_Begin'],
    roles: (a) => {
      const skills = { ...(a.skills || {}), 2: { begin: 'Skill_3_Startup', loop: 'Skill_3_Chant', end: 'Skill_3_Begin', after: 'Skill_3_Loop', index: 2, idle: null } };
      return { ...a, skills, skill: a.skill && a.skill.index === 2 ? skills['2'] : a.skill };
    },
  },
  // [CUSTOM 2026-12-17] (owner: "Find every gnosis vfx sfx that isn't wired, and audit against game" → "Fix both") 灵知
  // S3 失温症: the skill's own clips — [uc]skills.ab skchr_gnosis_3 (begin / loop / end Skill_4_Begin / Skill_4_Loop /
  // Skill_4_End) —, its attacks none of their own (charpack mode S3's attack ability has no _animKey): the loop is a
  // stance he fires from (withStances), and the End's OnAttack is FinalAttack's strike (sim kit S3_FINAL_AT). The
  // manifest gave the slot Skill_3, his charged S2 cast (mode S2+: Skill_2 → Skill_3)
  {
    match: /char_206_gnosis/,
    need: ['Skill_4_Begin', 'Skill_4_Loop', 'Skill_4_End'],
    roles: (a) => {
      const s3 = { begin: 'Skill_4_Begin', loop: 'Skill_4_Loop', end: 'Skill_4_End', index: 2, idle: null };
      const skills = { ...(a.skills || {}), 2: s3 };
      return { ...a, skills, skill: a.skill && a.skill.index === 2 ? s3 : a.skill };
    },
  },
  // [CUSTOM] (owner's report 2026-11-14) 灰毫 S1 attacks with her normal clips: only S2's mode (charpack S2(LR)/(U)/(D)
  // _replaceAnimPairs) swaps Idle / Attack for Skill_Idle / Skill_Loop — the manifest gave both slots the S2 stance
  {
    match: /char_431_ashlok/,
    need: ['Attack01'],
    roles: (a) => {
      const skills = { ...(a.skills || {}), 0: { begin: null, loop: 'Attack01', end: null, via: 'attack', index: 0, idle: null } };
      return { ...a, skills, skill: a.skill && a.skill.index === 0 ? skills['0'] : a.skill };
    },
  },
  // [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong sound") 雪猎 S2 风雪连弩 is an instant cast
  // (durationType NONE) whose clips are the whole of it: Skill_2_Begin (the 裂云兽 sent), Skill_2_Loop once (its two
  // OnAttack: the special bullets — sim kit SNHUNT_S2), Skill_2_End. As a stance (withStances) the sim's same-tick
  // 'skill' 1 / 0 cut it to its End at once: `once` plays the three in turn
  {
    match: /char_4211_snhunt/,
    need: ['Skill_2_Begin', 'Skill_2_Loop', 'Skill_2_End'],
    roles: (a) => {
      const s2 = { begin: 'Skill_2_Begin', loop: 'Skill_2_Loop', end: 'Skill_2_End', index: 1, idle: null, once: true };
      const skills = { ...(a.skills || {}), 1: s2 };
      return { ...a, skills, skill: a.skill && a.skill.index === 1 ? s2 : a.skill };
    },
  },
  // [CUSTOM 2026-11-28] (owner: "executor s2 loops his attack animation instead of on attack") 送葬人 S2 最终旅程: his
  // Skill_Right_Begin / _Loop / _End (Skill_Down_* facing down, Skill_Up_* on the Back model) have no idle of their own,
  // so the stance rule (withStances) held the loop for the whole skill — but the loop IS his attack: its two OnAttack
  // (0.1 s, 0.267 s) are the two shots, and the game fits it to each attack (prefab limits [-1, -1]: it fills the
  // interval). The loop plays once per attack; between attacks he holds its first frame, the gun up before the shot
  // (`restHold`) [ASSUMED: the resting pose — the clip has none of its own]. His outfit (boc#1) has the same clips.
  {
    match: /char_279_excu(?!2)/,
    need: [],
    roles: (a) => {
      const hold = (c) => (c && c.begin && /^Skill_(?:Right|Down|Up)_Loop$/.test(String(c.loop)) ? { ...c, idle: null, restHold: true } : c);
      const skills = a.skills ? Object.fromEntries(Object.entries(a.skills).map(([k, c]) => [k, hold(c)])) : a.skills;
      return { ...a, skills, skill: hold(a.skill) };
    },
  },
  // [CUSTOM 2026-12-24] (owner: "Audit gummy") 古米 S2 食粮烹制 is two abilities in turn ([uc]skills.ab skchr_sunbr_2
  // _timeMode 1): Disarm, her cooking — its state clips Skill_2_Begin / Skill_2_Loop / Skill_2_End for the 10 s she does not
  // attack (bindings skills.skchr_sunbr_2 anims) —, then Heal, the switch to her charpack mode S2, whose attack throws the
  // ration with Skill and rests in Idle (_animKey Skill, _endAnimKey Idle). The manifest gave the slot Skill_2_Begin / Skill /
  // Skill_2_End, played around every throw as an attack triple, and no cooking pose at all. `phase`: the cooking clips,
  // held from the cast until the kit's cooking → serving switch (its `buff` fx, render/app.js → endPhase) or the skill's
  // end (`stance` is another thing: withStances). Her outfit (summer#1) has the same clips.
  {
    match: /char_196_sunbr/,
    need: ['Skill_2_Begin', 'Skill_2_Loop', 'Skill_2_End', 'Skill'],
    roles: (a) => {
      const s2 = { begin: null, loop: 'Skill', end: null, index: 1, idle: null,
        phase: { begin: 'Skill_2_Begin', loop: 'Skill_2_Loop', end: 'Skill_2_End' } };
      const skills = { ...(a.skills || {}), 1: s2 };
      return { ...a, skills, skill: a.skill && a.skill.index === 1 ? s2 : a.skill };
    },
  },
  {
    match: /token_10030_mlyss_wtrman/,
    need: ['Idle_1', 'A_Attack'],
    roles: (a) => {
      const atk = { begin: null, loop: 'A_Attack', end: null };
      return { ...a, idle: 'Idle_1', attack: atk, skill: a.skill ? { ...a.skill, loop: a.skill.via === 'attack' ? 'A_Attack' : a.skill.loop } : a.skill };
    },
  },
];
/**
 * [CUSTOM] Skill stances. A skill clip set Begin → …Loop (→ End) with no Idle of its own: the loop is the skill's
 * stance and plays for the whole skill — between attacks too —, its attacks not restarting it (`stance`: the actor
 * plays no attack clip while it is on). When the model has a separate attack clip for that skill (<prefix>_Attack:
 * 焰影苇草 S3) the loop is the stance and that clip the attack, as 荒芜拉普兰德's Idle / Loop. Models listed in
 * STANCE_EXCEPTIONS keep the manifest's roles.
 */
export const STANCE_EXCEPTIONS = new Set([]);
function stanceClip(s, durs) {
  // (`official`: tools/assets/skillclips.mjs took the clip from the game's own skill → attack-clip mapping — 风笛 S3's
  // Skill_2_Loop is her 3-strike attack, not a stance)
  // ([CUSTOM 2026-11-27] `once`: an instant cast's Begin → Loop → End, no stance — ROLE_FIX 雪猎 S2)
  // ([CUSTOM 2026-11-28] `restHold`: the loop is the attack, held still between attacks — ROLE_FIX 送葬人 S2)
  if (!s || s.official || s.once || s.restHold || s.idle || s.via === 'attack' || !s.begin || !/loop$/i.test(String(s.loop || ''))) return s;
  const prefix = String(s.loop).replace(/_?loop$/i, '');
  const atk = [`${prefix}_Attack`, `${prefix}Attack`].find((n) => Object.hasOwn(durs, n));
  return atk ? { ...s, idle: s.loop, loop: atk } : { ...s, idle: s.loop, stance: true };
}
function withStances(entry) {

  const a = entry?.anims;
  const src = String(entry?.skel || entry?.atlas || '');
  if (!a || (!a.skill && !a.skills)) return entry;
  for (const id of STANCE_EXCEPTIONS) if (src.includes(id)) return entry;
  const durs = entry.animations || {};
  let changed = false;
  const fix = (c) => { const n = stanceClip(c, durs); if (n !== c) changed = true; return n; };
  const skill = fix(a.skill);
  const skills = a.skills ? Object.fromEntries(Object.entries(a.skills).map(([k, c]) => [k, fix(c)])) : a.skills;
  return changed ? { ...entry, anims: { ...a, skill, skills } } : entry;   // (unchanged models keep their manifest entry)
}
export function withRoleFix(entry) {
  const src = String(entry?.skel || entry?.atlas || '');
  const durs = entry?.animations || {};
  for (const f of ROLE_FIX) {
    if (!f.match.test(src) || !f.need.every((n) => Object.hasOwn(durs, n))) continue;
    return withStances({ ...entry, anims: f.roles(entry.anims || {}) });
  }
  return withStances(entry);
}

/**
 * [CUSTOM 2026-11-27] (owner: "Bubble kept looping her stun/down animation when the green elemental damage icon was
 * recovering") whether clip `name` of skeleton data `data` loops seamlessly: its last pose is its first (every bone's world
 * position within SEAM_FRAC of the model's height). Some operators' "Stun" clip is a collapse, not a loop — 泡泡 (her Stun
 * is her Die, ending 129 units from where it starts), 维什戴尔, 引星棘刺, W, 刻俄柏 —; looped through a 10 s 神经损伤
 * stun it fell over and over. A clip that does not close is played once and held on its last frame (the downed pose),
 * as a model without a stun clip holds its Die. Measured once per skeleton data and clip on a scratch skeleton; unknown
 * (no runtime, no clip) = loops, as before.
 */
export const SEAM_FRAC = 0.05;
const seamOf = new WeakMap();   // skeleton data → Map<clip, boolean>
export function clipLoopsSeamlessly(data, Skeleton, name, height = 0) {
  if (!data || typeof name !== 'string') return true;
  let m = seamOf.get(data);
  if (!m) { m = new Map(); seamOf.set(data, m); }
  if (m.has(name)) return m.get(name);
  let loops = true;
  try {
    const anim = typeof data.findAnimation === 'function' ? data.findAnimation(name) : null;
    if (anim && anim.duration > 0 && typeof Skeleton === 'function') {
      const sk = new Skeleton(data);
      const pose = (t) => {
        sk.setToSetupPose();
        anim.apply(sk, t, t, false, null, 1, 0, 0);   // MixBlend.setup, MixDirection.mixIn: the clip's own pose at t
        sk.updateWorldTransform();
        return sk.bones.map((b) => [b.worldX, b.worldY]);
      };
      const a = pose(0), b = pose(anim.duration);
      const gap = Math.max(0, ...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
      const h = height > 0 ? height : Math.max(1, data.height || 0);
      loops = !(gap > SEAM_FRAC * h);
    }
  } catch { loops = true; }
  m.set(name, loops);
  return loops;
}

export class SpineActor {
  /**
   * @param {any} spineData PIXI.spine skeleton data
   * @param {object} entry manifest Spine entry (anims, animations, hits, bounds, pma)
   */
  constructor(spineData, entry) {
    const P = globalThis.PIXI;
    // [CUSTOM] the roles after the client's fixes (withRoleFix: 流形's clips, skill stances); `entry` stays the
    // manifest's own object
    this._anims = withRoleFix(entry).anims || {};
    this.entry = entry;
    this.roles = this._anims;
    this.durations = entry.animations || {};
    this.spine = new P.spine.Spine(spineData);
    this.spine.autoUpdate = false;
    this.names = new Set((spineData.animations || []).map((a) => a.name));
    /**
     * Clipping attachments render as stencil masks (≈1.5 ms of GPU each per frame on tiled GPUs): such skeletons
     * are drawn through the impostor atlas while clipping is on, and clipping is switched off when too many of them
     * share a field (app.js budget) — then _eyeMaskFallback hides what a closed eyelid would cut (GitHub #177).
     */
    this.clipped = hasClipping(spineData);
    this.clipOn = true;
    this._clipHidden = new Set(); // slot indexes the eyelid fallback hid in its last pass (_eyeMaskFallback)
    // [CUSTOM 2026-11-29] (owner: "moving model rendering to GPU") the GPU draws the pose (render/gpuSkin.js); with its masks
    // on, a clipped skeleton stays pixi-spine's
    // [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores") … and the clips are
    // applied and the bones posed in a worker (render/poseWorker.js; `remote`, `skel`: the skeleton's file, which the
    // worker reads itself): the pose is written back into this skeleton between frames — `after` (what follows a pose
    // here: the eyelid fallback), `event` (the clips' events come back with it)
    this.gpu = attachGpuSkin(P, this.spine, {
      hidden: this._clipHidden, clipOn: () => this.clipped && this.clipOn, rect: () => this.poseRect(),
      remote: poseRemote(), skel: typeof entry?.skel === 'string' ? entry.skel : '', atlas: typeof entry?.atlas === 'string' ? entry.atlas : '',
      after: () => { if (this.clipped && !this.clipOn) this._eyeMaskFallback(); },
      event: (name, str, clip) => this._clipEvent(name, str, clip),
    });
    if (this.clipped) {
      const sp = this.spine;
      const orig = typeof sp.createGraphics === 'function' ? sp.createGraphics.bind(sp) : null;
      if (orig) sp.createGraphics = (slot, att) => { const g = orig(slot, att); if (!this.clipOn && slot.clippingContainer) { slot.clippingContainer.mask = null; g.renderable = false; } return g; };
    }
    // [CUSTOM 2026-12-20] (owner: "when skadi starts first swing, theres a flicker of something. using the outfit") a clip
    // blends into the next as the game's model says (spineMix: its SkeletonDataAsset's defaultMix — 0, a clip starts at
    // once, on every model read so far — and its from / to table); before, every change blended over 0.12 s, and 驭浪
    // Skadi's back-view limbs, parked far off in her Idle, flew across the field for the first frames of her first Attack
    try { applySpineMix(this.spine.stateData, entry, this.names); } catch { /* ignore */ }
    /**
     * [CUSTOM] (owner's report 2026-11-14: 杰斯顿·威廉姆斯's revive was silent) the clip's own Spine events (his Revive:
     * C1_Die's OnPlayAudio events, their string stone_gather, sword_in, reborn_bomb) → onEvent(string, clip) —
     * render/units.js rings the game's sound bank for them
     */
    this.onEvent = null;
    try {
      this.spine.state.addListener({
        event: (tr, ev) => this._clipEvent(ev?.data?.name, ev?.stringValue || ev?.data?.stringValue, tr?.animation?.name || ''),
      });
    } catch { /* a runtime without listeners: no event sounds */ }
    this.base = 'idle';
    this.mode = 'base';           // base | attack | skillBegin | deploy | die | stun | change
    this.endClip = null;          // setForm's closing clip, played as a change clip once the clock reaches endAt,
    this.endAt = 0;               // landing in endRoles (the next form's) when given
    this.endRoles = null;
    this.skillIndex = null;       // the skill slot whose clip `skill` plays (setSkillIndex), null = the manifest's primary
    this.strike = null;           // the attack-class skill clip the next / current attack plays (castStrike)
    this.heldEnd = null;          // [CUSTOM] the strike end clip held in base mode (castStrike `holds`: Attack_Idle)
    this.runMode = false;         // move on the model's own Run cycle (setRunMode)
    this.formRoles = null;        // the clip set of the form in force (setForm), over the unit's own roles
    this.skillOn = false;
    this.phaseOn = false;          // [CUSTOM 2026-12-24] a role's `phase` is held (setSkill / endPhase: 古米 S2's cooking)
    this.skillClipOnce = false;    // skillBegin: the skill's own clip plays once (a clip with no Begin / own Idle)
    this.skillEndPending = false;  // … and the skill turned off inside it: play its End clip / base when it ends
    this.skillBeginPending = false; // setSkill(true) during a stun: Begin plays when the stun ends (§34.4.1)
    this.attackUntil = 0;
    this.clock = 0;
    this.current = '';
    this.frozen = false;
    this.dead = false;
    this.interval = 1;
    /**
     * Enemies (render/units.js, GitHub #58): each attack plays the attack clip once — at its own speed, faster only when
     * the attacks come quicker than the clip — and then the resting state; the sim stands the enemy for exactly that
     * clip (server/sim/ai.js attackStand). Off (operators): retain rhythm scaling, but still play each attack once.
     */
    this.clipPerAttack = false;
    this.wound = false;           // wound up for the coming attack (windUp → attack)
    this._applied = false;        // an update has posed the skeleton since its clip last changed (poseHeld)
    this._needSeq = 0;            // [CUSTOM 2026-12-02] … with the posing worker: the snapshot whose pose that takes (_unposed)
    this._posed = false;          // the skeleton was ever posed (a model frozen before that shows its clip's first frame)
    this._appliedTint = undefined; // the tint that update put on the slots (pixi-spine applies `tint` in update)
    const mid = /\/(char_[a-z0-9_]+)\//i.exec(String(entry?.skel || ''));
    this._continuousSlots = mid && CONTINUOUS_SKILL_LOOP[mid[1]] ? new Set(CONTINUOUS_SKILL_LOOP[mid[1]]) : null;
    this._idleBySkill = mid ? IDLE_BY_SKILL[mid[1]] || null : null;
    this._play(this._idleName(), true);
  }

  /** A clip's Spine event (the state's listener here; the posing worker's — render/poseRemote.js — when it applies the clips). */
  _clipEvent(name, str, clip) {
    if (name !== 'OnPlayAudio') return;
    if (str && this.onEvent) { try { this.onEvent(str, clip || ''); } catch { /* the sound never stops the clip */ } }
  }

  /**
   * [CUSTOM 2026-12-02] The clip on the track changed: no update has posed it yet (`_applied`). With the posing worker
   * that is until a pose of a snapshot made from now on has arrived (`_needSeq`: render/gpuSkin.js nextSeq / shown).
   */
  _unposed() {
    this._applied = false;
    this._needSeq = this.gpu ? this.gpu.nextSeq() : 0;
  }

  /** [CUSTOM] The running skill's loop plays non-stop (CONTINUOUS_SKILL_LOOP). */
  _continuousSkill() {
    if (!this.skillOn || !this._continuousSlots) return false;
    const sk = this.roles.skill;
    const idx = Number.isInteger(this.skillIndex) ? this.skillIndex : sk?.index;
    return this._continuousSlots.has(idx) && !!sk && this.has(sk.loop);
  }

  /** Enable / disable the skeleton's clipping masks. */
  setClipping(on) {
    on = !!on;
    if (!this.clipped || on === this.clipOn) return;
    this.clipOn = on;
    if (on) this._showClipHidden();   // the stencil takes over from the eyelid fallback
    for (const slot of this.spine?.skeleton?.slots || []) {
      if (!slot.clippingContainer) continue;
      slot.clippingContainer.mask = on ? slot.currentGraphics || null : null;
      // PIXI makes a released mask renderable again: the clip polygon must never draw as a white shape
      if (slot.currentGraphics) slot.currentGraphics.renderable = false;
    }
  }

  /**
   * The equipped skill (DESIGN §16 loadout, UnitInfo.skillIndex): its own Spine clip when the model has one per skill
   * index (`anims.skills`), else the primary skill's clip.
   * @param {number|undefined} index 0-based skill index
   */
  setSkillIndex(index) {
    this.skillIndex = Number.isInteger(index) ? index : null;
    this._applyRoles();
    // [CUSTOM] a resting clip that depends on the skill (IDLE_BY_SKILL): resting now → switch to it
    if (this._idleBySkill && this.mode === 'base' && !this.dead && this.current !== this._baseName() && this.has(this._baseName())) this._play(this._baseName(), true);
  }

  /**
   * A fast mover walks on its model's own Run cycle (`anims.run`; PR #275 by @xcdoge): 猎狗pro (moveSpeed 1.9, 行动速度很快)
   * ships Move_Loop 0.80 s next to Run_Loop 0.53 s. Composes with setSkillIndex; a model without a Run cycle is unchanged.
   */
  setRunMode(on) {
    this.runMode = !!on;
    this._applyRoles();
  }

  /** The unit's own roles (the manifest's, its skill slot's clip and the Run cycle applied) under the form in force. */
  _applyRoles() {
    const anims = this._anims || this.entry?.anims || {};
    const clip = Number.isInteger(this.skillIndex) && anims.skills ? anims.skills[String(this.skillIndex)] : null;
    const run = this.runMode && anims.run ? anims.run : null;
    const base = clip || run ? { ...anims } : anims;
    if (clip) base.skill = clip;
    if (run) base.move = run;
    this.baseRoles = base;
    this.roles = this.formRoles ? { ...base, ...this.formRoles } : base;
  }

  /** The unit's own roles: the manifest's with its skill slot's clip (setSkillIndex) and Run cycle — what a form ends in. */
  _baseRoles() { return this.baseRoles || this._anims || this.entry?.anims || {}; }

  /**
   * Another clip set of the same skeleton — an enemy's mode (render/units.js FORMS: 掠海漂移体's 爬行模式 plays its *_02
   * clips), a 傀儡师's 替身: `roles` override the unit's own roles (null = back to them — the equipped skill's clip
   * included); `change` = a transition clip played once first (also while stunned: the pose it ends in is the one a stun
   * then holds). `end` = { clip, in, roles? } (game s): a closing clip played the same way so that it ends `in` s from
   * now, landing in `roles` — a leader's 重生 ends on its last clip while the sim still holds it, and the next form
   * starts on its own clips.
   */
  setForm(roles, change = null, end = null) {
    // [CUSTOM] the attack clip of the set in force before the switch (a swing in progress carries over, below)
    const swingClip = this.mode === 'attack' ? this._attackClip()?.loop : null;
    const anims = this._baseRoles();
    this.formRoles = roles || null;   // kept over a later skill slot (_applyRoles)
    this.roles = roles ? { ...anims, ...roles } : anims;
    this.endClip = null;
    if (this.dead) return;
    if (end && this.has(end.clip) && end.in > 0) {
      this.endClip = end.clip;
      this.endAt = this.clock + Math.max(0, end.in - this.dur(end.clip));
      this.endRoles = end.roles || null;
    }
    // ([CUSTOM 2026-12-06] a change of several clips, one after the other: 深池逐火战士's 重生 Die, then its ember's Start)
    const changes = (Array.isArray(change) ? change : [change]).filter((c) => this.has(c));
    if (changes.length) this._change(changes);
    else if (this.mode === 'attack' && swingClip && this.current === swingClip && this._attackClip()?.loop !== swingClip) {
      // [CUSTOM] a form switch landing during a swing (the 孤岛风云 prisoners turn 'warning' / 'liberty' just before an
      // attack's strike): the swing goes on in the new set's attack clip at the same point — before, the clip was left
      // behind, the strike's attack() found no swing in progress and restarted the new clip from its first frame, so the
      // damage showed with the fist raised and the slam came ~0.5 s later (user report 2026-10-13, 强壮囚犯)
      this.syncFormPose();
    }
    else if (this.mode === 'base') this._play(this._baseName(), true);
    else if (this.mode === 'stun' && this.has(this.roles.stun?.loop)) this._replayStun(this.roles.stun.loop);
  }

  /** [CUSTOM 2026-11-27] the stun clip again on a new clip set: a loop restarts; a collapse (clipLoopsSeamlessly) shows its
   * held last pose at once — no second fall */
  _replayStun(name, opts = {}) {
    if (this._stunLoops(name)) this._play(name, true, opts);
    else this._play(name, false, { ...opts, start: this.dur(name) });
  }

  /**
   * Re-pose on the clip set in force right after an immediate form switch (render/units.js STEALTH_FORMS: 假想敌：骨刺's
   * stealth bit; PR #365): a running attack goes on in the new set's attack clip at the same point relative to its
   * strike frame (a pending wind-up still strikes at windUntil), a stun / the resting state restarts on the new set's
   * clip without a crossfade, and the skeleton is posed at once — also while a freeze holds it (`frozen`).
   */
  syncFormPose() {
    if (this.dead) return;
    if (this.mode === 'attack') {
      const track = this.spine.state.tracks[0];
      const clip = this._attackClip();
      if (!track || !clip) return;
      const dur = this.dur(clip.loop);
      const oldHit = this._hitTime(this.current, this.dur(this.current));
      const hit = this._hitTime(clip.loop, dur);
      const start = clampN(track.trackTime + hit - oldHit, 0, dur);
      const lead = this.wound && this.windUntil != null
        ? Math.max(0, this.windUntil - this.clock) : 0;
      const ts = lead > 0 ? Math.max(0, hit - start) / lead : track.timeScale;
      const tailTs = lead > 0 ? this.windTs : ts;
      this._play(clip.loop, track.loop, { start, timeScale: ts, mix: 0 });
      this.attackUntil = this.clock + lead +
        Math.max(0, dur - (lead > 0 ? hit : start)) / tailTs;
    } else if (this.mode === 'stun') {
      if (this.has(this.roles.stun?.loop)) this._replayStun(this.roles.stun.loop, { mix: 0 });
      else this._play(this._baseName(), true, { mix: 0 });
    } else if (this.mode === 'base') {
      this._play(this._baseName(), true, { mix: 0 });
    } else {
      return;
    }
    // Apply the new attachments even when normal updates are frozen.
    this.spine.update(0);
    this._posed = true;
  }

  /** Play a form's transition clip once; attacks and the resting state wait for it (mode 'change'). */
  _change(clip) {
    if (this.mode !== 'change') this.stunWanted = this.mode === 'stun';
    this.frozen = false;
    this.mode = 'change';
    // ([CUSTOM 2026-12-06] a list: the first now, the others in turn as each ends — update())
    const list = Array.isArray(clip) ? clip : [clip];
    this.changeQueue = list.slice(1);
    this._play(list[0], false);   // ([CUSTOM 2026-12-20] blended as the model says: applySpineMix)
    this.changeUntil = this.clock + this.dur(list[0]);
  }

  has(name) { return !!name && this.names.has(name); }
  dur(name) { const d = this.durations[name]; return typeof d === 'number' && d > 0 ? d : this._durFromData(name); }

  _durFromData(name) {
    try { const a = this.spine.spineData.findAnimation(name); return a && a.duration > 0 ? a.duration : 1; } catch { return 1; }
  }

  /**
   * [CUSTOM] (owner's report 2026-11-04) a 猎手 reloading (sim snapshot `mag` 3rd field: a reload turn of its attack loop
   * under way — [CUSTOM 2026-11-27] server/sim/professions.js hunterTurn): its skeleton's Reload_Begin, then Reload_Loop as
   * its resting clip (one loop is one reload: both last its base attack time); when it stops, Reload_End once the magazine
   * is full, else Reload_Break (a skill cut it — the shot after a reload plays its own Reload_Break: swing). Only for a
   * skeleton that has the clips, at rest.
   */
  setReload(on, full = false) {
    if (!this.has('Reload_Loop')) return;
    if (on) {
      if (this.reloading || this.dead) return;
      this.reloading = true;
      if (this.mode !== 'base' || this.skillOn || this.base === 'stun') return;
      // ([CUSTOM 2026-12-20] blended as the model says: applySpineMix — no blend of our own)
      if (this.has('Reload_Begin')) { this._play('Reload_Begin', false); this._queue('Reload_Loop', true); }
      else this._play('Reload_Loop', true);
      return;
    }
    if (!this.reloading) return;
    this.reloading = false;
    // [CUSTOM] (owner's report 2026-11-05: 雪猎 kept looping her reload at a full magazine) the Reload_Loop on the track
    // may be one QUEUED as the resting clip after an attack's end clip (`current` names what was played, the end clip):
    // read the track itself — what plays now and what is queued after it
    const tr = this.spine?.state?.tracks?.[0];
    const onTrack = [this.current, tr?.animation?.name, tr?.next?.animation?.name].some((n) => /^Reload_/.test(n || ''));
    if (this.mode !== 'base' || this.dead || !onTrack) return;
    const close = full ? 'Reload_End' : 'Reload_Break';
    // ([CUSTOM 2026-12-20] blended as the model says: applySpineMix — no blend of our own)
    if (this.has(close)) { this._play(close, false); this._queue(this._baseName(), true); }
    else this._play(this._baseName(), true);
  }

  _idleName() {
    const sk = this.roles.skill;
    if (this.reloading && !this.skillOn && this.has('Reload_Loop')) return 'Reload_Loop';
    // ([CUSTOM 2026-12-24] a role's held `phase` (古米 S2's cooking, ROLE_FIX) is the resting clip while it lasts)
    if (this.phaseOn && this.skillOn && sk?.phase && this.has(sk.phase.loop)) return sk.phase.loop;
    // [ASSUMED] DESIGN §34.4.1: the resting clip of a held skill is its loop. Idle here is the stand-up a stun
    // used to leave behind for the rest of the skill (白面鸮 S2).
    if (this._skillLoopHeld()) return sk.loop;
    if (this._continuousSkill()) return sk.loop;   // [CUSTOM] the spin is the resting state while the skill runs
    if (this.skillOn && sk && this.has(sk.idle)) return sk.idle;
    const own = !this.skillOn && this._idleBySkill && Number.isInteger(this.skillIndex) ? this._idleBySkill[this.skillIndex] : null;
    if (this.has(own)) return own;
    return this.has(this.roles.idle) ? this.roles.idle : (this.has('Idle') ? 'Idle' : [...this.names][0]);
  }

  _baseName() {
    if (this.base === 'move') {
      const mv = this.roles.move;
      if (mv && this.has(mv.loop)) return mv.loop;
    }
    return this._idleName();
  }

  /**
   * [CUSTOM 2026-11-28] A skill loop that is not its resting clip (`restHold`: 送葬人 S2): played as an attack (once) it
   * runs; asked for as the resting clip (looping) —
   * [CUSTOM 2026-12-05] (owner: "in executor's s2, his pose when not attacking is still? not moving at all, fix") his
   * breathing Idle plays instead (`_restName`), not the loop's first frame held still [ASSUMED: the game's resting pose
   * in that skill was not read; the loop itself would fire its two shots every 2 s with nothing to shoot]. Without an
   * Idle clip the first frame is still held.
   */
  _restHeld(name, loop) {
    const sk = this.roles.skill;
    return !!loop && this.skillOn && !!sk && !!sk.restHold && name === sk.loop;
  }

  _restName() {
    const idle = this.roles.idle && this.has(this.roles.idle) ? this.roles.idle : (this.has('Idle') ? 'Idle' : null);
    return idle;
  }

  _play(name, loop, { timeScale = 1, mix, track = 0, start = 0 } = {}) {
    if (!this.has(name)) return false;
    if (this._restHeld(name, loop) && this._restName()) { name = this._restName(); start = 0; timeScale = 1; }
    const st = this.spine.state;
    const e = st.setAnimation(track, name, loop);
    if (this._restHeld(name, loop)) { timeScale = 0; start = 0; }
    if (e) {
      e.timeScale = timeScale;
      if (mix != null) e.mixDuration = mix;
      if (start) e.trackTime = start;
    }
    this.current = name;
    this._unposed();
    return true;
  }

  _queue(name, loop, timeScale = 1) {
    if (!this.has(name)) return false;
    if (this._restHeld(name, loop) && this._restName()) { name = this._restName(); timeScale = 1; }
    const e = this.spine.state.addAnimation(0, name, loop, 0);
    if (e) e.timeScale = this._restHeld(name, loop) ? 0 : timeScale;
    this._unposed();
    return true;
  }

  /** Resting state from the snapshot. */
  setBase(base, { snap = false } = {}) {
    if (this.dead) return;
    // 'frozen' (冻结): a stun whose pose stands still whatever clips the model has
    const hold = base === 'frozen';
    const b = base === 'move' || base === 'stun' || hold ? (hold ? 'stun' : base) : 'idle';
    // a mode change clip plays out first; the resting state it lands in is remembered
    if (this.mode === 'change') { this.stunWanted = b === 'stun'; this.stunHold = hold; if (b !== 'stun') this.base = b; return; }
    if (b === 'stun') {
      if (this.mode === 'stun' && this.stunHold !== hold) { this.frozen = false; this.mode = 'base'; }
      this.stunHold = hold;
      this._enterStun();
      return;
    }
    if (this.mode === 'stun') this._leaveStun();
    // ([CUSTOM] 2026-11-20) a held strike end (Attack_Idle) gives way to a walk even when the base did not change
    const held = this.mode === 'base' && this.heldEnd != null && this.current === this.heldEnd;
    if (b === this.base && this.mode !== 'stun' && !(held && b === 'move')) return;
    this.base = b;
    this.heldEnd = null;
    if (this.mode === 'base') this._play(this._baseName(), true, snap ? { mix: 0 } : undefined);
  }

  _enterStun() {
    if (this.mode === 'stun') return;
    this.mode = 'stun';
    const s = this._stunClips();
    if (!this.stunHold && s && this.has(s.loop)) {
      // (a "Stun" that is a collapse — its last pose not its first: clipLoopsSeamlessly — plays once and holds)
      const loops = this._stunLoops(s.loop);
      if (this.has(s.begin)) { this._play(s.begin, false); this._queue(s.loop, loops); }
      else this._play(s.loop, loops);
    } else if (!this.stunHold && this.stunIdle && this.dieClip()) {
      // [CUSTOM] (owner's report 2026-11-02, twice: stunned operators stood frozen, then "they shouldn't use idle — without
      // a stun animation it's the downed animation") an operator's model without a stun clip falls as a knocked-out one
      // does under a stun / sleep: its Die clip, held on its last frame until the stun ends (`stunIdle`: render/units.js,
      // not an enemy's — those keep freezing their clip, anim-roles resolveStun); a freeze (冻结) holds the pose
      this._play(this.dieClip(), false);
    } else if (!this.stunHold && this.stunIdle && this.has(this.roles.idle)) {
      // (a model with neither — most Back models have no Die clip: its idle)
      this._play(this.roles.idle, true);
    } else {
      this.frozen = true;
    }
  }

  /** [CUSTOM 2026-11-27] whether stun clip `name` loops seamlessly (clipLoopsSeamlessly), else it is held once played */
  _stunLoops(name) {
    const sp = this.spine;
    const data = sp && sp.spineData;
    const Skel = sp && sp.skeleton && sp.skeleton.constructor;
    const b = this.entry && this.entry.bounds;
    return clipLoopsSeamlessly(data, Skel, name, b && b.height > 0 ? b.height : 0);
  }

  /**
   * [CUSTOM] The stun clips in force: a running skill's own (罗德岛 迷迭香's Stun_Skill_3 during her S3, 星熊 alter's
   * Skill_2_Stun during her S2 — `Stun_Skill_<n>` / `Skill_<n>_Stun`, n the skill's number), else the model's stun role.
   */
  _stunClips() {
    const n = Number.isInteger(this.skillIndex) ? this.skillIndex + 1 : null;
    if (this.skillOn && n) {
      const own = [`Stun_Skill_${n}`, `Skill_${n}_Stun`].find((x) => this.has(x));
      if (own) return { begin: null, loop: own, end: null };
    }
    return this.roles.stun;
  }

  _leaveStun() {
    this.frozen = false;
    this.mode = 'base';
    // [ASSUMED] DESIGN §34.4.1: Begin cannot play under a stun. A skill that turned on during it plays Begin
    // now and queues the loop. A skill that was already on resumes the loop through _idleName (no second Begin).
    if (this.skillBeginPending && this._skillLoopHeld()) {
      this.skillBeginPending = false;
      const sk = this.roles.skill;
      this.mode = 'skillBegin';
      this._play(sk.begin, false);
      this.skillBeginUntil = this.clock + this.dur(sk.begin);
      if (this.has(sk.loop)) this._queue(sk.loop, true);
      return;
    }
    this.skillBeginPending = false;
    this._play(this._baseName(), true);
  }

  /**
   * An attack is due in `lead` game seconds (the renderer sees it ahead in the snapshot buffer): start the attack
   * clip from its wind-up so the strike frame lands when the attack event is rendered. Returns true once started;
   * false when it is still too early (call again next frame) or there is nothing to wind up.
   */
  windUp(interval, lead, once = false) {
    if (this._continuousSkill()) return true;   // [CUSTOM] nothing to wind up: the skill's loop keeps running
    if (this._swingDriven()) return false;   // [CUSTOM] its 'swing' events start the clip
    // [CUSTOM 2026-12-19] (owner: "gummy's normal attack sometimes gets eclipsed by s1 … her s1 throw animation plays
    // instead, and the next attack is the real heal, so she throws again") the strike of a swing still playing — its
    // 'atk' seen ahead in the snapshot buffer — is that swing's own: no new wind-up, even when a skill turned on since
    // changes the attack clip (古米 S1 cast while her pan swing is in the air: the throw was wound up over it). As attack()
    // keeps that swing's clip at the strike (ownSwing)
    if (this.swingDriven && this.mode === 'attack' && this.wound && this.current === this.swingClip && this.clock < this.attackUntil) return false;
    if (this.dead || this.mode === 'stun' || this.mode === 'die' || this.mode === 'change' || !(lead >= 0)) return false;
    if (this._inSkillEnd()) return true;   // [CUSTOM] the skill's End clip plays out (attack())
    const clip = this._attackClip();
    if (!clip) return false;
    // One queued attack owns one wind-up. A later attack may begin while the previous recovery is still playing.
    if (this.mode === 'attack' && this.current === clip.loop && (once || this.wound)) return false;
    const loopDur = this.dur(clip.loop);
    // a one-off cast plays at the clip's own speed (one loop per clip length), whatever the attack rhythm
    const iv = once ? loopDur : clampN(Number.isFinite(interval) && interval > 0 ? interval : this.interval, 0.08, 8);
    const hit = this._hitTime(clip.loop, loopDur);
    // clip per attack: its own speed, sped up only when the attacks come quicker than the clip
    const plan = windUpPlan(loopDur, hit, this.clipPerAttack && !once ? Math.min(iv, loopDur) : iv, lead, once || this.clipPerAttack ? null : this._officialTs(clip.loop, loopDur, iv));
    if (!(hit > 0) || lead * plan.ts > hit + 1e-6) return false;
    if (!once) this.interval = iv;
    this.mode = 'attack';
    this.attackUntil = this.clock + lead + Math.max(0, loopDur - hit) / plan.ts;
    this._play(clip.loop, false, { timeScale: plan.tsWind, start: plan.start });
    this.windTs = plan.ts;
    this.windUntil = this.clock + lead;
    // for the official effects that start with the cast (render/vfx/wiring.js castStart): how far into its clip the
    // wind-up started and when the cast ends, in game s at the clip's own speed — sped up only when the attacks come
    // quicker than the clip, as the client plays it (this actor may stretch the clip over a slower rhythm)
    const tsOff = clampN(loopDur / iv, 1, 4);
    this.windSkip = plan.start / tsOff;
    this.windCastLeft = lead + Math.max(0, loopDur - hit) / tsOff;
    this.wound = true;
    return true;
  }

  /**
   * [CUSTOM] Play clip `name` once at its own speed (a passive skill's action the sim marks with an fx — 琳琅诗怀雅's
   * coin heal, her champagne throw: render/app.js CLIP_ON_FX), then the resting state. False when the model has no such
   * clip or cannot play one now.
   */
  playOnce(name, speed = 1) {
    if (this.dead || this.mode === 'stun' || this.mode === 'die' || this.mode === 'change' || !this.has(name)) return false;
    const d = this.dur(name);
    if (!(d > 0)) return false;
    // ([CUSTOM 2026-12-05] `speed`: the clip fitted to an interval — 琳琅诗怀雅's S2 throw, render/app.js CLIP_ON_FX)
    const sp = speed > 0 && Number.isFinite(speed) ? speed : 1;
    this.mode = 'attack';
    this.wound = false;
    this.windUntil = null;
    this.attackUntil = this.clock + d / sp;
    this._play(name, false, { timeScale: sp });
    return true;
  }

  /**
   * [CUSTOM] A committed attack started (sim 'swing'): the attack clip plays once, from its first frame, at the speed
   * that puts its strike frame `wind` s from now, and the actor stays in attack mode until the clip is over — never
   * cut short (the target dying or leaving the range changes nothing), never looped into a swing that is not coming.
   * The actor is swing-driven from then on: its 'atk' events only mark the strike, windUp / disengage stand aside.
   */
  swing(wind) {
    if (this._continuousSkill()) return true;   // [CUSTOM] the skill's loop keeps running: no per-attack swing
    if (this.dead || this.mode === 'stun' || this.mode === 'die' || this.mode === 'change' || !(wind > 0)) return false;
    if (this._inSkillEnd()) return true;   // [CUSTOM] the skill's End clip plays out (attack())
    this.attackTurn = (this.attackTurn || 0) + 1;   // [CUSTOM 2026-12-15] a new attack: the next lettered alternate (_attackClip)
    const clip = this._attackClip();
    if (!clip) return false;
    const loopDur = this.dur(clip.loop);
    if (!(loopDur > 0)) return false;
    const hit = this._hitTime(clip.loop, loopDur);
    // [CUSTOM 2026-11-27] (owner: "Audit Snow hunter reload animation timing … Animation Getting canceled by the next attack")
    // a 猎手's shot right after a reload is the game's ReloadAttack (char_4211_snhunt prefab: _beginAnim Reload_Break, then
    // Attack_Loop): the reload is closed with Reload_Break inside the wind-up, the attack clip then wound to the strike
    const brk = this.reloading && !this.skillOn && this.has('Reload_Break') ? 'Reload_Break' : null;
    const bd = brk ? this.dur(brk) : 0;
    const useBrk = !!brk && wind - bd > Math.max(0.05, hit * 0.25);
    const w = useBrk ? wind - bd : wind;
    const ts = clampN(hit > 0 ? hit / w : loopDur / Math.max(0.08, w), 0.2, 6);
    this.swingDriven = true;
    this.swingClip = clip.loop;
    this.mode = 'attack';
    this.wound = true;
    this.windUntil = this.clock + wind;
    this.windTs = ts;
    this.attackUntil = this.clock + (useBrk ? bd : 0) + loopDur / ts;
    if (useBrk) {
      this._play(brk, false);
      // (queued at the break's full length — addAnimation's delay 0 would cut it short by the mix)
      const e = this.spine.state.addAnimation(0, clip.loop, false, bd);
      if (e) e.timeScale = ts;
      this._unposed();
      this.current = clip.loop;   // (the swing's clip — attack() finds its own swing by it once the break has played)
      this.reloading = false;
    } else this._play(clip.loop, false, { timeScale: ts, start: 0 });
    return true;
  }

  /**
   * [CUSTOM 2026-12-06] The attack in progress lasts `k` × as long from now (sim Unit.markDirty: the attack interval moved
   * and the cooldown kept its progress — the game's AbstractAnimatedAbility.OnAttackTimeChanged, which re-fits the clip
   * playing at once): the time to its strike frame and to its end scale by k, the clip's speed by 1 / k. → whether a
   * clip was re-timed.
   */
  retime(k) {
    if (!(k > 0) || Math.abs(k - 1) < 1e-6 || this.dead || this.mode !== 'attack') return false;
    if (this._continuousSkill()) return false;   // (a skill's own loop keeps its speed)
    const e = this.spine.state.tracks[0];
    if (this.windUntil != null && this.windUntil > this.clock) this.windUntil = this.clock + (this.windUntil - this.clock) * k;
    if (this.attackUntil > this.clock) this.attackUntil = this.clock + (this.attackUntil - this.clock) * k;
    if (this.windTs > 0) this.windTs = clampN(this.windTs / k, 0.2, 6);
    if (e && e.timeScale > 0) e.timeScale = clampN(e.timeScale / k, 0.2, 6);
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-15) A push / pull (失衡) takes the unit out of its attack at once (sim
   * battle/displacement.js: _cutAttackStand — PRTS 状态机, UNBALANCE then DEFAULT → MOVE): the attack clip stops where it
   * is, wind-up or follow-through, and the resting clip takes over while it slides; the next swing starts a new one.
   * → whether an attack clip was cut.
   */
  cutAttack() {
    if (this.dead || this.mode !== 'attack') return false;
    this.mode = 'base';
    this.wound = false;
    this.windUntil = null;
    this.attackUntil = this.clock;
    this.strike = null;
    this._play(this._baseName(), true);
    return true;
  }

  /**
   * [CUSTOM] The unit has nothing left to attack (snapshot UF.NOTARGET): the attack loop ends with the swing in
   * progress — at the end of the loop cycle when its strike frame has passed, at once when only the next swing's
   * wind-up is showing — instead of ~1.4 attack intervals after the last attack. A wind-up for an attack the renderer
   * already sees coming and a clip-per-attack actor keep the old timing; a skill's attacks end the same way (back to the
   * skill's own idle when it has one, as before).
   */
  disengage() {
    if (this._swingDriven() || this.mode !== 'attack' || this.clipPerAttack || this.windUntil != null) return;
    const clip = this._attackClip();
    if (!clip || this.current !== clip.loop) return;
    const e = this.spine.state.tracks[0];
    if (!e) return;
    const loopDur = this.dur(clip.loop);
    if (!(loopDur > 0)) return;
    const ts = e.timeScale > 0 ? e.timeScale : 1;
    const pos = e.trackTime % loopDur;
    const hit = this._hitTime(clip.loop, loopDur);
    const left = pos + 1e-6 >= hit ? (loopDur - pos) / ts : 0;
    this.attackUntil = Math.min(this.attackUntil, this.clock + left);
  }

  /**
   * An attack happened now. `interval` = seconds between attacks (game time already scaled to real); `once` = a one-off
   * cast (no rhythm): the clip plays once at its own speed from its strike frame, then the resting state.
   */
  attack(interval, once = false) {
    if (this.dead || this.mode === 'stun' || this.mode === 'die' || this.mode === 'change') return;   // a form change plays out
    // [CUSTOM] (user request 2026-10-14) the skill's End clip plays out: an attack landing during it (安洁莉娜's last S2
    // shot, committed before the skill ended, arrives ~0.1 s into Skill2_End) fires its projectile but does not cut the
    // stance change with a rushed normal attack clip
    if (this._inSkillEnd()) { if (!once) this.interval = clampN(Number.isFinite(interval) && interval > 0 ? interval : this.interval, 0.08, 8); return; }
    if (this._continuousSkill()) return;   // [CUSTOM] the skill's loop keeps running at its own speed
    if (!once) this.interval = clampN(Number.isFinite(interval) && interval > 0 ? interval : this.interval, 0.08, 8);
    // [CUSTOM 2026-12-15] an attack no swing announced (a swing's own strike arrives here too, and counts nothing)
    if (!this.swingDriven || once) this.attackTurn = (this.attackTurn || 0) + 1;
    const clip = this._attackClip();
    if (!clip) return;
    const loopDur = this.dur(clip.loop);
    // [CUSTOM] the strike of the committed swing in progress: the clip plays on to its end (swing) — [CUSTOM 2026-11-22]
    // (owner's report: 古米 threw her ration twice — S1 turned on during a frying-pan swing, and that swing's strike then
    // played the skill clip) the clip that swing started, even when a skill switched on since changes the attack clip
    const ownSwing = this.swingDriven && !once && this.mode === 'attack' && this.wound && this.current === this.swingClip;
    if (ownSwing || (this._swingDriven() && !once && this.mode === 'attack' && this.current === clip.loop)) {
      this.windUntil = null;
      this.wound = false;
      const e = this.spine.state.tracks[0];
      if (e && this.windTs > 0) e.timeScale = this.windTs;
      return;
    }
    const per = this.clipPerAttack && !once;
    // clip per attack: its own speed (ts 1), faster only when the attacks come quicker than the clip
    const ts = once ? 1 : per ? clampN(loopDur / Math.min(this.interval, loopDur), 1, 4) : (this._officialTs(clip.loop, loopDur, this.interval) ?? clampN(loopDur / this.interval, 0.35, 4));
    const hit = this._hitTime(clip.loop, loopDur);
    // (a clip-per-attack actor still playing the previous attack's clip was not wound up for this one)
    const wasAttacking = this.mode === 'attack' && this.current === clip.loop && this.wound;
    this.mode = 'attack';
    this.attackUntil = this.clock + Math.max(0, loopDur - hit) / ts;
    this.windUntil = null;
    this.wound = false;
    if (!wasAttacking) {
      // not wound up (no look-ahead, e.g. a batch that arrived late): the sim already resolved the hit, so show the
      // strike frame now — unless a clip-per-attack actor's rhythm leaves room for the whole clip (interval ≥ clip):
      // then the clip plays complete from its wind-up at its own speed, the strike a little late (重犯's iron ball
      // lifts before the slam; #246 by @TsangAsuna, accepted by the owner on 2026-10-07)
      const whole = per && this.interval >= loopDur;
      if (whole) this.attackUntil = this.clock + loopDur / ts;
      this._play(clip.loop, false, { timeScale: ts, start: whole ? 0 : hit });
    } else {
      const e = this.spine.state.tracks[0];
      if (e) {
        e.timeScale = ts;
        // Preserve operator hit-phase correction when a coarse/batched update crossed windUntil.
        // This adjusts the prepared single clip; it does not start another visual swing.
        if (!once && !per) {
          const t = e.trackTime % loopDur;
          let d = hit - t;
          if (d > loopDur / 2) d -= loopDur; else if (d < -loopDur / 2) d += loopDur;
          e.trackTime += d * 0.8;
        }
      }
    }
  }

  /**
   * Begin / loop / end, and no idle of its own: the loop is the stance for the whole skill (DESIGN §34.4).
   * A distinct skill.idle (折桠 Skill_2_Idle) is the stance between attacks, so the loop stays the attack clip.
   * via:'attack' (远牙: the role is the normal attack triple) is not a skill stance.
   */
  _skillLoopHeld() {
    const sk = this.roles.skill;
    if (!this.skillOn || !sk || sk.via === 'attack') return false;
    if (this._skillAttackTriple()) return false;
    if (!this.has(sk.begin) || !this.has(sk.loop) || !this.has(sk.end)) return false;
    if (sk.idle && sk.idle !== sk.loop && this.has(sk.idle)) return false;
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-02: 风笛 S3's attack clip looped through the whole skill) a skill clip set taken
   * from the game's own attack mapping (`official`: tools/assets/skillclips.mjs — the skill mode's attack ability
   * plays it) with no idle of its own is that ability's attack triple, played Begin → Loop → End for each attack as
   * Attack_Begin / _Loop / _End are (风笛 S3: Skill_2_Begin 0.1 s, Skill_2_Loop 1.7 s with its 3 strikes,
   * Skill_2_End 0.1 s), not a stance held for the whole skill.
   */
  _skillAttackTriple() {
    const sk = this.roles.skill;
    return !!sk && !!sk.official && !sk.idle && sk.via !== 'attack' && this.has(sk.begin) && this.has(sk.loop) && this.has(sk.end);
  }

  /** Skill_3_Begin → Skill_3, Skill_Start → Skill, Skill1_Loop → Skill1. */
  _skillPrefix() {
    const sk = this.roles.skill;
    const name = (sk && (sk.begin || sk.loop)) || '';
    return String(name).replace(/_(?:Begin|Start|Loop|End|Idle)$/i, '').replace(/(?:Begin|Start|Loop|End|Idle)$/i, '');
  }

  /**
   * This skill's own strike clip, which the resolver drops when a Loop exists (anim-roles skillFamily: loop =
   * P_Loop before P_Attack). 焰影苇草 S3 is Skill_3_Attack beside Skill_3_Begin/Loop/End.
   * [ASSUMED] (DESIGN §34.4.1): no table says which clip an atk plays during a held loop. Only a same-prefix
   * `<prefix>_Attack` (or `<prefix>_Attack_*`, not Down / Begin / End / Idle) counts — not the normal Attack and
   * not another skill's Attack_2 (塞雷娅). A loop that itself contains OnAttack is not a separate clip: `_attackClip`
   * returns the skill role so the existing per-attack scale and strikePose path plays that loop.
   */
  _skillOwnAttack() {
    const sk = this.roles.skill;
    if (!sk || /attack/i.test(sk.loop || '')) return null;
    const prefix = this._skillPrefix();
    if (!prefix) return null;
    const used = new Set([sk.begin, sk.loop, sk.end, sk.idle]);
    const head = `${prefix}_Attack`;
    const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_Attack(?:_|$)`, 'i');
    const hits = (this.entry && this.entry.hits) || {};
    const cands = [];
    for (const n of this.names) {
      if (used.has(n) || /down/i.test(n) || /_(?:begin|start|end|idle)(?:_|$)/i.test(n)) continue;
      if (!re.test(n)) continue;
      cands.push(n);
    }
    if (!cands.length) return null;
    if (cands.includes(head)) return head;
    cands.sort();
    const withHit = cands.find((n) => Array.isArray(hits[n]) && hits[n].length);
    return withHit || cands[0];
  }

  /**
   * The clip of the attack-class skill the next attack is (render/units.js UnitView.onCast: an enemy's `strike` slot,
   * `anims.skills[slot]` — 杰斯顿·威廉姆斯's C1_Skill): that attack plays it in place of its attack clip, then the clip's end
   * restores the attack role; null = a plain attack. A clip the model lacks is ignored.
   * @param {{ begin: string|null, loop: string, end: string|null }|null} clip
   */
  castStrike(clip) {
    this.strike = clip && this.has(clip.loop) ? clip : null;
  }

  /**
   * [CUSTOM 2026-12-04] (owner: "when she uses s1 and attacking, sometimes s1 animation has two animations") The clip an
   * attack plays with the equipped skill on — a swing that carries an instant skill's attack (render/app.js 'swing' e[5]:
   * 古米 备用军粮's Skill) pins it with castStrike, whatever skill state the snapshots have shown so far. Null: none.
   */
  skillStrikeClip() {
    const was = this.skillOn, st = this.strike;
    this.skillOn = true;
    this.strike = null;
    try { return this._attackClip(); } finally { this.skillOn = was; this.strike = st; }
  }

  /**
   * [CUSTOM] A 秘术师 stored an attack energy now (b.ev 'chg'): the game's charge action (ChargeRangedAttack, its
   * `_animKey` = `anim`: 深靛's Attack_Charge) plays that clip once from its start at the attack rhythm (`interval` s, as
   * attack()), then the resting state. → game s from now to its strike frame (OnAttack: the energy shows then), or null
   * when no clip of its own plays — no anim key (the skill modes' charge actions), the skill's loop running, a stun.
   */
  charge(interval, anim) {
    if (this.dead || this.mode === 'stun' || this.mode === 'die' || this.mode === 'change') return null;
    this.interval = clampN(Number.isFinite(interval) && interval > 0 ? interval : this.interval, 0.08, 8);
    if (!anim || !this.has(anim) || this.skillOn || this._inSkillEnd()) return null;
    const dur = this.dur(anim);
    if (!(dur > 0)) return null;
    const hit = this._hitTime(anim, dur);
    const ts = this._officialTs(anim, dur, this.interval) ?? clampN(dur / this.interval, 0.35, 4);
    this.mode = 'attack';
    this.wound = false;
    this.windUntil = null;
    this.attackUntil = this.clock + dur / ts;
    this._play(anim, false, { timeScale: ts, start: 0 });
    return hit / ts;
  }

  /** [CUSTOM] Resting on a skill-dependent charge pose (IDLE_BY_SKILL, 安洁莉娜's Idle_Charge): render/ofx shows its weapon charge effect. */
  chargedRest() {
    if (!this._idleBySkill || this.skillOn || this.dead || this.mode !== 'base' || this.base === 'move' || this.base === 'stun') return false;
    const own = Number.isInteger(this.skillIndex) ? this._idleBySkill[this.skillIndex] : null;
    return !!own && this.current === own;
  }

  /**
   * [CUSTOM] (user report 2026-10-23: 隐现 raised and lowered his gun out of time with his shots after his skill) the
   * actor is driven by 'swing' events only while it attacks with the clip they came for: the sim sends them only for a
   * clip with a strike frame after its start (server ai.js allyWindup), so a skill's Skill_x_Loop (strike 0.367 s) gets
   * them and the Attack_Loop after it (strike at 0) does not — it attacks in rhythm again (windUp / attack()).
   */
  _swingDriven() { return !!this.swingDriven && this.swingClip === this._attackClip()?.loop; }

  /**
   * [CUSTOM 2026-12-15] (owner, after a clip of the game: "vigil's s3 … when he shoots, he alternates between three
   * different shot poses. in our project, he only does one of them") The attack clip of this attack: the role
   * (_attackClipRole), with a skeleton's lettered alternates of it taken in turn — 伺夜's Skill3_Attack_A, _B, _C, one per
   * attack (attackTurn, counted as each attack starts). Only the operators in ROTATING_ATTACKS: the other models with
   * lettered clips (*_A / *_B …) are unchecked against the game, and some letters are forms, not alternates.
   * [ASSUMED] in order A → B → C → A (the game's order is not in any table; the clip shows all three in use).
   * The same object is returned for one attack, so identity checks against it hold.
   */
  _attackClip() {
    const role = this._attackClipRole();
    if (!role || !ROTATING_ATTACKS.has(modelOfEntry(this.entry))) return role;
    const m = /^(.*_)A$/.exec(role.loop || '');
    if (!m) return role;
    const set = [];
    for (const letter of 'ABCDEFGH') {
      if (!this.has(m[1] + letter)) break;
      set.push(m[1] + letter);
    }
    if (set.length < 2) return role;
    const loop = set[Math.max(0, (this.attackTurn || 1) - 1) % set.length];   // (the first attack: A)
    if (loop === role.loop) return role;
    const c = this._turnClip;
    if (c && c.role === role && c.loop === loop) return c.clip;
    const clip = { ...role, loop };
    this._turnClip = { role, loop, clip };
    return clip;
  }

  /** [CUSTOM] The skill's End clip is playing (setSkill off): attacks leave it alone. */
  _inSkillEnd() { return this.mode === 'skillEnd' && this.skillEndUntil != null && this.clock < this.skillEndUntil; }

  _attackClipRole() {
    if (this.strike) return this.strike;
    const sk = this.roles.skill;
    if (this.skillOn && sk && sk.stance) return null;   // [CUSTOM] the stance plays on, attacks change nothing
    const mode = this.skillOn ? this.skillAttackMode?.() : null;
    if (this.skillOn && !this._skillLoopHeld()) {
      if (mode?.animKey === 'Attack') {
        const a = mode.down && this.has(this.roles.attackDown?.loop) ? this.roles.attackDown : this.roles.attack;
        if (this.has(a?.loop)) return a;
      } else if (this.has(mode?.animKey)) {
        if (mode.animKey === sk?.loop) return sk; // keep a skill's own idle / End ownership
        return { begin: null, loop: mode.animKey, end: null };
      }
      // [ASSUMED] A cosmetic skeleton missing the official clip retains its own roles (§34.31).
    }
    if (this.skillOn && sk && this.has(sk.loop) && sk.via !== 'attack' && !this._skillIsBuffOnly()) {
      if (this._skillLoopHeld()) {
        // A dedicated strike clip (焰影苇草 Skill_3_Attack) wins. Otherwise a loop that itself has OnAttack is
        // the strike: return the skill role so windUp / attack scale it and strikePose is that frame. The attack
        // end already returns to the looping loop and skips End. A loop with no OnAttack stays put — returning
        // the normal attack would stand her up (白面鸮 S2). [ASSUMED] DESIGN §34.4.1.
        const atk = this._skillOwnAttack();
        if (atk) return { begin: null, loop: atk, end: null };
        const hits = this.entry && this.entry.hits && this.entry.hits[sk.loop];
        if (Array.isArray(hits) && hits.length) return sk;
        return null;
      }
      // Without a verified mode mapping the skill clip stays the attack clip, as before §34.31: a lone clip without
      // OnAttack is not proof of a cast (the integrator kept unverified operators unchanged, with or without the index).
      return sk;
    }
    const a = this.roles.attack;
    if (a && this.has(a.loop)) return a;
    return null;
  }

  // Skill loops that are pure stances (no OnAttack in the loop) are still valid attack visuals during a skill;
  // only an idle-typed skill loop is treated as buff-only (a verified mode mapping wins first, §34.31).
  _skillIsBuffOnly() {
    const sk = this.roles.skill;
    return !!sk && sk.loop === this.roles.idle;
  }

  /**
   * The running skill's own idle clip when its attacks are its loop clip (anims skill.idle ≠ skill.loop: 折桠's
   * Skill_2_Idle beside the Skill_2_Loop jump attack, 史尔特尔's Skill_3_Idle, 耀骑士临光's Skill_3_Idle …): the pose
   * between its attacks. null otherwise — no skill on, no idle clip, or the loop is that idle (蕾缪安's S2 / S3).
   */
  _skillIdle() {
    const sk = this.roles.skill;
    if (!this.skillOn || !sk || sk.idle === sk.loop || !this.has(sk.idle)) return null;
    return this._attackClipRole() === sk ? sk.idle : null;
  }

  /**
   * The strike frame of the attack clip playing now — { anim (the spine Animation), time (its first hit, s) } — or null
   * when no attack clip plays (render/units.js boneOffset: a shot leaves the muzzle as that frame poses it).
   */
  strikePose() {
    if (this.mode !== 'attack' || this.dead) return null;
    const tr = this.spine && this.spine.state ? this.spine.state.tracks[0] : null;
    const anim = tr && tr.animation;
    if (!anim || anim.name !== this.current) return null;
    return { anim, time: this._hitTime(anim.name, this.dur(anim.name)) };
  }

  /** [CUSTOM] Clip seconds from the start of the current attack clip to its strike frame (null: no attack clip). */
  strikeTime() {
    const clip = this._attackClip();
    if (!clip || !this.has(clip.loop)) return null;
    return this._hitTime(clip.loop, this.dur(clip.loop));
  }

  /** [CUSTOM] The game's speed of an attack clip from its prefab limits (data/assets.json `scales`), else null. */
  _officialTs(anim, dur, interval) {
    // [CUSTOM 2026-11-27] (owner: "her s1 movement looks very slow on base atk spd, maybe the minimum speed is skipped on
    // her by mistake somehow") a skill-prefab clip with no limits of its own takes those shared/animScale.js
    // CLIP_LIMITS_AS names (莎草's Skill_1: her Attack's, as the sim's wind-up — shared/allyAttackClips.js k.s)
    const sp = officialClipSpeed(clipLimits(this.entry?.scales, modelOfEntry(this.entry), anim), dur, interval);
    return sp > 0 ? clampN(sp, 0.05, 10) : null;
  }

  _hitTime(anim, dur) {
    const hits = this.entry.hits && this.entry.hits[anim];
    if (Array.isArray(hits) && hits.length && Number.isFinite(hits[0])) return clampN(hits[0], 0, dur);
    return dur * 0.5;
  }

  /** Skill active flag changed. */
  setSkill(on, { loop = null } = {}) {
    on = !!on;
    if (on === this.skillOn || this.dead) return;
    this.skillOn = on;
    // ([CUSTOM 2026-12-17] `loop`: this cast's clip in place of the slot's — 灵知's fully charged S2, render/units.js
    // CHARGED_CAST)
    const sk = on && loop && this.roles.skill && this.has(loop) ? { ...this.roles.skill, loop } : this.roles.skill;
    // [CUSTOM 2026-12-24] (owner: "Audit gummy") a role's `phase` (ROLE_FIX 古米 S2): its Begin, then its Loop held until
    // endPhase (or the skill's end, its End then) — the skill's own clips are its attacks' after that
    if (on && sk?.phase && this.has(sk.phase.begin) && this.has(sk.phase.loop)) {
      this.phaseOn = true;
      this.skillEndPending = false;
      this.skillClipOnce = false;
      this.mode = 'skillBegin';
      this._play(sk.phase.begin, false);
      this._queue(sk.phase.loop, true);
      this.skillBeginUntil = this.clock + this.dur(sk.phase.begin);
      return;
    }
    if (!on && this.phaseOn) {
      this.phaseOn = false;
      if (sk?.phase && this.has(sk.phase.end)) {
        this.mode = 'skillEnd';
        this._play(sk.phase.end, false);
        this.skillEndUntil = this.clock + this.dur(sk.phase.end);
        return;
      }
    }
    // [CUSTOM] (user report 2026-10-17) a skill that attacks with the normal attack (anims.skill via 'attack': 雷蛇 S1)
    // ends with no clip of its own — its End was the attack's (she lowered her shield, then raised it to attack again)
    if (!on && sk && sk.via === 'attack') {
      // (a resting one goes back to its resting pose — 安洁莉娜's Idle_Charge between her skills)
      if (this.mode === 'base' && !this.dead && this.mode !== 'stun' && this.current !== this._baseName() && this.has(this._baseName())) this._play(this._baseName(), true);
      return;
    }
    if (this.mode === 'stun' || this.mode === 'die') {
      // [ASSUMED] DESIGN §34.4.1: Begin waits out a stun. A skill that is already on keeps its loop via _idleName.
      if (on && this.mode === 'stun' && this._skillLoopHeld()) this.skillBeginPending = true;
      if (!on) this.skillBeginPending = false;
      return;
    }
    this.skillBeginPending = false;
    // a skill that ends as the unit (re)deploys — 乌尔比安's 【返回】 is a 【移动】 (sim Battle.moveRedeploy) right before
    // his S3's 'skill' off event — lets the deploy clip play out (then the plain idle) instead of cutting it with the End
    if (!on && this.mode === 'deploy') return;
    // an attack triple (_skillAttackTriple): its clips are the attacks' — nothing plays as the skill starts or ends
    if (sk && this._skillAttackTriple()) {
      this.skillEndPending = false;
      this.skillClipOnce = false;
      return;
    }
    if (on && sk) {
      this.skillEndPending = false;
      this.skillClipOnce = false;
      if (sk.once && this.has(sk.begin) && this.has(sk.loop)) {
        // [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong sound") an instant cast of three clips (ROLE_FIX
        // `once`: 雪猎 S2): Begin, the Loop once, then — the flag having gone off inside them — its End (skillBegin below)
        this.mode = 'skillBegin';
        this.skillClipOnce = true;
        this._play(sk.begin, false);
        this._queue(sk.loop, false);
        this.skillBeginUntil = this.clock + this.dur(sk.begin) + this.dur(sk.loop);
      } else if (this.has(sk.begin) && sk.via !== 'attack') {   // (the attack's Begin is no skill start: 雷蛇 S1)
        this.mode = 'skillBegin';
        this._play(sk.begin, false);
        this.skillBeginUntil = this.clock + this.dur(sk.begin);
        // then the skill's own idle until an attack plays its loop (community report #23); without one, the loop
        const next = this._skillIdle() || (this.has(sk.loop) ? sk.loop : null);
        if (next) this._queue(next, true);
      } else if (!this.has(sk.idle) && this.has(sk.loop) && sk.via !== 'attack' && sk.loop !== this.roles.attack?.loop && !this._skillIsBuffOnly()
        // [CUSTOM] (owner's report 2026-11-19: 古米 S1 threw her ration twice while blocking — once as the skill started, again
        // with the heal attack it waits for) a skill carried by its next attack plays its clip with that attack only
        && !this.skillOnAttack) {
        // No Begin and no own Idle: the skill's clip IS its animation (德克萨斯 剑雨 — anims.skill {begin:null,
        // loop:'Skill', end:null}, the 2.17 s clip; 58 instant skills in all). Play it once for its own length. An
        // instant skill turns the flag off inside the same tick (sim skills.js fires 'skill' 1 and 0 together and only
        // holds the anim code SKILL for 0.5 s), so this window is what keeps it on screen: the actor used to fall
        // through to the base clip and show no skill animation at all (player report).
        this.mode = 'skillBegin';
        this.skillClipOnce = true;
        this._play(sk.loop, false);
        this.skillBeginUntil = this.clock + Math.max(SKILL_CLIP_MIN, this.dur(sk.loop));
      } else if (this.mode === 'base') this._play(this._baseName(), true);
    } else if (!on && sk) {
      // an instant skill switches off while its own one-shot clip runs: let the clip finish — the state machine plays
      // its End clip (or the base) when the window ends — instead of cutting it with End / base right now
      if (this.skillClipOnce && this.clock < this.skillBeginUntil) {
        this.skillEndPending = true;
        return;
      }
      // [CUSTOM 2026-11-23] (owner's report: "gummy's s1 throw animation gets cut short now sometimes") a skill carried by
      // its attack (古米 S1: the heal attack plays Skill, then the sim switches the skill off at once) ends while that attack's
      // clip runs: the clip plays out — the attack's own end (attackUntil) returns to the base — instead of the base cutting
      // the throw off right after its strike frame. A skill with an End clip of its own still plays it now.
      if (this.skillOnAttack && !this.has(sk.end) && this.mode === 'attack' && this.current === sk.loop && this.clock < this.attackUntil) {
        this.skillClipOnce = false;
        return;
      }
      this.skillClipOnce = false;
      if (this.has(sk.end)) {
        this.mode = 'skillEnd';
        this._play(sk.end, false);
        this.skillEndUntil = this.clock + this.dur(sk.end);
        // [CUSTOM] (owner's reference video 2026-11-14) a role's `after`: the clip held once after its End before the
        // base (歌蕾蒂娅 S3: the sword raised in Skill_3_Begin, then Skill_3_Loop, still in her stance)
        if (sk.after && this.has(sk.after)) { this._queue(sk.after, false); this.skillEndUntil += this.dur(sk.after); }
      } else {
        this.mode = 'base';
        this._play(this._baseName(), true);
      }
    }
  }

  /**
   * [CUSTOM 2026-12-24] (owner: "Audit gummy") The held `phase` of the running skill is over (古米 S2: cooking done, she
   * serves): its End plays, then the base — her attacks follow with the skill's own clip. Nothing without one.
   */
  endPhase() {
    if (!this.phaseOn || this.dead) return;
    this.phaseOn = false;
    const st = this.roles.skill?.phase;
    if (!st || this.mode === 'stun' || this.mode === 'die' || this.mode === 'attack') return;
    if (this.has(st.end)) {
      this.mode = 'skillEnd';
      this._play(st.end, false);
      this.skillEndUntil = this.clock + this.dur(st.end);
    } else {
      this.mode = 'base';
      this._play(this._baseName(), true);
    }
  }

  /**
   * The deploy clip. `clip`: [CUSTOM] (owner's report 2026-11-10) a skill that starts with the deployment plays its own
   * Start clip (render/ofx battle.js deployClip: 缄默德克萨斯 S3 → Start_3) when the model has it.
   */
  deploy(clip = null) {
    if (this.dead) return;
    const d = clip && this.has(clip) ? clip : this.roles.deploy;
    if (this.has(d) && d !== this.roles.idle) {
      this.mode = 'deploy';
      this._play(d, false, { mix: 0 });
      this.deployAt = this.clock;
      this.deployUntil = this.clock + this.dur(d);
    }
  }

  /** Seconds into the deploy clip while it plays, else null (a model swapped mid-deploy carries it over: units.js). */
  deployElapsed() {
    return this.mode === 'deploy' ? Math.max(0, this.clock - (this.deployAt || 0)) : null;
  }

  /**
   * [CUSTOM] The art's "held weapon" skin (a 回环射手's boomerang in hand — its trait's _skinKey, the art's _spineSkins:
   * 跃跃's "Bullet"): added on top of the skeleton's own skin. → false when the skeleton has none of those skins.
   */
  useHeldSkin(names) {
    const skel = this.spine?.skeleton, data = skel?.data;
    if (!skel || !data || this._held) return !!this._held;
    const extra = (names || []).map((n) => data.findSkin(n)).filter(Boolean);
    if (!extra.length) return false;
    const base = skel.skin || data.defaultSkin || null;
    const Skin = (base || extra[0]).constructor;
    const all = new Skin('held');
    if (base) all.addSkin(base);
    for (const s of extra) all.addSkin(s);
    const entries = extra.flatMap((s) => s.getAttachments());
    this._setSkin(skel, all);
    for (const e of entries) {
      const slot = skel.slots[e.slotIndex];
      if (slot && slot.data.attachmentName === e.name) this._setAtt(slot, e.attachment);
    }
    this._held = { entries, shown: true, all, base };
    return true;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-18: 伊利昂的木驮兽's look never changed with its passengers) a skin of the skeleton worn
   * over its own (render/units.js FORMS `skin`: the camel's Half / Full loads) — composed with the base skin, so parts the
   * named skin leaves out keep the base's; null: back to the base skin. Slots whose setup attachment the named skin
   * supplies show it at once (the clips key them by name).
   */
  setFormSkin(name) {
    const skel = this.spine?.skeleton, data = skel?.data;
    if (!skel || !data) return false;
    if (this._formSkinName === (name || null)) return true;
    if (this._formSkinBase === undefined) this._formSkinBase = skel.skin || data.defaultSkin || null;
    const base = this._formSkinBase;
    const extra = name ? data.findSkin(name) : null;
    if (name && !extra) return false;
    if (!extra) {
      if (base) this._setSkin(skel, base);
      skel.setSlotsToSetupPose();
    } else {
      const all = new (base || extra).constructor(`form:${name}`);
      if (base) all.addSkin(base);
      all.addSkin(extra);
      this._setSkin(skel, all);
      skel.setSlotsToSetupPose();
    }
    if (this.gpu) this.gpu.op(OP_SLOTS);
    this._formSkinName = name || null;
    this._unposed();
    return true;
  }

  /** [CUSTOM] Show / hide the held weapon (hidden while the throw is out). */
  setHeld(on) {
    const h = this._held;
    if (!h || h.shown === !!on) return;
    h.shown = !!on;
    const skel = this.spine.skeleton;
    // (by skin: the clips key the weapon's attachment by name, which only the held skin has)
    if (h.base) this._setSkin(skel, on ? h.all : h.base);
    if (!on) { this._hideHeld(); return; }
    for (const e of h.entries) {
      const slot = skel.slots[e.slotIndex];
      if (slot && !slot.attachment && slot.data.attachmentName === e.name) this._setAtt(slot, e.attachment);
    }
  }

  /**
   * [CUSTOM 2026-12-02] A skin set / a slot's attachment set on the skeleton here — and on its twin in the posing
   * worker when that poses the model (render/gpuSkin.js op).
   */
  _setSkin(skel, skin) {
    skel.setSkin(skin);
    if (this.gpu) this.gpu.op(OP_SKIN, skin);
  }

  _setAtt(slot, att) {
    slot.setAttachment(att);
    if (this.gpu) this.gpu.op(OP_ATT, slot.data.index, att);
  }

  _hideHeld() {
    const skel = this.spine?.skeleton;
    if (!skel) return;
    for (const e of this._held.entries) {
      const slot = skel.slots[e.slotIndex];
      if (slot && slot.attachment === e.attachment) this._setAtt(slot, null);
    }
  }

  /** The skeleton's death clip, or null. */
  dieClip() {
    const d = this.roles.die || (this.has('Die') ? 'Die' : null);
    return d && this.has(d) ? d : null;
  }

  /**
   * Play the death clip; returns its duration (0 when there is none). A skeleton without one (131 of the 135 Back
   * models, GitHub issue #25; a few idle-only summons and enemies) stops whatever looped — an attack, a skill or the idle —
   * and holds the first frame of its idle clip (frozen when it has none either) [ASSUMED look]: a dead unit never goes on attacking. A
   * knocked-out operator shows its fall with the Front model instead (render/units.js _wantsBack).
   */
  die() {
    if (this.dead) return 0;
    this.dead = true;
    this.frozen = false;
    this.skillBeginPending = false;
    this.mode = 'die';
    const d = this.dieClip();
    if (d) { this._play(d, false); return this.dur(d); }
    const idle = this.has(this.roles.idle) ? this.roles.idle : this.has('Idle') ? 'Idle' : null;
    if (idle) this._play(idle, false, { timeScale: 0 });
    else this.frozen = true;
    return 0;
  }

  /**
   * True while an update would draw the same pixels: a frozen model, or a dead one whose only clip — track 0, not
   * looping, not mixing — has played out (the held end of a death clip; a skeleton without one holds its idle at
   * timeScale 0). Only once an update has posed the current clip and put the current tint on the slots (pixi-spine applies
   * `tint` in update: the grey of a knocked-out operator, a hit flash). Never while a form's closing clip or a wind-up is
   * pending: those act on the clock.
   */
  poseHeld() {
    if (!this._applied || this.spine.tint !== this._appliedTint || this.endClip || this.windUntil != null) return false;
    if (this.frozen) return true;
    if (this.mode !== 'die') return false;
    const tracks = this.spine.state.tracks;
    for (let i = 1; i < tracks.length; i++) if (tracks[i]) return false;
    const e = tracks[0];
    if (!e || e.loop || e.mixingFrom) return false;
    return e.timeScale === 0 || e.trackTime >= e.animationEnd - e.animationStart;
  }

  /**
   * [CUSTOM 2026-11-27] (owner: "enemy tap hitbox is a little bit bigger than their drawings … Decrease to 1x") the box
   * the model draws in the pose it shows now — skeleton space (pixi-spine's y-down world: y < 0 above the feet), the
   * same measure as the clip bounds above (every drawn slot: a region's attachment rectangle, a mesh's world vertices) —
   * as [x0, y0, x1, y1], or null when nothing is drawn / it cannot be read. render/units.js UnitView.drawnBox puts it on
   * the screen (an enemy's tap box, render/pick.js).
   * @returns {[number, number, number, number] | null}
   */
  poseRect() {
    // ([CUSTOM 2026-12-31] a model showing its share group's pose — render/gpuSkin.js GpuSkin.share — measures that pose:
    // the leader's skeleton and deform, its own is not posed while it follows)
    const lead = this.gpu && this.gpu.following && this.gpu.following.spine ? this.gpu.following : null;
    const skel = lead ? lead.spine.skeleton : this.spine && this.spine.skeleton;
    if (!skel || !Array.isArray(skel.drawOrder)) return null;
    try {
      // ([CUSTOM 2026-12-01] a deform the GPU skin only noted is read from its two keyframes — exact, nothing replayed)
      const g = lead || this.gpu;
      if (lead) {
        const wvL = g.dTl ? (slot, att, out) => g.worldVertices(slot, att, out) : null;
        const rL = poseRect(skel, emptyRect(), this._poseBuf || (this._poseBuf = { v: new Float32Array(64) }), wvL);
        return rectOk(rL) ? rL : null;
      }
      const wv = g && g.dTl ? (this._wv || (this._wv = (slot, att, out) => g.worldVertices(slot, att, out))) : null;
      const r = poseRect(skel, emptyRect(), this._poseBuf || (this._poseBuf = { v: new Float32Array(64) }), wv);
      return rectOk(r) ? r : null;
    } catch { return null; }
  }

  /**
   * [CUSTOM 2026-12-01] (owner: "Why does hitboxes fallback to cpu") a box sure to hold the pose without walking it: the
   * union of the sampled boxes ("clip bounds") of every clip the animation state plays now — each track's and those it
   * crossfades from —, or null when one of them is not measured yet (the caller then measures the pose: poseRect).
   * Looser than the pose (the whole clip's motion); a pose between two samples may reach a little past it.
   */
  looseRect() {
    const st = this.spine && this.spine.state;
    const tracks = st && st.tracks;
    if (!Array.isArray(tracks)) return null;
    const names = this._looseNames || (this._looseNames = []);
    names.length = 0;
    for (const e of tracks) for (let x = e; x; x = x.mixingFrom) if (x.animation && x.animation.name) names.push(x.animation.name);
    if (!names.length) return null;
    let clips;
    try { clips = this.clipBounds(names); } catch { return null; }
    if (!clips) return null;
    const r = emptyRect();
    for (const n of names) {
      const c = clips.get(n);
      if (c === false || c === undefined) return null;
      if (!c) continue;
      if (c[0] < r[0]) r[0] = c[0]; if (c[1] < r[1]) r[1] = c[1]; if (c[2] > r[2]) r[2] = c[2]; if (c[3] > r[3]) r[3] = c[3];
    }
    return rectOk(r) ? r : null;
  }

  /** Revive (redeploy after death). */
  revive() {
    this.dead = false;
    this.frozen = false;
    this.mode = 'base';
    this.skillOn = false;
    this.phaseOn = false;
    this.skillBeginPending = false;
    this._play(this._baseName(), true);
  }

  update(dt) {
    this.clock += dt;
    if (this.endClip && this.clock >= this.endAt) {
      const clip = this.endClip;
      this.endClip = null;
      if (this.endRoles) { this.formRoles = this.endRoles; this.roles = { ...this._baseRoles(), ...this.endRoles }; }
      if (!this.dead) this._change(clip);
    }
    if (this.windUntil != null && this.clock >= this.windUntil) {
      // a compressed wind-up reached its strike frame: back to the rhythm speed (attack() also does it)
      this.windUntil = null;
      const e = this.spine.state.tracks[0];
      if (e && this.mode === 'attack') e.timeScale = this.windTs;
    }
    switch (this.mode) {
      case 'attack':
        if (this.clock > this.attackUntil) {
          this.mode = 'base';
          this.wound = false;
          // a held begin/loop/end skill: the dedicated attack clip (if the skeleton has one) returns to the
          // looping loop. Skill_End and Idle would stand her up between heals (DESIGN §34.4).
          if (this._skillLoopHeld() && this.has(this.roles.skill.loop)) {
            this._play(this.roles.skill.loop, true);
            break;
          }
          const clip = this._attackClip() || this.roles.attack;
          this.strike = null;   // a strike attack is over (castStrike)
          // a skill with its own idle: back to that idle (its end clip is for the end of the skill, setSkill(false))
          const toSkillIdle = (clip === this.roles.skill || this._attackClipRole() === this.roles.skill) && !!this._skillIdle();
          // ([CUSTOM] 2026-11-14) a strike clip that `holds` its end (an enemy's Combat _endAnim: 萨卡兹大剑手's Attack_Idle,
          // the sword kept out between its attacks): that clip stays on its last frame until the next attack or a walk
          // [CUSTOM] (owner's report 2026-11-20: 萨卡兹大剑手 slid along in Attack_Idle) not when it walks already — the base
          // was set to 'move' while the swing played, and setBase leaves an unchanged base alone
          if (clip && clip.holds && this.has(clip.end) && this.base !== 'move') { this._play(clip.end, false); this.heldEnd = clip.end; }
          else if (clip && !clip.holds && this.has(clip.end) && !toSkillIdle) { this._play(clip.end, false); this._queue(this._baseName(), true); }
          else this._play(this._baseName(), true);
        }
        break;
      case 'skillBegin':
        if (this.clock >= this.skillBeginUntil) {
          const sk = this.roles.skill;
          const once = this.skillClipOnce;
          const pending = this.skillEndPending;
          this.skillClipOnce = false;
          this.skillEndPending = false;
          this.mode = 'base';
          if (pending && this.has(sk?.end)) {
            // the skill switched off inside its own clip: its End clip closes it now
            this.mode = 'skillEnd';
            this._play(sk.end, false);
            this.skillEndUntil = this.clock + this.dur(sk.end);
          } else if (once || pending || !this.has(sk?.loop)) {
            // the one-shot clip is over (or the skill has no loop clip at all): rest. A Begin clip with a queued next
            // clip (the loop, or the skill's own idle) needs no play here — it is already on the track
            this._play(this._baseName(), true);
          }
        }
        break;
      case 'skillEnd':
        if (this.clock >= this.skillEndUntil) { this.mode = 'base'; this._play(this._baseName(), true); }
        break;
      case 'deploy':
        if (this.clock >= this.deployUntil) { this.mode = 'base'; this._play(this._baseName(), true); }
        break;
      case 'change':
        if (this.clock >= this.changeUntil && this.changeQueue?.length) {
          const next = this.changeQueue.shift();
          this._play(next, false);
          this.changeUntil = this.clock + this.dur(next);
        } else if (this.clock >= this.changeUntil) {
          this.mode = 'base';
          if (this.stunWanted) { this.stunWanted = false; this._enterStun(); } else this._play(this._baseName(), true);
        }
        break;
      default: break;
    }
    // frozen (a stun without a stun clip, a death without a death or idle clip): the pose holds — but a model frozen before
    // it was ever posed (built while its unit is stunned or dead) is posed once at the current clip's first frame, never
    // left in its setup pose, which no clip shows and the impostor box does not cover (GitHub #542: 隐现's Back model
    // stands 900 units to the right of its feet in the setup pose)
    let posed = false;
    if (!this.frozen || !this._posed) {
      try {
        this.spine.update(this.frozen ? 0 : dt);
        this._posed = true;               // (a first update that threw is tried again: no setup pose left on screen)
        posed = true;
      } catch { /* a broken skeleton must not stop the frame */ }
    }
    if (this._held && !this._held.shown) this._hideHeld();
    // ([CUSTOM 2026-12-02] posed in the worker: the pose arrives between frames, and the eyelid pass follows it there —
    // the GPU skin's `after`; the clip counts as posed once that pose is in)
    const remote = !!(this.gpu && this.gpu.remoteOn);
    if (this.clipped && !this.clipOn && !(remote && !this.gpu.here)) this._eyeMaskFallback();
    // (a frozen model takes no snapshot: as before, its clip counts as posed)
    this._applied = !remote || (this.gpu.made(this._needSeq) ? this.gpu.shown(this._needSeq) : !posed);
    this._appliedTint = this.spine.tint;
  }

  /**
   * The eyelids without the stencil masks (GitHub #177; PR #384 by @Convey123, re-implemented). On this roster the
   * clipping attachments are eyelids: the polygon is the eye's opening and the eyeball / eye-white meshes drawn after
   * it are clipped to it, so a closing eye (a blink, a knock-down) is hidden by the mask, not by the art. The masks
   * are off on a crowded field or below high quality (render/app.js pickClipping), and the eyeballs showed through
   * the closed lids (佩佩, 仇白, 隐德来希, 琳琅诗怀雅 …). While they are off, every slot a clip covers — walked in draw
   * order from the clipping slot to its endSlot, with the attachments in force (any skin), as pixi-spine does — is
   * hidden for the frame when the clip would cut most of it (clipHides: less than a quarter of its drawn area inside the
   * polygon, or less than half with its centre outside; GitHub #647 — 纯烬艾雅法拉's eyeballs are regions, never measured
   * before, and her lids close to a slit through their centres) [ASSUMED: all or nothing per slot, an approximation of
   * the mask's cut]. pixi-spine shows every attached slot container again on each update.
   */
  _eyeMaskFallback() {
    const sp = this.spine, skel = sp && sp.skeleton, boxes = sp && sp.slotContainers;
    if (!skel || !Array.isArray(skel.drawOrder) || !boxes) return;
    this._showClipHidden();   // undo the last pass (a pixi-spine update re-shows them anyway; a frozen one does not)
    try {
      const buf = this._clipBuf || (this._clipBuf = { v: new Float32Array(64), poly: new Float32Array(16), w: new Float32Array(6), a: new Float64Array(256), b: new Float64Array(256) });
      let pn = -1, end = null;   // pn: points of the clip in force (−1: none; < 3: degenerate, hides nothing)
      for (const slot of skel.drawOrder) {
        const att = typeof slot.getAttachment === 'function' ? slot.getAttachment() : slot.attachment;
        if (isClip(att)) {
          const n = att.worldVerticesLength | 0;
          if (buf.poly.length < n) buf.poly = new Float32Array(n);
          if (n >= 6) att.computeWorldVertices(slot, 0, n, buf.poly, 0, 2);
          pn = n >> 1;
          end = att.endSlot && att.endSlot !== slot.data ? att.endSlot : null;
          continue;
        }
        if (pn < 0) continue;
        const box = boxes[slot.data.index];
        // ([CUSTOM 2026-12-01] clipHides measures the slot's mesh from Slot.deform — render/gpuSkin.js cpuDeform)
        if (pn >= 3 && att && box && this.gpu) this.gpu.cpuDeform(slot.data.index);
        if (pn >= 3 && att && box && clipHides(slot, att, buf, buf.poly, pn)) {
          box.visible = false;
          this._clipHidden.add(slot.data.index);
        }
        if (end && slot.data === end) { pn = -1; end = null; }
      }
    } catch { /* an unknown runtime shape must never stop the frame */ }
  }

  /** Show the slot containers the fallback hid (those still drawing an attachment). */
  _showClipHidden() {
    if (!this._clipHidden.size) return;
    const slots = this.spine?.skeleton?.slots, boxes = this.spine?.slotContainers;
    for (const i of this._clipHidden) {
      const slot = slots && slots[i];
      if (boxes && boxes[i] && slot && (typeof slot.getAttachment === 'function' ? slot.getAttachment() : slot.attachment)) boxes[i].visible = true;
    }
    this._clipHidden.clear();
  }

  /**
   * Skeleton-space bounds of clips `names` ("clip bounds" above; render/units.js _impBox): a Map name → rect (null: draws
   * nothing / no such clip; false: its sampling threw, not measurable) once every clip is sampled; null while some still
   * wait — they are queued here and render/app.js samples them (stepClipBounds); false when this runtime cannot be posed
   * off-screen (a test double). The actor counts as a user of its skeleton's record until it is destroyed.
   * @param {string[]} names
   */
  clipBounds(names) {
    const sp = this.spine;
    const data = sp && sp.spineData;
    if (!data) return false;
    let rec = boundsOf.get(data);
    if (!rec || names.some((n) => !rec.rects.has(n))) rec = requestClipBounds(data, sp.skeleton && sp.skeleton.constructor, names);
    if (rec.failed) return false;
    if (this._bounds !== rec) {
      if (this._bounds) useBounds(this._bounds, -1);
      this._bounds = rec;
      useBounds(rec, 1);
    }
    const clips = new Map();
    for (const n of names) {
      if (!rec.rects.has(n)) return null;
      clips.set(n, rec.rects.get(n));
    }
    return clips;
  }

  /**
   * PIXI texture of a named attachment of a slot of this model (null without one) — the official effect art a kit
   * attaches at runtime: 魔王's three 「微尘」 live in the slots `C_Eff_Moire_B` / `B2` / `B3` (all sharing the region
   * `C_Eff_Moire_B`), but every animation leaves those slots empty, so render/motes.js draws them itself and needs the
   * region. The texture is cached per (slot, attachment).
   * @param {string} slotName e.g. 'C_Eff_Moire_B'
   * @param {string} attachmentName e.g. 'C_Eff_Moire_B'
   * @returns {any} a PIXI Texture, or null (no such slot / attachment, no region, no PIXI)
   */
  effectTexture(slotName, attachmentName) {
    const key = `${slotName}|${attachmentName}`;
    if (this._effectTex?.has(key)) return this._effectTex.get(key);
    const out = attachmentTexture(this.spine?.spineData, slotName, attachmentName, globalThis.PIXI);
    (this._effectTex || (this._effectTex = new Map())).set(key, out);
    return out;
  }

  /**
   * Model height in skeleton units: how far the setup pose's top lies above its root (the feet) — not the bounds' whole
   * height, which also counts what is drawn below the feet (逐腐兽's 405 units under the ground pushed its HP bar far
   * above its head; user report 2026-10-23) — else a chibi default.
   */
  get height() {
    const b = this.entry.bounds;
    if (b && Number.isFinite(b.height) && b.height > 20) {
      const top = Number.isFinite(b.y) ? b.y + b.height : b.height;
      return Math.min(top > 20 ? top : b.height, 900);
    }
    return 380;
  }

  destroy() {
    if (this._bounds) { useBounds(this._bounds, -1); this._bounds = null; }   // the last user gone: its queue entry goes
    if (this.gpu) { try { this.gpu.destroy(); } catch { /* ignore */ } this.gpu = null; }
    try { this.spine.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* ignore */ }
    this.spine = null;
  }
}
