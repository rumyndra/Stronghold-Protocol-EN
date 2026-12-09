// [CUSTOM 2026-11-26] (owner: "remove the item slot thing we added today, use our version currently in bottom left corner of
// operator. make that bigger and able to click on the items equipped and bring up option to destroy and item banner" — then,
// shown the game locks equipped items: "dont do it then": the banner, no destroy)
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
const { UnitView } = await import('../../public/js/render/units.js');
const { data } = await import('../../public/js/data.js');
await data.loadAll('chess', 'items', 'assets');
const { resolveDetail } = await import('../../public/js/ui/detailPanel.js');

test('the slot plate of earlier today is gone', () => {
  const game = read('public/js/screens/game.js');
  assert.doesNotMatch(game, /EquipSlots|equipOver|equipSlots\.js/);
  assert.doesNotMatch(read('public/css/screens/game-panels.css'), /\.eqslots/);
});

test('the plates are hit-testable; app.js turns a tap on one into itemClick (a press that moves drags the piece) — the selected operator\'s only', () => {
  const app = read('public/js/render/app.js');
  // ([CUSTOM 2026-11-27] owner: "Sometimes when I drag an operator, it does a little stutter and rejects the drag") a press on
  // a slot over a piece of ours waits: a drag of the piece when it moves, the slot's tap when it is released still
  assert.match(app, /if \(mode !== 'battle' && focusSlotAt\(ev\.x, ev\.y\) && drag\.pointerDown\(ev\)\) \{\n\s+pendingPip = /);
  assert.match(app, /if \(emitItemPip\(ev, e\)\) return;/);
  assert.match(app, /if \(pip && !drag\.dragging\) \{ const tap = drag\.pressed; drag\.reset\(\); if \(tap\) emitItemPip\(pip\.ev, pip\.e\); \}/);
  assert.match(app, /v\._pipItems = Array\.isArray\(e\.piece\.items\) \? e\.piece\.items : \[\]; v\._pipHolder = e\.piece\.uid;/);
  // [CUSTOM 2026-11-26] (owner: "For items equipped by operator, make them non tappable. When the operator is tapped, that's
  // when the item is tappable") nothing answers without a focus, and only the focused view answers
  assert.match(app, /function focusSlotAt\(x, y\) \{\n    if \(!itemFocus\) return null;\n    for \(const v of views\.values\(\)\) \{\n      if \(!v \|\| typeof v\.itemPipAt !== 'function' \|\| !v\._itemFocus\) continue;/);
  assert.match(app, /function emitItemPip\(ev, e\) \{\n    const hit = focusSlotAt\(ev\.x, ev\.y\);\n    if \(!hit\) return false;/);
  assert.match(app, /else if \(hit\.kind === 'srange'\) emit\('skillRangeClick'/);
  // [CUSTOM 2026-11-27] a press on the focused row keeps the selection and the card (the screen's field-press listener asks
  // itemSlotAtClient first, as it skips the underframe's buttons)
  assert.match(app, /itemSlotAtClient\(clientX, clientY\) \{[\s\S]*?return focusSlotAt\(p\.x, p\.y\)\?\.kind \|\| null;/);
  assert.match(read('public/js/ui/fieldHost.js'), /'itemSlotAtClient'/);
  assert.match(read('public/js/screens/game.js'), /if \(e\?\.target\?\.closest\?\.\('\.uframe'\)\) return;\n      const L = live\.current;\n[\s\S]{0,400}?if \(L\.view\?\.itemSlotAtClient\?\.\(e\.clientX, e\.clientY\)\) return;\n      pressSel\.current = L\.sel \? L\.sel\.uid : null;/);
  assert.match(app, /if \(v\._focusGen !== itemFocusGen && typeof v\.setItemFocus === 'function'\) \{ v\._focusGen = itemFocusGen; const on = isItemFocus\(key\); v\.setItemFocus\(on, on \? itemSrange : null\); \}/);
  assert.match(read('public/js/screens/game.js'), /view\.on\('itemClick', \(e\) => \{[\s\S]*?setDetail\(\{ kind: 'worn', id: e\.itemId, itemUid: e\.itemUid \?\? null, holderUid: e\.holderUid \?\? null, focus: e\.focus \?\? null \}\);/);
  assert.match(read('public/js/ui/fieldHost.js'), /'setItemFocus'/);
});

test('UnitView.itemPipAt finds the plate under a point (while selected)', () => {
  const ctx = fakeViewCtx(fake.P, { assets: { picture: () => null, image: () => Promise.resolve(null), spineEntry: () => null }, cam: () => ({}) });
  const v = new UnitView(ctx, { id: 1, side: 'ally', kind: 'chess', defId: 'char_x', tier: 3, x: 5, y: 12, maxHp: 1000 }, { prep: true });
  v.setItems(['a', 'b']);
  v.setItemFocus(true);
  v.itemPips[0].position.set(100, 200); v.itemPips[0].width = v.itemPips[0].height = 30; v.itemPips[0].visible = true;
  v.itemPips[1].position.set(132, 200); v.itemPips[1].width = v.itemPips[1].height = 30; v.itemPips[1].visible = true;
  assert.equal(v.itemPipAt(100, 200), 0);
  assert.equal(v.itemPipAt(140, 210), 1);
  assert.equal(v.itemPipAt(300, 300), -1);
  // not selected: drawn, not tappable (the press reaches the operator under the plate)
  v.setItemFocus(false);
  assert.equal(v.itemPipAt(100, 200), -1);
  assert.equal(v.slotAt(100, 200), null);
  v.setItemFocus(true);
  v.itemPips[1].visible = false;
  assert.equal(v.itemPipAt(140, 210), -1);
  v.destroy();
});

// [CUSTOM 2026-11-26] (owner: "the position is too high. I want three slots in a row. First 2 are item slots. Third slot is
// skill range icon. All are same size")
const opView = (items, prep = true) => {
  const ctx = fakeViewCtx(fake.P, { assets: { picture: () => null, image: () => Promise.resolve(null), spineEntry: () => null }, cam: () => ({}) });
  const v = new UnitView(ctx, { id: 1, side: 'ally', kind: 'op', defId: 'char_x', tier: 3, x: 5, y: 12, maxHp: 1000 }, { prep });
  v.setItems(items);
  v.screen.x = 400; v.screen.y = 300;
  return v;
};

// [CUSTOM 2026-11-27] (owner: "for the two item slots and skill range indicator button, remove the slot from the range
// button, size and position both items and skill button roughly where i drew them") the drawing, measured on the selection
// diamond (corners 0.955 tile from the feet): item plates about 0.26 tile, centred near (−0.30, +0.34) and (+0.01, +0.34)
// tile; the button about 0.48 tile, centred near (+0.51, +0.23); all bottoms on one line about 0.47 tile below the feet
test('the item slots in the diamond\'s lower left, the larger skill-range button right of them (the owner\'s drawing)', async () => {
  const { slotRowAt, SLOT_ROW } = await import('../../public/js/render/units.js');
  const s = 184;   // the drawing's zoom
  const row = slotRowAt(s);
  const v = opView(['a']);
  v.setItemFocus(true, { on: false, icons: null });
  v._layoutSlots(s);
  const at = (sp) => [sp.x, sp.y, sp.width];
  // slot 1 the item, slot 2 an empty frame, then the toggle
  assert.equal(v.slotFrames.length, 1);
  const [a, f, t] = [at(v.itemPips[0]), at(v.slotFrames[0]), at(v.srangePip)];
  const rel = (p) => [(p[0] - 400) / s, (p[1] - 300) / s];
  const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, `${msg}: ${got.toFixed(3)} vs ${want}`);
  near(rel(a)[0], -0.30, 0.03, 'item 1 x'); near(rel(a)[1], 0.34, 0.03, 'item 1 y');
  near(rel(f)[0], 0.015, 0.03, 'item 2 x'); assert.equal(f[1], a[1]);
  near(rel(t)[0], 0.51, 0.04, 'button x'); near(rel(t)[1], 0.23, 0.03, 'button y');
  // sizes: the items' plates one size, about a quarter tile; the button about twice as large, its icon filling its sprite
  assert.equal(a[2], f[2]);
  near(a[2] * SLOT_ROW.fill / s, 0.26, 0.02, 'plate');
  near(t[2] / s, 0.48, 0.03, 'button');
  // one bottom line, inside the diamond's lower half
  near(a[1] + a[2] * SLOT_ROW.fill / 2, t[1] + t[2] / 2, 0.5, 'bottoms');
  assert.ok(a[1] - a[2] * SLOT_ROW.fill / 2 > 300 && t[1] - t[2] / 2 > 300 - s * 0.03, 'below the feet (the button\'s top about level with them)');
  // the toggle draws its icon alone (no plate) and is hit-tested over all of it
  assert.equal(v.srangePip._fill, 1);
  // hit tests while selected: the item, the toggle (to its icon's corners), the empty frame (swallowed)
  assert.equal(v.itemPipAt(a[0], a[1]), 0);
  assert.equal(v.slotAt(t[0], t[1]), 'srange');
  assert.equal(v.slotAt(t[0] + t[2] * 0.48, t[1] - t[2] * 0.48), 'srange');
  assert.equal(v.slotAt(t[0] + t[2] * 0.5 + 6, t[1]), null);
  assert.equal(v.slotAt(f[0], f[1]), 'empty');
  assert.equal(v.itemPipAt(a[0] + a[2] * SLOT_ROW.fill / 2 + 6, a[1]), -1);
  // the slots do not overlap
  assert.ok(f[0] - a[0] > a[2] * SLOT_ROW.fill && t[0] - t[2] / 2 > f[0] + f[2] * SLOT_ROW.fill / 2);
  assert.equal(row.range.size, t[2]);
  // deselected: the item stays drawn in place, the frame and the toggle go, nothing answers
  v.setItemFocus(false);
  v._layoutSlots(s);
  assert.deepEqual(at(v.itemPips[0]), a);
  assert.equal(v.itemPips[0].visible, true);
  assert.equal(v.slotFrames.length, 0);
  assert.equal(v.srangePip.visible, false);
  assert.equal(v.itemPipAt(a[0], a[1]), -1);
  assert.equal(v.slotAt(t[0], t[1]), null);
  v.destroy();
});

test('no toggle: nothing right of the items; a third (morph) item goes left of the first; no frames off the prep surfaces', () => {
  const s = 92;
  const v = opView(['a', 'b', 'morph']);
  v.setItemFocus(true, null);
  v._layoutSlots(s);
  assert.equal(v.srangePip, null);
  assert.equal(v.slotFrames.length, 0);
  const xs = v.itemPips.map((p) => p.x);
  const step = xs[1] - xs[0];
  assert.ok(Math.abs(xs[2] - (xs[0] - step)) < 1e-6, 'the morph item left of slot 1');
  assert.equal(v.itemPips[2].y, v.itemPips[0].y);
  v.destroy();
  const w = opView([], false);   // a combat view: no row at all
  w.setItemFocus(true, { on: true, icons: null });
  w._layoutSlots(s);
  assert.equal(w.slotFrames.length, 0);
  assert.equal(w.srangePip.visible, false);
  w.destroy();
});

test('the slots keep their place on the diamond with the zoom / screen (px per tile); tappable when zoomed out', async () => {
  const { slotRowAt, SLOT_ROW } = await import('../../public/js/render/units.js');
  const ref = slotRowAt(184);
  for (const s of [92, 140, 184, 300]) {
    const r = slotRowAt(s);
    // a share of the tile: the same places relative to the diamond at every size
    assert.ok(Math.abs(r.dx(0) / s - ref.dx(0) / 184) < 1e-9 && Math.abs(r.dy / s - ref.dy / 184) < 1e-9);
    assert.ok(Math.abs(r.range.dx / s - ref.range.dx / 184) < 1e-9 && Math.abs(r.range.size / s - ref.range.size / 184) < 1e-9);
  }
  for (const s of [30, 40, 53]) {
    const r = slotRowAt(s);
    assert.ok(r.plate >= SLOT_ROW.plateMin && r.range.size >= SLOT_ROW.rangeMin);
    // never overlapping: item 2 right of item 1, the button right of item 2
    assert.ok(r.dx(1) - r.dx(0) >= r.plate + 2);
    assert.ok(r.range.dx - r.range.size / 2 >= r.dx(1) + r.plate / 2 + 4);
  }
});

test('itemFocusOf: the operator the latest tap opened, the item banner\'s wearer, else the selected piece', async () => {
  const { itemFocusOf } = await import('../../public/js/ui/underframe.js');
  assert.equal(itemFocusOf(null, null), null);
  assert.deepEqual(itemFocusOf({ uid: 4 }, null), { uid: 4 });
  assert.deepEqual(itemFocusOf(null, { kind: 'piece', uid: 7 }), { uid: 7 });
  assert.deepEqual(itemFocusOf({ uid: 4 }, { kind: 'unit', unitId: 33, uid: 9 }), { unitId: 33 });
  assert.deepEqual(itemFocusOf(null, { kind: 'unit', unitId: null, uid: 9, prepMapChar: true }), { uid: 9, mapChar: true });
  assert.deepEqual(itemFocusOf(null, { kind: 'worn', holderUid: 7, focus: { uid: 7 } }), { uid: 7 });
  assert.deepEqual(itemFocusOf(null, { kind: 'worn', holderUid: null, focus: { unitId: 33 } }), { unitId: 33 });
  assert.deepEqual(itemFocusOf(null, { kind: 'worn', holderUid: 7 }), { uid: 7 });
  assert.deepEqual(itemFocusOf({ uid: 4 }, { kind: 'chess', id: 'x' }), { uid: 4 });
  assert.equal(itemFocusOf(null, { kind: 'enemy', id: 'x' }), null);
});

test('a worn item resolves to its banner without the destroy (no piece), with its wearer; gone from the wearer: nothing', () => {
  const holder = { uid: 7, kind: 'chess', id: 'x', items: [{ uid: 70, kind: 'item', id: 'chess_item_1_01_e_a' }] };
  const pieces = new Map([[7, { piece: holder, area: 'board' }]]);
  const r = resolveDetail({ kind: 'worn', id: 'chess_item_1_01_e_a', itemUid: 70, holderUid: 7 }, pieces);
  assert.equal(r.type, 'item'); assert.equal(r.piece, undefined); assert.equal(r.worn.holder, holder); assert.equal(r.worn.itemUid, 70);
  // a scouted board: no wearer of the viewer's, the banner alone
  assert.deepEqual(resolveDetail({ kind: 'worn', id: 'chess_item_1_01_e_a', itemUid: null, holderUid: null }, pieces).worn, { holder: null, itemUid: null });
  holder.items = [];
  assert.equal(resolveDetail({ kind: 'worn', id: 'chess_item_1_01_e_a', itemUid: 70, holderUid: 7 }, pieces), null);
  const dp = read('public/js/ui/detailPanel.js');
  assert.match(dp, /\], wornActions\(detail\.worn, \{ editable: editable && !passive, unequipAllowed, onUnequip \}\)\]\} \/>/);
  assert.match(dp, /if \(!worn \|\| !editable \|\| !unequipAllowed \|\| typeof onUnequip !== 'function'/);
});

test('the skill-range toggle left the diamond for the slot row; the screen wires focus and the toggle', () => {
  // [CUSTOM 2026-11-26] (owner: "Third slot is skill range icon")
  assert.doesNotMatch(read('public/css/screens/game-panels.css'), /\.uframe__btn--srange|\.uframe__srange/);
  const uf = read('public/js/ui/underframe.js');
  assert.doesNotMatch(uf, /uframe__btn--srange|SkillRangeToggle/);
  assert.match(uf, /height:\$\{half \* 2\}px;--uf-s:\$\{s\}px`\}/);
  const game = read('public/js/screens/game.js');
  assert.doesNotMatch(game, /skillRange=\$\{/);
  assert.match(game, /const itemFocus = itemFocusOf\(sel, detailTarget\);/);
  assert.match(game, /const srangeSlot = itemFocus && showPrep && cardRange\?\.skillGrid \? \{ on: skillRangeOn, icons: skillRangeIcons\(\) \} : null;/);
  assert.match(game, /useEffect\(\(\) => \{ view\?\.setItemFocus\?\.\(itemFocus, srangeSlot\); \}, \[view, itemFocusKey\]\);/);
  assert.match(game, /view\.on\('skillRangeClick', \(\) => \{[\s\S]*?toggle\(\);/);
});
