// [CUSTOM 2026-11-26] (owner: "Make settings and fullscreen buttons bigger, mention the current settings gear is off center", then
// "Make it 2x2 grid of buttons and change aesthetic to circle not square, align with the 4 bubbles to the left";
// "remove the word 'effects' on the bottom left, move the effect icons where the effects word was")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('top-left tools: a 2 × 2 grid of circles beside the four bubbles, one row per bubble row; centred glyphs; touch areas never overlap', () => {
  const css = read('public/css/screens/game.css');
  const hud = read('public/js/ui/hud.js');
  // the tools sit in their own grid inside the cell right of the bubbles (a 3rd / 4th gtop__tool fills the bottom row)
  assert.match(hud, /<div class="gtop__net">[\s\S]*?<div class="gtop__tools">\$\{tools\}<\/div>/);
  assert.match(css, /\.gtop__net \{ grid-column: 3; grid-row: 1 \/ span 2; align-self: stretch; height: auto; align-items: stretch; \}/);
  const grid = css.match(/\.gtop__tools \{\n[^}]*\}/)?.[0] || '';
  assert.match(grid, /--gdot: \.32rem;/, 'a circle is a bubble row tall (.gtop__grid rows: minmax(.32rem, auto))');
  assert.match(grid, /grid-template-columns: repeat\(2, var\(--gdot\)\); grid-template-rows: 1fr 1fr; gap: \.06rem; place-items: center;/);
  const btn = css.match(/\.gtop__tools > \.gtop__tool \{\n[^}]*\}/)?.[0] || '';
  assert.match(btn, /width: var\(--gdot\); height: var\(--gdot\); padding: 0; border-radius: 50%; place-items: center;/);
  assert.match(css, /\.gtop__tools > \.gtop__tool \.icon \{ display: block; width: 60%; height: 60%; \}/);
  // touch: no centred 44 px area (it covered the neighbour); each area grows outwards only
  assert.match(css, /\.sp-coarse \.gtop__tools > \.gtop__tool\.gtop__tool::before \{\n  inset: -\.03rem; width: auto; height: auto; transform: none;/);
  assert.match(css, /\.sp-coarse \.gtop__tools:not\(:has\(> :nth-child\(3\)\)\) > \.gtop__tool\.gtop__tool::before \{ bottom:/);
  // the gear glyph itself is centred in its 24 × 24 box (the off-centre look came from the button's padding)
  assert.match(read('public/js/ui/gameComponents.js'), /gear: gearPath\(\)/);
});

test('effects row beside 交流: no EFFECTS caption, the first icon comes first; the column form keeps it', async () => {
  globalThis.document ??= { documentElement: {} };
  const { EffectsList } = await import('../../public/js/ui/effectsList.js');
  const { MicroLabel } = await import('../../public/js/ui/components.js');
  const effects = [{ id: 'a', name: '甲', desc: 'x', iconKind: 'band' }, { id: 'b', name: '乙', desc: 'y', counter: 2 }];
  const kids = (v) => [v?.props?.children].flat(Infinity).filter((c) => c && typeof c === 'object');
  const row = EffectsList({ effects, row: true });
  assert.equal(row.props.class, 'effects effects--row');
  assert.ok(!kids(row).some((c) => c.type === MicroLabel), 'no caption in the row');
  assert.equal(kids(row).length, 2, 'only the two effect icons');
  const col = EffectsList({ effects });
  assert.equal(kids(col)[0].type, MicroLabel);
});
