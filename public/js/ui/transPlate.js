// [CUSTOM] (owner's report 2026-11-03: the 联防 phase plate had no animation, its two characters looked pixelated) The
// official HUD transition plate played as the game plays it: the plate's nodes laid out from their RectTransforms (Unity
// UI: anchored to the parent's centre, y up, pivots) and each animated node driven by CSS keyframes built from the baked
// clip (ui/transClips.js: one keyframe per clip frame) — opacity (Image colour alpha / CanvasGroup alpha),
// anchored-position offsets, scale, z rotation and m_IsActive. Sprites are the official UI art (data/assets.json ui,
// `group`); an Image whose colour is not white tints a white sprite (trans_glow, text_matte) through a mask, as Unity's
// Image colour multiplies its sprite. Sizes: one design px of the plate = `unit` rem.
// [CUSTOM] (owner's request 2026-11-05: the 联防 plate as the official help_battle_dialog) also: anchors other than the
// parent's centre (a stretched axis is a percentage of the parent), animated m_SizeDelta (width / height, the pivot kept),
// Sliced images (the sprite's border as a CSS border-image), Tiled images (a repeated background), RectMask2D (the node
// clips its children), the root's own track (the dialog's CanvasGroup fade) and a `loop` clip played on a sub-tree
// (help_battle_dialog_emoji_loop: the faces' bob).
// [CUSTOM 2026-12-08] (owner: "get the remaining banners like simulation interupted, or battle ended N lp lost from game's")
// also, for the official round result and run-end dialogs (ui/officialPlates.js, baked by tools/ui/ui-prefab.py):
// `art` (a sprite name → its URL: the local client's ui/battle sprites), `texts` (a Text node's words by path), animated
// Image / Text colour (m_Color.r / .g / .b), a CanvasGroup's own alpha, an Image without a sprite drawn as a plain
// rectangle, a tinted Sliced image drawn as nine masked pieces (a border-image cannot be tinted), a tinted Tiled image
// (a repeated mask), a Text's alignment and font, a ContentSizeFitter's preferred width (the text as wide as its words)
// and a root stretched over the screen (`fill`: the plate's box is its container's, the nodes anchored in it).
import { html } from './components.js';
import { useLayoutEffect, useRef } from '../../vendor/hooks.module.js';
import { uiUrl } from './assetUrls.js';
import { data } from '../data.js';

const made = new Set();
const f4 = (v) => v.toFixed(4);

/** The anchors of a node ([minX, minY, maxX, maxY]; Unity's default: the parent's centre). */
const anchorsOf = (nd) => nd.anchors || [0.5, 0.5, 0.5, 0.5];

/**
 * A node's box in its parent, as CSS: width / height / left / top from its anchors, size delta, anchored position and pivot
 * (Unity: width = (aMax − aMin) × parent + sizeDelta; the pivot sits at lerp(aMin, aMax, pivot) × parent + anchoredPos).
 * `sd` overrides the size delta (an animated frame).
 */
function boxOf(nd, unit, sd = nd.size) {
  const [ax0, ay0, ax1, ay1] = anchorsOf(nd);
  const [px, py] = nd.pivot, [x, y] = nd.pos;
  const pct = (a) => `${f4(a * 100)}%`;
  return {
    width: `calc(${pct(ax1 - ax0)} + ${f4(sd[0] * unit)}rem)`,
    height: `calc(${pct(ay1 - ay0)} + ${f4(sd[1] * unit)}rem)`,
    left: `calc(${pct(ax0)} + ${f4((x - px * sd[0]) * unit)}rem)`,
    top: `calc(${pct(1 - ay1)} - ${f4((y + (1 - py) * sd[1]) * unit)}rem)`,
  };
}

/** The @keyframes of one animated node (`name`), from its tracks — injected once per clip and node. */
function keyframesOf(name, node, tr, n, unit) {
  const base = node;
  const rgb = tr['m_Color.r'] || tr['m_Color.g'] || tr['m_Color.b'];
  const frames = [];
  for (let i = 0; i < n; i++) {
    const v = (p, d) => (tr[p] ? tr[p][Math.min(i, tr[p].length - 1)] : d);
    const parts = [];
    const op = tr['m_Color.a'] ? v('m_Color.a', 1) : tr.m_Alpha ? v('m_Alpha', 1) : null;
    if (op != null) parts.push(`opacity:${Math.max(0, Math.min(1, op)).toFixed(4)}`);
    const dx = tr['m_AnchoredPosition.x'] ? v('m_AnchoredPosition.x', base.pos[0]) - base.pos[0] : 0;
    const dy = tr['m_AnchoredPosition.y'] ? v('m_AnchoredPosition.y', base.pos[1]) - base.pos[1] : 0;
    const sx = tr['scale.x'] ? v('scale.x', base.scale[0]) : base.scale[0];
    const sy = tr['scale.y'] ? v('scale.y', base.scale[1]) : base.scale[1];
    const rz = tr['rot.z'] ? v('rot.z', base.rot || 0) : base.rot || 0;
    const sized = tr['m_SizeDelta.x'] || tr['m_SizeDelta.y'];
    if (sized) {
      const sd = [v('m_SizeDelta.x', base.size[0]), v('m_SizeDelta.y', base.size[1])];
      const b = boxOf(base, unit, sd);
      parts.push(`width:${b.width}`, `height:${b.height}`, `left:${b.left}`, `top:${b.top}`);
    }
    if (tr['m_AnchoredPosition.x'] || tr['m_AnchoredPosition.y'] || tr['scale.x'] || tr['rot.z']) {
      parts.push(`transform:translate(${f4(dx * unit)}rem,${f4(-dy * unit)}rem) rotate(${(-rz).toFixed(3)}deg) scale(${sx.toFixed(4)},${sy.toFixed(4)})`);
    }
    if (tr.m_IsActive) parts.push(`visibility:${v('m_IsActive', 1) >= 0.5 ? 'visible' : 'hidden'}`);
    if (rgb) {
      const c = node.color || [1, 1, 1, 1];
      const ch = (k, i) => Math.round(Math.max(0, Math.min(1, v(`m_Color.${k}`, c[i]))) * 255);
      parts.push(`color:rgb(${ch('r', 0)},${ch('g', 1)},${ch('b', 2)})`);
    }
    frames.push(`${((i / Math.max(1, n - 1)) * 100).toFixed(3)}%{${parts.join(';')}}`);
  }
  return `@keyframes ${name}{${frames.join('')}}`;
}

function inject(clip, unit) {
  const key = `${clip.clip}:${unit}`;
  if (made.has(key) || typeof document === 'undefined') return;
  made.add(key);
  const n = Math.round(clip.length * clip.fps) + 1;
  const css = Object.entries(clip.tracks).filter(([path]) => clip.nodes[path]?.size).map(([path, tr]) => keyframesOf(animName(clip, path, unit), clip.nodes[path], tr, n, unit)).join('\n');
  const el = document.createElement('style');
  el.dataset.transPlate = key;
  el.textContent = css;
  document.head.appendChild(el);
}

/** The client's UI fonts (a Text's FontSetter `_fontName`) → this page's. */
const FONTS = {
  'SourceHanSansCN-Heavy': 'font-family:var(--font-cn-heavy, var(--font-cjk, sans-serif));font-weight:900',
  'NotoSansHans-Medium': 'font-family:var(--font-cjk, sans-serif);font-weight:500',
  'Novecentowide-Medium': "font-family:'Novecento Wide', var(--font-num, sans-serif);font-weight:500",
};

const animName = (clip, path, unit) => `tp-${clip.clip}-${String(unit).replace('.', '_')}-${path.replace(/[^a-z0-9]+/gi, '-') || 'root'}`;

/**
 * The plate. `text`: the stage text (the phase's words); `onEnd` is not needed — the caller times the plate.
 * `loop`: { clip, at, delay } — a looping clip whose paths start at node `at` (played from `delay` s, for ever).
 * @param {{ clip: any, unit?: number, text?: any, group?: string, loop?: { clip: any, at: string, delay?: number } | null }} props
 */
/**
 * [CUSTOM 2026-12-18] The scale a words-wide text needs so that it and what is anchored to its end (`ends`: each child's
 * right edge, from the text's left) end inside its clipping box: `w` the text's width, `x` its left in the box, `box`
 * the box's width. 1 when it fits; never below 0.5. The anchored children move with the text's end, so the text gives up
 * exactly what runs over.
 */
export function overrunShrink(w, x, ends, box) {
  if (!(w > 0)) return 1;
  const over = x + Math.max(w, ...ends) - box;
  return over > 1 ? Math.max(0.5, (w - over) / w) : 1;
}

export function TransPlate({ clip, unit = 0.05, text = null, texts = null, group = 'hudPanel', loop = null, art = null, fill = false, images = null, actions = null, shrink = false }) {
  // [CUSTOM 2026-12-08] `shrink`: a text wider than its box (a translation longer than the client's Chinese) is set smaller
  // until it fits, at least half its size — as the client's best-fit texts do
  const rootRef = useRef(null);
  const fit = () => {
    if (!shrink || !rootRef.current) return;
    for (const el of rootRef.current.querySelectorAll('.tplate__text:not([data-fitw])')) {
      el.style.removeProperty('--tp-shrink');
      const w = el.clientWidth, sw = el.scrollWidth;
      if (w > 0 && sw > w + 1) el.style.setProperty('--tp-shrink', String(Math.max(0.5, w / sw).toFixed(3)));
    }
    // [CUSTOM 2026-12-18] (owner: "the life points depleted banner doesn't fit on screen … the number gets cut off") a text
    // as wide as its words (a ContentSizeFitter) inside a clipping box (a RectMask2D): the words and what is anchored to
    // their end — the round result's blood icon and lost-LP count after "Life Points depleted", longer than the client's
    // 生命值减少 — must end inside the box, so the words are set smaller by what runs over (at least half their size).
    // Layout boxes (offsetLeft / offsetWidth), not the animated transforms
    for (const el of rootRef.current.querySelectorAll('.tplate__text[data-fitw]')) {
      el.style.removeProperty('--tp-shrink');
      const mask = el.closest('[data-clip]');
      const w = el.offsetWidth;
      if (!mask || !(w > 0)) continue;
      let x = 0;
      for (let n = el; n && n !== mask; n = n.offsetParent) x += n.offsetLeft;
      const k = overrunShrink(w, x, [...el.children].map((c) => c.offsetLeft + c.offsetWidth), mask.clientWidth);
      if (k < 1) el.style.setProperty('--tp-shrink', k.toFixed(3));
    }
  };
  useLayoutEffect(() => {
    fit();
    // ([CUSTOM 2026-12-18] once the plate's fonts are in: measured in a fallback font the words are another width)
    const fonts = globalThis.document?.fonts;
    if (shrink && fonts && fonts.status !== 'loaded') fonts.ready.then(() => fit(), () => {});
  });
  inject(clip, unit);
  if (loop) inject(loop.clip, unit);
  const assets = data.get('assets');
  const urlOf = (sprite) => (art ? art(sprite) : uiUrl(assets, `${group}/${sprite}`));
  let still = null;
  try { if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) still = Math.min(2.8, clip.length * 0.85); } catch { /* ignore */ }
  const anim = (c, p, delay = 0, repeat = false) => (still != null
    ? `animation:${animName(c, p, unit)} ${c.length}s linear -${repeat ? 0 : still}s both paused`
    : `animation:${animName(c, p, unit)} ${c.length}s linear ${delay}s ${repeat ? 'infinite' : '1'} both`);
  const kids = new Map();
  for (const p of Object.keys(clip.nodes)) {
    if (!p) continue;
    const i = p.lastIndexOf('/');
    const parent = i < 0 ? '' : p.slice(0, i);
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(p);
  }
  const loopPath = (p) => {
    if (!loop) return null;
    const pre = `${loop.at}/`;
    return p.startsWith(pre) && loop.clip.tracks[p.slice(pre.length)] ? p.slice(pre.length) : null;
  };
  const node = (p) => {
    const nd = clip.nodes[p];
    if (!nd.size) return null;   // (a plain Transform — a UI particle emitter's — has no box to draw)
    const tr = clip.tracks[p];
    const b = boxOf(nd, unit);
    const st = [
      `width:${b.width}`, `height:${b.height}`, `left:${b.left}`, `top:${b.top}`,
      `transform-origin:${(nd.pivot[0] * 100).toFixed(2)}% ${((1 - nd.pivot[1]) * 100).toFixed(2)}%`,
      `transform:rotate(${(-(nd.rot || 0)).toFixed(3)}deg) scale(${nd.scale[0]},${nd.scale[1]})`,
    ];
    if (!nd.active) st.push('visibility:hidden');
    if (nd.color && nd.sprite == null && !nd.text && !nd.solid) st.push(`opacity:${nd.color[3]}`);
    if (nd.alpha != null && (!tr || tr.m_Alpha == null)) st.push(`opacity:${nd.alpha}`);
    if (nd.clip) st.push('overflow:hidden');
    // an additive material (mat_common_add, a ✓'s *_clear_add_*, the win plate's side glows mat_win_all_bg_side_disturb —
    // an opaque sprite, red on black) adds its light to what is under it: drawn plainly it would show as a dark box
    if (nd.material && /_add\b|_add_|side_disturb/.test(nd.material)) st.push('mix-blend-mode:plus-lighter');
    // (prefers-reduced-motion: held still on the clip's `still` frame — the plate with its words — instead of playing)
    const lp = loopPath(p);
    if (tr) st.push(anim(clip, p));
    else if (lp) st.push(anim(loop.clip, lp, loop.delay || 0, true));
    const url = nd.sprite ? urlOf(nd.sprite) : null;
    const c = nd.color || [1, 1, 1, 1];
    const rgbAnim = !!(tr && (tr['m_Color.r'] || tr['m_Color.g'] || tr['m_Color.b']));
    const tint = c[0] < 0.999 || c[1] < 0.999 || c[2] < 0.999 || rgbAnim;
    const fade = c[3] < 0.999 && (!tr || !tr['m_Color.a']);
    const rgbCss = `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
    let body = null;
    if (images && Object.hasOwn(images, p)) {
      // an Image the dialog fills at run time (a leader's portrait): that picture, or nothing
      if (images[p]) body = html`<img class="tplate__img tplate__img--fill" src=${images[p]} alt="" draggable="false" />`;
    } else if (nd.graphicOff) {
      // (its Image / Text is switched off in the prefab: nothing drawn, its children still are)
    } else if (url && nd.imageType === 'sliced' && tint && nd.spriteSize) {
      // nine masked pieces in the node's colour: each piece clips a copy of the whole sprite, scaled so the piece shows its
      // part (Unity's Sliced: the corners at their own size, the edges and the centre stretched)
      const [w, h] = nd.spriteSize;
      const [l, bo, r, t] = nd.border;
      const cols = [[0, l, `0`, `${f4(l * unit)}rem`], [l, w - l - r, `${f4(l * unit)}rem`, `calc(100% - ${f4((l + r) * unit)}rem)`], [w - r, r, `calc(100% - ${f4(r * unit)}rem)`, `${f4(r * unit)}rem`]];
      const rows = [[0, t, `0`, `${f4(t * unit)}rem`], [t, h - t - bo, `${f4(t * unit)}rem`, `calc(100% - ${f4((t + bo) * unit)}rem)`], [h - bo, bo, `calc(100% - ${f4(bo * unit)}rem)`, `${f4(bo * unit)}rem`]];
      const pieces = [];
      for (const [sy, sh, top, ph] of rows) {
        for (const [sx, sw, left, pw] of cols) {
          if (!(sw > 0) || !(sh > 0)) continue;
          const inner = [`position:absolute`, `left:${f4(-sx / sw * 100)}%`, `top:${f4(-sy / sh * 100)}%`, `width:${f4(w / sw * 100)}%`, `height:${f4(h / sh * 100)}%`,
            `background-color:currentColor`, `-webkit-mask:url("${url}") 0 0/100% 100% no-repeat`, `mask:url("${url}") 0 0/100% 100% no-repeat`];
          pieces.push(html`<i style=${`position:absolute;overflow:hidden;left:${left};top:${top};width:${pw};height:${ph}`}><i style=${inner.join(';')}></i></i>`);
        }
      }
      st.push(`color:${rgbCss}`);
      body = html`<i class="tplate__nine">${pieces}</i>`;
      if (fade) st.push(`opacity:${c[3]}`);
    } else if (url && nd.imageType === 'tiled' && tint) {
      const ts = `${f4((nd.spriteSize?.[0] || 32) * unit)}rem ${f4((nd.spriteSize?.[1] || 32) * unit)}rem`;
      st.push(`color:${rgbCss}`);
      body = html`<i class="tplate__tint" style=${[`-webkit-mask:url("${url}") 0 0/${ts} repeat`, `mask:url("${url}") 0 0/${ts} repeat`].join(';')}></i>`;
      if (fade) st.push(`opacity:${c[3]}`);
    } else if (url && nd.imageType === 'sliced') {
      // left / bottom / right / top px of the sprite → CSS top / right / bottom / left (a tinted one: its baked copy),
      // drawn by an inner box so the node's children keep the whole node as their parent rect
      const [l, bo, r, t] = nd.border;
      body = html`<i class="tplate__slice" style=${[`border-width:${f4(t * unit)}rem ${f4(r * unit)}rem ${f4(bo * unit)}rem ${f4(l * unit)}rem`,
        `border-image:url("${url}") ${t} ${r} ${bo} ${l} fill stretch`].join(';')}></i>`;
      if (c[3] < 0.999 && (!tr || !tr['m_Color.a'])) st.push(`opacity:${c[3]}`);
    } else if (url && nd.imageType === 'tiled') {
      st.push(`background:url("${url}") repeat`, `background-size:${f4((nd.spriteSize?.[0] || 32) * unit)}rem ${f4((nd.spriteSize?.[1] || 32) * unit)}rem`);
      if (c[3] < 0.999 && (!tr || !tr['m_Color.a'])) st.push(`opacity:${c[3]}`);
    } else if (url && tint && nd.texture) {
      // a picture (not a white shape) tinted: Unity multiplies its pixels by the colour — the picture, and over it the colour
      // multiplied in, cut to the sprite's shape (white leaves the picture as it is)
      st.push(`color:${rgbCss}`, 'isolation:isolate');
      body = html`<img class="tplate__img" src=${url} alt="" draggable="false" /><i class="tplate__tint tplate__mul" style=${[`-webkit-mask:url("${url}") center/100% 100% no-repeat`, `mask:url("${url}") center/100% 100% no-repeat`].join(';')}></i>`;
      if (fade) st.push(`opacity:${c[3]}`);
    } else if (url && tint) {
      // (an inner box carries the mask: on the node it would clip the node's children to the sprite too)
      st.push(`color:${rgbCss}`);
      body = html`<i class="tplate__tint" style=${[`-webkit-mask:url("${url}") center/100% 100% no-repeat`, `mask:url("${url}") center/100% 100% no-repeat`].join(';')}></i>`;
      if (!tr || !tr['m_Color.a']) st.push(`opacity:${c[3]}`);
    } else if (url) {
      body = html`<img class="tplate__img" src=${url} alt="" draggable="false" />`;
      if (c[3] < 0.999 && (!tr || !tr['m_Color.a'])) st.push(`opacity:${c[3]}`);
    } else if (nd.solid || (nd.sprite === 'sprite_white' && !url)) {
      st.push(`color:${rgbCss}`, 'background-color:currentColor');
      if (fade) st.push(`opacity:${c[3]}`);
    } else if (nd.text) {
      st.push(`font-size:${((nd.fontSize || 12) * unit).toFixed(4)}rem`, `color:${rgbCss}`);
      if (fade) st.push(`opacity:${c[3]}`);
      if (nd.align === 'left') st.push('justify-content:flex-start', 'text-align:left');
      else if (nd.align === 'right') st.push('justify-content:flex-end', 'text-align:right');
      if (nd.valign === 'top') st.push('align-items:flex-start');
      else if (nd.valign === 'bottom') st.push('align-items:flex-end');
      if (nd.font && FONTS[nd.font]) st.push(FONTS[nd.font]);
      // a ContentSizeFitter's preferred width: as wide as the words, from the node's own left edge (pivot x 0)
      if (nd.fitWidth) st.push('width:max-content');
      if (shrink) st.push(`font-size:calc(${((nd.fontSize || 12) * unit).toFixed(4)}rem * var(--tp-shrink, 1))`);
      body = texts && Object.hasOwn(texts, p) ? texts[p] : text;
    }
    const cls = `tplate__n${nd.text ? ' tplate__text' : ''}${p.endsWith('root_mask') ? ' tplate__mask' : ''}`;
    const act = actions && actions[p];
    if (act) {
      // a button of the dialog: its node takes the click (the plate itself lets every pointer through)
      return html`<button key=${p} type="button" class=${`${cls} tplate__act`} style=${st.join(';')} data-node=${p}
        aria-label=${act.label || null} onClick=${act.onClick}>${body}${(kids.get(p) || []).map(node)}</button>`;
    }
    return html`<div key=${p} class=${cls} style=${st.join(';')} data-node=${p} data-fitw=${nd.fitWidth ? '' : null} data-clip=${nd.clip ? '' : null}>${body}${(kids.get(p) || []).map(node)}</div>`;
  };
  const root = clip.nodes[''];
  const rootSt = fill ? ['position:absolute', 'inset:0'] : [`width:${f4(root.size[0] * unit)}rem`, `height:${f4(root.size[1] * unit)}rem`];
  if (clip.tracks['']) rootSt.push(anim(clip, ''));
  return html`<div class="tplate" ref=${rootRef} aria-hidden=${actions ? null : 'true'} style=${rootSt.join(';')}>
    ${(kids.get('') || []).map(node)}
  </div>`;
}
