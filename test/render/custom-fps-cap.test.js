// [CUSTOM] (owner's request 2026-11-19) 设置「帧率上限」 (render/fpsCap.js) and its setting
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { frameDue, capTicker, setFpsCap, fpsCap, fieldFrames, holdField, FPS_CAPS } from '../../public/js/render/fpsCap.js';
import { sanitizeSettings, DEFAULT_SETTINGS, FPS_CAP_CHOICES } from '../../public/js/ui/gameLogic.js';

/** Frames drawn in `sec` of refreshes at `hz` under cap `c` (a little jitter on every gap). */
function drawn(hz, c, sec = 10) {
  const st = { last: -Infinity };
  let n = 0;
  for (let i = 0; i < hz * sec; i++) {
    const jitter = ((i * 7919) % 11 - 5) * 0.05;   // ±0.25 ms
    if (frameDue(st, (i * 1000) / hz + jitter, c)) n++;
  }
  return n / sec;
}

test('the cap holds the rate; a cap at the screen rate drops nothing; unlimited draws every refresh', () => {
  assert.equal(drawn(60, 0), 60);
  assert.equal(drawn(60, 60), 60, '60 on a 60 Hz screen (Pixi maxFPS drew 30 here)');
  assert.equal(drawn(60, 144), 60);
  assert.ok(Math.abs(drawn(60, 30) - 30) <= 0.5);
  assert.ok(Math.abs(drawn(120, 60) - 60) <= 0.5);
  assert.ok(Math.abs(drawn(120, 90) - 90) <= 1);
  assert.ok(Math.abs(drawn(144, 120) - 120) <= 1);
  assert.ok(Math.abs(drawn(144, 72) - 72) <= 0.5, '72 on a 144 Hz screen: every other refresh');
  assert.ok(Math.abs(drawn(60.05, 60) - 60.05) <= 0.2, 'a screen a hair faster than the cap drops no frame');
});

test('capTicker gates the ticker update and counts the field frames', () => {
  let ran = 0;
  const ticker = { update() { ran++; } };
  const undo = capTicker(ticker, { count: true });
  setFpsCap(60);   // ([CUSTOM 2026-11-26] no 30 cap any more: 60 on a 120 Hz screen)
  const f0 = fieldFrames();
  for (let i = 0; i < 120; i++) ticker.update((i * 1000) / 120);
  assert.equal(ran, 60);
  assert.equal(fieldFrames() - f0, 60);
  setFpsCap(0);
  undo();
  ticker.update(5000);
  assert.equal(ran, 61);
});

test('setting: Unlimited by default, only the listed caps kept', () => {
  assert.deepEqual([...FPS_CAP_CHOICES], [...FPS_CAPS]);
  // [CUSTOM 2026-12-06] (owner: "remove 45 90 fps options, change screen to native") — a saved one moves to the nearest
  // ([CUSTOM 2026-11-26]: 45 in place of 30, no 72 / 144)
  assert.deepEqual([...FPS_CAPS], [60, 120, 0], 'lowest to highest, the screen last');
  assert.equal(sanitizeSettings({ fpsCap: 30 }).fpsCap, 60);
  assert.equal(sanitizeSettings({ fpsCap: 45 }).fpsCap, 60);
  assert.equal(sanitizeSettings({ fpsCap: 72 }).fpsCap, 60);
  assert.equal(sanitizeSettings({ fpsCap: 90 }).fpsCap, 120);
  assert.equal(sanitizeSettings({ fpsCap: 144 }).fpsCap, 0);
  assert.equal(DEFAULT_SETTINGS.fpsCap, 0);
  assert.equal(sanitizeSettings({}, false).fpsCap, 0);
  assert.equal(sanitizeSettings({}, true).fpsCap, 60, 'a touch-first device: 60 unless chosen');
  assert.equal(sanitizeSettings({ fpsCap: 120 }, true).fpsCap, 120);
  assert.equal(sanitizeSettings({ fpsCap: 75 }, false).fpsCap, 0);
  setFpsCap(75); assert.equal(fpsCap(), 0);
  setFpsCap(120); assert.equal(fpsCap(), 120); setFpsCap(90); assert.equal(fpsCap(), 0, 'no 90 any more'); setFpsCap(144); assert.equal(fpsCap(), 0, 'no 144 any more'); setFpsCap(0);
  const ui = readFileSync(new URL('../../public/js/ui/settings.js', import.meta.url), 'utf8');
  assert.match(ui, /choices=\$\{FPS_CAP_CHOICES\.map\(\(n\) => \[n, n \? String\(n\) : t\('原生'\)\]\)\}/, 'the screen\'s own rate is 「原生」, no rate in brackets');
  assert.doesNotMatch(ui, /screenHz|snapHz|t\('屏幕/);
});

// [CUSTOM 2026-11-23] (owner: "The protocol start animation … tends to be laggy") the field held under 协议启动！: a frame
// every 400 ms instead of every refresh; other tickers (the shop's robot) and the release untouched
test('holdField: the battle field draws only every 400 ms while held, at every refresh again once released', () => {
  let field = 0, other = 0;
  const a = { update() { field++; } }, b = { update() { other++; } };
  const undoA = capTicker(a, { count: true }), undoB = capTicker(b);
  holdField(true);
  for (let i = 0; i < 120; i++) { a.update((i * 1000) / 60); b.update((i * 1000) / 60); }   // 2 s at 60 Hz
  assert.ok(field >= 4 && field <= 6, `held: ${field} frames in 2 s`);
  assert.equal(other, 120, 'another ticker is not held');
  holdField(false);
  const f0 = field;
  for (let i = 120; i < 180; i++) a.update((i * 1000) / 60);
  assert.equal(field - f0, 60, 'released: every refresh');
  undoA(); undoB();
});
