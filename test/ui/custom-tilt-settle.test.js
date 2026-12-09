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
  assert.match(game, /const ufGeo = useTileScreen\(view, ufTile \? ufTile\.row : null, ufTile \? ufTile\.col : null, SETTLED\);/);
  assert.match(game, /const mergeGeo = useTileScreen\(view, mergeAt \? mergeAt\.row : null, mergeAt \? mergeAt\.col : null, SETTLED\);/);
  assert.match(game, /const SETTLED = Object\.freeze\(\{ settle: true \}\);/);
  assert.match(wheel, /export function useTileScreen\(view, row, col, opts\)/);
  assert.match(wheel, /if \(still >= SETTLE_FRAMES\) \{ last\.current = key; setG\(t\); \}/);
  const uf = readFileSync(path.join(ROOT, 'public/js/ui/underframe.js'), 'utf8');
  assert.match(uf, /const g = useTileScreen\(view, row, col\);/, 'the underframe still follows every frame');
});

test('the stripes reuse their polygons', () => {
  assert.doesNotMatch(wheel, /g\.replaceChildren\(\.\.\.polys\.map/);
  assert.match(wheel, /if \(el\.getAttribute\('points'\) !== p\.pts\) el\.setAttribute\('points', p\.pts\)/);
});
