// test/ui/loadout-cards.test.js — the 干员调配 tab's optional 卡片视图 (laid out after the event's 物资调配处): the stored
// view (the list stays the default), one operator card (an OperatorImage portrait — the owner's outfit, B6 —, the equipped
// skill and module, 潜能 as pips through cultivationView, the 已调整 mark, the 替补 ribbon), the 快速配置 columns beside it
// (the list rows' own handlers), the tier marker (the official shopLevelSprite tag, the CSS marker without it), the
// bottom bar's tier jumps and lock chip, the ⓘ sheet's own name, and the css rules of the view (text follows 文字大小, no
// !important, the 转场 only in the card view, no invented slogan). Hook-free views drawn as vnode trees. (The browser
// side: test/ui/loadout-cards.e2e.test.js.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSIONS } from '../../shared/versions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try { const body = readFileSync(path.join(ROOT, 'data', name), 'utf8'); return { ok: true, status: 200, json: async () => JSON.parse(body) }; } catch { return { ok: false, status: 404, json: async () => ({}) }; }
};
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const loadoutJs = await import('../../public/js/screens/loadout.js');
const { DeckCard, TierMark, LoadoutFoot, DiyDeckCards } = loadoutJs;
const { OutfitCycle, LookSwap } = await import('../../public/js/screens/loadoutDetail.js');
const { data } = await import('../../public/js/data.js');
const { OperatorImage, Img, PromotionIcon } = await import('../../public/js/ui/gameComponents.js');
const { OpCard } = await import('../../public/js/screens/settle.js');
await data.loadAll('chess', 'garrisons', 'assets', 'bonds', 'effects', 'backups');

const get = (id) => data.lookup('chess', id);
const INSIDE = 'chess_char_1_01_a';   // 隐现: S1 / S2 (default S2), MAR-X

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  if (typeof v.type === 'function' && ['QuickSkill', 'QuickModule', 'CultivationSelects', 'PotPips'].includes(v.type.name)) { yield* walk(v.type(v.props)); return; }
  yield* walk(v.props?.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const find = (tree, pred) => [...walk(tree)].filter(pred);
const byClass = (tree, c) => find(tree, (v) => hasClass(v, c));
const textOf = (v) => (v == null || typeof v === 'boolean' ? '' : typeof v !== 'object' ? String(v) : Array.isArray(v) ? v.map(textOf).join('') : textOf(v.props?.children));

const card = (props) => DeckCard({ m: null, chess: get(INSIDE), golden: get(get(INSIDE).goldenId), entries: {}, ops: {}, onPick: () => {}, onChange: () => {}, onOps: () => {}, ...props });

// [CUSTOM 2026-11-28] (owner: "in operator loadout, remove list view entirely. no list, 'list cards' slider at the bottom row")
test('the view: the cards alone — no stored view, no list / card switch, no list', () => {
  assert.equal(loadoutJs.loadoutViewPref, undefined);
  assert.equal(loadoutJs.RosterRow, undefined);
  const src = readFileSync(path.join(ROOT, 'public/js/screens/loadout.js'), 'utf8');
  assert.ok(!/ViewSwitch|loadout\.view|lo-list|RosterRow/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
  assert.match(src, /<div class="lo lo--deck" role="dialog"/, 'the cards\' backdrop on every page');
  const css = readFileSync(path.join(ROOT, 'public/css/screens/loadout.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/\.lo-list|\.lo-card\b|\.lo-body|\.lo-roster|\.lo-detail\b|\.lo-skins|\.diy-slot|\.diy-opt|:not\(\.lo--deck\)/.test(css), 'no list, detail pane, 皮肤 grid or 自选 tab styles left');
});

// [CUSTOM 2026-11-23] (owner: "remove the 55 and 50 symbols … remove the skill and module icon inside the portrait … add the
// symbol for rarity") no levels and no kit row; the official rarity strip under the portrait
test('a card: tier, the rarity stars, name (no levels, kit row or 潜能 pips); with onPick a press anywhere picks it', () => {
  const picks = [];
  const c = card({ onPick: (id) => picks.push(id) });
  assert.ok(hasClass(c, 'lo-op') && hasClass(c, 'lo-op--t1'));
  assert.equal(c.props['data-chess'], INSIDE);
  assert.equal(c.props.role, 'listitem');
  assert.equal(byClass(c, 'lo-op__lvrow').length, 0);
  assert.equal(byClass(c, 'lo-op__kit').length, 0);
  const stars = byClass(c, 'lo-op__stars')[0];
  assert.equal(stars.props.alt, `${get(INSIDE).rarity}★`);
  assert.equal(textOf(stars.props.fallback), '★'.repeat(get(INSIDE).rarity));
  assert.equal(textOf(byClass(c, 'lo-op__name')[0]), get(INSIDE).name);
  // [CUSTOM 2026-11-23] (owner: "remove potential and level all together") no 潜能 pips
  assert.equal(byClass(c, 'lo-op__pot').length, 0);
  assert.equal(byClass(c, 'lo-op__flag').length, 0, 'nothing changed: no mark');
  assert.equal(byClass(c, 'lo-op__ribbon').length, 0);
  assert.equal(byClass(c, 'lo-op__qs').length, 0, 'no choices without `quick`');
  byClass(c, 'lo-op__pick')[0].props.onClick();
  byClass(c, 'lo-op__card')[0].props.onClick({ target: { closest: () => null } });
  byClass(c, 'lo-op__card')[0].props.onClick({ target: { closest: () => ({}) } }); // a press on a control inside: not a pick
  assert.deepEqual(picks, [INSIDE, INSIDE]);
  // the card view passes no onPick: the portrait is no button and nothing takes a press
  const still = card({ onPick: null });
  assert.equal(byClass(still, 'lo-op__pick')[0].type, 'div');
  assert.equal(byClass(still, 'lo-op__card')[0].props.onClick, undefined);
});

test('a card\'s picture is an OperatorImage portrait (the owner\'s picture-only outfit, B6), its avatar the fallback', () => {
  const imgs = find(card(), (v) => v.type === OperatorImage);
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].props.chess.chessId, INSIDE);
  assert.equal(imgs[0].props.portrait, true);
  assert.equal(imgs[0].props.avatarFallback, true);
  assert.equal(imgs[0].props.ownerId, undefined, 'the local picker: this browser\'s own outfit');
});

test('#811: every version, tier and normal / elite form uses its actual promotion phase and level', () => {
  const m = data.get('assets');
  // activity_table AUTOCHESS_SEASON charChessDataDict.status (PHASE_1 / PHASE_2), both seasons.
  const levels = { 1: [[1, 55], [2, 50]], 2: [[1, 60], [2, 55]] };
  for (const version of VERSIONS) {
    const chess = JSON.parse(readFileSync(path.join(ROOT, 'data', version.dir, 'chess.json'), 'utf8'));
    const backups = JSON.parse(readFileSync(path.join(ROOT, 'data', version.dir, 'backups.json'), 'utf8'));
    for (const c of Object.values(chess)) {
      assert.deepEqual([c.status.phase, c.status.level], (levels[c.tier] || [[2, 1], [2, 60]])[Number(c.isGolden)], `${version.id} ${c.chessId}`);
      // ([CUSTOM 2026-11-23] the card view's cards no longer show the levels: the owner had them removed)
    }
    // Backups supply the actual forms for both stand-ins and DIY operators; their phase is not their rarity.
    for (const unit of Object.values(backups.units)) for (const form of Object.values(unit.forms)) {
      const rec = { ...unit, ...form, tier: 1, isGolden: true };
      const tree = OpCard({ u: { id: unit.charId }, gd: { m, backups, chess: () => rec }, i: 0 });
      const icon = find(tree, (v) => v.type === PromotionIcon)[0];
      assert.equal(PromotionIcon(icon.props).props.src, m.ui[`elite/elite_${form.status.phase}`]);
      assert.equal(textOf(byClass(tree, 'sop__lv')[0]), String(form.status.level));
    }
  }
});

test('promotion icons: E0, E1 and E2 use the official images or a phase-specific missing-art fallback', () => {
  for (const phase of [0, 1, 2]) {
    const icon = PromotionIcon({ m: null, phase, class: 'phase-test' });
    assert.equal(icon.props.src, null);
    assert.equal(textOf(icon.props.fallback), `E${phase}`);
  }
  for (const phase of [undefined, null, -1, 3]) assert.equal(PromotionIcon({ m: null, phase }), null);
});

test('a card follows the loadout: the chosen skill and module lit in its column, the 已调整 mark, the 替补 ribbon', () => {
  const c = card({ entries: { [INSIDE]: { skill: 0, module: 'none' } }, notOwned: true, quick: true, onChange() {} });
  assert.ok(hasClass(c, 'is-changed') && hasClass(c, 'is-standin'));
  assert.deepEqual(byClass(c, 'lo-q--skill').map((b) => b.props['aria-pressed']), ['true', 'false']);
  // (不装备 is no place of its own beside a module: the module is simply not lit)
  assert.deepEqual(byClass(c, 'lo-q--mod').map((b) => [b.props['data-module'], b.props['aria-pressed']]), [['uniequip_002_inside', 'false']]);
  assert.equal(byClass(c, 'lo-op__flag').length, 1);
  assert.equal(textOf(byClass(c, 'lo-op__ribbon')[0]), '替补');
});

// [CUSTOM 2026-11-23] (owner: "move the skills and modules selection to the column") both in the card's left column
test('the card\'s column: three skill places, then three module places (不装备 only without a module), the missing ones empty; the list\'s handlers', () => {
  const changes = [];
  const on = { onChange: (id, p) => changes.push([id, p]) };
  const sk = card({ quick: true, ...on });
  assert.ok(hasClass(sk, 'is-quick'));
  const rail = byClass(sk, 'lo-op__rail')[0];
  const skills = byClass(rail, 'lo-q--skill');
  assert.deepEqual(skills.map((b) => [b.props['data-skill'], b.props['aria-pressed']]), [[0, 'false'], [1, 'true']]);
  assert.equal(byClass(byClass(rail, 'lo-op__qs')[0], 'lo-q--empty').length, 1, 'a two-skill chess: its third place empty');
  assert.equal(byClass(byClass(rail, 'lo-op__qs')[1], 'lo-q--empty').length, 2, 'one module: two empty places');
  skills[0].props.onClick();
  const mods = byClass(byClass(card({ quick: true, ...on }), 'lo-op__rail')[0], 'lo-q--mod');
  assert.deepEqual(mods.map((b) => b.props['data-module']), ['uniequip_002_inside']);
  mods[0].props.onClick();
  assert.deepEqual(changes, [[INSIDE, { skill: 0 }], [INSIDE, { module: 'uniequip_002_inside' }]]);
  assert.equal(find(card({ quick: true, ...on }), (v) => v.type === 'select').length, 0, '[CUSTOM 2026-11-23] no 潜能 / 练度 selects');
  // a chess without an elite form has no module to choose: three empty places, nothing selectable
  const noElite = DeckCard({ m: null, chess: get(INSIDE), golden: null, entries: {}, ops: {}, quick: true, onPick() {}, onChange() {} });
  assert.equal(byClass(noElite, 'lo-q--mod').length, 0);
  assert.equal(byClass(byClass(noElite, 'lo-op__qs--mod')[0], 'lo-q--empty').length, 3);
});

// [CUSTOM 2026-11-23] (owner: the bottom row the same on every tab and in both views — the filters at the left; the save
// state and the tab's count in slots of their own, 仅看已调整 and the list / card switch at the right)
test('the bottom row: filters at the left; the save state, the count, 仅看已调整 and the switch at the right, on every tab', () => {
  const changes = [];
  const props = { filters: {}, onFilters() {}, bonds: [], syncText: '已同步', syncCls: 'is-ok', count: { label: '已调整', n: 3, total: 112 } };
  for (const deck of [false, true]) {
    const foot = LoadoutFoot({ ...props, deck, onChanged: (on) => changes.push(on) });
    assert.equal(find(foot, (v) => v.type?.name === 'Filters').length, 1, 'the filters');
    const side = byClass(foot, 'lo-foot__side')[0];
    assert.deepEqual(side.props.children.filter(Boolean).map((c) => c.props?.class || c.type?.name), [
      'lo-foot__status lo-sync is-ok', 'lo-foot__count lo-count', 'lo-toggle'], 'no list / card switch: the three end at the right');
    assert.equal(textOf(byClass(side, 'lo-foot__status')[0]), '已同步');
    assert.equal(textOf(byClass(side, 'lo-foot__count')[0]), '已调整 3/112');
    byClass(side, 'lo-toggle')[0].props.onClick();
  }
  assert.deepEqual(changes, [true, true]);
  // 自选编队: nothing to filter, no 仅看已调整 (both drawn, off, so nothing moves)
  const diy = LoadoutFoot({ ...props, filtersOff: true, onChanged: null });
  assert.equal(find(diy, (v) => v.type?.name === 'Filters')[0].props.disabled, true);
  assert.equal(byClass(diy, 'lo-toggle')[0].props.disabled, true);
  // an empty save state keeps its slot
  assert.equal(byClass(LoadoutFoot({ ...props, syncText: '' }), 'lo-foot__status').length, 1);
  // [CUSTOM 2026-11-28] (owner: "a confirm button to the left of save status on bottom row") the 自选 picker's lead
  const lead = { type: 'b', props: { class: 'lead' } };
  const withLead = byClass(LoadoutFoot({ ...props, lead }), 'lo-foot__side')[0].props.children.filter(Boolean);
  assert.equal(withLead[0], lead, 'before the save state');
});

// [CUSTOM 2026-11-28] (owner: "add a switch button on top right of card art, that switches the operator to the next outfit";
// the card "will show up when the card in cards view is clicked on. of course not overlapping with other clickables")
test('a card with `outfits`: the outfit switch beside the picture\'s button, the picture under LookSwap; the left column takes no pick', () => {
  const c = card({ outfits: true, onPick() {} });
  const cyc = find(c, (v) => v.type === OutfitCycle);
  assert.equal(cyc.length, 1);
  assert.equal(cyc[0].props.charId, get(INSIDE).charId);
  assert.ok(byClass(c, 'lo-op__card')[0].props.children.flat().includes(cyc[0]), 'a sibling of the picture\'s button (a button holds no button)');
  assert.equal(find(c, (v) => v.type === LookSwap).length, 1);
  assert.equal(find(card(), (v) => v.type === OutfitCycle).length, 0, 'not without `outfits`');
  assert.ok(hasClass(byClass(c, 'lo-op__card')[0], 'is-press'));
  const src = readFileSync(path.join(ROOT, 'public/js/screens/loadout.js'), 'utf8');
  assert.match(src, /closest\?\.\('button, select, input, \.lo-op__rail'\)/);
  assert.match(src, /onPick=\$\{openDetail\}/);
});

// [CUSTOM 2026-11-28] (owner: "for custom squads operator picking, remove that tab entirely … when you click on the custom
// operator, transition to another card view only picker")
test('the 自选 slots: one card a slot of the tier, a press opens that slot\'s picker; no 自选编队 tab', () => {
  const opened = [];
  const slots = [{ slotId: 'a', tier: 5 }, { slotId: 'b', tier: 5 }, { slotId: 'c', tier: 6 }];
  const cards = DiyDeckCards({ m: null, tier: 5, slots, picks: {}, onOpen: (id) => opened.push(id) });
  assert.deepEqual(cards.map((c) => c.props['data-diy-slot']), ['a', 'b']);
  cards[1].props.onClick();
  assert.deepEqual(opened, ['b']);
  assert.equal(DiyDeckCards({ m: null, tier: 4, slots, picks: {}, onOpen() {} }), null);
  const src = readFileSync(path.join(ROOT, 'public/js/screens/loadout.js'), 'utf8');
  assert.ok(!/data-tab="diy"/.test(src), 'no tab');
  assert.match(src, /onDiy=\$\{openPicker\}/);
  assert.match(src, /<main class="lo-deckwrap lo-deckwrap--pick">\s*<\$\{DiyPickerView\}[\s\S]*?draft=\$\{diyDraft\} onDraft=\$\{setDiyDraft\} onDetail=/, 'the cards picker in the deck\'s place');
  assert.match(src, /data-testid="diy-confirm" disabled=\$\{!dKit\?\.pick\}/);
});

test('the tier marker: the official shopLevelSprite tag of that tier, the CSS marker (NO. and the numeral) without it', () => {
  const m = { ui: { 'shopLevelSprite/shop_level_tag_5': '/assets/ui/shopLevelSprite/shop_level_tag_5.png' } };
  const art = TierMark({ m, tier: 5, count: 18 });
  assert.ok(hasClass(art, 'lo-tmark') && hasClass(art, 'tier--5'));
  assert.equal(art.props['aria-hidden'], 'true');
  const img = find(art, (v) => v.type === Img)[0];
  assert.equal(img.props.src, '/assets/ui/shopLevelSprite/shop_level_tag_5.png');
  assert.equal(img.props.class, 'lo-tmark__art');
  assert.equal(textOf(byClass(art, 'lo-tmark__cnt')[0]), '18');
  // the fallback: drawn when the manifest has no such sprite or the picture fails (Img)
  const css = img.props.fallback;
  assert.ok(hasClass(css, 'lo-tmark__css'));
  assert.equal(textOf(byClass(css, 'lo-tmark__no')[0]), 'NO.');
  assert.equal(textOf(byClass(css, 'lo-tmark__n')[0]), 'V');
  assert.equal(find(TierMark({ m: null, tier: 2, count: 1 }), (v) => v.type === Img)[0].props.src, null, 'no manifest: the CSS marker');
});

test('the card view says a locked loadout once — the bottom row\'s save state —, not in the drawer (§35.18)', () => {
  const src = readFileSync(path.join(ROOT, 'public/js/screens/loadout.js'), 'utf8');
  assert.match(src, /locked: \[N_\('本局已锁定 · 下一局生效'\), 'is-warn'\]/, 'the save state says it');
  // [CUSTOM 2026-11-28] no line above the cards; the detailed information menu says it too (screens/loadoutDetail.js)
  assert.match(src, /onReset=\$\{resetOne\} locked=\$\{locked\}/);
  assert.ok(!/lockedText/.test(src));
  // [CUSTOM 2026-11-23] (owner) no ⓘ 卡片视图说明, 快速配置 button or 更多 menu
  assert.ok(!/loadout-help|loadout-quick"|loadout-more|DeckHelp/.test(src));
});

// [CUSTOM 2026-11-23] (owner: "for cards view theres an animation that fades in and pans everything to the left. i want this
// animation for list as well") the 转场 in both views; the top bar and the bottom row stay still; phones (≤1000 px, whose
// roster / detail toggle would replay it) keep the list still
test('the 转场: the backdrop, the tier groups, 干员持有 and a 自选 picker come in (from the right); the top bar and the bottom row never move', () => {
  const raw = readFileSync(path.join(ROOT, 'public/css/screens/loadout.css'), 'utf8');
  const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const lo = rules.find((r) => r.sel === '.lo');
  assert.match(lo.body, /animation:\s*lo-in 200ms/, 'the overlay opens as before');
  for (const r of rules.filter((x) => /animation:\s*lo-tr-/.test(x.body))) {
    for (const sel of r.sel.split(',')) assert.match(sel.trim(), /^\.lo--deck /, `${sel.trim()}: a 转场 rule of the overlay`);
    assert.ok(!/lo-top|lo-foot/.test(r.sel), `${r.sel}: the top bar and the bottom row stay still`);
  }
  assert.match(css, /^\.lo--deck \.lo-tgroup \{ animation: lo-tr-right/m);
  // [CUSTOM 2026-11-28] (owner: "transition to another card view only picker") the 自选 slot's picker comes in too
  assert.match(css, /^\.lo--deck \.own, \.lo--deck \.diy-pick \{ animation: lo-tr-right/m);
  assert.ok(!/lo-drawer-in|lo-tr-veil/.test(css), 'no dead or background-colour animation');
  assert.ok(!/RHODES ISLAND|OPERATOR DISPATCH/.test(css), 'no invented slogan (the official tag carries its own line)');
});

test('the view\'s css: every text size follows 文字大小 (var(--t)), no !important', () => {
  const css = readFileSync(path.join(ROOT, 'public/css/screens/loadout.css'), 'utf8');
  const at = css.indexOf('卡片 (js/screens/loadout.js DeckView');
  assert.ok(at > 0, 'the card view section');
  const section = css.slice(at);
  const sizes = [...section.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((v) => v !== 'inherit');
  assert.ok(sizes.length >= 12);   // ([CUSTOM 2026-11-23] fewer since the ⓘ sheet, 快速配置 button, popovers and the card levels went)
  assert.deepEqual(sizes.filter((v) => !v.includes('var(--t)')), [], 'font sizes through var(--t)');
  assert.ok(!/!important/.test(section));
});
