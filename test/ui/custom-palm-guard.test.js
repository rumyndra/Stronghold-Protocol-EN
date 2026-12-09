// [CUSTOM 2026-11-26] (owner: "add a accidental touch if possible, where putting hand across the screen won't trigger may
// actions a lot of times") ui/palmGuard.js — palm / accidental-touch rejection; and (owner: "ask what is making enemies draw
// at half rate during prep phase") render/fpsCap.js drawRate, which 快照 'fast' now judges by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPalmFilter, installPalmGuard, setPalmGuardEnabled, PALM_TUNE } from '../../public/js/ui/palmGuard.js';
import { drawRate, setIdleHalf } from '../../public/js/render/fpsCap.js';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../public/js/ui/gameLogic.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('two fingers pass (pinch / pan); a third makes it a palm: all rejected until every finger lifts', () => {
  const f = createPalmFilter();
  assert.equal(f.down(1, 40, 0).allow, true);
  assert.equal(f.down(2, 40, 30).allow, true, 'the second finger of a pinch');
  assert.equal(f.move(1, 40, 50).allow, true);
  assert.equal(f.move(2, 40, 50).allow, true);
  const third = f.down(3, 40, 60);
  assert.equal(third.allow, false);
  assert.equal(third.why, 'touches');
  assert.deepEqual(third.cancel.sort(), [1, 2], 'the two let through are cancelled');
  assert.equal(f.move(1, 40, 70).allow, false);
  assert.equal(f.down(4, 40, 80).allow, false, 'while the palm is down');
  assert.equal(f.up(1, 100), false);
  assert.equal(f.up(2, 100), false);
  assert.equal(f.up(3, 110), false);
  assert.equal(f.palm, true, 'one contact still down');
  f.up(4, 120);
  assert.equal(f.palm, false);
  assert.equal(f.down(5, 40, 120 + PALM_TUNE.cooldownMs - 1).allow, false, 'cooldown after the hand lifts');
  f.up(5, 400);
  assert.equal(f.down(6, 40, 400 + PALM_TUNE.cooldownMs + 1).allow, true, 'a later tap passes');
});

test('a lost up never leaves a finger counted: a primary landing (no other finger down) starts afresh', () => {
  const f = createPalmFilter();
  f.down(1, 30, 0, true); f.down(2, 30, 10);   // their ups lost
  assert.equal(f.down(3, 30, 5000, true).allow, true);
  assert.equal(f.size, 1);
});

test('a very large contact is a palm, on landing or as it spreads', () => {
  const f = createPalmFilter();
  const r = f.down(1, PALM_TUNE.largePx + 10, 0);
  assert.equal(r.allow, false);
  assert.equal(r.why, 'large');
  f.up(1, 50);
  const g = createPalmFilter();
  assert.equal(g.down(1, 30, 0).allow, true);
  const m = g.move(1, 160, 40);
  assert.equal(m.allow, false);
  assert.deepEqual(m.cancel, [1], 'the spreading contact itself is cancelled');
  assert.equal(g.up(1, 90), false);
  assert.equal(createPalmFilter().down(1, 0, 0).allow, true, 'no size reported: judged by the other rules');
});

test('fast normal taps pass; a brushing hand (many brief contacts) is a burst', () => {
  const f = createPalmFilter();
  // 8 taps a second, one finger, for 2 s
  for (let i = 0; i < 16; i++) {
    const t = i * 125;
    assert.equal(f.down(i, 35, t).allow, true, `tap ${i}`);
    assert.equal(f.up(i, t + 60), true);
  }
  const g = createPalmFilter();
  const res = [];
  for (let i = 0; i < 6; i++) { res.push(g.down(i, 35, i * 40).allow); g.up(i, i * 40 + 20); }
  assert.deepEqual(res, [true, true, true, true, false, false]);
});

test('clicks of a rejected contact are swallowed; the next real tap clicks again', () => {
  const f = createPalmFilter();
  f.down(1, 200, 0);
  assert.equal(f.blocksClick(10), true, 'palm down');
  f.up(1, 50);
  assert.equal(f.blocksClick(60), true, 'its click after touchend');
  assert.equal(f.blocksClick(50 + PALM_TUNE.clickBlockMs + 1), false);
  f.down(2, 200, 2000); f.up(2, 2050);
  f.down(3, 30, 2400); f.up(3, 2450);
  assert.equal(f.blocksClick(2460), false, 'a finger let through clears the block');
});

/** a window-like EventTarget and pointer events for installPalmGuard */
class PE extends Event {
  constructor(type, o = {}) {
    super(type, { bubbles: true, cancelable: o.cancelable !== false });
    Object.assign(this, { pointerId: o.pointerId, pointerType: o.pointerType ?? 'touch', width: o.width ?? 30, height: o.height ?? 30,
      clientX: o.clientX ?? 0, clientY: o.clientY ?? 0, isPrimary: !!o.isPrimary });
  }
}
function fakeWin() {
  const win = new EventTarget();
  let t = 0;
  win.PointerEvent = PE;
  win.document = new EventTarget();
  const clock = { set: (v) => { t = v; } };
  const off = installPalmGuard(win, { now: () => t });
  const seen = [];
  for (const n of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'mousedown']) {
    win.addEventListener(n, (e) => seen.push(`${n}:${e.pointerId ?? ''}`));
  }
  return { win, clock, off, seen };
}

test('installed: a hand on the screen reaches the page as one cancelled press, nothing else', () => {
  const { win, clock, off, seen } = fakeWin();
  assert.equal(installPalmGuard(win), off, 'installed once');
  win.dispatchEvent(new PE('pointerdown', { pointerId: 1, isPrimary: true }));
  clock.set(20); win.dispatchEvent(new PE('pointerdown', { pointerId: 2 }));
  clock.set(30); win.dispatchEvent(new PE('pointerdown', { pointerId: 3 }));
  clock.set(40); win.dispatchEvent(new PE('pointermove', { pointerId: 1 }));
  clock.set(90); for (const id of [1, 2, 3]) win.dispatchEvent(new PE('pointerup', { pointerId: id }));
  const click = new PE('click', { pointerId: 1 });
  clock.set(95); win.dispatchEvent(click);
  win.dispatchEvent(new Event('mousedown', { cancelable: true }));
  assert.deepEqual(seen, ['pointerdown:1', 'pointerdown:2', 'pointercancel:1', 'pointercancel:2']);
  assert.equal(click.defaultPrevented, true);
  // a mouse is never judged
  seen.length = 0;
  clock.set(100); win.dispatchEvent(new PE('click', { pointerId: 9, pointerType: 'mouse' }));
  assert.deepEqual(seen, ['click:9']);
  off();
});

test('installed: two-finger use and plain taps pass untouched; the setting off lets a palm through', () => {
  const { win, clock, off, seen } = fakeWin();
  win.dispatchEvent(new PE('pointerdown', { pointerId: 1 }));
  win.dispatchEvent(new PE('pointerdown', { pointerId: 2 }));
  clock.set(30); win.dispatchEvent(new PE('pointermove', { pointerId: 1 })); win.dispatchEvent(new PE('pointermove', { pointerId: 2 }));
  clock.set(60); win.dispatchEvent(new PE('pointerup', { pointerId: 1 })); win.dispatchEvent(new PE('pointerup', { pointerId: 2 }));
  clock.set(400); win.dispatchEvent(new PE('pointerdown', { pointerId: 3 })); win.dispatchEvent(new PE('pointerup', { pointerId: 3 }));
  win.dispatchEvent(new PE('click', { pointerId: 3 }));
  assert.deepEqual(seen, ['pointerdown:1', 'pointerdown:2', 'pointermove:1', 'pointermove:2', 'pointerup:1', 'pointerup:2', 'pointerdown:3', 'pointerup:3', 'click:3']);
  seen.length = 0;
  setPalmGuardEnabled(false);
  try {
    clock.set(1000); win.dispatchEvent(new PE('pointerdown', { pointerId: 4, width: 300, height: 300 }));
    assert.deepEqual(seen, ['pointerdown:4']);
  } finally { setPalmGuardEnabled(true); }
  off();
});

test('wired: installed at boot, 设置「防误触」 default on with an English label', () => {
  assert.match(read('public/js/main.js'), /installPalmGuard\(window\);/);
  assert.equal(DEFAULT_SETTINGS.palmGuard, true);
  assert.equal(sanitizeSettings({}).palmGuard, true);
  assert.equal(sanitizeSettings({ palmGuard: false }).palmGuard, false);
  assert.match(read('public/js/ui/settings.js'), /setPalmGuardEnabled\(s\.palmGuard\)/);
  assert.equal(JSON.parse(read('public/i18n/en.json'))['防误触'], 'Palm Rejection');
});

// ([CUSTOM 2026-12-01] the 快照 setting is gone since r638 — app.js pickImpostorInterval returns 0 — drawRate stays for the cap)
test('drawRate: the idle prep field draws at 60', () => {
  setIdleHalf(true);
  assert.equal(drawRate(0, false, 144), 144);
  assert.equal(drawRate(0, true, 144), 60, 'idle prep on a 144 Hz phone');
  assert.equal(drawRate(0, true, 120), 60);
  assert.equal(drawRate(90, false, 144), 90);
  assert.equal(drawRate(0, true, 60), 60);
  setIdleHalf(false);
  assert.equal(drawRate(0, true, 144), 144, '准备阶段闲置时60帧 off');
  setIdleHalf(true);
  assert.doesNotMatch(read('public/js/render/app.js'), /impIdle/);
});
