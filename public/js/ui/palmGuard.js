// ui/palmGuard.js — [CUSTOM 2026-11-26] (owner: "add a accidental touch if possible, where putting hand across the screen
// won't trigger may actions a lot of times") 设置「防误触」: palm / accidental-touch rejection on touch screens.
//
// One capture-phase filter on the window (installed once at boot, main.js), ahead of every other listener, so it covers
// the DOM UI and the battle field's canvas alike. Only finger contacts (pointerType 'touch') are judged; a mouse or a pen
// is never touched. A contact is REJECTED — its pointer events and the click / compatibility mouse events it would make
// never reach the page — when:
//   • it makes more than MAX_TOUCHES (2) fingers down at once (a hand lying on the screen; two-finger gestures stay),
//   • its contact area is very large (PointerEvent width / height, the browser's Touch radius × 2, ≥ LARGE_PX CSS px:
//     a palm or the side of a hand; a fingertip is ~20–60), on landing or as it spreads while held,
//   • it lands while a palm is down, or within COOLDOWN_MS of the last palm contact lifting (a hand lifting unevenly /
//     bouncing),
//   • it is the BURST_COUNTth landing within BURST_MS (a hand brushing across the screen: many brief contacts, each one
//     on its own; ≥ 12 taps a second — fast play with two thumbs stays under it).
// Any of these puts the guard in "palm" mode: every contact then down is rejected too, until all fingers lift. A contact
// that was already let through (the first finger of a hand) gets a synthetic `pointercancel` at its target, so a drag or
// a press it began is called off rather than finished; its later events (move, up, the click) are swallowed. The field
// acts on pointerdown, so a first finger can still pick one tile before the rest of the hand lands — one action, never
// a burst of them. [ASSUMED] the thresholds: no official source; tuned so two-finger use and fast normal taps pass.

export const PALM_TUNE = Object.freeze({
  /** most fingers down at once that are still allowed (2: pinch / two-finger pan stay) */
  maxTouches: 2,
  /** contact width or height (CSS px) from which a contact counts as a palm */
  largePx: 110,
  /** landings within burstMs that make a burst (the burstCount-th is rejected) */
  burstCount: 5,
  burstMs: 400,
  /** after a palm's last contact lifts, new contacts are rejected for this long (ms) */
  cooldownMs: 250,
  /** after a rejected contact lifts, its click / compatibility mouse events are swallowed for this long (ms) */
  clickBlockMs: 700,
});

/**
 * The filter's logic, free of the DOM (unit-tested with synthetic contacts). Times are ms, positions / sizes CSS px.
 * @param {Partial<typeof PALM_TUNE>} [tune]
 */
export function createPalmFilter(tune = {}) {
  const k = { ...PALM_TUNE, ...tune };
  /** @type {Map<any, { rejected: boolean }>} */
  const contacts = new Map();
  let palm = false;
  let palmEndAt = -Infinity;
  let clickBlockUntil = -Infinity;
  /** @type {number[]} landing times within burstMs */
  let downs = [];

  /** Palm mode: every contact down now is rejected; the ones let through so far are returned (to be cancelled). */
  function enterPalm() {
    palm = true;
    const cancel = [];
    for (const [id, c] of contacts) if (!c.rejected) { c.rejected = true; cancel.push(id); }
    return cancel;
  }

  return {
    /**
     * A finger lands.
     * @param {any} id @param {number} size max(width, height) of the contact (0 / 1 = unknown) @param {number} t
     * @param {boolean} [primary] the browser's isPrimary: no other finger is down — any contact still listed is stale
     * @returns {{ allow: boolean, cancel: any[], why: string|null }}
     */
    down(id, size, t, primary = false) {
      contacts.delete(id);   // (a stale entry: its up never came)
      // (an up the page never saw must not leave the guard counting a finger — or a palm — for good)
      if (primary && contacts.size) { contacts.clear(); palm = false; }
      downs = downs.filter((d) => t - d < k.burstMs);
      downs.push(t);
      const why = palm ? 'palm'
        : t - palmEndAt < k.cooldownMs ? 'cooldown'
          : contacts.size + 1 > k.maxTouches ? 'touches'
            : size >= k.largePx ? 'large'
              : downs.length >= k.burstCount ? 'burst' : null;
      if (why) {
        const cancel = enterPalm();
        contacts.set(id, { rejected: true });
        return { allow: false, cancel, why };
      }
      contacts.set(id, { rejected: false });
      clickBlockUntil = -Infinity;   // a finger let through: its own click must pass
      return { allow: true, cancel: [], why: null };
    },
    /**
     * A finger moves (its contact may have spread into a palm).
     * @returns {{ allow: boolean, cancel: any[] }}
     */
    move(id, size, t) {
      void t;
      const c = contacts.get(id);
      if (!c) return { allow: true, cancel: [] };
      if (c.rejected) return { allow: false, cancel: [] };
      if (size >= k.largePx) return { allow: false, cancel: enterPalm() };
      return { allow: true, cancel: [] };
    },
    /**
     * A finger lifts (or the browser cancelled it).
     * @returns {boolean} let its up / cancel through
     */
    up(id, t) {
      const c = contacts.get(id);
      contacts.delete(id);
      if (c?.rejected) clickBlockUntil = t + k.clickBlockMs;
      if (palm && contacts.size === 0) { palm = false; palmEndAt = t; }
      return !c?.rejected;
    },
    /** Swallow a click / compatibility mouse event now (it comes from a rejected contact). */
    blocksClick(t) { return palm || t < clickBlockUntil; },
    /** A contact that is being rejected. */
    isRejected(id) { return !!contacts.get(id)?.rejected; },
    get palm() { return palm; },
    get size() { return contacts.size; },
    /** Forget every contact (the page was hidden: its ups may never come). */
    reset() { contacts.clear(); palm = false; downs = []; clickBlockUntil = -Infinity; },
  };
}

let enabled = true;
/** 设置「防误触」 on / off (ui/settings.js; default on). Off: every event passes as before. */
export function setPalmGuardEnabled(on) { enabled = on !== false; }
export const palmGuardEnabled = () => enabled;

const CLICKISH = ['click', 'dblclick', 'auxclick', 'contextmenu', 'mousedown', 'mouseup'];

/**
 * Install the filter on `win` (capture phase: install it before any other window listener). Returns the uninstaller.
 * @param {any} [win] window
 * @param {{ tune?: Partial<typeof PALM_TUNE>, now?: () => number }} [o]
 */
export function installPalmGuard(win = globalThis, o = {}) {
  if (!win || typeof win.addEventListener !== 'function') return () => {};
  if (win.__spPalmGuard) return win.__spPalmGuard;
  const filter = createPalmFilter(o.tune);
  const now = o.now || (() => (win.performance || globalThis.performance).now());
  /** the events this guard dispatched itself (they pass) */
  const own = new WeakSet();
  /** target and last point of each contact let through, for its synthetic cancel */
  const live = new Map();
  const size = (e) => Math.max(+e.width || 0, +e.height || 0);
  const swallow = (e) => {
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  };
  const cancelLive = (ids) => {
    for (const id of ids) {
      const at = live.get(id);
      live.delete(id);
      const target = at?.target?.isConnected === false ? win.document : at?.target;
      if (!target || typeof target.dispatchEvent !== 'function') continue;
      try {
        const Ctor = win.PointerEvent || win.MouseEvent || win.Event;
        const ev = new Ctor('pointercancel', { bubbles: true, composed: true, cancelable: false, pointerId: id, pointerType: 'touch',
          isPrimary: !!at.primary, clientX: at.x, clientY: at.y });
        own.add(ev);
        target.dispatchEvent(ev);
      } catch { /* best effort: the contact's later events are swallowed either way */ }
    }
  };
  const judged = (e) => enabled && e.pointerType === 'touch' && !own.has(e);

  const onDown = (e) => {
    if (!judged(e)) return;
    const r = filter.down(e.pointerId, size(e), now(), e.isPrimary === true);
    cancelLive(r.cancel);
    if (!r.allow) { swallow(e); return; }
    live.set(e.pointerId, { target: e.target, x: e.clientX, y: e.clientY, primary: e.isPrimary });
  };
  const onMove = (e) => {
    if (!judged(e)) return;
    const r = filter.move(e.pointerId, size(e), now());
    const at = live.get(e.pointerId);
    if (at) { at.x = e.clientX; at.y = e.clientY; }
    cancelLive(r.cancel);
    if (!r.allow) swallow(e);
  };
  const onUp = (e) => {
    if (!judged(e)) return;
    live.delete(e.pointerId);
    if (!filter.up(e.pointerId, now())) swallow(e);
  };
  const onClickish = (e) => {
    if (!enabled || own.has(e)) return;
    // a real mouse / pen click passes (a touch's click is pointerType 'touch' in Chromium; compatibility mouse events
    // carry none — they only follow a touch, so the block window decides)
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') return;
    if (filter.blocksClick(now())) swallow(e);
  };
  // (cancelling touchend stops the browser making the click and the compatibility mouse events at all; not stopped:
  // audio.js unlocks on it)
  const onTouchEnd = (e) => { if (enabled && e.cancelable && filter.blocksClick(now())) e.preventDefault(); };
  const onHidden = () => { filter.reset(); live.clear(); };
  const onVis = () => { if (win.document?.visibilityState === 'hidden') onHidden(); };

  const cap = { capture: true };
  const pairs = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp], ...CLICKISH.map((n) => [n, onClickish])];
  for (const [n, fn] of pairs) win.addEventListener(n, fn, cap);
  win.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });
  win.addEventListener('blur', onHidden);
  win.document?.addEventListener?.('visibilitychange', onVis);
  const uninstall = () => {
    for (const [n, fn] of pairs) win.removeEventListener(n, fn, cap);
    win.removeEventListener('touchend', onTouchEnd, { capture: true });
    win.removeEventListener('blur', onHidden);
    win.document?.removeEventListener?.('visibilitychange', onVis);
    if (win.__spPalmGuard === uninstall) delete win.__spPalmGuard;
  };
  uninstall.filter = filter;
  win.__spPalmGuard = uninstall;
  return uninstall;
}
