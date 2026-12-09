// render/dynScene.js — [CUSTOM 2026-12-01] (owner: "Can you gpu skin it and move the remaining work for l2d to separate
// core as well?") one animated illustration as a scene with no page in it: the skeleton, its effect layers, the draw in
// Unity's order — what render/dynIllust.js mountDynIllust builds on the page, with the page's part (where the canvas
// sits, what is shown, the taps) left to the caller. The illustrations' worker (render/dynWorker.js) runs it; the
// picture comparison of the old drawing against this one runs it on the page.
//
// What differs from the page's own (render/dynIllust.js keeps that as it was — it is the fallback):
//   - the skeleton is drawn by the GPU skin (render/gpuSkin.js) where WebGL 2 allows: its bones posed by the runtime as
//     before, the vertices by the vertex shader, the deform keyframes blended there, the clipping attachments' masks
//     drawn by the skin (`clip`), and the skeleton's parts (Unity's SkeletonRenderSeparator: effect layers go between
//     them) as ranges of its one index buffer (`seps`, `part`). A pose the skin cannot draw is pixi-spine's that frame,
//     and the parts are its slot containers as on the page;
//   - nothing else: the same clip rule (Idle), the same effect player and camera, the same order of passes.

import { attachGpuSkin } from './gpuSkin.js';

/** Where the effect layers' documents and textures are (tools/ofx/dynfx.py). */
export const DYN_FX_BASE = '/assets/local/dyn/fx/';
const COS30 = Math.cos(Math.PI / 6), SIN30 = Math.sin(Math.PI / 6);
const now = () => (globalThis.performance ? globalThis.performance.now() : Date.now());

/**
 * @param {any} PIXI
 * @param {{ renderer: any, lib?: any }} s the renderer the scene is drawn with, and its effect library (made here when
 *   the first scene with effect layers needs it)
 * @param {object} dyn the manifest record (skel, fx, animation, timeScale …)
 * @param {any} spineData
 * @param {{ gpu?: boolean, isLive?: () => boolean, onFx?: () => void }} o `gpu`: draw the skeleton with the GPU skin;
 *   `isLive`: the illustration is already shown (its Idle is then not restarted when the effect layers arrive);
 *   `onFx`: the effect layers are in (or failed)
 */
/**
 * [CUSTOM 2026-12-02] (owner: the illustrations "slightly blurrier than the base image") the mipmap level bias of an
 * illustration drawn by the GPU skin: −0.5 reads half a level sharper than the GPU's own choice — no broken lines
 * (render/dynPma.js), less of the blur of the smaller level. `v`: the value (dev pages compare).
 */
export const DYN_LOD_BIAS = { v: -0.5 };

export function createDynScene(PIXI, s, dyn, spineData, o = {}) {
  const root = new PIXI.Container();
  const spine = new PIXI.spine.Spine(spineData);
  spine.autoUpdate = false;
  const has = (name) => !!name && spineData.animations.some((a) => a.name === name);
  // (the clip that loops is Idle; the record's own only without one — render/dynIllust.js has the story)
  const idle = has('Idle') ? 'Idle' : has(dyn.animation) ? dyn.animation : spineData.animations[0]?.name;
  if (idle) spine.state.setAnimation(0, idle, true);
  root.addChild(spine);
  // the slots a part of the skeleton begins at (indexes; filled when the effect document names its separators)
  const seps = new Set();
  // ([CUSTOM 2026-12-02] the mipmapped pages read a little toward the sharper level: DYN_LOD_BIAS)
  const gs = o.gpu ? attachGpuSkin(PIXI, spine, { clip: true, seps, bias: DYN_LOD_BIAS.v }) : null;

  let dead = false, view = null;
  const scene = {
    root, spine, gs, idle, hasInteract: has('Interact'), fxWait: false, tp: 0, tf: 0,
    /** The measured view (render/dynIllust.js measureDyn: pw, ph, sx, sy, ox, oy, px, ux, uy), or null. */
    setView(v) {
      view = v || null;
      if (!view) return;
      spine.scale.set(view.sx, view.sy);
      spine.position.set(view.ox, view.oy);
    },
    get view() { return view; },
    /** Pose the skeleton and run the effect layers. `timed`: note the two times (ms) in `tp`, `tf`. */
    update(dt, timed) {
      if (dead || !view) return;
      const t0 = timed ? now() : 0;
      spine.update(dt * (Number(dyn.timeScale) > 0 ? dyn.timeScale : 1));
      const t1 = timed ? now() : 0;
      if (fx) {
        // the effects' camera sits on the skeleton's origin; a follower sits on its bone
        const cam = fx.cam;
        cam.cx = spine.position.x; cam.cy = spine.position.y; cam.scale = view.px; cam.viewH = view.ph;
        cam.update();
        const yDown = PIXI.spine?.settings?.yDown !== false;
        for (const f of fx.followers) {
          const wx = f.bone.worldX * view.ux, wy = (yDown ? -f.bone.worldY : f.bone.worldY) * view.uy;
          if (f.rot) { const bm = f.bone.matrix; f.h.opts.roll = (yDown ? -1 : 1) * Math.atan2(bm ? bm.b : f.bone.c, bm ? bm.a : f.bone.a); }
          f.h.move(wx, wy * COS30, wy * SIN30);
        }
        fx.player.update(dt, cam);
      }
      if (timed) { scene.tp = t1 - t0; scene.tf = now() - t1; }
    },
    /** Draw the frame into renderer `r` (cleared first) — [CUSTOM 2026-12-02] or into render texture `target` (dynWorker.js warm). */
    draw(r, target) {
      if (dead || !view) return;
      if (fx) drawLayered(r, target);
      else { if (gs) gs.part = -1; r.render(root, { clear: true, renderTexture: target }); }
    },
    /** A tap: the Interact clip once, then Idle again. */
    tap() {
      if (dead || !scene.hasInteract || !idle) return;
      const cur = spine.state.getCurrent(0);
      if (cur && cur.animation && cur.animation.name === 'Interact') return;
      spine.state.setAnimation(0, 'Interact', false);
      spine.state.addAnimation(0, idle, true, 0);
    },
    /** What it is made of now (diagnostics, the picture check). */
    stats() {
      const kids = fx ? fx.layer.children : [];
      let textured = 0;
      for (const ch of kids) if (ch.shader?.uniforms?.uMain?.baseTexture?.valid) textured++;
      return { gpu: !!(gs && gs.on), parts: gs ? gs.partN : 0, clips: gs ? gs.clipN : 0, fx: !!fx, layers: kids.length, textured, followers: fx ? fx.followers.length : 0 };
    },
    destroy() {
      if (dead) return;
      dead = true;
      try { fx?.player.clear(); } catch { /* gone */ }
      try { root.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
    },
  };

  // ---- the effect layers (dyn.fx) ----
  let fx = null;   // { player, layer, cam, followers: [{ h, bone, rot }], sep: Set, orders, order }
  const setupFx = async () => {
    const [{ OfxLibrary, OfxPlayer, REST_BEHIND }, { Camera }] = await Promise.all([import('./ofx/player.js'), import('./projection.js')]);
    if (dead) return;
    if (!s.lib) s.lib = new OfxLibrary(PIXI, s.renderer, DYN_FX_BASE);
    const doc = await s.lib.load(dyn.fx);
    if (dead || !doc || !doc.prefabs) return;
    const names = Object.keys(doc.prefabs);
    await Promise.all(names.map((nm) => s.lib.prepare(dyn.fx, nm)));
    if (dead) return;
    const layer = new PIXI.Container();
    layer.sortableChildren = true;
    // (the Pixi-mesh path: the renderers of every effect are re-parented into one sorted layer below)
    const player = new OfxPlayer(PIXI, s.lib, { char: new PIXI.Container() });
    player.stackRule = false;
    // a camera looking straight at the prefab: the battle camera's pitch (the player's operator frame is built for it)
    // from so far away that it is orthographic — an effect's x / y are screen right / up, `scale` px a world unit
    const cam = new Camera({ tx: 0, ty: 0, tz: 0, tilt: 30, dist: 1e5, scale: 1, cx: 0, cy: 0 });
    const followers = [];
    for (const nm of names) {
      const h = player.play(dyn.fx, nm, { x: 0, y: 0, z: 0, loop: true });
      if (!h) continue;
      const b = doc.prefabs[nm].bone;
      if (b && b.name) {
        // (a BoneFollower: the bone gives its position — the prefab's own is the editor's; one that takes the bone's
        // rotation drops its own too)
        const st = h.nodes && h.nodes[0];
        if (st && st.t) { st.t[0] = 0; st.t[1] = 0; st.t[2] = 0; }
        if (b.rot && st && st.q) { st.q[0] = 0; st.q[1] = 0; st.q[2] = 0; st.q[3] = 1; }
        const bone = spine.skeleton.findBone(b.name);
        if (bone) followers.push({ h, bone, rot: !!b.rot });
        // ([CUSTOM 2026-12-01] the node's transform was changed by hand: its world matrix is worked out again)
        if (typeof h.touch === 'function') h.touch();
      }
      // Unity draws the renderers of one sorting order back to front, and the skeleton sits at depth 0: a renderer
      // of a skeleton part's own order that rests behind it is drawn before that part
      for (const st of h.nodes || []) if (st.batch?.mesh && st.src?._rz > REST_BEHIND && !(st.src._rlo < -REST_BEHIND)) st.batch.mesh._dynFar = true;
      // every renderer of every effect in one sorted layer (zIndex: sorting order × 1000 + its place in the effect)
      for (const ch of [...h.container.children]) layer.addChild(ch);
    }
    root.addChildAt(layer, 0);
    const sp = doc.spine || {};
    // the effects' clips are as long as Idle and keyed to it: they start together — Idle from its first frame as the
    // effects begin (before the animation is shown, so nothing jumps)
    if (!(o.isLive && o.isLive()) && idle) spine.state.setAnimation(0, idle, true);
    const sep = new Set(Array.isArray(sp.separators) ? sp.separators : []);
    for (const sl of spine.skeleton.slots) if (sep.has(sl.data.name)) seps.add(sl.data.index);
    fx = { player, layer, cam, followers, sep, orders: Array.isArray(sp.orders) ? sp.orders : [], order: Number.isFinite(sp.order) ? sp.order : 0 };
  };
  scene.fxWait = !!(dyn.fx && /^[A-Za-z0-9_.-]+$/.test(dyn.fx));
  if (scene.fxWait) setupFx().catch((e) => console.warn('[dyn illust] effect layers', e)).finally(() => { scene.fxWait = false; o.onFx?.(); });

  /** The sorting order of the skeleton's `idx`-th part (after the one before when the document names none for it). */
  const orderOf = (idx, prev) => (fx.sep.size ? (Number.isFinite(fx.orders[idx]) ? fx.orders[idx] : prev) : fx.order);

  /** The skeleton's parts in draw order: [{ order, k | slots }] (one part without separators). */
  const partsNow = (gpu) => {
    const out = [];
    if (gpu) {
      // (the skin split the pose at the separator slots: its parts are ranges of the pose's attachments)
      for (let k = 0; k < gs.partN; k++) out.push({ order: orderOf(k, out.length ? out[out.length - 1].order : fx.order), k, slots: null });
      return out;
    }
    let cur = null, idx = -1;
    for (const slot of spine.skeleton.drawOrder) {
      if (!cur || (fx.sep.has(slot.data.name) && cur.slots.length)) {
        idx++;
        cur = { order: orderOf(idx, out.length ? out[out.length - 1].order : fx.order), k: idx, slots: [] };
        out.push(cur);
      }
      const c = spine.slotContainers[slot.data.index];
      if (c) cur.slots.push(c);
    }
    return out;
  };
  const soOf = (ch) => Math.floor((ch.zIndex || 0) / 1000) - (ch._dynFar ? 0.5 : 0);

  /** Draw the skeleton and its effect layers in Unity's order: effects by sorting order, each skeleton part at its own. */
  const drawLayered = (r, target) => {
    const gpu = !!(gs && gs.on);
    const parts = partsNow(gpu).sort((a, b) => a.order - b.order);
    const kids = fx.layer.children;
    const band = (lo, hi) => { let any = false; for (const ch of kids) { const so = soOf(ch); ch.renderable = so >= lo && so < hi; any = any || ch.renderable; } return any; };
    const all = gpu ? null : parts.flatMap((p) => p.slots);
    let first = true;
    const pass = () => { r.render(root, { clear: first, renderTexture: target }); first = false; };
    // effects behind every part
    spine.renderable = false;
    if (band(-Infinity, parts.length ? parts[0].order : Infinity)) pass();
    for (let i = 0; i < parts.length; i++) {
      spine.renderable = true;
      for (const ch of kids) ch.renderable = false;
      if (gpu) gs.part = parts[i].k;
      else {
        for (const c of all) c.renderable = false;
        for (const c of parts[i].slots) c.renderable = true;
      }
      pass();
      spine.renderable = false;
      if (band(parts[i].order, i + 1 < parts.length ? parts[i + 1].order : Infinity)) pass();
    }
    spine.renderable = true;
    if (gs) gs.part = -1;
    if (all) for (const c of all) c.renderable = true;
    for (const ch of kids) ch.renderable = true;
    if (first) pass();
  };

  return scene;
}
