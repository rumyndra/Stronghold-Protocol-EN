// [CUSTOM] (owner's report 2026-11-12: "the field tilt is very laggy or choppy on phone … only when it tilts") the game
// screen took the selected piece's screen place every frame (useTileScreen → the whole screen drawn again on each frame of
// the side-by tilt); it now takes the place once it holds still (`settle`) — the Underframe follows it itself — and the
// facing wheel's range stripes keep their polygons, changing only their points as the camera turns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = readFileSync(path.join(ROOT, 'public/js/screens/game.js'), 'utf8');
const wheel = readFileSync(path.join(ROOT, 'public/js/ui/facingWheel.js'), 'utf8');

test('the game screen reads the settled place; the underframe and the wheel follow every frame', () => {
  // ([CUSTOM 2026-12-16] settled, and drawn again only when the card's side — or, with the bond popup open, the place — changes)
  assert.match(game, /const ufGeo = useTileScreen\(view, ufTile \? ufTile\.row : null, ufTile \? ufTile\.col : null, ufSigOpts\(ufSig\)\);/);
  assert.match(game, /const ufSigOpts = \(ref\) => \{ let o = SIG_OPTS\.get\(ref\); if \(!o\) \{ o = Object\.freeze\(\{ settle: true, sig: ref \}\);/);
  assert.match(game, /return `side:\$\{panelSide\(underframeRect\(g, rem\), panelSlots\(vp, rem, \{ shopOpen: slotsFor \}\)\)\}`;/);
  assert.match(game, /const mergeGeo = useTileScreen\(view, mergeAt \? mergeAt\.row : null, mergeAt \? mergeAt\.col : null, SETTLED\);/);
  assert.match(game, /const SETTLED = Object\.freeze\(\{ settle: true \}\);/);
  assert.match(wheel, /export function useTileScreen\(view, row, col, opts\)/);
  assert.match(wheel, /if \(still >= SETTLE_FRAMES\) \{ c\.sig = key; c\.g = t; bump\(\(n\) => n \+ 1\); \}/);
  // ([CUSTOM 2026-12-16] a new tile's place is taken while the screen is drawn: no second drawing for its first place)
  assert.match(wheel, /if \(!cur\.current \|\| cur\.current\.rc !== rc \|\| cur\.current\.view !== view\) \{\n\s+const g = rc \? tileScreen\(view, row, col\) : null;/);
  const uf = readFileSync(path.join(ROOT, 'public/js/ui/underframe.js'), 'utf8');
  assert.match(uf, /const g = useTileScreen\(view, row, col\);/, 'the underframe still follows every frame');
});

test('the stripes reuse their polygons', () => {
  assert.doesNotMatch(wheel, /g\.replaceChildren\(\.\.\.polys\.map/);
  assert.match(wheel, /if \(el\.getAttribute\('points'\) !== p\.pts\) el\.setAttribute\('points', p\.pts\)/);
});
