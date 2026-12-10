// [CUSTOM 2026-11-26] (owner) the top bar's numbers centred by their digits, its text bolder, "Take a / Break" on two
// lines with the cropped rest icon; the alliance disc's tap highlight and the alliance card's ✕ gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('top bar: digits trimmed to cap height for centring, a stroke for weight, the two-line label and the cropped icon', () => {
  const css = read('public/css/screens/game.css');
  assert.match(css, /@supports \(text-box: trim-both cap alphabetic\) \{\n\s*\.ghud \.lp__val \{ top: 0; text-box: trim-both cap alphabetic; \}/);
  assert.match(css, /padding-block: calc\(\(var\(--u\) \* 18 - 1cap\) \/ 2\)/);
  assert.match(css, /\.ghud \.ghud__rnum, \.ghud \.lp__val, \.ghud \.lp__pend, \.ghud \.misstag__n, \.ghud__mid \.capsule__kills, \.ghud__mid \.bossbar__txt \{\n\s*-webkit-text-stroke: \.045em currentColor;/);
  // [CUSTOM 2026-11-26] (owner: "enemy number in both unite and normal need to be same thickness as all the other numbers on
  // that row") the capsule's kills count at the round / LP numbers' weight: faux-bold 700, the thin .022em stroke
  assert.match(css, /\n\.ghud__mid \.capsule__kills \{ font-weight: 700; -webkit-text-stroke-width: \.022em; \}/);
  assert.match(css, /\n\.ghud__mid \.capsule__kills b \{ font-size: inherit; color: inherit; font-weight: inherit; \}/);
  assert.match(css, /\.ghud \.ghud__rnum, \.ghud \.lp__val \{ -webkit-text-stroke-width: \.022em; \}/);
  assert.match(css, /\.ghud \.ghud__rnum \{[^}]*font-weight: 700;/);
  assert.match(css, /\.ghud__mid \.capsule__label \{ white-space: pre-line;/);
  assert.match(css, /\.ghud__mid \.capsule--prep \.capsule__icon \{[^}]*object-fit: cover; object-position: 50% 0; \}/);
  // ([CUSTOM 2026-12-10] (owner: "I want just BREAK with a coffee mug beside it") one word now, larger, beside a mug)
  assert.equal(JSON.parse(read('public/i18n/en.json'))['休息一下'], 'BREAK');
  assert.match(css, /\.ghud__mid \.capsule--rest \.capsule__mug \{ width: calc\(var\(--u\) \* 28\); height: calc\(var\(--u\) \* 28\); color: #40b196; \}/);
  assert.match(read('public/js/ui/hud.js'), /\$\{rest \? html`<\$\{Icon\} name="mug" class="capsule__icon capsule__mug" \/>`/);
});

test('alliances: no highlight on the open disc, hover growth only with a real pointer, no ✕ on the card', () => {
  assert.ok(!/\.bslot\.is-open \.bond__core \{/.test(read('public/css/screens/game.css')));
  assert.match(read('public/css/components.css'), /@media \(hover: hover\) and \(pointer: fine\) \{ \.bond\.is-clickable:hover \.bond__core/);
  assert.ok(!/bpop__close/.test(read('public/js/ui/bondStrip.js') + read('public/css/screens/game-panels.css')));
  assert.match(read('public/css/screens/game-panels.css'), /\.bpop__head \{ padding-right: 0; \}/);
});

// [CUSTOM 2026-11-26] (owner: "center the lp on the right segment of the top banner, and have running man centered between
// left border of the right segment and the lp center, same with pending LP loss to the right") the segment read off the art
// as x 424…586: the LP's centre at 505, the ×N tag's and the −N plate's 40.5 units either side of it.
test('top bar: the LP centred on the right segment, the ×N tag and the −N plate halfway to its borders', () => {
  const css = read('public/css/screens/game.css');
  assert.match(css, /\n\.ghud__hp \{ left: calc\(var\(--u\) \* 505\); top: calc\(var\(--u\) \* 33\); transform: translate\(-50%, -50%\);/);
  // the −N plate (51 units wide): its centre at the LP's centre + 40.5
  assert.match(css, /\n\.ghud \.lp__pend \{ position: absolute; left: calc\(50% \+ var\(--u\) \* 15\); top: calc\(50% - var\(--u\) \* 14\.5\); [^}]*width: calc\(var\(--u\) \* 51\);/);
  assert.match(css, /\n\.ghud \.lp\.is-pend-left \.lp__pend \{ left: calc\(50% - var\(--u\) \* 66\); right: auto; \}/);
  // the ×N tag: centred at the LP's centre − 40.5 by translate, a wider one growing to the left
  assert.match(css, /\n\.ghud \.lp \.misstag \{ position: absolute; left: calc\(50% - var\(--u\) \* 40\.5\); right: auto; translate: min\(-50%, var\(--u\) \* 32\.5 - 100%\) 0;/);
});
