// render/fpsCap.js — [CUSTOM] (owner's request 2026-11-19) 设置「帧率上限」: the most frames a second the battle field and
// the shop's robot draw (0 = unlimited: every display refresh). Fewer frames is less work for the phone's CPU and GPU, so
// less heat. ui/settings.js sets the cap from the stored settings; capTicker gates a Pixi ticker by it.
//
// Pixi's own ticker.maxFPS truncates each gap to whole milliseconds, so a 60 cap on a 60 Hz screen (16.6–16.7 ms gaps,
// read as 16 < 16.67) skipped every other frame and drew at 30. Here a frame is due once a little short of the period
// (less at high caps), and the clock advances by whole periods (the average rate stays the cap: 90 on a 120 Hz screen
// draws three refreshes in four). A cap at or above the screen's own rate changes nothing.

// [CUSTOM 2026-11-23] (owner: "Ok add 72") 72: half a 144 Hz screen, for a phone's own frame generation (e.g. RedMagic's
// frame insertion) to double evenly
// [CUSTOM 2026-11-26] (owner) 45 in place of 30, no 72 / 144 — 0 = the screen's own rate (ui/gameLogic/settings.js)
// [CUSTOM 2026-12-06] (owner: "remove 45 90 fps options") 60, 120 and the screen's own
export const FPS_CAPS = Object.freeze([60, 120, 0]);
// ms a due frame may come early by (display-refresh jitter): at most 1.5, and under a tenth of the period so a 120 cap on
// a 144 Hz screen (6.9 ms gaps against 8.3) still skips
const slack = (period) => Math.min(1.5, period * 0.08);

let cap = 0;
let frames = 0;   // frames drawn by the counted ticker (the battle field's): the FPS pill reads it
// [CUSTOM 2026-11-23] (owner: "The protocol start animation … tends to be laggy and frame drops often") the battle field
// held while a full-screen screen covers it (协议启动！, screens/game.js): it drew every refresh under the opaque overlay
// and took the phone's GPU from the animation. A frame every HELD_MS [ASSUMED] still goes through, so the scene keeps
// setting itself up (textures, shaders) and does not do it all on the reveal.
let held = false;
const HELD_MS = 400;
let heldMs = HELD_MS;
// [CUSTOM 2026-11-26] (owner: "Make opening settings hold 60fps instead of 30") behind a dialog (settings and the other
// veiled dialogs, screens/game.js) the field draws at most COVER_FPS a second — the same gate as the frame limit
// (frameDue: tolerant of refresh jitter, so a 60 Hz screen keeps every frame), the lower of the two in force (was a frame
// every 1000/30 ms through holdField); the field still draws at half its resolution there (render/app.js setCovered).
export const COVER_FPS = 60;
let covered = false;
/** @param {boolean} on a dialog covers the battle field */
export function coverField(on) { covered = !!on; }
/**
 * The cap in force while a dialog covers the field (exported for tests): `c` (0 = none) brought down to COVER_FPS.
 * @param {number} c @param {boolean} on
 */
export function coverCap(c, on) { return on ? (c > 0 ? Math.min(c, COVER_FPS) : COVER_FPS) : c; }
/**
 * @param {boolean} on hold (true) or release (false) the battle field's drawing
 * @param {number} [ms] while held, a frame every this many ms (协议启动！: HELD_MS; a dialog over the field uses coverField)
 */
export function holdField(on, ms = HELD_MS) { held = !!on; heldMs = ms > 0 ? ms : HELD_MS; }

// [CUSTOM 2026-11-26] (owner: "make that a toggle option, the half fps during prep thing", then "just make it 60fps idle in
// prep") 设置「准备阶段闲置时60帧」: while the battle field is idle in preparation (render/app.js fieldIdle: no camera
// change, no drag, no landing, no one-off effect), it draws at IDLE_FLOOR (60) a second when the screen or the limit is
// faster — no change at 60 or below; back to the full rate the next refresh once anything moves. The FPS pill counts the frames actually drawn (owner: "dont mess with fps counter").
const IDLE_FLOOR = 60;
let idleHalf = true;
let idleProbe = null;
let gapEma = 0;   // ms between display refreshes (the gate is called on every one), for the refresh rate
/** @param {boolean} on */
export function setIdleHalf(on) { idleHalf = on !== false; }
/** @param {(() => boolean)|null} fn the battle field's idle test (null: never idle) */
export function setFieldIdleProbe(fn) { idleProbe = typeof fn === 'function' ? fn : null; }
/** The refresh rate measured from the gate's calls (Hz; 60 until measured). */
export const refreshHz = () => (gapEma > 0 ? 1000 / gapEma : 60);
/**
 * The cap in force for the counted field ticker: `c` (0 = unlimited), halved while idle (exported for tests).
 * @param {number} c @param {boolean} idle @param {number} hz
 */
export function idleCap(c, idle, hz) {
  if (!idle || !idleHalf) return c;
  const base = c > 0 ? Math.min(c, hz) : hz;
  // ([CUSTOM 2026-11-26] owner: "the half thing doesn't do anything just make it 60fps idle in prep") 60, not half
  return IDLE_FLOOR < base - 1 ? IDLE_FLOOR : c;
}

/**
 * [CUSTOM 2026-11-26] (owner: "ask what is making enemies draw at half rate during prep phase") The frames a second the
 * battle field actually draws: the screen's rate under the limit `c` (0 = none), and IDLE_FLOOR while idle in prep
 * (idleCap). 设置「画面预设」 快照 'fast' (render/app.js pickImpostorInterval) reads it: it judged "above 100 a second" from the
 * limit and the screen alone, so on a 120 / 144 Hz phone the idle prep field (drawn at 60) still refreshed every unit's
 * snapshot only every other frame — every model animated at 30 a second (the pen's enemies, every 3rd frame, at 20).
 * @param {number} c @param {boolean} idle @param {number} hz
 */
export function drawRate(c, idle, hz) {
  const r = idleCap(c, idle, hz);
  return r > 0 ? Math.min(r, hz) : hz;
}

/** @param {number} n frames a second, 0 = unlimited (values outside FPS_CAPS: unlimited) */
export function setFpsCap(n) { cap = FPS_CAPS.includes(n) ? n : 0; }
export const fpsCap = () => cap;
/** Frames the battle field has drawn (a counter: the FPS pill takes the difference over its window). */
export const fieldFrames = () => frames;

/**
 * The gate itself (exported for tests): `state.last` is the time of the last frame drawn.
 * @param {{ last: number }} state
 * @param {number} now ms
 * @param {number} c cap (0 = every frame)
 * @returns {boolean} draw this refresh
 */
export function frameDue(state, now, c) {
  if (!(c > 0)) { state.last = now; return true; }
  const period = 1000 / c;
  const gap = now - state.last;
  if (gap < period - slack(period)) return false;
  // a whole period on (keeps the average at the cap), never past now (a screen a hair faster than the cap — 60.02 Hz
  // under a 60 cap — would otherwise drift ahead and drop a frame every few seconds); a long stall starts afresh
  state.last = gap > period * 2 ? now : Math.min(state.last + period, now);
  return true;
}

/**
 * Gate a Pixi ticker by the cap: its update (every listener, and the Application's render) runs only on due refreshes;
 * a skipped one leaves the ticker's clock alone, so the next frame's delta spans the whole gap.
 * @param {any} ticker PIXI.Ticker
 * @param {{ count?: boolean }} [o] count: this is the battle field's ticker (fieldFrames)
 * @returns {() => void} undo
 */
export function capTicker(ticker, o = {}) {
  if (!ticker || typeof ticker.update !== 'function' || ticker._spCapped) return () => {};
  const orig = ticker.update;
  const state = { last: -Infinity };
  ticker._spCapped = true;
  let lastCall = 0;
  ticker.update = function capped(now = performance.now()) {
    if (o.count) {
      const g = now - lastCall;
      lastCall = now;
      if (g > 2 && g < 50) gapEma = gapEma ? gapEma * 0.95 + g * 0.05 : g;
    }
    if (o.count && held && now - state.last < heldMs) return;
    let idle = false;
    if (o.count && idleHalf && idleProbe) { try { idle = !!idleProbe(); } catch { idle = false; } }
    if (!frameDue(state, now, o.count ? coverCap(idleCap(cap, idle, refreshHz()), covered) : cap)) return;
    if (o.count) frames++;
    orig.call(this, now);
  };
  return () => { ticker.update = orig; ticker._spCapped = false; };
}
