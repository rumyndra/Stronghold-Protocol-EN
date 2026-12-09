// ui/dynArt.js — [CUSTOM 2026-11-28] (owner: "there are live 2d skins as well, i want those as well") the animated
// illustration (动态立绘) of an outfit — or of an operator's own 精英二 picture — over its still picture.
//
//   * chessDynArt (ui/assetUrls.js) says whether the picture a place shows has an animation and gives its record;
//   * DynArt is an element laid out EXACTLY as the still picture is (the caller gives it the picture's class and style);
//     render/dynIllust.js draws the animation inside it where the game draws it over that picture, clipped by `clip`
//     (default: the parent). While it plays, the parent carries `data-dyn-live` and the css of each place hides the still
//     picture under it (the poses differ). [CUSTOM 2026-12-02] Until it plays the still picture is held back too
//     (`data-dyn-hold`): the place shows nothing until the animation is ready — the still picture only when the
//     animation cannot load.
//   * 设置「播放动态立绘」 (settings `liveArt`, on by default) and 画面预设 界面动画 (gfx.hudAnim) switch it off: the still
//     picture alone.

import { useEffect, useLayoutEffect, useRef } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { useStore } from '../store.js';
import { settingsStore } from './settingsStore.js';

/** How long a place holds its still picture back for an animation that has not started. */
const WAIT_MS = 9000;
/** The renderer's module (loaded with the first animation). */
const loadDyn = () => import('../render/dynIllust.js');

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** Whether animated illustrations play on this client (设置「播放动态立绘」, and 界面动画 of the graphics preset). */
export const liveArtOn = (s) => s.liveArt !== false && s.gfx?.hudAnim !== false;
export const useLiveArt = () => useStore(liveArtOn, Object.is, settingsStore);

/**
 * The animation over a still picture. `art`: chessDynArt's { dyn, ui }; `class` / `style`: the still picture's own, so
 * the two boxes coincide. `interactive`: a tap plays the Interact clip (the outfit preview).
 * @param {{ art: { dyn: any, ui: number[] }|null, class?: string, style?: any, clip?: string|null, interactive?: boolean }} props
 */
export function DynArt({ art, class: cls, style, clip = null, interactive = false }) {
  const host = useRef(null);
  const on = useLiveArt();
  const key = on && art && art.dyn ? art.dyn.skel : '';
  // [CUSTOM 2026-12-02] (owner: "show nothing until its fully loaded" — "I like the doesn't play until it's ready") the
  // still picture is never shown under an animation: from the first paint (a layout effect) until it plays the place
  // holds it back (`data-dyn-hold`) and shows nothing; the animation then fades in where the place does so. The still
  // picture only when the animation cannot play (it failed, or WAIT_MS passed).
  useLayoutEffect(() => {
    const parent = host.current?.parentElement;
    if (!parent || !key) return undefined;
    parent.setAttribute('data-dyn-hold', '');
    const t = setTimeout(() => parent.removeAttribute('data-dyn-hold'), WAIT_MS);
    return () => { clearTimeout(t); parent.removeAttribute('data-dyn-hold'); };
  }, [key]);
  useEffect(() => {
    const el = host.current;
    if (!el || !key) return undefined;
    let dead = false, dispose = null;
    const parent = el.parentElement;
    const mark = (live) => {
      if (!parent) return;
      if (live && !dead) { parent.setAttribute('data-dyn-live', ''); parent.removeAttribute('data-dyn-hold'); wait(false); }
      else parent.removeAttribute('data-dyn-live');
    };
    // [CUSTOM 2026-11-28] (owner: "l2d's noticeably shrink after being loaded") an animation frames its picture its own
    // way (the game's placement: larger or smaller than the still one). While it loads the parent carries
    // `data-dyn-wait`, so a place can hold the still picture back (the detailed information menu dims and blurs it) and
    // the change of size is not seen; dropped when it plays, fails, or after WAIT_MS
    let timer = 0;
    const wait = (on) => { clearTimeout(timer); if (!parent) return; if (on) { parent.setAttribute('data-dyn-wait', ''); timer = setTimeout(() => wait(false), WAIT_MS); } else parent.removeAttribute('data-dyn-wait'); };
    wait(true);
    loadDyn()
      // ([CUSTOM 2026-12-01] 画面预设 CPU多线程 (was 立绘后台绘制): drawn by the illustrations' worker — render/dynRemote.js; [CUSTOM 2026-12-05]
      // GPU加速 off: skinned on the CPU there)
      .then(({ mountDynIllust }) => mountDynIllust(el, art.dyn, { ui: art.ui, clip: clip ? el.closest(clip) : null, interactive, onLive: mark, worker: settingsStore.get().gfx?.cpuThreads !== false, gpu: settingsStore.get().gfx?.gpuAccel !== false }))
      .then((d) => { if (dead) d(); else dispose = d; })
      .catch((e) => { console.warn('[dyn illust]', e); wait(false); parent?.removeAttribute('data-dyn-hold'); });
    return () => { dead = true; dispose?.(); mark(false); wait(false); };
  }, [key, art?.ui?.join(','), clip, interactive]);
  if (!key) return null;
  return html`<span class=${cx('dynart', cls)} style=${style} ref=${host} aria-hidden="true"></span>`;
}

/**
 * [CUSTOM 2026-12-02] A screen that shows animated illustrations opens (the operator loadout): the renderer's module and
 * the illustrations' worker are started now, not on the first picture (a few hundred ms of scripts).
 */
export function bootLiveArt() {
  if (!liveArtOn(settingsStore.get())) return;
  loadDyn().then((m) => m.bootDynIllust({ worker: settingsStore.get().gfx?.cpuThreads !== false })).catch(() => {});
}

/** [CUSTOM 2026-12-02] Get the animation of `art` (chessDynArt's) ready ahead — the next operator one press away. Never throws. */
export function warmLiveArt(art) {
  if (!art || !art.dyn || !liveArtOn(settingsStore.get())) return;
  loadDyn().then((m) => m.warmDynIllust(art.dyn, { worker: settingsStore.get().gfx?.cpuThreads !== false })).catch(() => {});
}
