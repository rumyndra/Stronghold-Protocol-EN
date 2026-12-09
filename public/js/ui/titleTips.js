// ui/titleTips.js — [CUSTOM 2026-11-27] (owner: "As for tooltips, I like the dark window with a green line on the left
// instead of the generic browser one. Is it feasible and practical to make that the style of all tooltips")
//
// Every native `title="…"` text in the app shown in the app's own tooltip box (components.js TooltipLayer: the dark box
// with the mint left line, top placement, flipped / clamped into the viewport, 120 ms delay) instead of the browser's.
// Installed once at boot (main.js); the ~290 `title=` call sites stay as they are.
//
// How: one set of delegated listeners on the document. When a MOUSE pointer enters an element, every element from it up
// to the root that carries a `title` attribute "lends" it for the length of the hover: the text moves to `data-sp-title`
// and `title` is removed, so the browser has nothing to show (the whole chain, because the browser would otherwise fall
// back to an ancestor's title). The nearest one's text (as the browser picks it: the nearest `title`, an empty one
// meaning "none") is shown after the delay. When the pointer leaves an element its title is put back exactly, so outside
// a hover the DOM is untouched and the accessible name / description from `title` is unchanged. While lent, an element
// whose only name was its title (no aria-label / aria-labelledby, no text) gets that text as aria-label, otherwise as
// aria-description; both are taken off again on return (only if still ours).
//   • Preact re-render during a hover: Preact writes `el.title = …` (a removed prop becomes title="") whenever the prop
//     changes. A MutationObserver (connected only while something is lent; attribute `title` + childList) takes the new
//     text into data-sp-title, removes `title` again and refreshes the box (or hides it when the text went empty);
//     a title that appears on an element under the pointer is lent too. An anchor removed from the page hides the box.
//   • <Tooltip> (components.js): its anchor carries data-tt-on while it has text. Inside one, the component's tooltip
//     wins: titles there are still lent (the native one never shows) but not shown by this module.
//   • Hidden on pointer leave, pointerdown (until the pointer leaves that element, like <Tooltip>), scroll, Escape
//     (TooltipLayer calls our hide), window blur.
//   • Disabled buttons: pointer events reach them in Chrome (pointerover fires), so their titles show here too.
//   • Touch / pen: nothing changes (only pointerType 'mouse' lends titles; touch shows no hover tooltips anyway).
//   • Not handled, left native: SVG elements (a `title` attribute on SVG shows nothing; an SVG <title> CHILD is a Preact-
//     owned node we must not remove — the few Icon title= uses keep the browser's tooltip), <iframe> (its title is its
//     accessible name, never a tooltip), anything inside the tooltip box itself.
//   • Cost: per pointerover (an element boundary crossed, not per move) one walk up the ancestors; over the battle canvas
//     that is one walk when the pointer enters it. Nothing runs per frame.

import { openTip, updateTip, closeTip, activeTipId } from './components.js';

const XHTML = 'http://www.w3.org/1999/xhtml';
export const TITLE_DATA = 'data-sp-title';
export const TITLE_DELAY_MS = 120;

/** May this element's title be lent (shown in our box)? @param {any} el */
export function canLend(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.namespaceURI && el.namespaceURI !== XHTML) return false; // SVG / MathML
  const tag = String(el.tagName || '').toUpperCase();
  return tag !== 'IFRAME' && tag !== 'FRAME';
}

/** The accessible attribute a lent title is copied to, or null when the element names / describes itself already. @param {any} el */
function ariaFor(el, text) {
  if (!text) return null;
  const has = (a) => el.hasAttribute(a);
  const own = String(el.textContent || '').trim();
  if (!has('aria-label') && !has('aria-labelledby') && !own) return 'aria-label';
  const name = el.getAttribute('aria-label') ?? own; // no description that only repeats the name (设置 · 设置)
  if (!has('aria-description') && !has('aria-describedby') && String(text).trim() !== String(name).trim()) return 'aria-description';
  return null;
}

/**
 * The logic on a document (the app's, or a fake one in tests). Returns a handle with destroy() and a few read-outs.
 * @param {{ doc: any, win: any, delay?: number, open?: typeof openTip, update?: typeof updateTip, close?: typeof closeTip,
 *   active?: typeof activeTipId, MO?: any, setTimer?: (fn: () => void, ms: number) => any, clearTimer?: (t: any) => void }} env
 */
export function createTitleTips({ doc, win, delay = TITLE_DELAY_MS, open = openTip, update = updateTip, close = closeTip, active = activeTipId,
  MO = win?.MutationObserver, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t) }) {
  /** @type {Map<any, { text: string, aria: string|null, ariaVal: string|null }>} lent elements */
  const lent = new Map();
  let target = null;      // the element under the mouse (last pointerover)
  let anchor = null;      // the nearest titled element of `target` (whose text is shown)
  let inComp = false;     // `target` is inside a <Tooltip> anchor with text
  let suppressed = null;  // the anchor a click / scroll / Escape hid the box for (until the pointer leaves it)
  let timer = null;
  let shownId = null;     // our tooltip's id in the layer
  let shownText = null;
  const observer = MO ? new MO((records) => onMutations(records)) : null;
  let observing = false;

  const observe = () => {
    if (!observer) return;
    if (lent.size && !observing) { observer.observe(doc.documentElement || doc, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] }); observing = true; }
    else if (!lent.size && observing) { observer.disconnect(); observing = false; }
  };
  /** Our own attribute writes: first take what the page did before them, then drop the records they made. */
  const own = (fn) => {
    if (observer && observing) { const pending = observer.takeRecords(); if (pending.length) onMutations(pending, true); }
    fn();
    if (observer && observing) observer.takeRecords();
  };

  function lend(el) {
    const text = el.getAttribute('title') ?? '';
    const aria = ariaFor(el, text);
    el.setAttribute(TITLE_DATA, text);
    el.removeAttribute('title');
    if (aria) el.setAttribute(aria, text);
    lent.set(el, { text, aria, ariaVal: aria ? text : null });
  }
  /** A new title text on a lent element (the page re-rendered it). */
  function retext(el, text) {
    const info = lent.get(el);
    el.setAttribute(TITLE_DATA, text);
    el.removeAttribute('title');
    if (info.aria && el.getAttribute(info.aria) === info.ariaVal) {
      if (text) { el.setAttribute(info.aria, text); info.ariaVal = text; } else { el.removeAttribute(info.aria); info.aria = null; info.ariaVal = null; }
    } else if (!info.aria) {
      const aria = ariaFor(el, text);
      if (aria) { el.setAttribute(aria, text); info.aria = aria; info.ariaVal = text; }
    }
    info.text = text;
  }
  function giveBack(el) {
    const info = lent.get(el);
    lent.delete(el);
    if (!info) return;
    if (info.aria && el.getAttribute(info.aria) === info.ariaVal) el.removeAttribute(info.aria);
    el.removeAttribute(TITLE_DATA);
    if (!el.hasAttribute('title')) el.setAttribute('title', info.text);
  }

  function hideOurs() {
    clearTimer(timer); timer = null;
    if (shownId != null) close(shownId);
    shownId = null; shownText = null;
  }
  const textOf = (el) => (el && lent.has(el) ? lent.get(el).text : '');
  function schedule() {
    clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      const el = anchor;
      const text = textOf(el);
      if (!el || !el.isConnected || !text || inComp || suppressed === el) return;
      const rect = el.getBoundingClientRect();
      if (!rect || (rect.width <= 0 && rect.height <= 0)) return;
      shownText = text;
      shownId = open({ anchor: el, content: text, rect, placement: 'top', hide: () => { suppressed = anchor; hideOurs(); } });
    }, delay);
  }

  /** The pointer is over `t` (or the page changed under it: `force` re-reads the texts). */
  function point(t, force = false) {
    while (t && t.nodeType !== 1) t = t.parentNode;
    target = t;
    const chain = [];
    let comp = false;
    let inBox = false;
    for (let n = t; n && n.nodeType === 1; n = n.parentElement) {
      if (n.classList?.contains('tooltip')) inBox = true;
      if (n.classList?.contains('tt-anchor') && n.hasAttribute('data-tt-on')) comp = true;
      if (canLend(n) && (lent.has(n) || n.hasAttribute('title'))) chain.push(n);
    }
    own(() => {
      for (const el of [...lent.keys()]) if (!chain.includes(el)) giveBack(el);
      for (const el of chain) if (!lent.has(el)) lend(el);
    });
    observe();
    const next = inBox ? null : chain[0] || null;
    if (next !== anchor) {
      hideOurs();
      suppressed = null;
      anchor = next;
      inComp = comp;
      if (anchor && textOf(anchor) && !inComp) schedule();
      return;
    }
    if (comp !== inComp) {
      inComp = comp;
      if (inComp) hideOurs();
      else if (anchor && textOf(anchor) && suppressed !== anchor) schedule();
      return;
    }
    if (!force || !anchor) return;
    const text = textOf(anchor);
    if (shownId != null && shownId === active()) {
      if (!text) hideOurs();
      else if (text !== shownText) { shownText = text; update(shownId, text); }
    } else if (shownId == null && timer == null && text && !inComp && suppressed !== anchor) schedule();
  }

  function leaveAll() {
    hideOurs();
    own(() => { for (const el of [...lent.keys()]) giveBack(el); });
    observe();
    target = null; anchor = null; inComp = false; suppressed = null;
  }

  function onMutations(records, inner = false) {
    let touched = false;
    let removed = false;
    for (const r of records) {
      if (r.type === 'childList') { if (r.removedNodes?.length) removed = true; continue; }
      const el = r.target;
      if (r.attributeName !== 'title' || !el.hasAttribute('title')) continue; // our own removal
      if (lent.has(el)) { retext(el, el.getAttribute('title') ?? ''); touched = true; }
      else if (target && canLend(el) && el.contains?.(target)) touched = true; // a new title under the pointer: point() lends it
    }
    if (removed) {
      for (const el of [...lent.keys()]) if (!el.isConnected) { giveBack(el); touched = true; }
      if (anchor && !anchor.isConnected) { hideOurs(); anchor = null; touched = true; }
      if (target && !target.isConnected) target = null;
    }
    if (inner) return;
    if (touched && target) point(target, true);
    observe();
  }

  const onOver = (e) => {
    if (e.pointerType !== 'mouse') return;
    point(e.target);
  };
  const onOut = (e) => {
    if (e.pointerType !== 'mouse') return;
    if (!e.relatedTarget) leaveAll(); // left the window
  };
  const onDown = () => { if (anchor) suppressed = anchor; hideOurs(); };
  const onScroll = () => { if (shownId == null && timer == null) return; if (anchor) suppressed = anchor; hideOurs(); };
  const onKey = (e) => { if (e.key === 'Escape' && (shownId != null || timer != null)) { if (anchor) suppressed = anchor; hideOurs(); } };
  const onBlur = () => leaveAll();
  const cap = { capture: true, passive: true };
  doc.addEventListener('pointerover', onOver, cap);
  doc.addEventListener('pointerout', onOut, cap);
  doc.addEventListener('pointerdown', onDown, cap);
  doc.addEventListener('scroll', onScroll, cap);
  doc.addEventListener('keydown', onKey, true);
  win?.addEventListener?.('blur', onBlur);

  return {
    destroy() {
      leaveAll();
      doc.removeEventListener('pointerover', onOver, cap);
      doc.removeEventListener('pointerout', onOut, cap);
      doc.removeEventListener('pointerdown', onDown, cap);
      doc.removeEventListener('scroll', onScroll, cap);
      doc.removeEventListener('keydown', onKey, true);
      win?.removeEventListener?.('blur', onBlur);
      observer?.disconnect();
    },
    get anchor() { return anchor; },
    get lentCount() { return lent.size; },
    get shown() { return shownId != null ? shownText : null; },
  };
}

let installed = null;
/** Installs it once on the page (main.js boot). */
export function installTitleTips(doc = globalThis.document, win = globalThis.window) {
  if (installed || !doc) return installed;
  installed = createTitleTips({ doc, win });
  return installed;
}
