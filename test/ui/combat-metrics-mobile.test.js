// 作战统计的手机端比例 (GitHub #817): theme.css clamps the layout root `1rem` at 40 px on a phone, where the in-match HUD
// text is 6–7 px — the desktop-sized card took 40 % of an 844 × 390 screen. What this file guards: a short touch-screen
// override exists in screens/game.css, it is the HUD's proportion (9–12 px text, 24 px thumbs, 26 px header buttons, 300 px
// wide), it keeps 文字大小 working (every font-size still reads --t), and it comes after the coarse-pointer rule it refines.
// [CUSTOM 2026-11-27] (owner: "right now we are using tabs … That takes up too much screen space for a live battle") rewritten
// for the one-line switcher (‹ [stat ▾] ›, 本战 | 本局): the touch sizes are the --cm-tap variable now.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unscaled } from '../helpers/uiSize.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CSS = unscaled(readFileSync(path.join(ROOT, 'public/css/screens/game.css'), 'utf8'));

const PHONE = '@media (max-height: 600px) and (pointer: coarse), (max-height: 600px) and (any-pointer: coarse) {';
const COARSE = '@media (pointer: coarse), (any-pointer: coarse) {\n  .combat-metrics { --cm-tap: 36px; }';

/** The body of the block whose brace opens at `open` (the character before it is '{'), by brace matching. */
function blockAt(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error('unbalanced braces');
}

const at = CSS.indexOf(PHONE, CSS.indexOf('.combat-metrics {'));
const phone = at < 0 ? '' : blockAt(CSS, CSS.indexOf('{', at));

describe('作战统计 on short touch screens: the HUD proportion', () => {
  test('a phone override exists and targets short coarse-pointer screens (not tablets, not a mouse window)', () => {
    assert.ok(at >= 0, 'the (max-height: 600px) coarse-pointer media block is missing');
    assert.match(phone, /\.combat-metrics \{/);
  });

  test('it is the HUD scale, not the desktop one: 300 px wide, 9 px text, 24 px thumbs, 26 px header buttons', () => {
    assert.match(phone, /width: min\(max\(5rem, 300px\), calc\(100vw - var\(--sa-l, 0px\) - var\(--sa-r, 0px\) - \.48rem\)\);/);
    assert.match(phone, /font-size: max\(calc\(\.2 \* var\(--t\)\), 9px\);/);
    assert.match(phone, /--cm-tap: 26px;/);
    assert.match(phone, /\.combat-metrics__row > \.uthumb, \.combat-metrics__team \{ width: max\(\.5rem, 24px\); height: max\(\.5rem, 24px\); \}/);
  });

  test('every font-size in the block still reads --t, so 设置 → 文字大小 lifts the card', () => {
    const sizes = [...phone.matchAll(/font-size:([^;}]*)/g)].map((m) => m[1]);
    // ([CUSTOM 2026-11-27] the total line went: its size rule with it — three left)
    assert.ok(sizes.length >= 3, `expected the block to size its text, found ${sizes.length}`);
    for (const value of sizes) assert.match(value, /var\(--t\)/, `font-size:${value.trim()} must read --t`);
  });

  test('the phone override comes after the coarse-pointer touch size it refines', () => {
    const coarse = CSS.indexOf(COARSE);
    assert.ok(coarse >= 0, 'the coarse-pointer 36 px touch size');
    assert.ok(at > coarse);
  });

  test('desktop keeps the ported sizes', () => {
    assert.match(CSS, /\.combat-metrics \{\n(?:.*\n)*?\s*width: min\(max\(5\.2rem, 340px\)/);
    assert.match(CSS, /\.combat-metrics \{\n(?:.*\n)*?\s*font-size: max\(calc\(\.14 \* var\(--t\)\), 12px\);/);
    assert.match(CSS, /\.combat-metrics__row > \.uthumb \{ width: max\(\.42rem, 30px\); height: max\(\.42rem, 30px\); \}/);
  });
});
