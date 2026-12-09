// [CUSTOM 2026-11-27] (owner: "make button presses have audio feedback in the menus") ui/buttonSfx.js: one delegated
// listener plays a UI sound when a menu control is activated — the sound-picking rules, the opt-outs (data-sfx="none",
// field canvas, disabled, a press with its own sound, a click a capture listener swallowed: palm guard / long press),
// on a small fake DOM (the repo has no DOM library); that it is installed at boot; and the hooks it needs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  pickButtonSfx, controlOf, resolveButtonSfx, createButtonSfx, isControl, installButtonSfx, claimButtonSfx, BUTTON_SFX_VOLUME, MIN_GAP_MS,
} from '../../public/js/ui/buttonSfx.js';
import { installPalmGuard } from '../../public/js/ui/palmGuard.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

// ---- a minimal DOM: elements with attributes and capture-phase listeners; a window; a dispatch that walks the path ----
class Target {
  constructor() { this.ls = []; }
  addEventListener(type, fn, o) { const capture = o === true || !!o?.capture; this.ls.push({ type, fn, capture }); }
  removeEventListener(type, fn, o) { const capture = o === true || !!o?.capture; this.ls = this.ls.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture)); }
}
class El extends Target {
  constructor(tag, attrs = {}, text = '') {
    super();
    this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = new Map(Object.entries(attrs)); this.children = [];
    this.parentElement = null; this.ownText = text;
  }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  get disabled() { return this.attrs.has('disabled'); }
  getAttribute(a) { return this.attrs.has(a) ? this.attrs.get(a) : null; }
  append(...cs) { for (const c of cs) { c.parentElement = this; this.children.push(c); } return this; }
  dispatchEvent() { return true; }
}
const el = (tag, attrs, ...kids) => {
  const e = new El(tag, typeof attrs === 'string' ? {} : attrs || {}, typeof attrs === 'string' ? attrs : '');
  for (const k of kids) e.append(typeof k === 'string' ? new El('span', {}, k) : k);
  return e;
};

class Ev {
  constructor(type, init = {}) {
    Object.assign(this, { bubbles: true, cancelable: true, isTrusted: true, detail: 1 }, init);
    this.type = type; this.cancelBubble = false; this.stopped = false; this.defaultPrevented = false;
  }
  stopPropagation() { this.cancelBubble = true; }
  stopImmediatePropagation() { this.cancelBubble = true; this.stopped = true; }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
}

/** Fake window: capture listeners on window, then on each ancestor root→target (capture, then the target's bubble), then
 * the ancestors' bubble listeners and window's; sets win.event while a listener runs, like a browser. */
function makeWin() {
  const win = new Target();
  win.event = undefined;
  win.performance = { now: () => clock.t };
  win.document = null;
  win.dispatch = (target, ev) => {
    ev.target = target;
    const path = [];
    for (let n = target; n; n = n.parentElement) path.unshift(n);
    const call = (node, capture, atTarget = false) => {
      for (const l of [...node.ls]) {
        if (l.type !== ev.type) continue;
        if (!atTarget && l.capture !== capture) continue;
        if (atTarget && l.capture !== capture) continue;
        const prev = win.event; win.event = ev;
        try { l.fn(ev); } finally { win.event = prev; }
        if (ev.stopped) return false;
      }
      return !ev.cancelBubble;
    };
    if (!call(win, true)) return;
    for (let i = 0; i < path.length; i++) {
      const at = i === path.length - 1;
      if (!call(path[i], true, at)) return;
      if (at && !call(path[i], false, true)) return;
    }
    for (let i = path.length - 2; i >= 0; i--) if (!call(path[i], false)) return;
    call(win, false);
  };
  return win;
}
const clock = { t: 1000 };

function setup() {
  const win = makeWin();
  const played = [];
  const deferred = [];
  const api = createButtonSfx({ win, play: (n) => played.push(n), now: () => clock.t, defer: (fn) => deferred.push(fn) });
  const flush = () => { while (deferred.length) deferred.shift()(); };
  const press = (target, o = {}) => {
    clock.t += 100;
    if (!o.keyboard) win.dispatch(target, new Ev('pointerdown', { pointerType: o.pointerType || 'mouse', pointerId: o.pointerId ?? 1, isPrimary: true, width: o.width ?? 1, height: o.height ?? 1 }));
    else win.dispatch(target, new Ev('keydown', { key: 'Enter' }));
    win.dispatch(target, new Ev('click', { pointerType: o.keyboard ? '' : o.pointerType || 'mouse', detail: o.keyboard ? 0 : 1, isTrusted: o.isTrusted ?? true }));
    flush();
  };
  return { win, api, played, flush, press };
}

describe('pickButtonSfx: which sound a control plays', () => {
  test('back / close / cancel / exit controls → back', () => {
    for (const cls of ['guide__close', 'sw-back', 'lo-back', 'proto-back', 'gtop__exit tapx', 'rs-exit', 'eqr__cancel', 'btn btn--primary settle__back']) {
      assert.equal(pickButtonSfx(el('button', { class: cls })), 'back', cls);
    }
    assert.equal(pickButtonSfx(el('button', { 'data-testid': 'match-info-close', class: 'btn btn--secondary' }, '关闭')), 'back');
    assert.equal(pickButtonSfx(el('button', { class: 'btn btn--ghost' }, '取消')), 'back', 'a button that only says 取消');
    assert.equal(pickButtonSfx(el('button', { class: 'btn btn--ghost' }, '返回')), 'back');
    assert.equal(pickButtonSfx(el('button', { 'aria-label': '关闭', class: 'achv__close' })), 'back');
    // a modifier that is not a back control, and a switch whose state reads 关闭 ("Off")
    assert.equal(pickButtonSfx(el('button', { class: 'ps-figs ps-figs--back' })), 'click');
    assert.equal(pickButtonSfx(el('button', { role: 'switch', class: 'set-toggle' }, '关闭')), 'click');
  });
  test('primary / confirm / start controls → confirm', () => {
    assert.equal(pickButtonSfx(el('button', { class: 'btn btn--primary btn--xl' }, '开始')), 'confirm', 'Button variant primary');
    assert.equal(pickButtonSfx(el('button', { class: 'proto-start' })), 'confirm');
    assert.equal(pickButtonSfx(el('button', { class: 'proto-start rs-go is-ready' })), 'confirm');
    assert.equal(pickButtonSfx(el('button', { class: 'btn btn--secondary' }, '确认')), 'confirm');
    assert.equal(pickButtonSfx(el('input', { type: 'submit' })), 'confirm');
  });
  test('tabs → tab; everything else → click', () => {
    assert.equal(pickButtonSfx(el('button', { role: 'tab', 'aria-selected': 'false', class: 'sw-tab' })), 'tab');
    assert.equal(pickButtonSfx(el('button', { class: 'btn btn--secondary' }, '添加 AI 队友')), 'click');
    assert.equal(pickButtonSfx(el('button', { role: 'radio', 'aria-checked': 'false' }, '60')), 'click');
    assert.equal(pickButtonSfx(el('a', { href: 'https://example.invalid/', class: 'title-repo' }, '项目仓库')), 'click');
    assert.equal(pickButtonSfx(el('summary', {}, '更多')), 'click');
  });
  test('opt-outs: data-sfx="none" (on the control or any ancestor), disabled, inside the field', () => {
    assert.equal(pickButtonSfx(el('button', { 'data-sfx': 'none' })), null);
    const inner = el('button', { class: 'btn btn--primary' });
    el('div', { 'data-sfx': 'none' }, el('div', {}, inner));
    assert.equal(pickButtonSfx(inner), null, 'a whole panel opts out');
    assert.equal(pickButtonSfx(el('button', { disabled: '' })), null);
    assert.equal(pickButtonSfx(el('button', { 'aria-disabled': 'true', class: 'lvcard' })), null);
    assert.equal(pickButtonSfx(el('button', { class: 'scard is-disabled' })), null);
    assert.equal(pickButtonSfx(el('button', { 'aria-disabled': 'false', class: 'lvcard' })), 'click');
    const onField = el('button');
    el('div', { class: 'gm__field' }, onField);
    assert.equal(pickButtonSfx(onField), null);
  });
  test('data-sfx names the sound explicitly (the confirm dialog\'s buttons)', () => {
    assert.equal(pickButtonSfx(el('button', { 'data-sfx': 'confirm', class: 'btn btn--danger' }, '退出')), 'confirm');
    assert.equal(pickButtonSfx(el('button', { 'data-sfx': 'back', class: 'btn btn--secondary' }, 'Leave')), 'back');
    assert.equal(pickButtonSfx(el('button', { 'data-sfx': 'confirm', disabled: '' })), null, 'still nothing when disabled');
    const src = read('public/js/ui/components.js');
    assert.match(src, /variant="secondary" data-sfx="back" onClick=\$\{\(\) => closeDialog\(d\.id, false\)\}/);
    assert.match(src, /data-autofocus data-sfx="confirm" onClick=\$\{\(\) => closeDialog\(d\.id, true\)\}/);
  });
});

describe('controlOf / resolveButtonSfx: which presses count', () => {
  test('the nearest control up the tree; not the canvas, text fields, sliders or plain elements', () => {
    const label = el('span', {}, '设置');
    const btn = el('button', { class: 'btn' }, label);
    assert.equal(controlOf(label), btn);
    assert.equal(controlOf({ nodeType: 3, parentElement: label }), btn, 'a text node target');
    assert.equal(controlOf(el('canvas')), null);
    const cv = el('canvas');
    el('div', { class: 'gm__field' }, cv);
    assert.equal(controlOf(cv), null);
    assert.equal(controlOf(el('input', { type: 'range' })), null, 'sliders would rattle while dragged');
    assert.equal(controlOf(el('input', { type: 'text' })), null);
    assert.equal(controlOf(el('input')), null);
    assert.equal(controlOf(el('textarea')), null);
    assert.equal(controlOf(el('div', { contenteditable: 'true' })), null);
    assert.equal(controlOf(el('div', { class: 'panel' })), null);
    assert.equal(controlOf(el('a')), null, 'an anchor without href');
    for (const role of ['button', 'tab', 'menuitem', 'switch', 'checkbox', 'radio', 'option']) assert.ok(isControl(el('div', { role })), role);
    for (const type of ['checkbox', 'radio', 'button', 'submit']) assert.ok(isControl(el('input', { type })), type);
    assert.ok(!isControl(el('div', { role: 'dialog' })));
  });
  test('trusted clicks only; a <select> sounds on change, not on the click that opens it', () => {
    const btn = el('button');
    assert.deepEqual(resolveButtonSfx(new Ev('click', { target: btn })), { control: btn, name: 'click' });
    assert.equal(resolveButtonSfx(new Ev('click', { target: btn, isTrusted: false })), null, 'el.click() from code / a hotkey');
    const sel = el('select');
    assert.equal(resolveButtonSfx(new Ev('click', { target: sel })), null);
    assert.deepEqual(resolveButtonSfx(new Ev('change', { target: sel })), { control: sel, name: 'click' });
    assert.equal(resolveButtonSfx(new Ev('change', { target: el('input', { type: 'checkbox' }) })), null, 'a checkbox sounds on its click');
    assert.equal(resolveButtonSfx(new Ev('pointerdown', { target: btn })), null);
  });
});

describe('createButtonSfx: when a press sounds', () => {
  test('a click on a menu button plays its sound once the click has dispatched; a field / plain tap plays nothing', () => {
    const { win, played, press, flush } = setup();
    const btn = el('button', { class: 'btn btn--primary' }, '开始');
    el('div', { class: 'title' }, btn);
    win.dispatch(btn, new Ev('click'));
    assert.deepEqual(played, [], 'not during the dispatch');
    flush();
    assert.deepEqual(played, ['confirm']);
    press(el('canvas'));
    press(el('div', { class: 'modal' }));
    assert.deepEqual(played, ['confirm']);
    press(el('button', { role: 'tab' }));
    press(el('button', { class: 'guide__close' }));
    press(el('button'), { keyboard: true });
    assert.deepEqual(played, ['confirm', 'tab', 'back', 'click'], 'Enter / Space on a focused control is a press too');
    press(el('button'), { isTrusted: false });
    assert.equal(played.length, 4, 'an untrusted (scripted) click is not');
    void win;
  });
  test('no pointerdown sound: a press that is dragged off (no click) or scrolled (pointercancel) stays silent', () => {
    const { win, played, flush } = setup();
    const btn = el('button');
    win.dispatch(btn, new Ev('pointerdown', { pointerType: 'touch' }));
    win.dispatch(btn, new Ev('pointercancel', { pointerType: 'touch' }));
    flush();
    assert.deepEqual(played, []);
  });
  test('a press whose own handler rings a UI sound (inside the input event) gets no click', () => {
    const { win, api, played, press } = setup();
    // game.js-style: the handler plays its own 'click' / 'pick' synchronously (audio.js calls the hook)
    const own = el('button', { class: 'chud__toggle' });
    own.addEventListener('click', () => api.onSfx('click'));
    press(own);
    assert.deepEqual(played, []);
    // …or on the pointerdown that began it
    const onDown = el('button');
    onDown.addEventListener('pointerdown', () => api.onSfx('pick'));
    press(onDown);
    assert.deepEqual(played, []);
    // a sound outside any input event (a phase / timer sound) does not count
    const plain = el('button');
    plain.addEventListener('click', () => { const prev = win.event; win.event = undefined; api.onSfx('timer'); win.event = prev; });
    press(plain);
    assert.deepEqual(played, ['click']);
  });
  test('gameActions-style claims: an intent that rings on its reply opts its press out; a claim before the press does not', async () => {
    const { api, played, press } = setup();
    const buy = el('button', { class: 'scard scard--t1' });
    buy.addEventListener('click', () => api.claim());
    press(buy);
    assert.deepEqual(played, [], 'buy / sell / refresh / freeze / levelup / ready / pause …');
    // a claim from an earlier gesture (a hotkey's intent) does not silence the next press
    api.claim();
    press(el('button'));
    assert.deepEqual(played, ['click']);
    // a claim made in the click's microtask continuation (a dialog's promise resolving) still counts: decided after it
    const s = setup();
    const ok = el('button', { 'data-sfx': 'confirm' });
    ok.addEventListener('click', () => { Promise.resolve().then(() => s.api.claim()); });
    clock.t += 100;
    s.win.dispatch(ok, new Ev('pointerdown', { pointerType: 'mouse' }));
    s.win.dispatch(ok, new Ev('click'));
    await Promise.resolve();   // (a browser runs microtasks before the 0 ms timer that decides)
    s.flush();
    assert.deepEqual(s.played, []);
  });
  test('a click a capture listener swallows before it reaches the control is silent (long-press release, drag end)', () => {
    const { win, played, press } = setup();
    const btn = el('button');
    const card = el('div', { class: 'bpop' }, btn);
    const root = el('div', { class: 'app-root' }, card);
    // ui/device.js: a capture listener on an ancestor stops the click after a handled long press
    const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
    root.addEventListener('click', swallow, { capture: true });
    press(btn);
    assert.deepEqual(played, []);
    root.removeEventListener('click', swallow, { capture: true });
    // ui/cardDrag.js: the swallow sits on the control itself (registered before our mark)
    btn.addEventListener('click', swallow, { capture: true });
    press(btn);
    assert.deepEqual(played, []);
    btn.removeEventListener('click', swallow, { capture: true });
    // a handler's own stopPropagation in the bubble phase still sounds (it ran: the press happened)
    btn.addEventListener('click', (e) => e.stopPropagation());
    press(btn);
    assert.deepEqual(played, ['click']);
    void win;
  });
  test('palm-guard-swallowed clicks do not sound (the guard is installed first, as at boot)', () => {
    const win = makeWin();
    const played = [];
    const deferred = [];
    const offPalm = installPalmGuard(win, { now: () => clock.t });
    const api = createButtonSfx({ win, play: (n) => played.push(n), now: () => clock.t, defer: (fn) => deferred.push(fn) });
    const flush = () => { while (deferred.length) deferred.shift()(); };
    try {
      const btn = el('button');
      el('div', {}, btn);
      // a palm: a contact far larger than a fingertip lands on the button; its click is swallowed
      clock.t += 1000;
      win.dispatch(btn, new Ev('pointerdown', { pointerType: 'touch', pointerId: 7, isPrimary: true, width: 200, height: 200 }));
      win.dispatch(btn, new Ev('pointerup', { pointerType: 'touch', pointerId: 7 }));
      win.dispatch(btn, new Ev('click', { pointerType: 'touch' }));
      flush();
      assert.deepEqual(played, [], 'the rejected contact\'s click never reaches the button sound');
      // a normal finger tap later passes and sounds
      clock.t += 2000;
      win.dispatch(btn, new Ev('pointerdown', { pointerType: 'touch', pointerId: 8, isPrimary: true, width: 30, height: 30 }));
      win.dispatch(btn, new Ev('pointerup', { pointerType: 'touch', pointerId: 8 }));
      win.dispatch(btn, new Ev('click', { pointerType: 'touch' }));
      flush();
      assert.deepEqual(played, ['click']);
    } finally { api.uninstall(); offPalm(); }
  });
  test('one press, one sound: a label forwarding its click, and repeats inside MIN_GAP_MS', () => {
    const { win, played, flush } = setup();
    const box = el('input', { type: 'checkbox' });
    const label = el('label', {}, el('span', {}, '记住'), box);
    label.addEventListener('click', (e) => { if (e.target !== box) win.dispatch(box, new Ev('click')); });
    clock.t += 100;
    win.dispatch(label.children[0], new Ev('click'));
    flush();
    assert.deepEqual(played, ['click']);
    const btn = el('button');
    clock.t += 100;
    win.dispatch(btn, new Ev('click')); flush();
    clock.t += MIN_GAP_MS - 1;
    win.dispatch(btn, new Ev('click')); flush();
    assert.deepEqual(played, ['click', 'click']);
  });
  test('its own play does not count as a claim; uninstall removes the listeners', () => {
    const win = makeWin();
    const played = [];
    const deferred = [];
    let api;
    api = createButtonSfx({ win, play: (n) => { played.push(n); api.onSfx(n); }, now: () => clock.t, defer: (fn) => deferred.push(fn) });
    // (decided with an input event current, the worst case: our own audio.sfx must still not count as a claim)
    const flush = () => { win.event = new Ev('click'); try { while (deferred.length) deferred.shift()(); } finally { win.event = undefined; } };
    clock.t += 100;
    win.dispatch(el('button'), new Ev('click')); flush();
    clock.t += 100;
    win.dispatch(el('button'), new Ev('click')); flush();
    assert.deepEqual(played, ['click', 'click']);
    api.uninstall();
    assert.equal(win.ls.length, 0);
  });
});

describe('install + the hooks it needs', () => {
  test('installButtonSfx plays through audio.sfx at a modest volume and hooks audio.sfx; claimButtonSfx reaches it', async () => {
    const win = makeWin();
    const calls = [];
    const fakeAudio = { uiSfxHook: null, sfx(name, o) { this.uiSfxHook?.(name); calls.push([name, o?.volume]); } };
    const off = installButtonSfx(win, { audio: fakeAudio });
    try {
      assert.equal(typeof fakeAudio.uiSfxHook, 'function');
      assert.ok(BUTTON_SFX_VOLUME > 0 && BUTTON_SFX_VOLUME <= 0.6, 'modest');
      win.dispatch(el('button'), new Ev('click'));
      await new Promise((r) => setTimeout(r, 5));
      assert.deepEqual(calls, [['click', BUTTON_SFX_VOLUME]]);
      const buy = el('button');
      buy.addEventListener('click', () => claimButtonSfx());
      clock.t += 100;
      win.dispatch(buy, new Ev('pointerdown', { pointerType: 'mouse' }));
      win.dispatch(buy, new Ev('click'));
      await new Promise((r) => setTimeout(r, 5));
      assert.equal(calls.length, 1, 'claimed: no click');
    } finally { off(); }
    assert.equal(fakeAudio.uiSfxHook, null);
  });
  test('gameActions.act claims synchronously when the intent rings its own sound', async () => {
    const { net } = await import('../../public/js/net.js');
    const { actions } = await import('../../public/js/ui/gameActions.js');
    const { audio } = await import('../../public/js/audio.js');
    const win = makeWin();
    const played = [];
    const prevReq = net.request;
    const prevSfx = audio.sfx;
    audio.sfx = function (name) { played.push(['sfx', name]); };
    const off = installButtonSfx(win, { audio: { sfx: (n) => played.push(['button', n]) } });
    let release;
    net.request = () => new Promise((r) => { release = r; });
    try {
      const btn = el('button', { class: 'toolbtn toolbtn--amber' });
      btn.addEventListener('click', () => { void actions.levelUp(); });
      clock.t += 100;
      win.dispatch(btn, new Ev('pointerdown', { pointerType: 'mouse' }));
      win.dispatch(btn, new Ev('click'));
      await new Promise((r) => setTimeout(r, 5));
      assert.deepEqual(played, [], 'no button click while the intent is on the wire');
      release({ ok: true });
      await new Promise((r) => setTimeout(r, 5));
      assert.deepEqual(played, [['sfx', 'levelup']], 'only the intent\'s own sound');
      // an intent without a success sound (托管) leaves the press its click
      const auto = el('button');
      auto.addEventListener('click', () => { void actions.autoplay(true); });
      clock.t += 100;
      win.dispatch(auto, new Ev('pointerdown', { pointerType: 'mouse' }));
      win.dispatch(auto, new Ev('click'));
      await new Promise((r) => setTimeout(r, 5));
      release({ ok: true });
      assert.deepEqual(played.at(-1), ['button', 'click']);
    } finally { off(); net.request = prevReq; audio.sfx = prevSfx; }
  });
  test('source: installed at boot after the palm guard (main.js and the dev mock); audio.sfx calls the hook', () => {
    for (const p of ['public/js/main.js', 'public/dev/game-mock.js']) {
      const src = read(p);
      assert.match(src, /import \{ installButtonSfx \} from '[^']*ui\/buttonSfx\.js'/, p);
      const palm = src.indexOf('installPalmGuard(window)');
      const mine = src.indexOf('installButtonSfx(window)');
      assert.ok(palm > 0 && mine > palm, `${p}: installButtonSfx(window) after installPalmGuard(window)`);
    }
    const audioSrc = read('public/js/audio.js');
    assert.match(audioSrc, /sfx\(name, o = \{\}\) \{[\s\S]{0,400}?this\.uiSfxHook\?\.\(name\)/);
    const ga = read('public/js/ui/gameActions.js');
    assert.ok(ga.indexOf('claimButtonSfx()') > 0 && ga.indexOf('claimButtonSfx()') < ga.indexOf('await net.request(t, fields)'), 'claimed before the request is awaited');
  });
});
