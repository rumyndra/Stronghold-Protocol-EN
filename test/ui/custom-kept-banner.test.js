// [CUSTOM 2026-12-16] (owner, Samsung A34: opening and closing an operator card dipped 60 → 48 — "probably only operator
// and equipment then") the banner card stays built: one DetailPanel keyed "banner" is the open card, the dragged piece's,
// the fading one, and after the fade the last one hidden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('the game screen keeps one banner slot: open, dragged, fading, then hidden', () => {
  const game = read('public/js/screens/game.js');
  // after the 150 ms fade the last card is kept (cardKept), not taken down
  assert.match(game, /const tm = setTimeout\(\(\) => \{ setCardGone\(null\); setCardKept\(last\); \}, 150\);/);
  // every banner state renders under the same key, so the panel is reused, never rebuilt
  assert.equal((game.match(/<\$\{DetailPanel\} key="banner"/g) || []).length, 3);
  assert.match(game, /isBannerDetail\(resolved\) \? html`<\$\{DetailPanel\} key="banner" detail=\$\{resolved\}/);
  // the kept card: passive, hidden, no live stats
  assert.match(game, /detail=\$\{cardGone \|\| cardKept\} passive=\$\{true\} leaving=\$\{!!cardGone\} hidden=\$\{!cardGone\}/);
  assert.match(game, /live=\$\{cardGone \? liveStats : null\}/);
  // other kinds of card keep their own slots
  assert.match(game, /resolved && !isBannerDetail\(resolved\) \? html`<\$\{DetailPanel\} detail=\$\{resolved\}/);
});

test('a hidden banner: marked, hidden from screen readers, no animated art', () => {
  const panel = read('public/js/ui/detailPanel.js');
  assert.match(panel, /hidden = false/);
  assert.ok((panel.match(/hidden && 'is-hidden'/g) || []).length >= 4, 'every banner aside takes is-hidden');
  assert.ok((panel.match(/aria-hidden=\$\{hidden \? 'true' : undefined\}/g) || []).length >= 4);
  assert.match(panel, /lay && !hidden/);
  const css = read('public/css/screens/game-panels.css');
  assert.match(css, /\.obanner\.is-hidden \{ visibility: hidden; animation: none; pointer-events: none; \}/);
});
