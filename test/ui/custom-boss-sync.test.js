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

test('boss bars do not shake on damage; a boss battle\'s capsule as the game lays it out', () => {
  assert.doesNotMatch(read('public/js/render/units.js'), /this\.isBoss\) this\.shake = 0\.25/);
  const hud = read('public/js/ui/hud.js');
  // [CUSTOM 2026-12-10] (owner: "the round number can stay visible during break, but in battle, show enemies remaining,
  // then boss hp bar, in the same layout as the screenshots") the round stays in the markup (the break shows it), hidden in a
  // boss battle; boss_bg back at its prefab rect holding [ enemy mark + kills ][ boss mark + bar ]
  assert.doesNotMatch(hud, /\$\{boss \? null : html`<div class="ghud__round roundbox">/);
  assert.match(hud, /<i class="capsule__brk capsule__brk--l"[^>]*><\/i>\s*<i class="capsule__foe"[^>]*><\/i>\s*\$\{hud\?\.total != null[^\n]*\n\s*<i class="capsule__brk capsule__brk--mid"/);
  const css = read('public/css/screens/game.css');
  assert.match(css, /\n\.ghud\.is-boss \.ghud__round, \.ghud\.is-boss \.ghud__deco--1 \{ display: none; \}/);
  assert.match(css, /\.ghud__mid\.is-boss \{ left: calc\(var\(--u\) \* 103\.9\); top: calc\(var\(--u\) \* 11\.5\); width: calc\(var\(--u\) \* 359\); height: calc\(var\(--u\) \* 45\);/);
  assert.doesNotMatch(css, /\.ghud__mid\.is-boss \{ left: calc\(var\(--u\) \* 231\)/);
  // (owner: "the orange box should sit snuggly inside the grey box") then fitted inside frame_mid_boss, centred on it
  const m = /\n\.ghud__mid\.is-boss \{ left: calc\(var\(--u\) \* ([\d.]+)\); top: calc\(var\(--u\) \* ([\d.]+)\); width: calc\(var\(--u\) \* ([\d.]+)\); height: calc\(var\(--u\) \* ([\d.]+)\); \}/.exec(css);
  assert.ok(m, 'the fitted boss capsule rect');
  const [L, T, W, H] = m.slice(1).map(Number);
  assert.ok(Math.abs(L + W / 2 - (111.65 + 381.1 / 2)) < .05, 'centred on the boss frame');
  // (owner: "the gap of top and bottom is the same as the diagonal gap on the sides") boss_bg's edge 3.4 in, its bevels cut
  // 10.5; the grey lines y 10.9 / 56.3 and the 45° bevels x + y = 145, x − y = 77.8
  const gTop = T + 3.4 - 10.9, gBot = 56.3 - (T + H - 3.4);
  const gDiag = (L + T + 3.4 + 13.9 - 145) / Math.SQRT2, gDiagB = (L + 3.4 - (T + H - 13.9) - 77.8) / Math.SQRT2;
  for (const g of [gBot, gDiag, gDiagB]) assert.ok(Math.abs(g - gTop) < .15, `gaps ${[gTop, gBot, gDiag, gDiagB].map((v) => v.toFixed(2))}`);
  // (owner: "change the rounded brackets into square brackets") no rounding on the outer brackets
  assert.doesNotMatch(css, /capsule__brk--[lr] \{[^}]*border-radius/);
  assert.doesNotMatch(css, /\.ghud__mid\.is-boss \.bossbar__txt \{ display: none; \}/, '(owner: "have a percentage number in the middle")');
});
