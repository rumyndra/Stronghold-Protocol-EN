// public/js/render/app/pixi.js — load PIXI and pixi-spine once (one module-level promise).

import { installPixiNoEval } from './pixiNoEval.js';
// [CUSTOM 2026-11-28] corrections to pixi-spine's clipping and yDown poses (spineFix.js)
import { fixSpine } from './spineFix.js';

const VENDOR = { pixi: '/vendor/pixi.min.js', spine: '/vendor/pixi-spine.js' };

let pixiPromise = null;

/**
 * [CUSTOM] (user report 2026-10-30: a "Unexpected error: An unknown error occurred" toast, most often in boss rounds)
 * Pixi's ImageResource starts loading a URL texture at once (autoLoad) and REJECTS its load promise with the image's
 * error Event when the file is missing or broken — a promise nobody awaits, so every missing image (an enemy effect's
 * .webp, a bond icon, a plugin sprite …) became an unhandled rejection and that toast. The failure is still reported
 * the way the renderer listens for it (the base texture's 'error' event, `valid` stays false: the fallbacks); only the
 * stray rejection is marked handled. Wraps Texture.from / BaseTexture.from once.
 */
export function quietImageLoads(P) {
  if (!P || P.__quietLoads) return;
  P.__quietLoads = true;
  const quiet = (base) => {
    const p = base?.resource?._load;
    if (p && typeof p.catch === 'function') p.catch(() => {});
  };
  for (const cls of [P.BaseTexture, P.Texture]) {
    const from = cls?.from;
    if (typeof from !== 'function') continue;
    cls.from = function quietFrom(...args) {
      const out = from.apply(this, args);
      quiet(out?.baseTexture || out);
      return out;
    };
  }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`failed to load ${src}`));
    document.head.appendChild(s);
  });
}

/**
 * [CUSTOM 2026-11-29] (owner's phone trace while dragging a unit: hitTestMoveRecursive 6 % of the main thread) PIXI's event
 * system hit-tests the whole display tree — every unit's Spine slot containers — on each pointer move over a PIXI canvas,
 * and once a frame while a pointer rests on it (its events ticker). Nothing in the game listens to PIXI events: the field's
 * input is the canvas's own DOM listeners (render/app.js onPointerDown …), the other canvases take none. Every renderer is
 * made with PIXI's pointer features off.
 */
export function quietPixiEvents(PIXI) {
  const ES = PIXI && PIXI.EventSystem;
  if (!ES || ES._spQuiet) return false;
  ES._spQuiet = true;
  ES.defaultEventFeatures = { move: false, globalMove: false, click: false, wheel: false };
  return true;
}

/** Make sure PIXI and PIXI.spine exist (classic scripts; loaded once). */
export function ensurePixi() {
  if (globalThis.PIXI && globalThis.PIXI.spine) { installPixiNoEval(globalThis.PIXI); quietImageLoads(globalThis.PIXI); quietPixiEvents(globalThis.PIXI); fixSpine(globalThis.PIXI); return Promise.resolve(globalThis.PIXI); }
  if (!pixiPromise) {
    pixiPromise = (async () => {
      if (!globalThis.PIXI) await loadScript(VENDOR.pixi);
      installPixiNoEval(globalThis.PIXI);
      if (!globalThis.PIXI?.spine) await loadScript(VENDOR.spine);
      if (!globalThis.PIXI || !globalThis.PIXI.spine) throw new Error('PIXI / pixi-spine unavailable');
      quietImageLoads(globalThis.PIXI);
      quietPixiEvents(globalThis.PIXI);
      fixSpine(globalThis.PIXI);
      return globalThis.PIXI;
    })();
    pixiPromise.catch(() => { pixiPromise = null; });
  }
  return pixiPromise;
}
