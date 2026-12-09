// [CUSTOM 2026-12-05] (owner, operator loadout page: "move the tab headers to the center of screen, fixed position";
// "move custom card slots for tier 5 and 6 to the beginning, in its own category, before tier 1"; "clicking left or right
// while in outfit should remain in outfit, and not switch to detail of the next operator")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('the tab strip has two columns for its two tabs (an empty third held them left of the centre)', () => {
  const css = read('public/css/screens/loadout.css');
  assert.match(css, /\.lo-tabs \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  assert.ok(!/\.lo-tabs \{ display: grid; grid-template-columns: repeat\(3/.test(css));
  const js = read('public/js/screens/loadout.js');
  assert.equal((js.match(/role="tab"/g) || []).length, 2);
});

test('the 自选 slots form the deck\'s first group, not the ends of tiers 5 and 6', () => {
  const js = read('public/js/screens/loadout.js');
  const deck = js.slice(js.indexOf('function DeckView('), js.indexOf('export function DiyMark('));
  assert.ok(deck.indexOf('lo-tgroup--diy') < deck.indexOf('groups.map((g)'), 'the 自选 group before the tiers');
  assert.equal((deck.match(/<\$\{DiyDeckCards\}/g) || []).length, 1, 'drawn once, in its own group');
  assert.match(deck, /const groups = DECK_TIERS\.map\(\(tier\) => \(\{ tier, items: list\.filter\(\(c\) => c\.tier === tier\) \}\)\)\.filter\(\(g\) => g\.items\.length\);/);
});

test('‹ › keeps the outfit drawer open while the next operator has looks', () => {
  const js = read('public/js/screens/loadoutDetail.js');
  assert.match(js, /useEffect\(\(\) => \{ setDrawer\(\(d\) => d && outfitRows\(charId\)\.length > 0\);/);
  assert.ok(!/useEffect\(\(\) => \{ setDrawer\(false\); if \(sideRef\.current\) sideRef\.current\.scrollTop = 0; \}, \[chess\?\.chessId\]\);/.test(js));
});

// (owner: "when searching, remove the tier separators so that its just operators"; "actually same with any filters like
// alliances classes tiers and customized only")
test('with the search or any filter on, the deck is one run of cards with no tier markers', () => {
  const js = read('public/js/screens/loadout.js');
  const deck = js.slice(js.indexOf('function DeckView('), js.indexOf('export function DiyMark('));
  assert.match(deck, /const searching = !!filtered;/);
  assert.match(deck, /\$\{searching \? html`<section key="search" class="lo-tgroup lo-tgroup--search"/);
  const run = deck.slice(deck.indexOf('lo-tgroup--search'), deck.indexOf(': groups.map('));
  assert.ok(!run.includes('TierMark'), 'no tier marker in the run');
  assert.match(js, /const nFilters = \['tier', 'prof', 'bond', 'changedOnly'\]/);
});
