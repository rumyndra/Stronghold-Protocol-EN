// [CUSTOM 2026-11-26] (owner: "make that a toggle option, the half fps during prep thing") 设置「准备阶段闲置时半帧率」: while the
// battle field is idle in preparation it draws at half the refresh rate (or of the limit), never below 60.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { idleCap, setIdleHalf, frameDue } from '../../public/js/render/fpsCap.js';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../public/js/ui/gameLogic.js';

test('idleCap: 60 when the screen or the limit is faster; at 60 or below, or busy, or off: unchanged', () => {
  setIdleHalf(true);
  assert.equal(idleCap(0, true, 144), 60);
  assert.equal(idleCap(0, true, 120), 60);
  assert.equal(idleCap(0, true, 240), 60);
  assert.equal(idleCap(0, true, 60), 0, 'a 60 Hz screen: no change');
  assert.equal(idleCap(144, true, 144), 60);
  assert.equal(idleCap(90, true, 144), 60);
  assert.equal(idleCap(60, true, 144), 60, 'a 60 limit: no change');
  assert.equal(idleCap(30, true, 144), 30);
  assert.equal(idleCap(0, false, 144), 0, 'busy: the full rate');
  setIdleHalf(false);
  assert.equal(idleCap(0, true, 144), 0, 'the setting off');
  setIdleHalf(true);
});

test('at 72 on a 144 Hz screen every other refresh draws (even pacing)', () => {
  const st = { last: -Infinity };
  const drawn = [];
  for (let i = 0; i < 144; i++) drawn.push(frameDue(st, i * (1000 / 144), 72));
  const n = drawn.filter(Boolean).length;
  assert.ok(n >= 71 && n <= 73, String(n));
  for (let i = 2; i < 144; i++) if (drawn[i]) assert.ok(!drawn[i - 1], 'never two in a row');
});

// ([CUSTOM 2026-12-06] (owner: "package 60fps idl prep … into one toggle named "Power Saver"") no switch of its own: it follows 省电模式)
test('the setting follows 省电模式; the field reports idle only in prep with nothing moving; the pill is untouched', () => {
  assert.equal(DEFAULT_SETTINGS.prepIdleHalf, false);
  assert.equal(sanitizeSettings({ powerSaver: true }).prepIdleHalf, true);
  assert.equal(sanitizeSettings({ powerSaver: false, prepIdleHalf: true }).prepIdleHalf, false, 'a saved value of its own is not read');
  assert.equal(sanitizeSettings({ powerSaver: true, prepIdleHalf: false }).prepIdleHalf, true);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(destroyed \|\| mode !== 'prep' \|\| camTo \|\| drag\.dragging \|\| sideBy\.k !== sideBy\.to\) return false;/);
  assert.match(app, /if \(fx\.parts\.length \|\| fx\.projs\.length \|\| fx\.nums\.length\) return false;/);
  assert.match(app, /setFieldIdleProbe\(fieldIdle\);/);
  // no input by itself: a camera change (checked each frame) or a piece landing keeps it at the full rate
  assert.ok(!/touchedMove|addEventListener\(ev, touched/.test(app));
  assert.match(app, /const watchCamera = \(\) => \{ if \(cam !== camSeen \|\| cam\?\.version !== camSeenV\)/);
  assert.match(app, /watchCamera\(\);   \/\/ \(\[CUSTOM 2026-11-26\]/);
  assert.match(app, /for \(const v of views\.values\(\)\) if \(v\.deploying\?\.\(\)\) return false;/);
  const ui = readFileSync(new URL('../../public/js/ui/settings.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /t\('准备阶段闲置时60帧'\)|value=\$\{s\.prepIdleHalf\}/);
  assert.match(ui, /setIdleHalf\(s\.prepIdleHalf\);/);
});

