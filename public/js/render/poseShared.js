// render/poseShared.js — [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores")
// what the page (render/gpuSkin.js, render/poseRemote.js) and the units' posing worker (render/poseWorker.js) must agree
// on: each side parses a skeleton file itself, so nothing is shared by reference — a clip, a deform timeline and an
// attachment are named by their place in the skeleton data, which is the same on both sides (the same parser on the same
// file; `dataSig` is compared before a skeleton is posed in the worker).
//
// A track entry of the page's animation state goes to the worker as ENTRY_F numbers (packEntries) — the page keeps the
// animation clock (AnimationState.update: clip times, queued clips, crossfade times), the worker applies the clips at
// those times (AnimationState.apply) and poses the bones.

/** Numbers per track entry: see packEntries. */
export const ENTRY_F = 20;
/** Entry flags. */
export const E_LOOP = 1, E_HOLD_PREV = 2, E_NEXT = 4;
/** Snapshot flags (per model). */
export const S_CHANGED = 1, S_DEFER = 2;
/** Result flags (per model). */
export const R_ORDER = 1;
/** Skeleton operations the page mirrors to the worker (GpuSkin.op). */
export const OP_SKIN = 'skin', OP_SLOTS = 'slots', OP_BONES = 'bones', OP_SETUP = 'setup', OP_ATT = 'att';

/**
 * Number a skeleton data's clips, deform timelines and attachments (once per data): `animation._pi`, a deform
 * timeline's `_pa` / `_pt` (its clip and its place in it), `attachment._pid` — and → the attachments by number.
 * Attachments are walked skin by skin (the data's order), slot by slot, name by name (the parser's order).
 */
export function indexData(data) {
  if (data._pAtts) return data._pAtts;
  const atts = [];
  for (const skin of data.skins || []) {
    const per = skin && skin.attachments;
    if (!Array.isArray(per)) continue;
    for (let si = 0; si < per.length; si++) {
      const d = per[si];
      if (!d || typeof d !== 'object') continue;
      for (const name of Object.keys(d)) {
        const a = d[name];
        if (a && a._pid === undefined) { a._pid = atts.length; atts.push(a); }
      }
    }
  }
  const an = data.animations || [];
  for (let i = 0; i < an.length; i++) {
    an[i]._pi = i;
    const tls = an[i].timelines || [];
    for (let t = 0; t < tls.length; t++) if (Array.isArray(tls[t].frameVertices)) { tls[t]._pa = i; tls[t]._pt = t; }
  }
  data._pAtts = atts;
  return atts;
}

/** A skeleton data's shape as a few numbers: equal on both sides, or the worker does not pose it. */
export function dataSig(data) {
  const atts = indexData(data);
  let h = 17;
  const mix = (s) => { for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; };
  for (const a of atts) mix(String(a.name || ''));
  for (const a of data.animations || []) { mix(String(a.name || '')); h = (Math.imul(h, 31) + (a.timelines ? a.timelines.length : 0)) | 0; }
  return [(data.bones || []).length, (data.slots || []).length, (data.animations || []).length, atts.length, (data.skins || []).length, h];
}

/** A skin as the other side can rebuild it: null, one of the data's own (`{ i }`), or its contents (`{ e, b, c }`). */
export function skinDesc(data, skin) {
  if (!skin) return null;
  const i = (data.skins || []).indexOf(skin);
  if (i >= 0) return { i };
  const e = [];
  const per = skin.attachments || [];
  for (let si = 0; si < per.length; si++) {
    const d = per[si];
    if (!d) continue;
    for (const name of Object.keys(d)) { const a = d[name]; if (a) e.push(si, name, a._pid === undefined ? -1 : a._pid); }
  }
  const b = (skin.bones || []).map((x) => (data.bones || []).indexOf(x));
  const c = [];
  for (const x of skin.constraints || []) {
    const kinds = [data.ikConstraints, data.transformConstraints, data.pathConstraints];
    for (let k = 0; k < 3; k++) { const j = (kinds[k] || []).indexOf(x); if (j >= 0) { c.push(k, j); break; } }
  }
  return { e, b, c, name: String(skin.name || 'remote') };
}

/** The skin of a description (skinDesc) on this side's data; `Skin`: the runtime's class (a data skin's constructor). */
export function skinFrom(data, desc, Skin) {
  if (!desc) return null;
  if (Number.isInteger(desc.i)) return (data.skins || [])[desc.i] || null;
  const atts = indexData(data);
  const s = new Skin(desc.name || 'remote');
  for (let k = 0; k + 2 < desc.e.length; k += 3) {
    const a = atts[desc.e[k + 2]];
    if (a) s.setAttachment(desc.e[k], desc.e[k + 1], a);
  }
  if (Array.isArray(s.bones)) for (const i of desc.b || []) { const b = (data.bones || [])[i]; if (b && !s.bones.includes(b)) s.bones.push(b); }
  if (Array.isArray(s.constraints)) {
    const kinds = [data.ikConstraints, data.transformConstraints, data.pathConstraints];
    for (let k = 0; k + 1 < (desc.c || []).length; k += 2) { const x = (kinds[desc.c[k]] || [])[desc.c[k + 1]]; if (x && !s.constraints.includes(x)) s.constraints.push(x); }
  }
  return s;
}

/**
 * The page's bookkeeping of AnimationState.apply without the application (3.8): what `update` reads back — each
 * playing entry's last times (a queued clip starts by them).
 */
export function noteApplied(st) {
  const tracks = st.tracks;
  for (let i = 0; i < tracks.length; i++) {
    const cur = tracks[i];
    if (!cur || cur.delay > 0) continue;
    for (let e = cur; e; e = e.mixingFrom) { e.nextAnimationLast = e.getAnimationTime(); e.nextTrackLast = e.trackTime; }
  }
}

/**
 * The animation state's entries — each track's and those it crossfades from — as numbers at `out[at …]`: per entry
 * its number (kept on the entry: `_rid`, from `ids.n`), track, depth in the crossfade chain (0: the track's own), clip,
 * flags, the three thresholds, animationStart / End / Last, trackLast, delay, trackTime, trackEnd, alpha, mixTime,
 * mixDuration, interruptAlpha, mixBlend. → how many entries, or −1 when one plays a clip that is not the data's own.
 */
export function packEntries(st, out, at, ids) {
  const tracks = st.tracks;
  let n = 0, o = at;
  for (let i = 0; i < tracks.length; i++) {
    for (let e = tracks[i], d = 0; e; e = e.mixingFrom, d++) {
      const a = e.animation;
      if (!a || a._pi === undefined) return -1;
      if (e._rid === undefined) e._rid = ++ids.n;
      out[o] = e._rid; out[o + 1] = i; out[o + 2] = d; out[o + 3] = a._pi;
      out[o + 4] = (e.loop ? E_LOOP : 0) | (e.holdPrevious ? E_HOLD_PREV : 0) | (e.next ? E_NEXT : 0);
      out[o + 5] = e.eventThreshold; out[o + 6] = e.attachmentThreshold; out[o + 7] = e.drawOrderThreshold;
      out[o + 8] = e.animationStart; out[o + 9] = e.animationEnd; out[o + 10] = e.animationLast; out[o + 11] = e.trackLast;
      out[o + 12] = e.delay; out[o + 13] = e.trackTime; out[o + 14] = e.trackEnd; out[o + 15] = e.alpha;
      out[o + 16] = e.mixTime; out[o + 17] = e.mixDuration; out[o + 18] = e.interruptAlpha; out[o + 19] = e.mixBlend;
      o += ENTRY_F; n++;
    }
  }
  return n;
}

/** How many entries packEntries would write. */
export function countEntries(st) {
  let n = 0;
  const tracks = st.tracks;
  for (let i = 0; i < tracks.length; i++) for (let e = tracks[i]; e; e = e.mixingFrom) n++;
  return n;
}
