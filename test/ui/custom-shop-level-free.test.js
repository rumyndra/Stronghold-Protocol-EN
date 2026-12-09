// [CUSTOM 2026-11-26] (owner, on the phone: "center the level in shop ui" / "on refresh button, 'free' and xN is placed
// too high") public/css/screens/game-shop.css:
//  * the LEVEL card: LEVEL out of the column (a phone's minimum font size / text scaling grew its line and pushed the
//    number down past the box) and the number in a fixed slot centred on the card, its glyph trimmed to its cap height;
//  * 刷新: the FREE plate (×N) and the price badge hang from the button's middle, where its plate is drawn — on a short
//    touch screen devices.css grows the box to 30 px and the plate went down while the badge stayed at the box's top.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../public/css/screens/game-shop.css', import.meta.url), 'utf8');
const devices = readFileSync(new URL('../../public/css/devices.css', import.meta.url), 'utf8');
const at = (re) => { const m = re.exec(css); assert.ok(m, `missing ${re}`); return m.index; };
const rem = (s) => Number(String(s).replace('rem', ''));

// the card and its live frame (game-shop.css .lvcard / .lvcard__frame)
const CARD = { w: 1.11, frameLeft: .07, frameTop: .33, frameW: .97 };

test('LEVEL is out of the flow, centred over the card (its trailing letter-spacing balanced)', () => {
  const base = at(/\.shopbar\.is-game \.lvcard__micro \{ font-size: \.1rem; line-height: 1; letter-spacing: \.12em;/);
  const re = /\.shopbar\.is-game \.lvcard__micro \{ position: absolute; left: 0; right: 0; top: (\.\d+rem); padding-left: \.12em; text-align: center;/;
  assert.ok(at(re) > base, 'the override comes after the base rule');
  assert.equal(rem(re.exec(css)[1]), .1); // where the frame's .1rem padding put it before
  assert.ok(Math.abs(CARD.frameLeft + CARD.frameW / 2 - CARD.w / 2) < 1e-9, 'the frame is centred on the card');
});

test('the level number has a fixed slot, centred on the card, its middle .86rem from the card top', () => {
  const base = at(/\.shopbar\.is-game \.lvcard__nums \{ position: relative; display: block; width: (\.\d+)rem; height: (\.\d+)rem;/);
  const [, w, h] = /\.shopbar\.is-game \.lvcard__nums \{ position: relative; display: block; width: (\.\d+)rem; height: (\.\d+)rem;/.exec(css);
  const re = /\.shopbar\.is-game \.lvcard__nums \{ position: absolute; left: 50%; top: (\.\d+rem); margin: 0 0 0 (-\.\d+rem); \}/;
  assert.ok(at(re) > base);
  const [, top, ml] = re.exec(css);
  assert.equal(rem(ml), -Number(w) / 2, 'centred: half its width back');
  const mid = CARD.frameTop + rem(top) + Number(h) / 2;
  assert.ok(Math.abs(mid - .86) < 1e-9, `number middle ${mid}`);
  // the upgrade_disable / upgrade_max box (.421–1.127rem) and the live frame (.33–1.184rem) both hold the glyph (~.41 high)
  for (const [t, b] of [[.421, 1.127], [CARD.frameTop, CARD.frameTop + .854]]) assert.ok(mid + .205 < b && mid - .205 > t + .12);
  // the glyph is trimmed to its cap height and centred in the slot (no font ascent / descent in its place)
  assert.match(css, /@supports \(text-box: trim-both cap alphabetic\) \{\s*\.shopbar\.is-game \.lvcard__nums \.lvcard__num \{ bottom: 0; height: fit-content; margin: auto 0; line-height: 1; text-box: trim-both cap alphabetic; \}/);
  assert.match(css, /\.shopbar\.is-game \.lvcard__nums \.lvcard__num \{ letter-spacing: 0; \}/);
});

test('FREE (×N) and the price badge follow the drawn plate, not the top of a grown button', () => {
  // devices.css: the reason — short touch screens grow .toolbtn to 30 px
  assert.match(devices, /\.toolbtn \{ min-height: max\(\.5rem, 30px\); \}/);
  const freeBase = at(/\.shopbar\.is-game \.toolbtn__free \{ position: absolute; left: 50%; top: -\.155rem;/);
  const freeRe = /\.shopbar\.is-game \.toolbtn__free \{ top: calc\(50% - (\.\d+rem)\); \}/;
  const costRe = /\.shopbar\.is-game \.toolbtn \.scard__cost \{ top: calc\(50% - (\.\d+rem)\); \}/;
  assert.ok(at(freeRe) > freeBase);
  assert.ok(at(costRe) > at(/\.shopbar\.is-game \.toolbtn \.scard__cost \{ top: -\.1825rem;/));
  const freeUp = rem(freeRe.exec(css)[1]), costUp = rem(costRe.exec(css)[1]);
  const PLATE_TOP = .175, FREE_H = .27, LABEL_TOP = .055; // above the button's middle (the plate drawn at 50% + .09rem)
  // on the desktop .55 box the price badge keeps its old place (-.1825rem from the top)
  assert.ok(Math.abs(.55 / 2 - costUp - -.1825) < 1e-9);
  // FREE is a tab on the plate's top edge: its centre just above it, its lower part over the plate, clear of the label
  const freeTop = -freeUp, freeBottom = freeTop + FREE_H;
  assert.ok(freeTop + FREE_H / 2 < -PLATE_TOP && freeTop + FREE_H / 2 > -PLATE_TOP - .06, 'centred on the edge (a hair above)');
  assert.ok(freeBottom > -PLATE_TOP + .05, 'overlaps the plate');
  assert.ok(freeBottom < -LABEL_TOP, 'clear of the Refresh label');
});
