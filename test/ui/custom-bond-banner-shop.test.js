// [CUSTOM 2026-11-27] (owner: "have alliance banner only scrollable when it would cover the shop otherwise") the bond
// popup keeps its natural height (no scrolling, no reserved gutter) while it fits; only when it would reach the open shop
// bar's parts under it (or, with no shop under it, the HUD's bottom) is it capped there and scrolls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const src = read('public/js/ui/bondStrip.js');
const css = read('public/css/screens/game-panels.css');
const rule = (sel) => {
  const i = css.indexOf(`${sel} {`);
  assert.ok(i >= 0, `${sel} rule`);
  return css.slice(i, css.indexOf('}', i));
};

test('the cap ends just above a shop part under the popup, else at the HUD bottom', async () => {
  const { bondPopupDock, BPOP_DOCK_GAP, BPOP_BOTTOM_GAP } = await import('../../public/js/ui/bondStrip.js');
  const R = 40;
  const exit = { left: 10, top: 8, bottom: 40 };
  const top = 40 + R * BPOP_DOCK_GAP;
  const base = { exit, parts: [], top: 84, hostH: 412, rem: R, left: 0, width: 216 };
  // no shop (combat / settle): the HUD's bottom, as before
  const none = bondPopupDock({ ...base, shop: [] });
  assert.ok(Math.abs(none.maxHeight - (412 - top - R * BPOP_BOTTOM_GAP)) < 1e-9);
  // the card row reaches under the popup: it ends the small gap above the row's top
  const row = { left: 120, right: 900, top: 300 };
  const capped = bondPopupDock({ ...base, shop: [row] });
  assert.ok(Math.abs(capped.maxHeight - (300 - R * BPOP_BOTTOM_GAP - top)) < 1e-9);
  // the lowest-reaching (highest) part under it wins
  const two = bondPopupDock({ ...base, shop: [row, { left: 200, right: 260, top: 260 }] });
  assert.ok(Math.abs(two.maxHeight - (260 - R * BPOP_BOTTOM_GAP - top)) < 1e-9);
  // a shop part beside it (the folded tab at the bottom right, the row starting right of the popup): no cap from it
  const beside = bondPopupDock({ ...base, shop: [{ left: 291, right: 905, top: 307 }, { left: 780, right: 905, top: 330 }] });
  assert.equal(beside.maxHeight, none.maxHeight);
  // the popup's own css left counts when there is no exit button to dock to (the 'right' / 'beside' places)
  const right = bondPopupDock({ exit: null, parts: [], top: 84, hostH: 412, rem: R, left: 650, width: 216, shop: [{ left: 291, right: 905, top: 307 }] });
  assert.ok(Math.abs(right.maxHeight - (307 - R * BPOP_BOTTOM_GAP - 84)) < 1e-9);
  // a part above the popup's own top is not kept clear (it would squash the popup), and the floor stays one rem
  assert.equal(bondPopupDock({ ...base, shop: [{ left: 0, right: 900, top: 20 }] }).maxHeight, none.maxHeight);
  assert.equal(bondPopupDock({ ...base, shop: [{ left: 0, right: 900, top: top + 5 }] }).maxHeight, R);
  // (owner: "alliance banner and chat: yes same for that too") the 交流 button under it (915 × 412: x 10–82, top 376)
  // ends it above the button even with no shop (combat), and the lower of shop / chat does not override the higher
  const chat = { left: 10, right: 82, top: 376 };
  const combat = bondPopupDock({ ...base, shop: [chat] });
  assert.ok(Math.abs(combat.maxHeight - (376 - R * BPOP_BOTTOM_GAP - top)) < 1e-9);
  assert.ok(Math.abs(bondPopupDock({ ...base, shop: [chat, row] }).maxHeight - capped.maxHeight) < 1e-9);
  // no width measured (not laid out): the shop is not consulted
  assert.equal(bondPopupDock({ ...base, width: 0, shop: [row] }).maxHeight, none.maxHeight);
});

test('dockPopup measures the shop bar\'s visible parts, not its box', async () => {
  const { SHOP_PARTS, CORNER_PARTS, BELOW_PARTS } = await import('../../public/js/ui/bondStrip.js');
  assert.equal(SHOP_PARTS, '.shopbar .shopbar__row, .shopbar .shopbar__tools > *, .shopbar-tab');
  // (owner: "alliance banner and chat: yes same for that too") the bottom-left corner — the 交流 button (not its open
  // panel), the effects beside it, the AI 协作 entry, the loadout button — is kept clear the same way, in every phase
  assert.equal(CORNER_PARTS, '.gm__corner .ewheel__btn, .gm__corner-row > :not(.ewheel), .gm__corner-tools > *');
  assert.equal(BELOW_PARTS, `${SHOP_PARTS}, ${CORNER_PARTS}`);
  const g = read('public/js/screens/game.js');
  for (const c of ["class=${cx('gm__corner', emoteOpen && 'is-chat-open')}", "cx('gm__corner-tools'", 'class="gm__corner-row"']) assert.ok(g.includes(c), c);
  assert.match(read('public/js/ui/emotes.js'), /<div class="ewheel">\n\s+<button type="button" class=\$\{cx\('ewheel__btn'/);
  const dock = src.slice(src.indexOf('function dockPopup'), src.indexOf('export function fitPopupScroll'));
  assert.match(dock, /querySelectorAll\(BELOW_PARTS\)/);
  assert.match(dock, /left: el\.offsetLeft, width: el\.offsetWidth, shop/);
  // the drawn boxes (the game-skinned bar is scaled from its bottom-right corner: offset boxes would be too small)
  assert.match(read('public/css/screens/game-shop.css'), /\.shopbar\.is-game, \.shopbar-tab\.is-game \{ --shop-k: [\d.]+; scale: var\(--shop-k\); transform-origin: right bottom; \}/);
  assert.match(dock, /const r = e\.getBoundingClientRect\(\);\n\s+return \{ left: r\.left - hr\.left, right: r\.right - hr\.left, top: r\.top - hr\.top \};/);
  // the classes exist in the shop bar
  const shop = read('public/js/ui/shopBar.js');
  for (const c of ['shopbar__row', 'shopbar__tools', 'shopbar-tab']) assert.ok(shop.includes(c), c);
});

test('scrolls only when the content is taller than the cap: is-fit / is-scroll', () => {
  // no gutter reserved on the popup itself any more
  assert.doesNotMatch(rule('.bpop'), /scrollbar-gutter: stable/);
  assert.match(rule('.bpop'), /overflow-y: auto/, 'the unmeasured fallback still scrolls');
  assert.match(css, /\.bpop\.is-fit \{ overflow-y: hidden; \}/);
  assert.match(css, /\.bpop\.is-scroll \{ overflow-y: auto; scrollbar-gutter: stable; \}/);
  // after .bpop.is-official (whose overflow-y: auto has the same specificity)
  assert.ok(css.indexOf('.bpop.is-fit {') > css.indexOf('.bpop.is-official {'));
  const fit = src.slice(src.indexOf('export function fitPopupScroll'), src.indexOf('// [CUSTOM 2026-11-26] (owner: "Use a skinner text'));
  assert.match(fit, /el\.classList\.add\('is-fit'\);\n\s+fitMemberNames\(el\);\n\s+if \(el\.scrollHeight > el\.clientHeight \+ 1\)/, 'decided without the gutter first');
  assert.match(fit, /el\.classList\.add\('is-scroll'\);\n\s+fitMemberNames\(el\);/);
});

test('re-measured on resize, content changes and the shop opening / folding / going away', () => {
  // (the observing lives in observeDock, shared with the 作战统计 panel; PopupFit hands it its run)
  assert.match(src.slice(src.indexOf('function PopupFit'), src.indexOf('/** [CUSTOM 2026-11-21] the alliance card')), /return observeDock\(el, run\);/);
  const pf = src.slice(src.indexOf('export function observeDock'), src.indexOf('function PopupFit'));
  assert.match(pf, /new ResizeObserver\(later\)/);
  assert.match(pf, /ro\.observe\(el\);/);
  assert.match(pf, /if \(host\) ro\.observe\(host\);/);
  assert.match(pf, /querySelectorAll\(BELOW_PARTS\)\) ro\.observe\(p\)/);
  assert.match(pf, /const corner = root\.querySelector\('\.gm__corner'\);\n\s+if \(corner\) ro\.observe\(corner\);/);
  assert.match(pf, /new MutationObserver\(\(\) => \{ bind\(\); later\(\); \}\)/);
  assert.match(pf, /mo\?\.observe\(host, \{ childList: true \}\)/);
  assert.match(pf, /addEventListener\('resize', later\)/);
  assert.match(pf, /host\?\.addEventListener\('animationend', later\)/, 're-measured once the shop bar\'s slide-in ends');
  assert.match(pf, /ro\?\.disconnect\(\); mo\?\.disconnect\(\);/);
  // the shop bar and the popup share the HUD layer (the observed host), so a 收起 / 展开 swap is a child mutation there
  const g = read('public/js/screens/game.js');
  const hud = g.indexOf("<div class=${cx('gm__hud'");
  assert.ok(hud > 0 && g.indexOf('<${ShopBarMemo}', hud) > hud && g.indexOf('<${BondPopup}', hud) > hud);
});
