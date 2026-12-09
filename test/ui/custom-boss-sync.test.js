// [CUSTOM 2026-11-27] (owner: "Ensure during boss fight, that the timer, -N, LP, flashes when number decrease, all sync … Make
// sure all battles end … when 0 shows for a full second … start at the number below the set timer by 1 … Boss HP bar and
// elemental damage bar: make it no shaking … Boss top HP bar: make sure it fits … Round number is currently blocked")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('a battle clock shows ⌈remaining⌉ − 1: 119 through the first second of 120, 0 through the last', () => {
  const comp = read('public/js/ui/components.js');
  assert.match(comp, /const remain = base == null \? null : battle \? Math\.max\(0, base - 1\) : base;/);
  const hud = read('public/js/ui/hud.js');
  assert.match(hud, /const battleClock = boss \|\| isCombatPhase\(phase\);/);
  assert.equal((hud.match(/battle=\$\{battleClock\}/g) || []).length, 2, 'live and paused clocks');
  // the arithmetic: secondsLeft is ⌈(deadline − now) / 1000⌉
  const shown = (ms) => Math.max(0, Math.ceil(ms / 1000) - 1);
  assert.equal(shown(120000), 119);
  assert.equal(shown(119001), 119);
  assert.equal(shown(119000), 118);
  assert.equal(shown(1000), 0);
  assert.equal(shown(1), 0, 'the 0 holds a full second, to the deadline');
});

test('boss rounds: the drain comes off on the clock\'s second; LP, −N and its flash change on one frame', () => {
  const hud = read('public/js/ui/hud.js');
  assert.match(hud, /if \(lost > d\.lost\) \{ d\.shown -= lost - d\.lost; d\.lost = lost; d\.at = now; \}/);
  assert.match(hud, /if \(srcLp < d\.shown \|\| \(srcLp > d\.shown && now - d\.at > 1500\)\) d\.shown = srcLp;/);
  assert.match(hud, /useTicker\(otLive && frozenAt == null \? 50 : 0\);/);
  assert.equal((hud.match(/instant=\$\{boss\}/g) || []).length, 2);
  const gc = read('public/js/ui/gameComponents.js');
  assert.match(gc, /if \(drop && instant\) st\.current\.shown = target;/);
  assert.match(gc, /export const LP_RED_MS_INSTANT = 600;/);
});

test('boss bars do not shake on damage; the boss capsule fits between the round and the LP', () => {
  assert.doesNotMatch(read('public/js/render/units.js'), /this\.isBoss\) this\.shake = 0\.25/);
  const hud = read('public/js/ui/hud.js');
  assert.doesNotMatch(hud, /\$\{boss \? null : html`<div class="ghud__round roundbox">/, 'the round shows in a boss round');
  const css = read('public/css/screens/game.css');
  assert.match(css, /\.ghud__mid\.is-boss \{ left: calc\(var\(--u\) \* 231\); top: calc\(var\(--u\) \* 18\.2\); width: calc\(var\(--u\) \* 215\); height: calc\(var\(--u\) \* 30\);/);
});
