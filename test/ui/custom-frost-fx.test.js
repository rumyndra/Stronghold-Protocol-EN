// [CUSTOM 2026-12-15] (owner, Samsung A34: "in prep, it struggles when clicking" — "tapping without freezing shop,
// noticeably smoother") a frozen shop card's flash layers are removed once they have played; ice_matte and icon_ice stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the frost flash layers are dropped after the clip', async () => {
  const src = fs.readFileSync('public/js/ui/shopBar.js', 'utf8');
  const frost = src.slice(src.indexOf('function Frost()'), src.indexOf('export const FROST_FX_MS'));
  assert.match(frost, /setTimeout\(\(\) => setFx\(false\), FROST_FX_MS\)/);
  for (const c of ['scard__frost-outline', 'scard__frost-smoke', 'scard__frost-grad', 'scard__ice-add']) {
    assert.match(frost, new RegExp(`fx \\? html\`[^\`]*${c}`), `${c} only while it plays`);
  }
  assert.match(frost, /: null\}<i class="scard__frost-matte"><\/i>/, 'ice_matte stays');
  const css = fs.readFileSync('public/css/screens/game-shop.css', 'utf8');
  const longest = Math.max(...[...css.matchAll(/animation: frost-[a-z-]+ ([.\d]+)s/g)].map((m) => +m[1]));
  const { FROST_FX_MS } = await import('../../public/js/ui/shopBar.js').catch(() => ({ FROST_FX_MS: +src.match(/FROST_FX_MS = (\d+)/)[1] }));
  assert.ok(FROST_FX_MS >= longest * 1000, `${FROST_FX_MS} ms covers the ${longest} s clip`);
});

// [CUSTOM 2026-12-16] (owner: "make the freeze animation only play on the freeze action, not whenever the shop pops back
// up after collapsing") a frost mounting without a freeze just seen by the bar shows at rest
test('the frost flash plays only after the bar sees the shop freeze', () => {
  const src = fs.readFileSync('public/js/ui/shopBar.js', 'utf8');
  assert.match(src, /const \[play\] = useState\(\(\) => now\(\) < frostFlashUntil\);/);
  assert.match(src, /const \[fx, setFx\] = useState\(play\);/);
  assert.match(src, /class=\$\{cx\('scard__frost', !play && 'is-still'\)\}/);
  assert.match(src, /if \(frozen && !wasFrozen\.current\) frostFlashUntil = now\(\) \+ 300;/);
  const css = fs.readFileSync('public/css/screens/game-shop.css', 'utf8');
  assert.match(css, /\.scard__frost\.is-still \.scard__frost-matte, \.shopbar\.is-game \.scard__frost\.is-still \.scard__ice \{ animation: none; \}/);
});
