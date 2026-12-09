// [CUSTOM 2026-11-27] (owner: "Have deployable units move down just above freeze and refresh" / "The xN in free above
// refresh should have the black container with green text style in it, not outside") public/css/screens/game-shop.css:
//  * "剩余可放置角色：N" hangs from the 冻结 / 刷新 buttons' middle, just over the price badge (the highest thing on 刷新);
//  * the FREE plate grows by the count's width and holds ×N in the word's green (was: white, right of the plate).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../public/css/screens/game-shop.css', import.meta.url), 'utf8');
const bar = readFileSync(new URL('../../public/js/ui/shopBar.js', import.meta.url), 'utf8');
const at = (re) => { const m = re.exec(css); assert.ok(m, `missing ${re}`); return m; };

test('deployable units: just above the buttons, clear of the price badge and the FREE plate', () => {
  assert.match(bar, /<div class="shopbar__tools">\s*<span class="shopbar__remain">/);
  const base = at(/\.shopbar\.is-game \.shopbar__remain \{ background:[^}]*margin-bottom: \.34rem; \}/).index;
  at(/\.shopbar\.is-game \.shopbar__tools \{ position: relative; \}/);
  const m = at(/\.shopbar\.is-game \.shopbar__remain \{ position: absolute; right: 0; bottom: calc\(50% \+ (\.\d+)rem\); margin-bottom: 0; white-space: nowrap; \}/);
  assert.ok(m.index > base, 'the override comes after the skin rule');
  const up = Number(m[1]); // above the buttons' middle
  const cost = Number(at(/\.shopbar\.is-game \.toolbtn \.scard__cost \{ top: calc\(50% - (\.\d+)rem\); \}/)[1]);
  const free = Number(at(/\.shopbar\.is-game \.toolbtn__free \{ top: calc\(50% - (\.\d+)rem\); \}/)[1]);
  assert.ok(up > cost && up > free, 'clear of the badge and FREE');
  assert.ok(up - Math.max(cost, free) <= .06, 'just above them (was .48rem over the button box)');
});

test('FREE ×N: one plate, the count inside it in the word\'s green', () => {
  assert.match(bar, /\$\{skin \? \(free > 1 \? html`<b class="num">×\$\{free\}<\/b>` : null\)/);
  const base = at(/\.shopbar\.is-game \.toolbtn__free b \{ position: absolute; left: calc\(100% \+ \.27rem \* 14 \/ 35\);/).index;
  const plate = at(/\.shopbar\.is-game \.toolbtn__free \{ width: auto; min-width: calc\(\.27rem \* 76 \/ 35\); display: flex; align-items: center; \}/);
  const count = at(/\.shopbar\.is-game \.toolbtn__free b \{ position: relative; left: auto; top: -?\.\d+rem; transform: none;[^}]*color: #79f7cf; text-shadow: none;[^}]*\}/);
  assert.ok(plate.index > base && count.index > base, 'the overrides come after the old rules');
});
