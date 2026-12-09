// [CUSTOM] (owner's reports 2026-11-10 / 2026-11-12) the shop's own clips (ui/autochess/[uc]autochessbattle.ab): the LEVEL
// card's double check (btn_upgrade_doublecheck_in / _out: the level rolls to the next one, check_grad / check_frame /
// check_arrow, stripe_line brightens, the tip gives way to 确认升级, root_fx flashes), a frozen card's card_frozen frost,
// and card_item_refresh on a new set of cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bar = readFileSync(path.join(ROOT, 'public/js/ui/shopBar.js'), 'utf8');
const css = readFileSync(path.join(ROOT, 'public/css/screens/game-shop.css'), 'utf8');

test('the double check: next level, its sprites, the two labels', () => {
  assert.match(bar, /lvcard__num--before num">\$\{lv\}<\/b>\$\{!max \? html`<b class="lvcard__num lvcard__num--after num" aria-hidden="true"><i>\$\{lv \+ 1\}<\/i><\/b>`/);
  assert.match(bar, /'check-grad': 'check_grad', 'check-arrow': 'check_arrow'/);
  assert.match(bar, /lvcard__label--tip">\$\{t\('升级'\)\}<\/span><span class="lvcard__label lvcard__label--dc">\$\{t\('确认升级'\)\}/);
  assert.match(css, /\.shopbar\.is-game \.lvcard\.is-armed \.lvcard__num--before \{ opacity: \.5; transform: translateY\(-\.457rem\)/);
  assert.match(css, /\.shopbar\.is-game \.lvcard__stripe \{[^}]*opacity: \.231;/);
  assert.match(css, /@keyframes lv-num-pulse \{ 0%, 100% \{ opacity: 1; \} 50% \{ opacity: \.4; \} \}/);
});

test('the frost and the refresh', () => {
  assert.match(bar, /function Frost\(\)/);
  assert.equal((bar.match(/\$\{frozen \? html`<\$\{Frost\} \/>` : null\}/g) || []).length, 2);
  assert.match(bar, /'fx-basicmask': \['ui\/fx', 'img_uifx_basicmask_03'\], 'fx-dissolve': \['ui\/fx', 'uifx_dissolve_2'\]/);
  assert.match(css, /@keyframes frost-ice \{ 0%, 16\.7% \{ transform: translateX\(-50%\) scale\(0\); \} 33\.3% \{ transform: translateX\(-50%\) scale\(\.784\); \}/);
  assert.match(bar, /key=\$\{`c\$\{i\}:\$\{s\.id\}:\$\{gen\}`\}/);
  assert.match(css, /\.shopbar\.is-game \.shopbar__cards > \.scard:not\(\.scard--sold\) \{ animation: scard-refresh \.233s linear; \}/);
});
