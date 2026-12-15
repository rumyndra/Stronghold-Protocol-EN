// render/dynIllust.js — [CUSTOM 2026-11-28] (owner: "there are live 2d skins as well, i want those as well") an operator's
// animated illustration (动态立绘): the Spine skeleton of the game's arts/dynchars prefab dyn_illust_<id>, drawn where the
// game draws it over the still picture.
//
// Placement (decompiled Torappu.UI.DynIllustMgr / DynIllustBase; tools/local-extract/skins.py `dyn`): the game renders
// the prefab with an orthographic camera of half-height `camera` (world units, the camera at the origin) into a square
// texture and shows that texture as a square of `adjust[0]` = [x, y, size] UI units (DynIllustAdjustType.DEFAULT; the
// prefab's `max` at the centre without one) in the SAME container the still picture's RectTransform lives in (`art.ui`
// = [x, y, w, h], y up). The skeleton hangs at the prefab root's `pos` (world units) and 1 skeleton px is `unit` world
// units (the SkeletonDataAsset's scale, 0.01). So the animated square is known in the still picture's own box — dynBox()
// — and every place that frames the still picture (the operator card, the seat cards, the outfit preview) frames the
// animation the same way by giving this module that box.
//
// One WebGL renderer serves every illustration on the page (a browser keeps only a handful of WebGL contexts, and the
// battle field must never lose its own): each illustration is drawn into the shared renderer's canvas and copied to its
// own 2D canvas. Only the part inside the clipping ancestor (`clip`) is drawn — the full square of the operator card
// would be over 3000 px a side.
//
// The prefab's Unity effects — most backdrops are textured meshes with the game's effect shaders, plus fog, glows and
// particles, some following a bone — are its "General Effects" and "Idle Only Effects" branches ([CUSTOM 2026-12-02]
// (owner: "I saw the 2d art had extra thing in the back the l2d doesn't") the second one too: Wingbreaker keeps her whole
// backdrop there), exported in the battle effects' format
// (tools/ofx/dynfx.py → /assets/local/dyn/fx/<dyn.fx>.json) and played here by the battle effect player (render/ofx)
// through a camera that looks straight at the prefab: an effect draws behind or in front of the skeleton — or between
// two of its parts (SkeletonRenderSeparator) — by its sorting order, as Unity sorts them.
// [ASSUMED] Not played: the one-shot flourishes of the Start / Interact / Special clips (their "… Only Effects" branches);
// the idle's own branch stays shown while a tap plays Interact (the game swaps it for the Interact branch, which carries
// the same backdrop where it has one);
// a layer drawn only inside a stencil mask is drawn unmasked.

import { dynFit } from './dynFit.js';
import { ensurePixi } from './app/pixi.js';
import { loadSpineData } from '../assets.js';
import { PERF } from './perfStats.js';   // [CUSTOM 2026-12-01] the frame meter's illustration line
import { looksPremultiplied, fixPmaPages } from './dynPma.js';
// [CUSTOM 2026-12-01] (owner: "Can you gpu skin it and move the remaining work for l2d to separate core as well?") the
// illustrations drawn by a worker where the browser allows: its page side
import { mountRemote, warmRemote, dynWorkerUsable, bootDynWorker } from './dynRemote.js';

/** Where the effect layers' documents and textures are (tools/ofx/dynfx.py). */
const FX_BASE = '/assets/local/dyn/fx/';
const COS30 = Math.cos(Math.PI / 6), SIN30 = Math.sin(Math.PI / 6);

/** Most device px a side one illustration's canvas takes (the visible part, after clipping). [CUSTOM 2026-12-02] was 2048
 * (with density capped at 2): a large view at a phone's full density needs more */
const MAX_SIDE = 3072;
/** [CUSTOM 2026-12-02] (owner: "full density please") the most device px per CSS px an illustration is drawn at — was 2:
 * a phone of density 2.75 stretched the picture 1.4×, softer than the still picture (drawn at full density) */
const MAX_DPR = 3;
/** Frames between two placement checks (the box moves with layout: a resize, a text-size change, an opening panel). */
const PLACE_EVERY = 12;
const FRAME_MS = 1000 / 60;

const four = (v) => (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every(Number.isFinite));

/**
 * The animated square inside the still picture's box, as fractions of that box: { left, top, width, height } (top from
 * the box's top edge). `ui`: the still picture's placement [x, y, w, h]; null when either placement is missing.
 * @param {{ camera?: number, max?: number[], adjust?: number[][] }} dyn @param {number[]|null} ui
 */
export function dynBox(dyn, ui) {
  if (!dyn || !Array.isArray(ui) || ui.length !== 4 || !(ui[2] > 0) || !(ui[3] > 0)) return null;
  const a = Array.isArray(dyn.adjust) && four(dyn.adjust[0]) && dyn.adjust[0][2] > 0 ? dyn.adjust[0] : null;
  const size = a ? a[2] : Array.isArray(dyn.max) && dyn.max[0] > 0 ? dyn.max[0] : 0;
  if (!(size > 0)) return null;
  const ox = a ? a[0] : 0, oy = a ? a[1] : 0;
  const [x, y, w, h] = ui;
  return { left: (ox - size / 2 - (x - w / 2)) / w, top: (y + h / 2 - (oy + size / 2)) / h, width: size / w, height: size / h };
}

// [CUSTOM 2026-12-02] (owner: "remove the start at the frame you record") the first frames a device kept for that (r664,
// IndexedDB) are dropped, once a page
try { globalThis.indexedDB?.deleteDatabase?.('sp-dyn-first-frames'); } catch { /* none */ }

/** [CUSTOM 2026-12-02] Start the illustrations' worker ahead (a screen that shows them opens). */
export const bootDynIllust = ({ worker = true } = {}) => { if (worker) bootDynWorker(); };

// ([CUSTOM 2026-12-01] the premultiplied atlas pages: render/dynPma.js — shared with the illustrations' worker)
export { looksPremultiplied, fixPmaPages };

let shared = null; // { PIXI, renderer, list: Set<inst>, raf, last }

function sharedRenderer(PIXI) {
  if (shared) return shared;
  const renderer = new PIXI.Renderer({ width: 16, height: 16, backgroundAlpha: 0, antialias: true, resolution: 1, powerPreference: 'low-power' });
  shared = { PIXI, renderer, list: new Set(), raf: 0, last: 0 };
  return shared;
}

function tick(now) {
  const s = shared;
  if (!s) return;
  s.raf = 0;
  if (!s.list.size) return;
  s.raf = requestAnimationFrame(tick);
  if (now - s.last < FRAME_MS - 1.5) return;
  const dt = Math.min(0.1, s.last ? (now - s.last) / 1000 : 0);
  s.last = now;
  if (typeof document !== 'undefined' && document.hidden) return;
  for (const inst of s.list) {
    try { inst.frame(dt); } catch (e) { inst.fail(e); }
  }
  if (PERF.on) PERF.l2n = s.list.size;
}

function start() {
  if (shared && !shared.raf && shared.list.size) { shared.last = 0; shared.raf = requestAnimationFrame(tick); }
}

/**
 * Free the shared renderer once nothing has used it for IDLE_MS (its WebGL context goes back to the browser) — not at
 * once: closing one operator card and opening the next would make a context each time.
 * [CUSTOM 2026-11-28] (owner: "everytime click on a live 2d, the operator card opening the live2d art i think is what is
 * causing a stutter") was 20 s: in a match the cards are opened minutes apart, so nearly every open made a new WebGL
 * context, compiled its shaders and uploaded the illustration's 2048² pages and its effects' textures again — all in the
 * tap's frame. Kept for 10 minutes now: one context for a match's cards (plus the battle field's own, well under a
 * browser's limit), freed when the cards go unused for that long.
 */
/** [CUSTOM 2026-11-28] Drawn frames before an animation is shown in place of its still picture. */
const SETTLE_FRAMES = 4;
/** A frame that came on time (seconds since the one before), and the wait (ms from its first frame) after which it is shown anyway. */
const SETTLE_DT = 0.05, SETTLE_MAX_MS = 1200;
const IDLE_MS = 10 * 60 * 1000;
let idleTimer = null;
function release() {
  if (!shared || shared.list.size || idleTimer) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    const s = shared;
    if (!s || s.list.size) return;
    if (s.raf) cancelAnimationFrame(s.raf);
    try { s.renderer.destroy(true); } catch { /* gone */ }
    shared = null;
  }, IDLE_MS);
  idleTimer?.unref?.();   // (Node — the tests: the timer never holds the process open)
}

/** Textures of a display tree, uploaded to the shared renderer a few a frame (PIXI's Prepare), before they are drawn. */
function upload(s, obj) {
  const prep = s.renderer.prepare || s.renderer.plugins?.prepare;
  return prep && typeof prep.upload === 'function' ? Promise.resolve(prep.upload(obj)).catch(() => {}) : Promise.resolve();
}

/**
 * [CUSTOM 2026-11-28] (owner: "everytime click on a live 2d, the operator card opening the live2d art i think is what is
 * causing a stutter") get an animated illustration ready before its card opens — called for the operators on the board,
 * bench and shop when the page is quiet (ui/operatorWarm.js): its skeleton parsed (PIXI's asset cache keeps it), its
 * atlas pages and its effect layers' textures uploaded to the shared renderer (spread over frames by PIXI's Prepare), its
 * effect document loaded. The card's open then only builds the skeleton instance. Once per illustration while the shared
 * renderer lives (a new renderer: uploaded again). Never throws.
 * @param {{ skel: string, atlas?: string, textures?: string[], fx?: string }} dyn the manifest record
 */
export async function warmDynIllust(dyn, { deps = {}, worker = true } = {}) {
  try {
    if (!dyn || typeof dyn.skel !== 'string') return false;
    // ([CUSTOM 2026-12-01] the worker draws the illustrations: it is the one that gets them ready — render/dynRemote.js)
    if (worker && !deps.ensurePixi && !deps.loadSpineData && dynWorkerUsable() && await warmRemote(dyn)) return true;
    const PIXI = await (deps.ensurePixi || ensurePixi)();
    const spineData = await (deps.loadSpineData || loadSpineData)({ skel: dyn.skel, atlas: dyn.atlas, textures: dyn.textures });
    await fixPmaPages(PIXI, spineData);
    const s = sharedRenderer(PIXI);
    if (!s.warmed) s.warmed = new Set();
    if (s.warmed.has(dyn.skel)) return true;
    s.warmed.add(dyn.skel);
    const spine = new PIXI.spine.Spine(spineData);
    spine.autoUpdate = false;
    await upload(s, spine);
    try { spine.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
    if (dyn.fx && /^[A-Za-z0-9_.-]+$/.test(dyn.fx)) {
      const { OfxLibrary } = await import('./ofx/player.js');
      if (shared !== s) return false;
      if (!s.lib) s.lib = new OfxLibrary(PIXI, s.renderer, FX_BASE);
      const doc = await s.lib.load(dyn.fx);
      if (doc && doc.prefabs) {
        await Promise.all(Object.keys(doc.prefabs).map((nm) => s.lib.prepare(dyn.fx, nm)));
        const box = new PIXI.Container();
        for (const e of s.lib.tex?.values?.() || []) if (e && e.tex) box.addChild(new PIXI.Sprite(e.tex));
        await upload(s, box);
        try { box.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
      }
    }
    release();
    return true;
  } catch {
    return false;
  }
}

const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

/**
 * Where an illustration's canvas sits and what it shows, measured from the page: `el` is laid out as the still picture,
 * `clipEl` clips it. → undefined: as `view` (nothing to do); null: nothing of it is visible; else the new view —
 * x, y, w, h (screen px of the visible part), res, pw × ph (canvas px), sq (the animated square, screen px), css (the
 * canvas' left / top / width / height in `el`), and for the scene: sx, sy (the skeleton's scale, canvas px a skeleton
 * px), ox, oy (its origin, canvas px), px (canvas px a world unit), ux, uy (world units a skeleton px).
 * ([CUSTOM 2026-12-01] mountDynIllust's `place`, moved out as it was.)
 */
export function measureDyn(el, clipEl, box, fit, dyn, view) {
  // the still picture's box and the animated square, in screen px; `k`: screen px per local px (a scaled ancestor)
  const r = rectOf(el);
  if (!(r.w > 1) || !(r.h > 1)) return view ? null : undefined;
  const kx = el.offsetWidth > 0 ? r.w / el.offsetWidth : 1, ky = el.offsetHeight > 0 ? r.h / el.offsetHeight : 1;
  let sq = { x: r.x + box.left * r.w, y: r.y + box.top * r.h, w: box.width * r.w, h: box.height * r.h };
  // ([CUSTOM 2026-11-28] the measured correction of an animation that does not land on its still picture: render/dynFit.js)
  if (fit) {
    const [fs, fx0, fy0] = fit;
    sq = { x: r.x + (((sq.x - r.x) / r.w - fx0) / fs) * r.w, y: r.y + (((sq.y - r.y) / r.h - fy0) / fs) * r.h, w: sq.w / fs, h: sq.h / fs };
  }
  const c = rectOf(clipEl);
  const vw = globalThis.innerWidth || c.x + c.w, vh = globalThis.innerHeight || c.y + c.h;
  const x0 = Math.max(sq.x, c.x, 0), y0 = Math.max(sq.y, c.y, 0);
  const x1 = Math.min(sq.x + sq.w, c.x + c.w, vw), y1 = Math.min(sq.y + sq.h, c.y + c.h, vh);
  if (!(x1 - x0 > 1) || !(y1 - y0 > 1)) return view ? null : undefined;
  const dpr = Math.min(MAX_DPR, Math.max(1, globalThis.devicePixelRatio || 1));
  const res = Math.min(dpr, MAX_SIDE / (x1 - x0), MAX_SIDE / (y1 - y0));
  const next = { x: x0, y: y0, w: x1 - x0, h: y1 - y0, res, sq, pw: Math.max(1, Math.round((x1 - x0) * res)), ph: Math.max(1, Math.round((y1 - y0) * res)) };
  const same = view && Math.abs(view.x - next.x) < 0.5 && Math.abs(view.y - next.y) < 0.5 && view.pw === next.pw && view.ph === next.ph
    && Math.abs(view.sq.x - sq.x) < 0.5 && Math.abs(view.sq.y - sq.y) < 0.5 && Math.abs(view.sq.w - sq.w) < 0.5;
  if (same) return undefined;
  next.css = { left: `${(x0 - r.x) / kx}px`, top: `${(y0 - r.y) / ky}px`, width: `${next.w / kx}px`, height: `${next.h / ky}px` };
  // world → canvas px: the camera's square (2 × camera world units) is the animated square
  const px = (sq.w / (2 * dyn.camera)) * res;
  const unit = (Number(dyn.unit) > 0 ? dyn.unit : 0.01) * px;
  const sx = Array.isArray(dyn.scale) && Number.isFinite(dyn.scale[0]) ? dyn.scale[0] : 1;
  const sy = Array.isArray(dyn.scale) && Number.isFinite(dyn.scale[1]) ? dyn.scale[1] : sx;
  const wx = Array.isArray(dyn.pos) ? Number(dyn.pos[0]) || 0 : 0, wy = Array.isArray(dyn.pos) ? Number(dyn.pos[1]) || 0 : 0;
  next.sx = unit * sx; next.sy = unit * sy;
  next.ox = (sq.x + sq.w / 2 - x0) * res + wx * px; next.oy = (sq.y + sq.h / 2 - y0) * res - wy * px;
  // (for the effect layers: canvas px a world unit; world units a skeleton px along x / y)
  next.px = px; next.ux = (unit / px) * sx; next.uy = (unit / px) * sy;
  return next;
}

/**
 * Mount an animated illustration into `el` — an element laid out exactly as the still picture is (the same box). Its
 * canvas is placed over the visible part of the animated square. Returns a disposer.
 * @param {HTMLElement} el
 * @param {{ skel: string, atlas?: string, textures?: string[], animation?: string, timeScale?: number, pos?: number[],
 *   scale?: number[], unit?: number, camera?: number, max?: number[], adjust?: number[][] }} dyn the manifest record
 * @param {{ ui: number[], clip?: Element|null, interactive?: boolean, onLive?: (on: boolean) => void,
 *   deps?: { ensurePixi?: Function, loadSpineData?: Function } }} o `ui`: the still picture's placement; `clip`: the
 *   ancestor that clips the picture (default: the parent)
 */
// ([CUSTOM 2026-12-05] `gpu`: 设置 GPU加速 — false, the worker skins it on the CPU: render/dynRemote.js mountRemote)
export async function mountDynIllust(el, dyn, { ui, clip = null, interactive = false, onLive = null, deps = {}, worker = true, gpu = true } = {}) {
  const box = dynBox(dyn, ui);
  const fit = dynFit(dyn);
  if (!el || !box || !(dyn.camera > 0)) throw new Error('animated illustration: no placement');
  // [CUSTOM 2026-12-01] (owner: "Can you gpu skin it and move the remaining work for l2d to separate core as well?")
  // posed, its effect layers run and drawn by the illustrations' worker (render/dynRemote.js → dynWorker.js), the
  // skeleton by the GPU skin there; the page only measures where it sits. `worker: false` (设置 立绘后台绘制 off), a
  // browser that cannot, or a worker that failed: drawn here, as it always was (below).
  if (worker && !deps.ensurePixi && !deps.loadSpineData && dynWorkerUsable()) {
    try {
      const clipEl0 = clip || el.parentElement || el;
      // (the worker stops drawing it later — a frame of it failed there, or the worker was given up: the page takes over)
      let gone = false, cur = null;
      const onLost = () => {
        if (gone) return;
        cur = null;
        mountPage(el, dyn, { clip, interactive, onLive, deps }, box, fit).then((d) => { if (gone) d(); else cur = d; }).catch((e) => console.warn('[dyn illust]', e));
      };
      cur = await mountRemote(el, dyn, { measure: (v) => measureDyn(el, clipEl0, box, fit, dyn, v), interactive, onLive, onLost, gpu });
      return () => { gone = true; cur?.(); cur = null; };
    } catch (e) { console.warn('[dyn illust] worker', e); }
  }
  return mountPage(el, dyn, { clip, interactive, onLive, deps }, box, fit);
}

/** mountDynIllust on the page itself: its own renderer, the skeleton by pixi-spine (as it always was). */
async function mountPage(el, dyn, { clip = null, interactive = false, onLive = null, deps = {} }, box, fit) {
  const PIXI = await (deps.ensurePixi || ensurePixi)();
  const spineData = await (deps.loadSpineData || loadSpineData)({ skel: dyn.skel, atlas: dyn.atlas, textures: dyn.textures });
  await fixPmaPages(PIXI, spineData);
  const s = sharedRenderer(PIXI);
  const canvas = document.createElement('canvas');
  canvas.className = 'dynart__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('animated illustration: no 2D canvas');
  // [CUSTOM 2026-11-28] (owner: "l2d art flickers a bit before they play when switching to them") the first frames (the
  // setup pose, textures still uploading) stay unseen: the canvas shows from its SETTLE_FRAMES-th drawn frame, which is
  // also when the place hears it is live and lets the still picture go (css: a cross-fade in the detailed information menu)
  canvas.style.visibility = 'hidden';
  let drawn = 0, total = 0;
  // [CUSTOM 2026-11-29] (owner's phone: yellow frames in the frame meter with an animated outfit open, none with its still
  // picture) copying the shared renderer's picture into this 2D canvas every frame (drawImage of a WebGL canvas) makes a
  // tiled GPU finish all its queued work first, 60 times a second. A lone illustration — the usual case — shows the
  // renderer's own canvas instead (`direct`): nothing is copied. With two or more mounted, each copies as before.
  let direct = false;
  const vis = () => { const v = live ? '' : 'hidden'; canvas.style.visibility = v; if (direct) s.renderer.view.style.visibility = v; };
  const setLive = (on) => { live = on; if (!on) { drawn = 0; total = 0; } vis(); onLive?.(on); };
  el.appendChild(canvas);

  const root = new PIXI.Container();
  const spine = new PIXI.spine.Spine(spineData);
  spine.autoUpdate = false;
  const has = (name) => !!name && spineData.animations.some((a) => a.name === name);
  // [CUSTOM 2026-11-28] (owner: "civilight eterna doesn't loop properly has a jump cut") the clip that loops is Idle. The
  // record's `animation` is the prefab's SkeletonAnimation._animationName — whatever its author left selected: `Start` on
  // 魔王 追悼, `Interact` on 塑心 sale#12, `Special` on 迷迭香's 精英二 — and looping one of those cuts from its last
  // frame back to its first. The game's DynIllust controller plays Idle; the record's clip only when there is no Idle.
  // [ASSUMED] The entrance (`Start`, two illustrations) is not played: its effects are the "Start Only Effects" branch.
  const idle = has('Idle') ? 'Idle' : has(dyn.animation) ? dyn.animation : spineData.animations[0]?.name;
  if (idle) spine.state.setAnimation(0, idle, true);
  root.addChild(spine);

  let dead = false, live = false, n = 0, view = null;
  const clipEl = clip || el.parentElement || el;
  const place = () => {
    // ([CUSTOM 2026-12-01] the measuring itself: measureDyn — shared with the worker's page side, render/dynRemote.js)
    const next = measureDyn(el, clipEl, box, fit, dyn, view);
    if (next === undefined) return;
    view = next;
    if (!next) return;
    if (canvas.width !== next.pw) canvas.width = next.pw;
    if (canvas.height !== next.ph) canvas.height = next.ph;
    canvas.style.left = next.css.left; canvas.style.top = next.css.top;
    canvas.style.width = next.css.width; canvas.style.height = next.css.height;
    if (direct) styleDirect();
    spine.scale.set(next.sx, next.sy);
    spine.position.set(next.ox, next.oy);
  };

  // ---- the effect layers (dyn.fx) ----
  let fx = null;   // { player, layer, cam, followers: [{ h, bone, rot }], sep: Set, orders, order }
  const setupFx = async () => {
    const [{ OfxLibrary, OfxPlayer, REST_BEHIND }, { Camera }] = await Promise.all([import('./ofx/player.js'), import('./projection.js')]);
    if (dead) return;
    if (!s.lib) s.lib = new OfxLibrary(PIXI, s.renderer, FX_BASE);
    const doc = await s.lib.load(dyn.fx);
    if (dead || !doc || !doc.prefabs) return;
    const names = Object.keys(doc.prefabs);
    await Promise.all(names.map((nm) => s.lib.prepare(dyn.fx, nm)));
    if (dead) return;
    const layer = new PIXI.Container();
    layer.sortableChildren = true;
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
        // (a BoneFollower: the bone gives its position — the prefab's own is the editor's)
        const st = h.nodes && h.nodes[0];
        if (st && st.t) { st.t[0] = 0; st.t[1] = 0; st.t[2] = 0; }
        // [CUSTOM 2026-11-28] (owner: "silverash alter's sword effect isn't lining up with his sword in l2d") a follower
        // that takes the bone's rotation (followBoneRotation) drops its own too — the editor's copy of the bone's
        // rotation at save time (凛御 银灰's Sword_Fx: −104°), which stood in for the bone's while it did not turn
        if (b.rot && st && st.q) { st.q[0] = 0; st.q[1] = 0; st.q[2] = 0; st.q[3] = 1; }
        const bone = spine.skeleton.findBone(b.name);
        if (bone) followers.push({ h, bone, rot: !!b.rot });
      }
      // Unity draws the renderers of one sorting order back to front, and the skeleton sits at depth 0: a renderer
      // of a skeleton part's own order that rests behind it (the battle's rule and margin: ofx/player.js drawsBehind)
      // is drawn before that part — 陈 精英二's sky erasers (order 0, z 0.59) cut the backdrop, not her head
      for (const st of h.nodes || []) if (st.batch?.mesh && st.src?._rz > REST_BEHIND && !(st.src._rlo < -REST_BEHIND)) st.batch.mesh._dynFar = true;
      // every renderer of every effect in one sorted layer (zIndex: sorting order × 1000 + its place in the effect)
      for (const ch of [...h.container.children]) layer.addChild(ch);
    }
    root.addChildAt(layer, 0);
    const sp = doc.spine || {};
    // [CUSTOM 2026-11-28] the effects' clips are as long as Idle and keyed to it (凛御 银灰: 9.33 s both): they start
    // together — Idle from its first frame as the effects begin (before the animation is shown, so nothing jumps)
    if (!live && idle) spine.state.setAnimation(0, idle, true);
    fx = { player, layer, cam, followers, sep: new Set(Array.isArray(sp.separators) ? sp.separators : []),
      orders: Array.isArray(sp.orders) ? sp.orders : [], order: Number.isFinite(sp.order) ? sp.order : 0 };
  };
  let fxWait = !!(dyn.fx && /^[A-Za-z0-9_.-]+$/.test(dyn.fx));
  if (fxWait) setupFx().catch((e) => console.warn('[dyn illust] effect layers', e)).finally(() => { fxWait = false; drawn = 0; total = 0; });

  /** The skeleton's parts in draw order: [{ order, slots: [slot container] }] (one part without separators). */
  const partsNow = () => {
    const out = [];
    let cur = null, idx = -1;
    for (const slot of spine.skeleton.drawOrder) {
      if (!cur || (fx.sep.has(slot.data.name) && cur.slots.length)) {
        idx++;
        cur = { order: fx.sep.size ? (Number.isFinite(fx.orders[idx]) ? fx.orders[idx] : (out.length ? out[out.length - 1].order : fx.order)) : fx.order, slots: [] };
        out.push(cur);
      }
      const c = spine.slotContainers[slot.data.index];
      if (c) cur.slots.push(c);
    }
    return out;
  };
  const soOf = (ch) => Math.floor((ch.zIndex || 0) / 1000) - (ch._dynFar ? 0.5 : 0);

  /** Draw the skeleton and its effect layers in Unity's order: effects by sorting order, each skeleton part at its own. */
  const drawLayered = (r) => {
    const parts = partsNow().sort((a, b) => a.order - b.order);
    const kids = fx.layer.children;
    const band = (lo, hi) => { let any = false; for (const ch of kids) { const so = soOf(ch); ch.renderable = so >= lo && so < hi; any = any || ch.renderable; } return any; };
    const all = parts.flatMap((p) => p.slots);
    let first = true;
    const pass = () => { r.render(root, { clear: first }); first = false; };
    // effects behind every part
    spine.renderable = false;
    if (band(-Infinity, parts.length ? parts[0].order : Infinity)) pass();
    for (let i = 0; i < parts.length; i++) {
      spine.renderable = true;
      for (const ch of kids) ch.renderable = false;
      for (const c of all) c.renderable = false;
      for (const c of parts[i].slots) c.renderable = true;
      pass();
      spine.renderable = false;
      if (band(parts[i].order, i + 1 < parts.length ? parts[i + 1].order : Infinity)) pass();
    }
    spine.renderable = true;
    for (const c of all) c.renderable = true;
    for (const ch of kids) ch.renderable = true;
    if (first) pass();
  };

  /** the shared renderer's canvas laid out exactly as this illustration's 2D canvas */
  const styleDirect = () => {
    const v = s.renderer.view, cs = canvas.style;
    v.style.left = cs.left; v.style.top = cs.top; v.style.width = cs.width; v.style.height = cs.height;
  };
  const setDirect = (on) => {
    if (on === direct) return;
    const v = s.renderer.view;
    if (on) {
      if (s.direct && s.direct !== inst) s.direct.undirect();
      s.direct = inst;
      direct = true;
      v.className = 'dynart__canvas';
      v.setAttribute('aria-hidden', 'true');
      v.style.position = 'absolute';
      v.style.pointerEvents = interactive ? 'auto' : 'none';
      styleDirect();
      el.insertBefore(v, canvas);
      canvas.style.display = 'none';
      if (view) s.renderer.resize(view.pw, view.ph);
    } else {
      direct = false;
      if (s.direct === inst) s.direct = null;
      try { if (v.parentNode === el) v.remove(); } catch { /* gone */ }
      canvas.style.display = '';
    }
    vis();
  };

  const inst = {
    undirect() { setDirect(false); },
    frame(dt) {
      if (dead) return;
      if (n++ % PLACE_EVERY === 0) place();
      if (!view) { if (live) setLive(false); return; }
      // ([CUSTOM 2026-12-01] the frame meter: this frame's posing, effect layers and drawing — render/perfStats.js)
      const pf = PERF.on, t0 = pf ? performance.now() : 0;
      spine.update(dt * (Number(dyn.timeScale) > 0 ? dyn.timeScale : 1));
      const t1 = pf ? performance.now() : 0;
      let t2 = t1;
      const r = s.renderer;
      setDirect(s.list.size === 1);
      // (direct: the renderer is exactly the picture's size — its canvas is what is shown; copying: it only grows)
      if (direct) { if (r.width !== view.pw || r.height !== view.ph) r.resize(view.pw, view.ph); }
      else if (r.width < view.pw || r.height < view.ph) r.resize(Math.max(r.width, view.pw), Math.max(r.height, view.ph));
      if (fx) {
        // the effects' camera sits on the skeleton's origin; a follower sits on its bone
        const cam = fx.cam;
        cam.cx = spine.position.x; cam.cy = spine.position.y; cam.scale = view.px; cam.viewH = view.ph;
        cam.update();
        const yDown = PIXI.spine?.settings?.yDown !== false;
        for (const f of fx.followers) {
          const wx = f.bone.worldX * view.ux, wy = (yDown ? -f.bone.worldY : f.bone.worldY) * view.uy;
          // ([CUSTOM 2026-11-28] pixi-spine 4 keeps a bone's world transform in `matrix` (its x axis: a, b) — the
          // 3.8 runtime's bone.a / bone.c do not exist there, so the effect never turned with its bone)
          if (f.rot) { const bm = f.bone.matrix; f.h.opts.roll = (yDown ? -1 : 1) * Math.atan2(bm ? bm.b : f.bone.c, bm ? bm.a : f.bone.a); }
          f.h.move(wx, wy * COS30, wy * SIN30);
        }
        fx.player.update(dt, cam);
        if (pf) t2 = performance.now();
        drawLayered(r);
      } else r.render(root, { clear: true });
      if (!direct) {
        ctx.clearRect(0, 0, view.pw, view.ph);
        ctx.drawImage(r.view, 0, 0, view.pw, view.ph, 0, 0, view.pw, view.ph);
      }
      if (pf) { PERF.l2p += t1 - t0; PERF.l2f += t2 - t1; PERF.l2d += performance.now() - t2; }
      // (owner: "the art to l2d transition is choppy") the first frames after a load come late (textures uploading, the
      // first shader compiles): it is shown once SETTLE_FRAMES frames in a row came on time, so the fade plays smoothly
      if (!live) {
        if (!total) total = performance.now();
        drawn = dt > 0 && dt < SETTLE_DT ? drawn + 1 : 0;
        // [CUSTOM 2026-12-15] (owner: "nothing shows until l2d is fully loaded") an illustration with effect layers is
        // shown only once they are all in (or failed) — no time limit: 荒芜拉普兰德's outfit showed without its backdrop
        // when they took longer than the old 4 s cap
        const waited = performance.now() - total;
        if (!fxWait && (drawn >= SETTLE_FRAMES || waited >= SETTLE_MAX_MS)) setLive(true);
      }
    },
    fail(e) {
      console.warn('[dyn illust]', e);
      dispose();
    },
  };
  const onTap = () => {
    if (dead || !has('Interact') || !idle) return;
    const cur = spine.state.getCurrent(0);
    if (cur && cur.animation && cur.animation.name === 'Interact') return;
    spine.state.setAnimation(0, 'Interact', false);
    spine.state.addAnimation(0, idle, true, 0);
  };
  if (interactive) { canvas.style.pointerEvents = 'auto'; canvas.addEventListener('click', onTap); }
  // (direct: the renderer's canvas takes the taps while it is shown)
  const onDirectTap = (e) => { if (direct && s.direct === inst) onTap(e); };
  if (interactive) s.renderer.view.addEventListener('click', onDirectTap);

  function dispose() {
    if (dead) return;
    dead = true;
    setDirect(false);
    s.list.delete(inst);
    canvas.removeEventListener('click', onTap);
    try { s.renderer.view.removeEventListener('click', onDirectTap); } catch { /* gone */ }
    try { canvas.remove(); } catch { /* gone */ }
    try { fx?.player.clear(); } catch { /* gone */ }
    try { root.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
    if (live) setLive(false);
    release();
  }
  s.list.add(inst);
  start();
  return dispose;
}

/** How many illustrations are mounted, and whether the shared renderer is up (tests, diagnostics). */
export const dynIllustStats = () => ({ mounted: shared ? shared.list.size : 0, renderer: !!shared });
