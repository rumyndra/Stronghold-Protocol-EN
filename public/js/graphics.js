// public/js/graphics.js — the display features of 设置 and what each switch sets.
// [CUSTOM 2026-12-06] (owner: "remove graphics preset … package 60fps idl prep, smooth board animation, board caching, fade
// extras stacking, effect resolution half … into one toggle named "Power Saver" … remove anti aliasing and fxaa, fxaa is
// always on now") There are no presets any more (they were 最低 … 完整 and 自定义, each a fixed
// choice of every feature below, owner's request 2026-11-24). The settings dialog (ui/settings.js) has:
//   省电模式 (powerSaver)   one switch for the four costs that change nothing a player has to look at closely — POWER_SAVER
//                           below: the board's animated parts at 30 draws a second, the board's still parts cached, a 4th
//                           copy of one effect fading the oldest and 60 frames a second while preparation stands still
//                           (the effects at half resolution were in it until the owner's FSR made them too blurry)
//                           ([CUSTOM 2026-12-16] owner: "30fps on power saving" — the shop robot's idle loop at 30 frames a
//                           second too, read by ui/shopBar.js ShopRobot from `powerSaver` itself, not through settings.gfx)
//   界面动画 / GPU加速 / CPU多线程   their own switches (hudAnim / gpuAccel / cpuThreads)
//   渲染分辨率 / 帧率上限             their own three steps (resolution; fpsCap in ui/gameLogic/settings.js)
// The renderer still reads one object of effective features, `settings.gfx` (gfxFeatures): nothing downstream knows
// about the switch.
//
// The official client works the same way: one quality level (Torappu.Grading.GradingController PERFORMANCE_RATE, picked
// once by a benchmark and changeable in its settings) switches whole features — post-processing, shadows, high-detail
// effects, antialiasing … — on or off; no in-battle automatic cutting was found in its code.
//
// Consumers (all read `settings.gfx`, the effective features, never the preset id):
//   (the 3D board and the crowd's enemy models are no features: [CUSTOM 2026-11-26] (owner: "remove 3d boards, its always
//   on. enemies in crowds, always model. these are way too noticeable and integral to gameplay to be considered for cost
//   cutting") always the official 3D board (render/app.js: a dev ?board=2d or a missing WebGL 2 still falls back), and
//   every enemy draws its model)
//   animHalf       render/gpuSkin.js POSE_RATE  [CUSTOM 2026-12-31] the units' poses (and the effects' frames) at most every
//                                           other frame and 60 a second, blended between
//   boardAnim      render/board3d/scene.js  'full' | 'smooth' (the board's animated parts ≤ 30 draws a second) | 'still'
//                                           (held, the pulses at their most visible; all of the board cached) —
//                                           [CUSTOM 2026-11-26] (owner: "make the board update less but look mostly smooth")
//   (no officialFx / effectDetail / particleCap: [CUSTOM 2026-12-06] (owner: "remove the official effects toggle, and all fallback effect and particle settings from the game") the official effects are
//   always on, the stand-ins drawn where one is missing take their full detail, and the field's own particles stop at
//   PARTICLE_CAP_MAX)
//   fxStacking     render/ofx/player.js     a 4th copy of one effect on one spot fades the oldest (stackRule)
//   halfFx         render/halfLayer.js      [CUSTOM 2026-11-26] the effect layers that do not sort with the units
//                                           (official ground / over effects, the field's own) drawn at half resolution
//   gpuAccel       [CUSTOM 2026-12-05] (owner: "have one toggle for GPU acceleration, includes all the gpu effects skinning
//                                           and stuff") GPU加速, one switch for all of these (formerly three rows):
//                  render/gpuSkin.js        the unit models drawn by the GPU from their skeletons (bones, deform, slot
//                                           colours in the vertex shader); off: pixi-spine's CPU path — live
//                  render/ofx/player.js     the official effects' mesh particles and plain meshes drawn instanced
//                                           (OFX_INST); off: their vertices worked out on the CPU — effects that start
//                                           after the change follow it, a running one keeps its way until it ends
//                  render/ofx/stream.js     the official effects through their own renderer (WebGL 2): one shared vertex
//                                           stream and record texture, the particles' quads made by the vertex shader
//                                           (OFX_FAST); off: one Pixi mesh a renderer node — effects that start after the
//                                           change follow it
//                  render/dynScene.js       the animated illustrations' skeleton drawn by the GPU skin in their worker;
//                                           off: pixi-spine's CPU path there (still in the worker) — an illustration
//                                           mounted after the change follows it
//   cpuThreads     [CUSTOM 2026-12-05] (owner: "also have one toggle for CPU Multi-Threading, includes all cpu workers and
//                                           stuff") CPU多线程, one switch for these workers (formerly three rows):
//                  render/ofx/remote.js     the official effects simulated in a worker (another core): the page only
//                                           places, uploads and draws them, one frame later; off: on the page — off at
//                                           once, on from the next battle view
//                  render/poseRemote.js     the battle models' clips applied and their bones posed in a worker: the page
//                                           keeps each model's animation clock and shows the pose one frame later; off:
//                                           on the page — live, each model at its next pose
//                  render/dynRemote.js      the animated illustrations posed, their effect layers run and drawn by a
//                                           worker; off: on the page — an illustration mounted after the change follows it
//                  (the battle's own simulation worker, battle/simHost.js, is the game's, not a graphics choice: not here)
//   boardCache     render/board3d/scene.js  [CUSTOM 2026-12-01] the board's still parts drawn once and reused (its static
//                                           layer cache; BoardScene.setCache) — off: the whole board drawn every frame — live
//   (no antialias / fxaa: [CUSTOM 2026-12-06] (owner: "remove anti aliasing and fxaa, fxaa is always on now") the canvases
//   are made without MSAA and the board is always smoothed by FXAA (render/board3d/scene.js), with the cache or without)
//   ([CUSTOM 2026-11-30] (owner: "remove snapshots, anti aliasing, eye masks, shadows, waiting enemies half rate. Add the 2 togglables for effect and units") fixed, no
//   longer features: unit shadows on, no snapshots (every unit drawn directly;
//   a clipped skeleton still through the impostor atlas, render/units.js), eye masks for a lone clipped skeleton only,
//   the upcoming wave's enemies at half rate in prep (full while the enemy preview looks at them))
//   liteFx         render/ofx/player.js     [CUSTOM 2026-12-07] (owner: "can you make a low quality setting" — "lite")
//                                           精简特效: the official effects started from now on in their light version —
//                                           the game's own low-detail one (its FxLODSetting: parts off, emission × its
//                                           share — what the client plays on its LOW grading), else the sprays of 20+ live
//                                           particles at half their rate (liteOf); off by default
//   hudAnim        ui/playerAvatar.js, ui/shopBar.js, css .sp-hud-still — [CUSTOM 2026-11-26] (owner: "can the animated
//                                           avatars just be hud animations toggle?") off: the player avatars' still image (no
//                                           Spine, no particles), the shop robot's still pose, the shop's decorative loops
//                                           stopped (the state cues — armed / merge-ready pulses, warnings — keep moving)

/** Each feature: its values (the first is the cheapest). */
export const GFX_FEATURES = Object.freeze({
  boardAnim: Object.freeze(['still', 'smooth', 'full']),
  fxStacking: Object.freeze([true, false]),
  halfFx: Object.freeze([true, false]),
  hudAnim: Object.freeze([false, true]),
  // [CUSTOM 2026-12-05] (owner: "have one toggle for GPU acceleration, includes all the gpu effects skinning and stuff")
  // one switch for what was GPU蒙皮 / 特效实例化 / 特效快速绘制, and the animated illustrations' GPU skin too
  gpuAccel: Object.freeze([false, true]),
  // [CUSTOM 2026-12-05] (owner: "also have one toggle for CPU Multi-Threading, includes all cpu workers and stuff") one
  // switch for what was 特效后台模拟 / 角色姿势后台计算 / 立绘后台绘制
  cpuThreads: Object.freeze([false, true]),
  boardCache: Object.freeze([false, true]),
  // [CUSTOM 2026-12-07] (owner: "can you make a low quality setting" — "Sorry not low, lite") 精简特效: the official effects'
  // light versions (render/ofx/player.js liteOf — the game's own low-detail versions, else the busy sprays thinned)
  liteFx: Object.freeze([true, false]),
  // [CUSTOM 2026-12-31] (owner: "Yes all of these go into the power saving suite") follows 省电模式
  animHalf: Object.freeze([true, false]),
});
export const GFX_KEYS = Object.freeze(Object.keys(GFX_FEATURES));
/** The features with a switch of their own in the dialog (the others follow 省电模式). */
export const GFX_OWN_KEYS = Object.freeze(['hudAnim', 'gpuAccel', 'cpuThreads', 'liteFx']);

const P = (o) => Object.freeze(o);
/**
 * [CUSTOM 2026-12-06] (owner: "package 60fps idl prep, smooth board animation, board caching, fade extras stacking, effect
 * resolution half … into one toggle named "Power Saver"") 省电模式: what the switch sets, on and off — four features of
 * `settings.gfx` and one top-level setting (ui/gameLogic/settings.js derives it: prepIdleHalf → render/fpsCap.js).
 * (全屏时保持屏幕常亮 was in the package for an hour — owner: "wait, changed my mind, screen awake should be automatic detect
 * device … not in power saver package": it follows the device, ui/gameLogic/settings.js fullscreenWakeLock.)
 */
export const POWER_SAVER = Object.freeze({
  // ([CUSTOM 2026-12-06] (owner: "half resolution effect now looks way too blurry with fsr, so just remove it from the package")
  // the effects at half resolution are no longer part of it: drawn at the field's resolution, on or off)
  // ([CUSTOM 2026-12-31] (owner: "Yes all of these go into the power saving suite") animHalf: the units' poses — and the
  // effects' frames — worked out at most every other frame and at most 60 times a second, blended between (render/gpuSkin.js
  // POSE_RATE))
  on: P({ gfx: P({ boardAnim: 'smooth', boardCache: true, fxStacking: true, halfFx: false, animHalf: true }), prepIdleHalf: true }),
  off: P({ gfx: P({ boardAnim: 'full', boardCache: false, fxStacking: false, halfFx: false, animHalf: false }), prepIdleHalf: false }),
});
/** What 省电模式 sets for `on`. */
export const powerSaverOf = (on) => (on ? POWER_SAVER.on : POWER_SAVER.off);

/**
 * The effective features (`settings.gfx`) of the dialog's switches: 省电模式's four, then the own ones (界面动画 / GPU加速 /
 * CPU多线程 default on; [CUSTOM 2026-12-07] (owner: "Sorry not low, lite") 精简特效 default off).
 */
export function gfxFeatures({ powerSaver = false, hudAnim = true, gpuAccel = true, cpuThreads = true, liteFx = false } = {}) {
  return { ...powerSaverOf(powerSaver).gfx, hudAnim: hudAnim !== false, gpuAccel: gpuAccel !== false, cpuThreads: cpuThreads !== false, liteFx: liteFx === true };
}
/** The features without any settings (a view made by a dev page or a test): 省电模式 off, everything else on. */
export const GFX_DEFAULT = Object.freeze(gfxFeatures());

/**
 * The most live particles of the field's own effects, and the size its particle containers are built with (a Pixi
 * ParticleContainer draws no more than its size). [CUSTOM 2026-12-06] (owner: "remove the official effects toggle, and all fallback effect and particle settings from the game")
 * was the 后备特效粒子上限 row (360 – 4000); now always its highest.
 */
export const PARTICLE_CAP_MAX = 4000;

/**
 * 设置「渲染分辨率」 [CUSTOM 2026-11-25] (owner: "1x would imply native"): the share of the screen's own pixel density the
 * field draws at — 1 = native (one drawn pixel per physical pixel: devicePixelRatio, on every device), below 1 it draws
 * fewer pixels and is scaled up. (It was a cap in CSS px, `renderScale` 3 / 2 / 1.5 …: the same label meant different
 * sharpness per device; that key is no longer read.)
 */
// (owner 2026-11-25: 1.5× and 2× above native were tried and looked blurrier than 1× on a 2K PC — removed)
// [CUSTOM 2026-12-06] (owner: "remove 62.5 87.5 resolution options") three steps, shown as their share (ui/settings.js
// resolutionLabel); a saved 87.5% / 62.5% takes the step above it (RESOLUTION_MOVED)
export const RESOLUTIONS = Object.freeze([1, 0.75, 0.5]);
const RESOLUTION_MOVED = Object.freeze({ 0.875: 1, 0.625: 0.75 });

/** The default resolution: native on a desktop, 0.75 on a touch-first device (a 3× phone: 2.25 drawn px per CSS px). */
export function defaultResolution(touch = touchFirst()) { return touch ? 0.75 : 1; }

// [CUSTOM 2026-12-05] (owner: "remove all fixed limits from the game that are listed in settings") the four fixed limits once
// listed in 设置 (GFX_LIMITS) are gone: no damage-number cap or crowding cut (render/fx/numbers.js), no
// cap on an official effect's life (render/ofx/player.js), no per-sound / per-unit sound gaps (public/js/audio.js)

/** 省电模式 by default: on for a touch-first device (no fine pointer: a phone, a tablet), off on a desktop. */
export function defaultPowerSaver(touch = touchFirst()) { return !!touch; }

function touchFirst() {
  try {
    const mm = globalThis.matchMedia;
    if (typeof mm !== 'function') return false;
    return mm('(pointer: coarse)').matches && !mm('(any-pointer: fine)').matches;
  } catch { return false; }
}

/**
 * [CUSTOM 2026-12-06] What a profile from before 省电模式 says about it: a preset id (`graphics`: 最低 / 精简 / 平衡 were the
 * saving ones, 画质 / 完整 not), a custom set (saving when it cut the effects: 淡出多余 or 一半), or the older `quality`
 * (高 not, 中 / 低 saving). null when the profile says nothing.
 */
const LEGACY_SAVER = Object.freeze({ minimum: true, low: true, medium: true, high: false, maximum: false });
function legacyPowerSaver(raw, set) {
  if (typeof raw.graphics === 'string') {
    if (Object.hasOwn(LEGACY_SAVER, raw.graphics)) return LEGACY_SAVER[raw.graphics];
    if (raw.graphics === 'custom' && set) return set.fxStacking === true || set.halfFx === true;
  }
  if (raw.quality === 'high') return false;
  if (raw.quality === 'medium' || raw.quality === 'low') return true;
  return null;
}

/** A stored value of one of the three own switches (its old names carried over), or undefined. */
function ownValue(key, set) {
  if (!set || typeof set !== 'object') return undefined;
  if (typeof set[key] === 'boolean') return set[key];
  // ([CUSTOM 2026-12-05] 特效后台模拟 → CPU多线程, GPU蒙皮 → GPU加速; [CUSTOM 2026-11-26] 动态头像 → 界面动画)
  const old = { cpuThreads: 'fxWorker', gpuAccel: 'gpuSkin', hudAnim: 'animatedAvatars' }[key];
  return typeof set[old] === 'boolean' ? set[old] : undefined;
}

/**
 * The stored display settings → { powerSaver, gfx, resolution }: `powerSaver` the 省电模式 switch, `gfx` the effective
 * features (gfxFeatures: 省电模式's four and the three own switches), `resolution` a step of RESOLUTIONS. A profile from
 * before the switch migrates (legacyPowerSaver): its preset (`graphics`) or its custom set (`gfx` / `gfxCustom`) decides
 * 省电模式, its own three switches carry over (最低 had 界面动画 off); `graphics`, `gfxCustom`, `gfxCustomView`, `quality` and
 * `officialFx` are not written back.
 */
export function sanitizeGraphics(r, touch) {
  const raw = r && typeof r === 'object' ? r : {};
  const set = raw.gfx && typeof raw.gfx === 'object' ? raw.gfx : (raw.gfxCustom && typeof raw.gfxCustom === 'object' ? raw.gfxCustom : null);
  const legacy = legacyPowerSaver(raw, set);
  const powerSaver = typeof raw.powerSaver === 'boolean' ? raw.powerSaver : (legacy ?? defaultPowerSaver(touch));
  const own = {};
  for (const k of GFX_OWN_KEYS) own[k] = ownValue(k, set);
  // (a profile still on the 最低 preset had no stored set: its 界面动画 was off)
  if (own.hudAnim === undefined && typeof raw.powerSaver !== 'boolean' && raw.graphics === 'minimum') own.hudAnim = false;
  const res = RESOLUTIONS.includes(raw.resolution) ? raw.resolution : (RESOLUTION_MOVED[raw.resolution] ?? defaultResolution(touch));
  return { powerSaver, gfx: gfxFeatures({ powerSaver, ...own }), resolution: res };
}

/** The settings patch of one of the three own switches (界面动画 / GPU加速 / CPU多线程). */
export function gfxFeaturePatch(settings, key, value) {
  return { gfx: { ...gfxOf(settings), [key]: value } };
}

/** The effective features of a settings object (the renderer's `settings.gfx`; GFX_DEFAULT when absent). */
export function gfxOf(settings) {
  const g = settings && settings.gfx;
  return g && typeof g === 'object' ? g : GFX_DEFAULT;
}
