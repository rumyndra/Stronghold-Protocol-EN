// ui/cardDrag.js — [CUSTOM] (owner's request 2026-11-20) a floating card (the alliance popup) moved by dragging it: a press
// that travels past a few pixels moves the card with the pointer (CSS `translate`, kept for as long as the card is up)
// and swallows the click it would end in, so dragging off a member portrait does not also open that member.

const SLOP = 5;   // px a press may wander and still be a tap

/**
 * pointerdown handler for a draggable card (bind it on the card's root).
 * @param {PointerEvent} e
 */
export function onCardDragStart(e) {
  if (e.button !== 0 || !e.isPrimary) return;
  const el = /** @type {HTMLElement} */ (e.currentTarget);
  if (!el || /** @type {HTMLElement} */ (e.target).closest?.('[data-nodrag], input, textarea, select')) return;
  const sx = e.clientX, sy = e.clientY;
  const base = el._cardDrag || (el._cardDrag = { x: 0, y: 0 });
  const r0 = el.getBoundingClientRect();
  let moved = false, dx = 0, dy = 0;
  // the card stays on screen: at most this far in each direction from where the drag began
  const lim = { l: -r0.left, r: innerWidth - r0.right, t: -r0.top, b: innerHeight - r0.bottom };
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    dx = Math.max(lim.l, Math.min(lim.r, ev.clientX - sx));
    dy = Math.max(lim.t, Math.min(lim.b, ev.clientY - sy));
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < SLOP) return;
    if (!moved) { moved = true; el.classList.add('is-dragging'); }
    el.style.translate = `${base.x + dx}px ${base.y + dy}px`;
  };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    if (!moved) return;
    base.x += dx; base.y += dy;
    el.classList.remove('is-dragging');
    const swallow = (ce) => { ce.stopPropagation(); ce.preventDefault(); };
    el.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => el.removeEventListener('click', swallow, { capture: true }), 0);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
}
