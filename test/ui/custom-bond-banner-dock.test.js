// [CUSTOM 2026-11-26] (owner: "make alliance banner open like the image shown, aligning left of it with the exit button's
// left border. Use a skinner text for operator names, so that all operator names can fit in two lines no '...'. make the
// banner non movable but scrollable vertically" / "When I view enemies upcoming, the alliance bar is hidden, but I can
// still open the alliance banner clicking where they are")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const src = read('public/js/ui/bondStrip.js');
const css = read('public/css/screens/game-panels.css');
const game = read('public/js/screens/game.js');
const rule = (sel) => {
  const i = css.indexOf(`${sel} {`);
  assert.ok(i >= 0, `${sel} rule`);
  return css.slice(i, css.indexOf('}', i));
};

test('docked under the top-left chrome, its left edge on the exit button\'s', async () => {
  const { bondPopupDock, BPOP_DOCK_GAP, BPOP_BOTTOM_GAP } = await import('../../public/js/ui/bondStrip.js');
  const R = 40;
  const d = bondPopupDock({ exit: { left: 10.4, top: 8.4, bottom: 42.4 }, parts: [{ bottom: 42.8 }, { bottom: 30 }], top: 84, hostH: 405, rem: R });
  assert.equal(d.left, 10.4);
  assert.ok(Math.abs(d.top - (42.8 + R * BPOP_DOCK_GAP)) < 1e-9, 'under the lowest chrome piece');
  assert.ok(Math.abs(d.maxHeight - (405 - d.top - R * BPOP_BOTTOM_GAP)) < 1e-9, 'down to the bottom gap');
  // no exit button measured: the css place stays, the height is still capped
  const n = bondPopupDock({ exit: null, parts: [], top: 84, hostH: 405, rem: R });
  assert.equal(n.left, null);
  assert.equal(n.top, null);
  assert.equal(n.maxHeight, 405 - 84 - R * BPOP_BOTTOM_GAP);
  // a tiny HUD never gives a negative height
  assert.equal(bondPopupDock({ exit: null, top: 300, hostH: 200, rem: R }).maxHeight, R);
});

test('opened from the strip (no card) it always takes the left place', async () => {
  const { bondPopupPlace, BPOP } = await import('../../public/js/ui/gameLogic.js');
  const vp = { width: 896, height: 405 };
  assert.equal(BPOP.left, 0.26, 'the exit button\'s left edge (.gtop padding-left)');
  assert.equal(bondPopupPlace(null, vp, 40, null), 'left');
  assert.equal(bondPopupPlace({ left: 0, right: 300, top: 100, bottom: 300 }, vp, 40, null), 'left', 'even over the underframe');
  assert.equal(bondPopupPlace(null, vp, 40, 'left'), 'beside', 'beside an open card as before');
  assert.match(rule('.bpop--left'), /left: \.26rem;/);
});

test('not draggable; scrolls vertically inside', () => {
  assert.doesNotMatch(src, /onCardDragStart|from '\.\/cardDrag\.js'/);
  const r = rule('.bpop');
  assert.match(r, /overflow-y: auto/);
  assert.match(r, /touch-action: pan-y/);
  assert.match(r, /overscroll-behavior: contain/);
  assert.doesNotMatch(r, /cursor: grab/);
  assert.doesNotMatch(css, /\.bpop\.is-dragging/);
  assert.match(css, /\.bpop\.is-official \{[^}]*overflow-y: auto;/, 'the official art does not clip the scroll');
  assert.match(css, /\.bpop > \* \{ flex-shrink: 0; \}/, 'sections keep their height inside the capped box');
  // [CUSTOM 2026-11-27] the names are fitted inside fitPopupScroll (custom-bond-banner-shop.test.js)
  assert.match(src, /dockPopup\(el, at\); fitPopupScroll\(el\);/);
});

test('member names: a condensed face, two lines, no ellipsis, no mid-word split', async () => {
  const m = css.slice(css.indexOf('.bpop__mname {'), css.indexOf('}', css.indexOf('.bpop__mname {')));
  assert.match(m, /font-family: 'Rajdhani', 'Roboto Condensed', 'sans-serif-condensed', 'Arial Narrow', var\(--font-cjk\);/);
  assert.doesNotMatch(m, /line-clamp|ellipsis/);
  assert.match(m, /overflow-wrap: normal;/);
  // (owner: "Only long names shrink.") the original size; only fitMemberNames steps a too-long name down
  assert.match(m, /font-size: calc\(\.12 \* var\(--t\)\); line-height: 1\.15;/, 'the original name size');
  // Rajdhani is one of index.html's web fonts
  assert.match(read('public/index.html'), /family=Rajdhani:wght@500;600;700/);
  const { mnameText, MNAME_MIN_PX } = await import('../../public/js/ui/bondStrip.js');
  assert.equal(mnameText('Alliance/Supportive Operator'), 'Alliance/​Supportive Operator', 'a break after the slash');
  assert.equal(mnameText('Lappland the Decadenza'), 'Lappland the Decadenza');
  assert.ok(MNAME_MIN_PX >= 4);
  assert.match(src, /<span class="bpop__mname">\$\{mnameText\(name\)\}<\/span>/);
  // (owner: "Only long names shrink.") a name that fits two lines at the css size is left alone (no inline size); only a
  // too-long one gets the largest size that fits (binary search), rounded down so it cannot land back over the edge
  const fit = src.slice(src.indexOf('export function fitMemberNames'), src.indexOf('/** [CUSTOM 2026-11-21] the alliance card'));
  assert.match(fit, /n\.style\.fontSize = '';\n\s+if \(n\.scrollWidth <= n\.clientWidth \+ 0\.5 && n\.scrollHeight - pad <= 2 \* ratio \* base \+ 1\) continue;/);
  assert.match(fit, /while \(hi - lo > 0\.05\) \{ const mid = \(lo \+ hi\) \/ 2; if \(fits\(mid\)\) lo = mid; else hi = mid; \}/);
  assert.match(fit, /Math\.floor\(lo \* 100\) \/ 100 - 0\.02/);
  assert.doesNotMatch(fit, /\* 0\.92/, 'no fixed step-down of every name');
});

test('the upcoming-enemies view: the hidden strip takes no taps and opens nothing', () => {
  const g = read('public/css/screens/game.css');
  assert.match(g, /\.gm\.is-pen \.gm__bonds, \.gm\.is-pen \.gm__effects \{ opacity: 0; pointer-events: none; \}/);
  assert.match(g, /\.gm\.is-pen \.gm__bonds \{ visibility: hidden; transition: [^}]*visibility 0s linear var\(--t-med\); \}/);
  // the strip's open handler refuses while the pen is up (penRef.current.on), so no path through it opens the popup
  assert.match(game, /onOpen=\$\{\(id\) => \{ if \(penRef\.current\.on\) return; openBond\(id, strip\.ownerId, 'strip'\); \}\}/);
});
