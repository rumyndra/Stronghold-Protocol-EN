// [CUSTOM] (owner's request 2026-11-20) the alliance popup: no 盟约效果 under 当前效果, no 3+ / 6+ tier chips, no 已激活 · N
// 阶 words, the micro label just CORE / ADD-ON ALLIANCE, members four a row, no scrolling, see-through, dragged around.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/ui/bondStrip.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../public/css/screens/game-panels.css', import.meta.url), 'utf8');

test('alliance popup: the trimmed content', () => {
  assert.doesNotMatch(src, /bpop__tiers/);
  assert.doesNotMatch(src, /已激活 · \{tier\} 阶/);
  assert.match(src, /\$\{b\.isCore \? 'CORE ALLIANCE' : 'ADD-ON ALLIANCE'\}/);
  assert.match(src, /\$\{hasNow \? null : html`<section class="bpop__sec">\s*<h4>\$\{t\('盟约效果'\)\}<\/h4>/);
  // [CUSTOM 2026-11-26] (owner: "make the banner non movable but scrollable vertically") no longer dragged
  assert.doesNotMatch(src, /onCardDragStart/);
});

test('alliance popup: [CUSTOM 2026-11-21] five members a row, .8 panel ([CUSTOM 2026-11-26] now a vertical scroll box)', () => {
  assert.match(css, /\.bpop__members \{ display: grid; grid-template-columns: repeat\(5, minmax\(0, 1fr\)\);/);
  const rule = css.slice(css.indexOf('.bpop {'), css.indexOf('}', css.indexOf('.bpop {')));
  assert.match(rule, /overflow-y: auto/);
  assert.match(rule, /background: rgba\(11, 15, 13, \.8\)/);
});

test('alliance popup members: the banned ones last, in tier order among themselves', async () => {
  const { bondMembers } = await import('../../public/js/ui/gameLogic.js');
  const chess = { a1: { tier: 1, name: 'a1', bonds: ['x'] }, a2: { tier: 2, name: 'a2', bonds: ['x'] }, a3: { tier: 3, name: 'a3', bonds: ['x'] }, a4: { tier: 4, name: 'a4', bonds: ['x'] } };
  const bond = { bondId: 'x', members: ['a1', 'a2', 'a3', 'a4'] };
  const rows = bondMembers(bond, null, ['a1', 'a3'], (id) => chess[id] || null);
  assert.deepEqual(rows.map((r) => r.id), ['a2', 'a4', 'a1', 'a3']);
});
