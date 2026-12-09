// [CUSTOM] (owner's reports 2026-11-11) "the diagnal lines for operator's range should have an animation": the game's range
// bands slide at range_material's _AnimationSpeed (board3d/scene.js rangeOffset); "when theres free refresh the refresh
// icon goes out of the button": the free refreshes sit on the game's FREE plate in the price badge's place, out of the row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RANGE_SPEED, rangeOffset } from '../../public/js/render/board3d/scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('the range bands move: 0.5 repeats a second, wrapped', () => {
  assert.equal(RANGE_SPEED, 0.5);
  assert.equal(rangeOffset(0), 0);
  assert.ok(Math.abs(rangeOffset(1) - 0.5) < 1e-9);
  assert.ok(Math.abs(rangeOffset(3.5) - 0.75) < 1e-9);
  for (const t of [0.1, 7.3, 1234.5]) { const v = rangeOffset(t); assert.ok(v >= 0 && v < 1); }
  const src = readFileSync(path.join(ROOT, 'public/js/render/board3d/scene.js'), 'utf8');
  assert.match(src, /this\._rangeTex\.offset\.x = rangeOffset\(t\)/);
});

test('free refreshes: the FREE plate where the price badge sits, not in the row', () => {
  const css = readFileSync(path.join(ROOT, 'public/css/screens/game-shop.css'), 'utf8');
  assert.match(css, /\.shopbar\.is-game \.toolbtn__free \{ position: absolute; left: 50%; top: -\.155rem;[^}]*var\(--sp-cost-free\)/);
  const bar = readFileSync(path.join(ROOT, 'public/js/ui/shopBar.js'), 'utf8');
  assert.match(bar, /'cost-free': 'cost_free'/);
  assert.match(bar, /class="toolbtn__free" title=\$\{t\('免费 ×\{free\}', \{ free \}\)\}>\$\{skin \?/);
});
