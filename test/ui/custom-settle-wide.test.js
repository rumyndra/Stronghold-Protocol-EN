// [CUSTOM 2026-12-05] (owner: "the ending screens aspect ratio is fixed or something? it shows ugly black bars on wide
// screen like a phone") wider than 16:9 the settlement stage's pieces spread to the screen's edges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/screens/settle.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../public/css/screens/settle.css', import.meta.url), 'utf8');

test('useStageFit sets --ex (the extra width each side, in design rem) and places every stage\'s pieces', () => {
  assert.match(src, /const ex = Math\.max\(0, \(el\.clientWidth \/ \(k \* rem\) - 19\.2\) \/ 2\);/);
  assert.match(src, /el\.style\.setProperty\('--ex', `\$\{ex\.toFixed\(4\)\}rem`\);/);
  assert.match(src, /for \(const st of el\.querySelectorAll\('\.settle__stage'\)\) placeStage\(st, rem\);/);
  assert.match(src, /new MutationObserver\(fit\)/, 'a new page\'s stage too');
});

test('placeStage: left third → the left edge, right third → the right edge, wide or middle pieces stay', () => {
  const body = src.slice(src.indexOf('function placeStage('), src.indexOf('// ---- shared pieces'));
  const placeStage = new Function('HTMLElement', `${body}; return placeStage;`)(Object);
  const kid = (left, width) => ({ offsetLeft: left * 100, offsetWidth: width * 100, style: {} });
  const kids = [kid(0.6, 1.5), kid(15, 3), kid(8, 3), kid(-10, 39.2)];
  placeStage({ children: kids }, 100);
  assert.equal(kids[0].style.translate, 'calc(-1 * var(--ex, 0rem)) 0');
  assert.equal(kids[1].style.translate, 'var(--ex, 0rem) 0');
  assert.equal(kids[2].style.translate, '');
  assert.equal(kids[3].style.translate, '');
});

test('the stage itself stays the 1920 × 1080 design box', () => {
  assert.match(css, /\.settle__stage \{ position: absolute; left: 50%; top: 50%; width: 19\.2rem; height: 10\.8rem;/);
});
