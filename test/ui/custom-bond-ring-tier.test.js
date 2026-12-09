// [CUSTOM 2026-11-22] the strip ring shows the tier being worked toward (ui/bondStrip.js ringOf), no golden tier glow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ringOf } from '../../public/js/ui/bondStrip.js';

test('ring: t1 requirement until it is passed, then the next tier', () => {
  const th = [3, 6, 9];
  assert.deepEqual(ringOf(0, th), { segments: 3, filled: 0, over: 0 });
  assert.deepEqual(ringOf(2, th), { segments: 3, filled: 2, over: 0 });
  assert.deepEqual(ringOf(3, th), { segments: 3, filled: 3, over: 0 });
  assert.deepEqual(ringOf(4, th), { segments: 6, filled: 4, over: 0 });
  assert.deepEqual(ringOf(6, th), { segments: 6, filled: 6, over: 0 });
  assert.deepEqual(ringOf(7, th), { segments: 9, filled: 7, over: 0 });
  assert.deepEqual(ringOf(12, th), { segments: 9, filled: 9, over: 3 });
  assert.deepEqual(ringOf(1, [2]), { segments: 2, filled: 1, over: 0 });
  assert.deepEqual(ringOf(5, []), { segments: null, filled: null, over: 0 });
});

// [CUSTOM 2026-11-25] past the last threshold a second, 3-bar ring lights one bar per extra operator; no third ring
test('ring: operators over the max light the outer 3-bar ring', () => {
  assert.deepEqual(ringOf(2, [2]), { segments: 2, filled: 2, over: 0 });
  assert.deepEqual(ringOf(3, [2]), { segments: 2, filled: 2, over: 1 });
  assert.deepEqual(ringOf(4, [2]), { segments: 2, filled: 2, over: 2 });
  assert.deepEqual(ringOf(5, [2]), { segments: 2, filled: 2, over: 3 });
  assert.deepEqual(ringOf(8, [2]), { segments: 2, filled: 2, over: 3 });
  assert.deepEqual(ringOf(10, [3, 6, 9]), { segments: 9, filled: 9, over: 1 });
  const js = readFileSync(new URL('../../public/js/ui/components.js', import.meta.url), 'utf8');
  assert.match(js, /over > 0 \? html`<g class="bond__over">\$\{Array\.from\(\{ length: 3 \}/);
  const strip = readFileSync(new URL('../../public/js/ui/bondStrip.js', import.meta.url), 'utf8');
  assert.equal((strip.match(/segOver=\$\{ringOf\(b\.count, th\)\.over\}/g) || []).length, 2);
});

test('no golden glow on a reached tier', () => {
  const css = readFileSync(new URL('../../public/css/components.css', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../../public/js/ui/components.js', import.meta.url), 'utf8');
  assert.ok(!/is-t[23]/.test(css) && !/is-t[23]/.test(js));
});
