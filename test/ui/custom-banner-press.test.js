// [CUSTOM 2026-11-22] (owner: a tap on a tile with its own banner while a banner is open only closes that banner — "that
// didn't work") what was open is read in the window's capture phase: the screen's own capture listeners close the card /
// bond popup first, and Preact re-renders in the microtask after each listener, so a later listener saw it closed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the banner open at the press is read on window (capture), before the screen listeners close it', () => {
  const s = readFileSync(new URL('../../public/js/screens/game.js', import.meta.url), 'utf8');
  // ([CUSTOM 2026-11-30] a banner no longer hides the leaderboard: the listener reads only the banner)
  assert.match(s, /const onDown = \(\) => \{\n\s+const L = live\.current;\n\s+pressBanner\.current = !!\(L\.detail \|\| L\.bondOpen\);\n\s+\};\n\s+window\.addEventListener\('pointerdown', onDown, true\);/);
  assert.equal(s.split('pressBanner.current = !!(L.detail || L.bondOpen)').length, 2, 'set in one place only');
  assert.ok(s.includes('if (pressBanner.current) { pressBanner.current = false; return; }'), 'tileClick honours it');
});
