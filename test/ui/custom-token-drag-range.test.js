// [CUSTOM 2026-12-05] (owner: "each token should have a range, this range doesn't show during deploying tokens, and boss
// range does not show during deploying tokens") a dragged summon lights its range on the legal board tile under the
// pointer, in the 'facing' range group — the group that also brings up the boss's hit tiles in the boss-field prep.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { previewGrid, DIRECTIONLESS_TOKENS } from '../../public/js/ui/facing.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const load = (f) => JSON.parse(read(`data/${f}.json`));

test('every placeable summon has a range to show (data rangeGrid), the directionless ones too', () => {
  const T = load('tokens'), B = load('backups').tokens;
  const all = { ...(T.tokens || T), ...B };
  const getToken = (id) => all[id] || null;
  for (const id of DIRECTIONLESS_TOKENS) {
    if (!all[id]) continue;
    const g = previewGrid({ getToken }, { kind: 'token', id });
    assert.ok(Array.isArray(g) && g.length, `${id}: a range`);
  }
  for (const [id, rec] of Object.entries(all)) {
    if (rec && rec.placeable) assert.ok(previewGrid({ getToken }, { kind: 'token', id }), `${id}: placeable, a range`);
  }
});

test('game.js lights a dragged summon\'s range on legal tiles only, and clears it when the drag ends', () => {
  const g = read('public/js/screens/game.js');
  assert.match(g, /const grid = entry\.piece\.kind === 'token' \? previewGrid\(lookups, entry\.piece\) : null;/);
  assert.match(g, /dragRange\.legal\.has\(`\$\{t\.row\},\$\{t\.col\}`\)/);
  assert.match(g, /ptr\.tile = t && typeof t === 'object' \? t : null;\n\s*showDragRange\(ptr\.tile\);/);
  assert.match(g, /dragRange = null;\n\s*setDrag\(null\);/);
  // showRange's default style is the wheel's: a range group, so render/app.js syncLeaderHits shows the boss's hits
  assert.match(read('public/js/ui/facingWheel.js'), /FACING_STYLE = Object\.freeze\(\{ group: 'facing'/);
  assert.match(read('public/js/ui/facingWheel.js'), /export function showRange\(view, grid, row, col, dir, style = FACING_STYLE\)/);
  assert.match(read('public/js/render/app/tune.js'), /RANGE_GROUPS = new Set\(\['facing'/);
});
