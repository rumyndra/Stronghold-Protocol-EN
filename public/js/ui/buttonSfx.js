// ui/buttonSfx.js — [CUSTOM 2026-11-27] (owner: "make button presses have audio feedback in the menus")
//
// One delegated listener (installed once at boot, main.js; mirrored by the dev mock) plays a short UI sound
// (data/assets.json audio.sfx.ui, through audio.sfx, so the 音效 volume / mute settings apply by themselves) when a
// menu control is ACTIVATED — a trusted `click` (a pointer tap / click, or Enter / Space on a focused control) on it, or
// a trusted `change` of a <select>. Never on pointerdown, so a drag that is called off, a scroll and a palm the guard
// rejects stay silent; keyboard shortcuts (no click on a control) and programmatic el.click() (untrusted) too.
//
// Controls: <button>, <summary>, <a href>, <input type=button|submit|reset|image|checkbox|radio>, <select> (on change),
// [role=button|tab|menuitem(checkbox|radio)|switch|checkbox|radio|option|link]. Not sliders (input type=range: a drag
// would rattle), text fields, the battle canvas / .gm__field, contenteditable.
//
// Sound (pickButtonSfx; the first rule that fits):
//   1. data-sfx on the control or an ancestor: "none" = silent (an opt-out for a whole panel or one control), any other
//      value = that sfx.ui name (data-sfx="back" on a cancel button the classes do not tell).
//   2. disabled (disabled, aria-disabled="true", .is-disabled) → nothing (no 'error': the handlers that refuse a tap
//      toast and ring 'error' themselves — two would spam).
//   3. role=tab → 'tab'.
//   4. back / close / cancel / exit (a class token …__close, x-back, …__cancel, …__exit …; data-testid …-close / -back /
//      -cancel; a button whose whole label is 关闭 / 返回 / 取消 / 返回标题, in the language shown — not a switch / radio,
//      whose 关闭 means "Off") → 'back'.
//   5. primary / confirm (.btn--primary — Button variant 'primary' —, .sbtn--primary, a class token …-start / …-go /
//      …__confirm / …__ok / …__submit, a label that is only 确认 / 完成, input type=submit) → 'confirm'.
//   6. anything else → 'click'.
//
// No doubling: a press whose own handler already gives it a sound gets no click. Counted as "its own sound":
//   • any audio.sfx played while an input event (pointerdown … click / keydown / change) is being dispatched, from the
//     press's pointerdown (or keydown) through the click — game.js's 'click' / 'pick' / 'error' taps, the band draft's
//     'tab', … (audio.js calls our hook; window.event tells "inside an input event" from a phase / timer sound);
//   • claimButtonSfx(): gameActions.act() calls it when the intent will ring its own sound (buy / sell / refresh /
//     freeze / levelup / ready / pause / …), which plays only after the server answers.
//   The decision waits for the click to finish dispatching (a 0 ms timer), so the handlers have run by then.
// Not sounded either: a click a capture-phase listener swallowed before it reached the control (ui/palmGuard.js —
// installed first, it stops it before this listener —, ui/device.js's long-press release, ui/cardDrag.js's drag end).
// Volume: BUTTON_SFX_VOLUME (modest, the level game.js uses for its own taps). Repeats closer than MIN_GAP_MS merge.

import { audio as appAudio } from '../audio.js';
import { t } from '../../../shared/i18n.js';

/** UI sound volume of a button press (audio.sfx's 0..1, × the 音效 setting) */
export const BUTTON_SFX_VOLUME = 0.5;
/** two presses closer than this (ms) ring once (a double click, a label forwarding its click) */
export const MIN_GAP_MS = 40;

const CONTROL_ROLES = new Set(['button', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'switch', 'checkbox', 'radio', 'option', 'link']);
const INPUT_TYPES = new Set(['button', 'submit', 'reset', 'image', 'checkbox', 'radio']);
/** events during which an audio.sfx call is the press's own sound */
const INPUT_EVENTS = new Set(['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'keydown', 'keyup', 'touchstart', 'touchend', 'change', 'input', 'contextmenu']);
const BACK_CLASS = /(?:^|__|[a-z0-9]-)(?:close|back|cancel|dismiss|exit)$/i;
const BACK_TESTID = /(?:^|[-_])(?:close|back|cancel)$/i;
const CONFIRM_CLASS = /(?:^|__|[a-z0-9]-)(?:start|go|confirm|ok|submit)$/i;
const PRIMARY_CLASS = new Set(['btn--primary', 'sbtn--primary']);
/** roles whose label is a state (a switch's '关闭' is "Off"), never an action word */
const STATE_ROLES = new Set(['switch', 'checkbox', 'radio', 'menuitemcheckbox', 'menuitemradio', 'option']);
/** the label (aria-label, else the text) of a button that only says one of these words, in the language shown */
const backWords = () => new Set(['关闭', '返回', '取消', '返回标题', t('关闭'), t('返回'), t('取消'), t('返回标题')]); // i18n-ignore (the source-language labels, matched as well as their translations)
const confirmWords = () => new Set(['确认', '完成', t('确认'), t('完成')]); // i18n-ignore (the source-language labels, matched as well as their translations)
const labelOf = (el) => String(attr(el, 'aria-label') || el?.textContent || '').trim();

const tagOf = (el) => String(el?.tagName || '').toUpperCase();
const attr = (el, a) => (typeof el?.getAttribute === 'function' ? el.getAttribute(a) : null);
const classes = (el) => {
  const c = attr(el, 'class') ?? (typeof el?.className === 'string' ? el.className : '');
  return String(c || '').split(/\s+/).filter(Boolean);
};
const parentOf = (el) => el?.parentElement ?? null;

/** Is this element a control whose activation sounds? @param {any} el */
export function isControl(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = tagOf(el);
  if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'SELECT') return true;
  if (tag === 'A') return attr(el, 'href') != null;
  if (tag === 'INPUT') return INPUT_TYPES.has(String(attr(el, 'type') || 'text').toLowerCase());
  return CONTROL_ROLES.has(String(attr(el, 'role') || '').toLowerCase());
}

/** A zone whose taps are gameplay / typing, never a menu press. @param {any} el */
const isSilentZone = (el) => {
  const tag = tagOf(el);
  if (tag === 'CANVAS' || tag === 'TEXTAREA') return true;
  if (tag === 'INPUT' && !INPUT_TYPES.has(String(attr(el, 'type') || 'text').toLowerCase())) return true;
  const ce = attr(el, 'contenteditable');
  if (ce === '' || ce === 'true') return true;
  return classes(el).includes('gm__field');
};

/**
 * The control an event target belongs to (the nearest one up the tree), or null (none, or the target is on the field
 * canvas / in a text field). A text node target is taken from its parent.
 * @param {any} target
 */
export function controlOf(target) {
  let el = target?.nodeType === 1 ? target : target?.parentElement ?? null;
  for (; el; el = parentOf(el)) {
    if (isSilentZone(el)) return null;
    if (isControl(el)) return el;
  }
  return null;
}

/** Is the control disabled (natively, by ARIA, or by the app's .is-disabled look)? @param {any} el */
export function isDisabledControl(el) {
  if (!el) return false;
  if (el.disabled === true || attr(el, 'disabled') != null) return true;
  if (String(attr(el, 'aria-disabled') || '') === 'true') return true;
  return classes(el).includes('is-disabled');
}

/**
 * The sound a control's activation plays (sfx.ui name), or null for none. See the header for the rules.
 * @param {any} el the control (controlOf)
 * @returns {string|null}
 */
export function pickButtonSfx(el) {
  if (!el) return null;
  for (let n = el; n; n = parentOf(n)) {
    const v = attr(n, 'data-sfx');
    if (v != null && v !== '') {
      if (v === 'none') return null;
      return isDisabledControl(el) ? null : v;
    }
    if (isSilentZone(n)) return null;
  }
  if (isDisabledControl(el)) return null;
  const role = String(attr(el, 'role') || '').toLowerCase();
  if (role === 'tab') return 'tab';
  const cls = classes(el);
  const label = STATE_ROLES.has(role) ? '' : labelOf(el);
  if (cls.some((c) => BACK_CLASS.test(c)) || BACK_TESTID.test(String(attr(el, 'data-testid') || ''))
    || (label && backWords().has(label))) return 'back';
  if (cls.some((c) => PRIMARY_CLASS.has(c) || CONFIRM_CLASS.test(c)) || (label && confirmWords().has(label))) return 'confirm';
  if (tagOf(el) === 'INPUT' && String(attr(el, 'type') || '').toLowerCase() === 'submit') return 'confirm';
  return 'click';
}

/**
 * The sound an event plays, or null: a trusted click on a control (not a <select>: it sounds on change), or a trusted
 * change of a <select>.
 * @param {{ type: string, target: any, isTrusted?: boolean }} e
 * @returns {{ control: any, name: string }|null}
 */
export function resolveButtonSfx(e) {
  if (!e || e.isTrusted !== true) return null;
  const control = controlOf(e.target);
  if (!control) return null;
  const isSelect = tagOf(control) === 'SELECT';
  if (e.type === 'click' ? isSelect : !(e.type === 'change' && isSelect)) return null;
  const name = pickButtonSfx(control);
  return name ? { control, name } : null;
}

/**
 * The listener's logic on an injected window (unit-tested with a fake one).
 * @param {{ win: any, play: (name: string) => void, now?: () => number, defer?: (fn: () => void) => void }} o
 * @returns {{ claim: () => void, onSfx: () => void, uninstall: () => void }}
 */
export function createButtonSfx({ win, play, now = () => Date.now(), defer = (fn) => setTimeout(fn, 0) }) {
  let claims = 0;          // own sounds / claims so far
  let since = 0;           // `claims` when the current press began (its pointerdown / keydown, or the last decision)
  let pending = null;      // the press being dispatched: { name, reached }
  let lastAt = -Infinity;
  let playing = false;

  const begin = (e) => { if (e?.isTrusted === true && !pending) since = claims; };
  const onActivate = (e) => {
    if (pending) return;   // (a label forwarding its click to its input: one press)
    const r = resolveButtonSfx(e);
    if (!r) return;
    const p = { name: r.name, reached: false };
    pending = p;
    // reached the control: no capture listener above it swallowed the click (palm guard, long-press release, drag end)
    const mark = (ev) => { if (ev === e && !ev.cancelBubble) p.reached = true; };
    const ctl = r.control;
    try { ctl.addEventListener?.(e.type, mark, true); } catch { /* ignore */ }
    defer(() => {
      try { ctl.removeEventListener?.(e.type, mark, true); } catch { /* ignore */ }
      pending = null;
      const own = claims !== since;
      since = claims;
      if (!p.reached || own) return;
      const t = now();
      if (t - lastAt < MIN_GAP_MS) return;
      lastAt = t;
      playing = true;
      try { play(p.name); } catch { /* ignore */ } finally { playing = false; }
    });
  };
  const claim = () => { claims += 1; };
  // an audio.sfx call: the press's own sound when it rings inside an input event's dispatch
  const onSfx = () => {
    if (playing) return;
    if (win && 'event' in win) {
      const ev = win.event;
      if (!ev || !INPUT_EVENTS.has(ev.type)) return;
    }
    claims += 1;
  };

  const cap = { capture: true, passive: true };
  const pairs = [['pointerdown', begin], ['keydown', begin], ['click', onActivate], ['change', onActivate]];
  for (const [n, fn] of pairs) win?.addEventListener?.(n, fn, cap);
  const uninstall = () => { for (const [n, fn] of pairs) win?.removeEventListener?.(n, fn, cap); };
  return { claim, onSfx, uninstall };
}

let installed = null;

/**
 * The press is answered by its own sound (e.g. an intent that rings on success): no button click for it.
 * gameActions.act() calls this. A no-op before install.
 */
export function claimButtonSfx() { installed?.claim(); }

/**
 * Install on the window (once; after installPalmGuard, so the palm guard's capture listener runs first). Returns the
 * uninstaller.
 * @param {any} [win] @param {{ audio?: any }} [o]
 */
export function installButtonSfx(win = globalThis.window, o = {}) {
  if (installed || !win || typeof win.addEventListener !== 'function') return installed?.uninstall ?? (() => {});
  const a = o.audio || appAudio;
  const api = createButtonSfx({ win, play: (name) => a.sfx(name, { volume: BUTTON_SFX_VOLUME }) });
  a.uiSfxHook = api.onSfx;
  const uninstall = () => { api.uninstall(); if (a.uiSfxHook === api.onSfx) a.uiSfxHook = null; installed = null; };
  installed = { ...api, uninstall };
  return uninstall;
}
