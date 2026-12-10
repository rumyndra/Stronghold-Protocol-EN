// public/js/ui/hdSprites.js — [CUSTOM 2026-12-06] (owner: "can you sharpen the ui a bit? like the top bar, the magnifying
// glass, chat icon, the robot animation, the ready button? they look a bit soft in 2k monitor") The official HUD sprites
// are small bitmaps (the ✓ of 准备就绪 25 × 25 px, the 🔍 buttons 35 × 29, the capsule's robot 31 × 33 …) that the
// screen-sized layout draws 1.5–2 × bigger on a 2560 × 1440 screen, where the browser's bilinear enlargement blurs every
// edge. Each one named here is redrawn once, in the browser, 4 × as large: enlarged with the canvas's high-quality filter,
// then its edges made crisp again — a flat glyph's outline by steepening its alpha ramp ('glyph'), a shaded piece by an
// unsharp mask ('art') — and handed out as a blob URL. Drawn back at its usual size it is then reduced, not enlarged: as
// sharp as the screen allows. Nothing changes where the original is missing or a canvas is unavailable (Node, an old
// browser): hd() returns the URL it was given until its sharp copy is ready.
//
// Sprites drawn with border-image keep their nine-slice: the CSS slices them in percentages of the picture
// (css/screens/game.css), which hold for the 4 × copy too.

import { useEffect, useState } from '../../vendor/hooks.module.js';

const SCALE = 4;
/** sprite file name (no extension) → how its edges are sharpened */
export const HD_SPRITES = Object.freeze({
  // the ready button
  ready_icon: 'glyph', cancel_icon: 'glyph', ready_bg: 'art', cancel_bg: 'art', ready_frame: 'art',
  // the 🔍 buttons and their bracket
  btn_check_player_normal: 'glyph', btn_check_player_unfold: 'glyph', btn_check_player_back: 'glyph',
  btn_check_enemy: 'glyph', btn_check_enemy_unfold: 'glyph', bg_check_btn: 'art',
  // the chat (emote) button
  emoji_btn: 'art', emoji_btn_disable: 'art',
  // the top plate
  bg_board: 'art', bg_circle_left: 'art', bg_right: 'art', frame_deco_box: 'art', frame_left: 'art', frame_mid_normal: 'art',
  frame_mid_boss: 'art', frame_deco_txt1: 'art', frame_deco_txt2: 'art', frame_deco_txt3: 'art', bg_round: 'art',
  bg_lose_hp: 'art', bg_rest: 'art', bg_battle: 'art', bg_coop: 'art', boss_bg: 'art',
  // (not the phase capsule's icon and its scenes — icon_rest …, trans_*: owner 2026-12-06 "undo the sharpen for the top
  // person and fuel animations, they look way worse now")
});

/**
 * [CUSTOM 2026-12-10] (owner: "Can you redraw everything in the top bar that is from the game? Those look blurry while
 * ours are crisp" — the shapes redrawn, the pixel-art characters kept; matched closely) the top bar's sprites redrawn as
 * vectors (tools/ui/hud-vectors.py → public/img/hud/<name>.svg, each at its sprite's pixel size): hd() hands these out
 * in place of the bitmap — sharp at any size, no 4 × copy needed. The phase scenes' little characters (trans_*) and the
 * 联防 runner tag (bg_miss_enemy, owner: "keep the current running man and color") stay the game's pixels.
 */
export const HUD_VECTORS = Object.freeze(new Set([
  // the top plate
  'bg_board', 'bg_circle_left', 'bg_right', 'frame_deco_box', 'frame_left', 'frame_mid_normal', 'frame_mid_boss',
  'frame_deco_txt1', 'frame_deco_txt2', 'frame_deco_txt3', 'bg_round',
  // ([CUSTOM 2026-12-10] bg_lose_hp keeps the game's soft bitmap: owner: "revert the bg_lose_hp redraw, that one is probably
  // better blurry because its a background aura")
  // the phase capsule's plates ([CUSTOM 2026-12-10] its icons: owner: "icon_battle, icon_coop, icon_boss, icon_rest are
  // the ones that look noticeably worse" — icon_rest redrawn from the owner's tracing, icon_boss a new simple emblem,
  // icon_coop redrawn to the owner's notes and icon_battle drawn the same way)
  'bg_rest', 'bg_battle', 'bg_coop', 'boss_bg', 'icon_rest', 'icon_boss', 'icon_coop', 'icon_battle',
  // the 🔍 buttons and their bracket
  'bg_check_btn', 'btn_check_player_normal', 'btn_check_player_unfold', 'btn_check_player_back', 'btn_check_enemy', 'btn_check_enemy_unfold',
  // the ready button
  'ready_bg', 'cancel_bg', 'ready_icon', 'cancel_icon', 'ready_frame',
]));
const VECTOR_DIR = '/img/hud/';

const done = new Map();      // original URL → sharp blob URL
const pending = new Set();   // original URLs being redrawn (or given up on)
const listeners = new Set();

/** The sprite's file name without its extension and query. */
function nameOf(url) {
  const m = /([^/?#]+?)(?:\.[a-z0-9]+)?(?:[?#].*)?$/i.exec(String(url));
  return m ? decodeURIComponent(m[1]) : '';
}

/**
 * The sharp copy of `url` when it is one of HD_SPRITES and ready; else `url` itself (the copy is started then, and
 * onHdSprite listeners hear when it is ready).
 * @param {string|null|undefined} url
 */
export function hd(url) {
  if (!url || typeof url !== 'string') return url;
  const name = nameOf(url);
  if (HUD_VECTORS.has(name)) return `${VECTOR_DIR}${name}.svg`;
  const h = done.get(url);
  if (h) return h;
  const mode = HD_SPRITES[name];
  if (mode && !pending.has(url)) start(url, mode);
  return url;
}

/** Call `fn` whenever a sharp copy becomes ready. → unsubscribe. */
export function onHdSprite(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Start the sharp copies of these URLs now (the HUD warms its own when it shows). */
export function warmHd(urls) {
  for (const u of urls || []) hd(u);
}

function start(url, mode) {
  pending.add(url);
  if (typeof document === 'undefined' || typeof Image === 'undefined') return;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    try {
      const out = sharpen(img, mode);
      if (!out) return;
      out.toBlob((blob) => {
        if (!blob) return;
        done.set(url, URL.createObjectURL(blob));
        for (const fn of listeners) { try { fn(url); } catch { /* a listener's own problem */ } }
      }, 'image/png');
    } catch { /* keep the original */ }
  };
  img.src = url;
}

/** The 4 × copy of a loaded sprite with its edges sharpened. */
function sharpen(img, mode) {
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!(w > 0 && h > 0) || w * h > 512 * 512) return null;
  const W = w * SCALE, H = h * SCALE;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, W, H);
  const id = g.getImageData(0, 0, W, H);
  // (a glyph's outline steepened, then — as a shaded piece — its inner edges: an opaque button's drawn glyph has no alpha
  // edge of its own, 🔍's white lens on its dark plate)
  if (mode === 'glyph') crispAlpha(id.data);
  unsharp(id.data, W, H, mode === 'glyph' ? 0.7 : 0.9);
  g.putImageData(id, 0, 0);
  return c;
}

/**
 * A flat glyph's outline: the enlarged picture's soft alpha ramp (about SCALE pixels wide) steepened to about one —
 * the outline where the original's half-covered pixels put it, no thinner, no thicker. Inner semi-transparent areas
 * (a glyph's own shading) keep their alpha: only the ramp near the edge (alpha 0.08 … 0.92) is steepened.
 */
function crispAlpha(d) {
  for (let i = 3; i < d.length; i += 4) {
    const a = d[i] / 255;
    if (a <= 0.08 || a >= 0.92) continue;
    const s = Math.min(1, Math.max(0, (a - 0.5) * 2.6 + 0.5));
    d[i] = Math.round(s * 255);
  }
}

/**
 * Unsharp mask of a shaded piece: a box blur of the enlarged picture (half an original pixel each way), `amount` of the
 * difference added back — in premultiplied colour, so the transparent surroundings (black, alpha 0) leave no dark fringe.
 */
function unsharp(d, W, H, amount) {
  const n = W * H;
  const p = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    p[i * 4] = d[i * 4] * a; p[i * 4 + 1] = d[i * 4 + 1] * a; p[i * 4 + 2] = d[i * 4 + 2] * a; p[i * 4 + 3] = d[i * 4 + 3];
  }
  const R = SCALE >> 1;
  const tmp = new Float32Array(n * 4), blur = new Float32Array(n * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) {
    let s = 0, c = 0;
    for (let dx = -R; dx <= R; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; s += p[(y * W + xx) * 4 + k]; c++; }
    tmp[(y * W + x) * 4 + k] = s / c;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) {
    let s = 0, c = 0;
    for (let dy = -R; dy <= R; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; s += tmp[(yy * W + x) * 4 + k]; c++; }
    blur[(y * W + x) * 4 + k] = s / c;
  }
  for (let i = 0; i < n; i++) {
    const a = Math.min(255, Math.max(0, p[i * 4 + 3] + (p[i * 4 + 3] - blur[i * 4 + 3]) * amount));
    d[i * 4 + 3] = a;
    for (let k = 0; k < 3; k++) {
      const v = p[i * 4 + k] + (p[i * 4 + k] - blur[i * 4 + k]) * amount;
      d[i * 4 + k] = a > 0 ? Math.min(255, Math.max(0, v / (a / 255))) : 0;
    }
  }
}

/** A component hook: re-render when a sharp copy becomes ready (its sprites then switch to it). */
export function useHdSprites() {
  // (a component called as a plain function — the tests' render-free calls — has no hook slot: the sprites stay as they are)
  try {
    const [, bump] = useState(0);
    useEffect(() => onHdSprite(() => bump((n) => n + 1)), []);
  } catch { /* not rendering */ }
}
