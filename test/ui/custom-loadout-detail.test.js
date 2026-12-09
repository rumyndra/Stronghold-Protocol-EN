// [CUSTOM 2026-11-28] 干员调配's detailed information menu and outfit switch (screens/loadoutDetail.js) — the owner's
// design: "the art can be clicked on which swaps the detailed info for a outfit drawer, that has a smaller version of
// the full art, stacked vertically. they will have alittle text at the bottom of each for the outfit's name. clicking
// on those art will switch outfit"; "a switch button on top right of card art, that switches the operator to the next
// outfit. loops back to first outfit if its the last".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { nextOutfit, OutfitDrawer, DETAIL_LEAVE_MS } = await import('../../public/js/screens/loadoutDetail.js');
const { ICONS } = await import('../../public/js/ui/components.js');

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  if (v.props) yield* walk(v.props.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const byClass = (tree, c) => [...walk(tree)].filter((v) => hasClass(v, c));
const textOf = (v) => (v == null || v === false ? '' : typeof v === 'string' || typeof v === 'number' ? String(v) : Array.isArray(v) ? v.map(textOf).join('') : textOf(v.props?.children));

const rows = [
  { id: '', own: true, illust: '/own.webp' },
  { id: 'a#1', name: 'Alpha', group: 'G/I', illust: '/a.webp', animated: true },
  { id: 'b#2', name: 'Beta', group: '', illust: '/b.webp' },
];

test('the next look: the operator\'s own, its outfits in order, around to its own; nothing with one look', () => {
  assert.equal(nextOutfit(rows, null), 'a#1');
  assert.equal(nextOutfit(rows, 'a#1'), 'b#2');
  assert.equal(nextOutfit(rows, 'b#2'), '', 'after the last: its own again');
  assert.equal(nextOutfit(rows, 'gone'), 'a#1', 'a look it no longer has counts as its own');
  assert.equal(nextOutfit(rows.slice(0, 1), null), null);
  assert.equal(nextOutfit([], null), null);
});

test('the outfit drawer: one tile a look — a smaller full picture, its name under it —, the one in use marked; a press wears it', () => {
  const worn = [];
  let closed = 0;
  const d = OutfitDrawer({ rows, chosen: 'a#1', ownArt: '/own-e2.webp', onWear: (id) => worn.push(id), onClose: () => { closed++; } });
  const tiles = byClass(d, 'lo-ofit');
  assert.equal(tiles.length, 3);
  assert.deepEqual(tiles.map((x) => hasClass(x, 'is-on')), [false, true, false]);
  const imgs = tiles.map((x) => [...walk(x)].find((v) => v.type === 'img').props.src);
  assert.deepEqual(imgs, ['/own-e2.webp', '/a.webp', '/b.webp'], 'the default tile shows the picture the stage shows for it');
  assert.deepEqual(tiles.map((x) => textOf(byClass(x, 'lo-ofit__name')[0])), ['默认', 'Alpha', 'Beta']);
  assert.equal(byClass(tiles[1], 'lo-skin__live').length, 1, 'an animated one says L2D');
  const picks = byClass(d, 'lo-ofit__pick');
  assert.deepEqual(picks.map((x) => x.props['aria-checked']), ['false', 'true', 'false']);
  picks[2].props.onClick();
  picks[0].props.onClick();
  assert.deepEqual(worn, ['b#2', ''], 'an outfit by its id, the operator\'s own as none');
  byClass(d, 'lo-od__dclose')[0].props.onClick();
  assert.equal(closed, 1);
});

test('the layer: the stage toggles the drawer, Esc steps back before the overlay closes, the cards\' switch is a shirt', () => {
  const js = read('public/js/screens/loadoutDetail.js');
  assert.match(js, /class="lo-od__stage is-press" aria-expanded=\$\{drawer \? 'true' : 'false'\}[\s\S]*?onClick=\$\{\(\) => setDrawer\(!drawer\)\}/);
  assert.match(js, /if \(live\.current\.drawer\) setDrawer\(false\); else live\.current\.leave\(\);/);
  assert.match(js, /<\$\{DynArt\} key=\$\{dyn\.dyn\.skel\} art=\$\{dyn\} class="lo-od__dyn" clip="\.lo-od__stage" \/>/, 'the look\'s animated illustration over its picture');
  assert.match(js, /<\$\{Icon\} name="shirt" key=\$\{spin\}/);
  assert.ok(ICONS.shirt && typeof ICONS.shirt.d === 'string');
  assert.ok(DETAIL_LEAVE_MS > 0 && DETAIL_LEAVE_MS <= 300);
  const lo = read('public/js/screens/loadout.js');
  assert.match(lo, /if \(document\.querySelector\('\.lo-od'\)\) return;/, 'the overlay leaves the keys to the layer');
  const css = read('public/css/screens/loadout.css');
  // about 30 % for the information, the picture the rest; the picture above on a narrow or upright screen
  assert.match(css, /\.lo-od \{[^}]*grid-template-columns: minmax\(0, 1fr\) max\(30%, min\(100%, 320px\)\);/);
  assert.match(css, /@media \(max-width: 760px\), \(max-aspect-ratio: 1 \/ 1\) \{\s*\.lo-od \{ grid-template-columns: minmax\(0, 1fr\); grid-template-rows: 42% minmax\(0, 1fr\); \}/);
  assert.match(css, /\.lo-od__box\[data-dyn-live\] > img \{ visibility: hidden; transition: visibility 0s 420ms; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.lo-od, \.lo-od\.is-leaving,/);
});

test('English calls them outfits', () => {
  const en = JSON.parse(read('public/i18n/en.json'));
  for (const [k, v] of Object.entries(en)) if (typeof v === 'string' && !k.startsWith('_')) assert.ok(!/\bskins?\b/i.test(v), `${k}: ${v}`);
  assert.equal(en['时装'], 'Outfit');
});

// [CUSTOM 2026-11-28] (owner: "when the operator is already picked for custom slot, clicking it brings you to operator
// details like normal slots. add a 'switch' and 'x' button"; "remove the tooltip for view outfits and back to details …
// remove the number beside 'default' … the number of outfits beside outfit … the redundant 'default' that is smaller")
test('a filled custom slot: details on a press, switch (two arrows) and remove buttons; the outfit drawer without counts or hover text', async () => {
  const { readFileSync } = await import('node:fs');
  const root = new URL('../../public/', import.meta.url);
  const diy = readFileSync(new URL('js/screens/diy.js', root), 'utf8');
  assert.match(diy, /onSel=\$\{\(\) => onDetail\(slot\.slotId\)\} onSwitch=\$\{\(\) => onOpen\(slot\.slotId\)\} onRemove=\$\{\(\) => onEdit\(slot\.slotId, null\)\}/);
  assert.match(diy, /data-testid="diy-switch"[\s\S]{0,160}<\$\{Icon\} name="updown" \/>/);
  assert.match(diy, /data-testid="diy-remove"[\s\S]{0,160}<\$\{Icon\} name="close" \/>/);
  const lo = readFileSync(new URL('js/screens/loadout.js', root), 'utf8');
  assert.match(lo, /onDiyDetail=\$\{setSlotDetail\}/);
  assert.match(lo, /sKit\?\.base \? html`<\$\{OperatorDetail\}/);
  const det = readFileSync(new URL('js/screens/loadoutDetail.js', root), 'utf8');
  assert.ok(!/title=\$\{drawer \?/.test(det), 'no hover text on the picture');
  assert.ok(!/lo-od__lookn|套外观|'DEFAULT'/.test(det), 'no outfit counts, no second smaller "default"');
  // (owner: "in details, the art displayed should be e2 art"; "a zoom in of 20% on the position of their card position")
  assert.match(det, /chessArtUrl\(m, artChess, \{ golden: E2, skin: chosen, local \}\)/);
  assert.match(det, /chessArtLayout\(m, artChess, \{ golden: E2, skin: chosen, local, battle: true \}\)/);
  assert.match(det, /class="lo-od__box" style=\$\{zoomAt\}/);
  const css2 = readFileSync(new URL('css/screens/loadout.css', root), 'utf8');
  assert.match(css2, /\.lo-od__box \{ position: absolute; display: block; width: 120%; height: 120%;/);
  // (owner: "l2d's noticeably shrink after being loaded") the animations that did not land on their picture are put back
  // on it (render/dynFit.js), so the still picture is not held back (blurred) any more
  assert.ok(!/data-dyn-wait\] > img/.test(css2));
  const comp = readFileSync(new URL('js/ui/components.js', root), 'utf8');
  assert.match(comp, /updown: \{ d: /);
});
