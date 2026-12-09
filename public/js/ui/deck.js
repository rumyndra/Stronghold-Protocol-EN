// The card view's shared pieces (screens/loadout.js 干员调配 and the 自选编队 picker, screens/diy.js): the tier group's tall
// marker and the sideways deck's scrolling — a mouse drag, the wheel's eased glide — and the cards' left column fitted to
// the deck's height. Styles: css/screens/loadout.css (.lo-deck, .lo-tmark, .lo-op__rail).

import { useEffect, useLayoutEffect, useRef } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { Img } from './gameComponents.js';
import { uiUrl } from './assetUrls.js';
import { reducedMotion } from './device.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

/**
 * A tier group's tall marker: the official shopLevelSprite/shop_level_tag_N (it carries 'NO.', the numeral and the
 * event's own vertical line) or, without that art, the CSS marker (NO. and the Roman numeral); the group's count below.
 */
export function TierMark({ m, tier, count }) {
  return html`<div class=${cx('lo-tmark', `tier--${tier}`)} aria-hidden="true">
    <${Img} src=${uiUrl(m, `shopLevelSprite/shop_level_tag_${tier}`)} class="lo-tmark__art"
      fallback=${html`<span class="lo-tmark__css"><span class="lo-tmark__no">NO.</span><b class="lo-tmark__n">${ROMAN[tier]}</b></span>`} />
    <span class="lo-tmark__cnt num">${count}</span>
  </div>`;
}

/**
 * Mouse drag scrolls the sideways deck (a desktop has no swipe): past a few pixels the press becomes a drag and the click
 * that ends it is swallowed, so a card is not picked by letting go. Touch and pen keep the browser's own scrolling.
 */
function useDragScroll() {
  const drag = useRef(null), swallow = useRef(false);
  const end = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    e.currentTarget.classList.remove('is-dragging');
    swallow.current = true;
    setTimeout(() => { swallow.current = false; }, 0);
  };
  return {
    onPointerDown: (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.target?.closest?.('select, input, textarea, .lo-op__quick--cult')) return;
      drag.current = { id: e.pointerId, x: e.clientX, left: e.currentTarget.scrollLeft, moved: false };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x;
      if (!d.moved) {
        if (Math.abs(dx) < 6) return;
        d.moved = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        e.currentTarget.classList.add('is-dragging');
      }
      e.currentTarget.scrollLeft = d.left - dx;
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture: (e) => { if (swallow.current) { swallow.current = false; e.stopPropagation(); e.preventDefault(); } },
  };
}

/**
 * The deck element's behaviour, as props to spread on it: the mouse drag; [CUSTOM 2026-11-23] (owner: "when scrolling
 * cards with scroll wheel, make it have a smooth animation instead of jumping") a vertical wheel step moves a target one
 * card column on and the deck eases sideways to it frame by frame (a step during the ease moves the target on, a drag
 * takes over); the cards'
 * left column — seven equal places as large as the column allows: one column measured, --q / --rail set on the deck (a
 * container query on each card cost about a second a draw). `active`: the deck holds cards (re-measures when it changes).
 */
export function useDeckScroll(deckRef, active) {
  const dragScroll = useDragScroll();
  const glide = useRef({ target: 0, raf: 0 });
  useEffect(() => () => cancelAnimationFrame(glide.current.raf), []);
  // (a layout effect: measured before the first paint — owner: "theres like a few frames where its a different height,
  // and it jumps at the end"; the plain effect drew the opening frames at the CSS default and resized them after)
  useLayoutEffect(() => {
    const el = deckRef.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    // (the column's width follows: the places fill its height — owner: "i still see empty space at the bottom")
    const fit = () => {
      const r = el.querySelector('.lo-op__rail');
      if (!r || !r.clientHeight) return;
      const gap = parseFloat(getComputedStyle(r).rowGap) || 0;
      const q = Math.floor((r.clientHeight - 6 * gap - 2 * (gap + 1)) / 7);   // 6 gaps; each line: its padding + 1 px
      if (q > 0) { el.style.setProperty('--q', `${q}px`); el.style.setProperty('--rail', `${q}px`); }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [active]);
  // [CUSTOM 2026-11-23] (owner: "in cards view, make it so that one scroll animates a scroll for one card position"; then
  // "each scroll should always scroll the same amount, tier markers dont change it"; "make each scroll move a little bit
  // more than a card … kind of like in list mode") a wheel notch eases the same distance every time, a card column and a
  // quarter (a card's width and the column gap × 1.25 [ASSUMED] the quarter), not snapped to the cards — as the list's
  // own wheel scroll; a touchpad's small deltas add up to a notch
  const acc = useRef(0);
  const pitch = (el) => {
    const card = el.querySelector('.lo-tgrid > *');
    const grid = card?.parentElement;
    const gap = grid ? parseFloat(getComputedStyle(grid).columnGap) || 0 : 0;
    return card ? card.getBoundingClientRect().width + gap : el.clientWidth / 4;
  };
  const onWheel = (e) => {
    const el = e.currentTarget;
    if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    if (e.target?.closest?.('select')) return;
    e.preventDefault();
    const d = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? el.clientWidth : 1);
    // a mouse notch (|d| ≥ 50: 100–120 px, less on a scaled screen) is one step; a touchpad's small deltas add up to 100
    // [ASSUMED] the sizes
    if (Math.sign(d) !== Math.sign(acc.current)) acc.current = 0;
    acc.current = Math.abs(d) >= 50 ? d : acc.current + d;
    if (Math.abs(acc.current) < (Math.abs(d) >= 50 ? 50 : 100)) return;
    const dir = Math.sign(acc.current);
    acc.current = 0;
    const g = glide.current;
    const from = g.raf ? g.target : el.scrollLeft;
    const to = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, from + dir * pitch(el) * 1.25));
    if (reducedMotion()) { el.scrollLeft = to; return; }
    g.target = to;
    if (g.raf) return;
    const tick = () => {
      const left = g.target - el.scrollLeft;
      if (Math.abs(left) < 0.5 || !el.isConnected) { if (el.isConnected) el.scrollLeft = g.target; g.raf = 0; return; }
      // (at least a pixel a frame: scrollLeft keeps whole pixels, and a smaller step stalled short of the target)
      el.scrollLeft += Math.abs(left * 0.2) >= 1 ? left * 0.2 : Math.sign(left) * Math.min(1, Math.abs(left));
      g.raf = requestAnimationFrame(tick);
    };
    g.raf = requestAnimationFrame(tick);
  };
  const stopGlide = () => { cancelAnimationFrame(glide.current.raf); glide.current.raf = 0; };
  return { ...dragScroll, onWheel, onPointerDown: (e) => { stopGlide(); dragScroll.onPointerDown(e); } };
}
