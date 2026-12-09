// [CUSTOM 2026-11-27] (owner: "Give a discernable look to elite equipment. Right now I cannot tell apart tier 5 and elite
// tier 5 equipment in one look") the elite (进阶, isGolden) item marker: a gold corner tab with a dark four-point star in the
// icon's top-right corner plus a pale-gold ring — drawn by render/textures.js (drawEliteCorner / itemTexture `elite`) on
// every Pixi plate (bench item, equipped pips) and by ui/components.js EliteMark on every DOM item icon. Normal items and
// golden operators never get it; the tier chip is unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
globalThis.fetch = async (url) => {
  try { const body = read(`data/${String(url).split('/').pop()}`); return { ok: true, status: 200, json: async () => JSON.parse(body) }; }
  catch { return { ok: false, status: 404, json: async () => ({}) }; }
};
const fake = installFakePixi();
const { drawEliteCorner, itemTexture } = await import('../../public/js/render/textures.js');
const { ItemView, UnitView } = await import('../../public/js/render/units.js');
const { ELITE_ITEM_COLOR, TIER_COLORS } = await import('../../public/js/render/style.js');
const { data } = await import('../../public/js/data.js');
await data.loadAll('chess', 'items', 'assets');
const { EliteMark, TierChip } = await import('../../public/js/ui/components.js');
const { UnitThumb } = await import('../../public/js/ui/gameComponents.js');
const { OpCard } = await import('../../public/js/screens/settle.js');
const { equippedLineup } = await import('../../public/dev/settle-fixture.js');
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** every vnode of a tree (components are not called) */
function* walk(v) {
  if (v == null || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (const c of v) yield* walk(c); return; }
  yield v;
  yield* walk(v.props?.children);
}
const has = (tree, type) => [...walk(tree)].some((v) => v.type === type);

test('the data has tier-5 equipment in normal / elite pairs (the case the owner could not tell apart)', () => {
  const base = data.lookup('items', 'chess_item_5_01_e_a'), gold = data.lookup('items', 'chess_item_5_01_e_b');
  assert.equal(base?.tier, 5); assert.equal(gold?.tier, 5);
  assert.equal(!!base.isGolden, false); assert.equal(gold.isGolden, true);
});

test('drawEliteCorner: a gold triangle tab in the top-right corner and an 8-point (four-point star) glyph inside it', () => {
  const calls = [];
  const c = new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createLinearGradient') return () => ({ stops: [], addColorStop(o, col) { this.stops.push(col); } });
      return (...a) => calls.push([k, ...a]);
    },
    set(t, k, v) { t[k] = v; if (k === 'fillStyle') calls.push(['fillStyle', v]); return true; },
  });
  drawEliteCorner(c, 100, 0, 40);
  const moves = calls.filter((x) => x[0] === 'moveTo' || x[0] === 'lineTo');
  assert.deepEqual(moves.slice(0, 3).map((x) => x.slice(1)), [[60, 0], [100, 0], [100, 40]], 'the tab spans the corner');
  const tabFill = calls.find((x) => x[0] === 'fillStyle');
  assert.ok(tabFill[1].stops.every((s) => /^#ff/i.test(s)), 'the tab is gold');
  const star = moves.slice(-8);
  assert.equal(star.length, 8);
  for (const [, x, y] of star) assert.ok(x > 60 && x <= 100 && y >= 0 && y < 40, 'the star stays inside the tab');
});

test('itemTexture keys the elite plate apart, even against a tier-5 (gold) frame of the same art', () => {
  const img = { width: 128, height: 128 };
  const normal = itemTexture('/elite-test.png', img, 0xffc600);
  const elite = itemTexture('/elite-test.png', img, 0xffc600, { elite: true });
  assert.notEqual(normal, elite);
  assert.equal(elite, itemTexture('/elite-test.png', img, 0xffc600, { elite: true }), 'cached');
  assert.equal(normal, itemTexture('/elite-test.png', img, 0xffc600, {}), 'no option = the normal plate');
});

test('Pixi: a bench item plate and the equipped pips carry the elite plate only for elite items', async () => {
  const img = { width: 128, height: 128 };
  const ctx = fakeViewCtx(fake.P, { assets: { image: async () => img } });
  const a = new ItemView(ctx, { id: 'a', defId: 'chess_item_5_01_e_a', icon: '/x.png', color: 0xffc600 });
  const b = new ItemView(ctx, { id: 'b', defId: 'chess_item_5_01_e_b', icon: '/x.png', color: ELITE_ITEM_COLOR, golden: true });
  await tick();
  assert.equal(a.plate.texture, itemTexture('/x.png', img, 0xffc600));
  // ([CUSTOM 2026-12-01] owner: "put back the border, make the border the same style as any normal equipment, but make it
  // a different color from the others") the bench item: the normal plate, its border ELITE_ITEM_COLOR (no ring, no tab);
  // still the elite shimmer's flags (ofx/battle.js goldenFx)
  assert.equal(b.plate.texture, itemTexture('/x.png', img, ELITE_ITEM_COLOR));
  assert.notEqual(b.plate.texture, itemTexture('/x.png', img, ELITE_ITEM_COLOR, { bare: true }));
  assert.equal(TIER_COLORS.includes(ELITE_ITEM_COLOR), false, 'a colour no tier uses');
  assert.deepEqual([a.golden, b.golden, b.prep, b.isEnemy], [false, true, true, false]);
  a.destroy(); b.destroy();

  const op = data.list('chess').find((c) => c.tier === 5 && !c.isGolden);
  const u = new UnitView(ctx, { id: 'u1', kind: 'op', side: 'ally', defId: op.chessId, spine: op.chessId, tier: 5, golden: false });
  u.setItems(['/x.png', '/x.png'], [false, true]);
  await tick();
  assert.notEqual(u.itemPips[0].texture, u.itemPips[1].texture);
  assert.equal(u.itemPips[1].texture, itemTexture('/x.png', img, ELITE_ITEM_COLOR), 'the plain pip plate, the elite colour');
  assert.equal(u.itemPips[0].texture, itemTexture('/x.png', img, 0x4ed8af));
  u.setItems(['/x.png', '/x.png'], [false, false]);   // the same art turning normal redraws the pip
  await tick();
  assert.equal(u.itemPips[1].texture, u.itemPips[0].texture);
  u.destroy();
});

test('render/app.js hands the elite flag to the bench plates and the pips', () => {
  const app = read('public/js/render/app.js');
  assert.match(app, /return \{ kind: 'item', defId: piece\.id, icon: url, golden,/);
  assert.match(app, /color: golden \? ELITE_ITEM_COLOR :/);
  assert.match(app, /function pipElite\(items\)/);
  assert.equal((app.match(/, pipElite\((?:e\.piece|info)\.items\)\)/g) || []).length, 3, 'every setItems call');
});

test('DOM: UnitThumb (detail loadout, equip replace, ItemIcon) marks elite items only — not normal items or golden operators', () => {
  assert.equal(has(UnitThumb({ kind: 'item', id: 'chess_item_5_01_e_b' }), EliteMark), true);
  assert.equal(has(UnitThumb({ kind: 'item', id: 'chess_item_5_01_e_a' }), EliteMark), false);
  const goldOp = data.list('chess').find((c) => c.isGolden);
  assert.equal(has(UnitThumb({ kind: 'chess', id: goldOp.chessId }), EliteMark), false);
  // the tier chip keeps its meaning: both show tier 5
  const chip = (id) => [...walk(UnitThumb({ kind: 'item', id }))].find((v) => v.type === TierChip)?.props.tier;
  assert.equal(chip('chess_item_5_01_e_a'), 5); assert.equal(chip('chess_item_5_01_e_b'), 5);
  const mark = EliteMark();
  assert.match(mark.props.class, /\belitemark\b/);
  assert.equal(mark.props['aria-hidden'], 'true');
});

test('DOM: every other item icon draws the EliteMark for elite items, and the mark is a magenta border', () => {
  const sites = {
    // (the shop card dropped it: [CUSTOM 2026-11-30] owner: "remove it now that shimmer is here")
    'public/js/ui/detailPanel.js': /dhead__icon[^\n]*item\.isGolden \? html`<\$\{EliteMark\} \/>`/,
    'public/js/ui/operatorBanner.js': /ob-prof--item[^\n]*golden \? html`<\$\{EliteMark\} \/>`/,
    'public/js/ui/fallbackField.js': /ff-piece__art[^\n]*<\$\{EliteMark\} \/>/,
    'public/js/ui/choiceOverlay.js': /spcard__icon[^\n]*r\.elite \? html`<\$\{EliteMark\} \/>`/,
    'public/js/screens/stats.js': /isGolden \? html`<\$\{EliteMark\} \/>`/,
  };
  for (const [f, re] of Object.entries(sites)) assert.match(read(f), re, f);
  // the result screen's lineup: the fixture's second operator wears the one elite item (chess_item_1_01_e_b)
  const gd = { m: data.get('assets'), chess: (id) => data.lookup('chess', id) };
  const marks = equippedLineup().map((u, i) => [...walk(OpCard({ u, gd, i }))].filter((v) => v.type === EliteMark).length);
  assert.deepEqual(marks, [0, 1, 0]);
  // ([CUSTOM 2026-12-01] owner: "I want only the magenta, no gold corner or anything") the mark is a magenta border round
  // the box, no corner tab or star; a box with its own border colours that one instead
  const css = read('public/css/components.css');
  assert.match(css, /\.elitemark \{[^}]*position: absolute; inset: 0;[^}]*border: 2px solid var\(--elite-item\)/);
  assert.doesNotMatch(css, /elitemark__star|clip-path: polygon\(0 0, 100% 0, 100% 100%\)/);
  assert.equal(EliteMark().props.children, undefined, 'no star glyph');
  const panels = read('public/css/screens/game-panels.css');
  assert.match(panels, /\.uthumb--item\.is-golden \.uthumb__art \{ border-color: var\(--elite-item\); box-shadow: none; \}/);
  assert.match(panels, /\.uthumb--item\.is-golden::after \{ content: none; \}/);
  assert.match(read('public/css/theme.css'), /--elite-item: #ff4fd8;/);
});

// [CUSTOM 2026-11-30] (owner: "for equipment, theres an elite effect like operators, use that")
test('an elite item\'s shop card plays the operators\' elite shimmer (TripleFx), not a static glow', () => {
  const shop = read('public/js/ui/shopBar.js');
  assert.match(shop, /\$\{elite && shopFx\(\) \? html`<\$\{TripleFx\} \/>` : null\}/);
  assert.doesNotMatch(read('public/css/screens/game-shop.css'), /\.scard--elite \.scard__itemart \{ background: radial-gradient/);
  // ("remove it now that shimmer is here") no corner tab, no 进阶 tag on the card
  assert.doesNotMatch(shop, /<\$\{EliteMark\}|class="scard__elite"/);
  assert.doesNotMatch(read('public/css/screens/game-shop.css'), /\.scard__elite|\.scard--elite/);
});
