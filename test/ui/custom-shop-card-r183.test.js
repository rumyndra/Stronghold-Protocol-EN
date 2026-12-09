// [CUSTOM] (owner's report 2026-11-10) the shop against the owner's English recording: the card's big icon is the type of
// the operator's own effect (garrisonTypeIcon), the name row's class icon is the prof battlecard glyph (prof.icon is a
// 近卫 / GUARD name plate), "Freeze" shows the plain snowflake, the open shop's funds panel shows the robot, the elite
// shimmer rises from the bottom, and the buttons / price badge use the recording's sizes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { garrisonTypeIconUrl, profCardGlyphUrl } from '../../public/js/ui/assetUrls.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'data', 'assets.json'), 'utf8'));
const garrisons = JSON.parse(readFileSync(path.join(ROOT, 'data', 'garrisons.json'), 'utf8'));
const shopBar = readFileSync(path.join(ROOT, 'public/js/ui/shopBar.js'), 'utf8');
const css = readFileSync(path.join(ROOT, 'public/css/screens/game-shop.css'), 'utf8');

test('the big icon is the garrison type icon of the operator\'s own effect', () => {
  const byIcon = {};
  for (const g of Object.values(garrisons)) byIcon[g.eventTypeIcon] ??= g;
  for (const k of ['icon_battle', 'icon_gold', 'icon_bond', 'icon_support']) {
    assert.ok(byIcon[k], `a garrison with ${k}`);
    assert.equal(garrisonTypeIconUrl(manifest, byIcon[k]), manifest.ui[`garrisonTypeIcon/${k}`]);
  }
  assert.equal(garrisonTypeIconUrl(manifest, null), null);
  assert.equal(garrisonTypeIconUrl(manifest, { eventTypeIcon: '../x' }), null);
  assert.match(shopBar, /garrisonTypeIconUrl\(m, chessGarrison\(c0\)\)/);
  assert.doesNotMatch(shopBar, /scard__water[^\n]*BondGlyph/, 'no alliance glyph as the big icon');
});

test('the class icon is the battlecard glyph, drawn white', () => {
  assert.equal(profCardGlyphUrl(manifest, 'WARRIOR'), manifest.prof.battlecard.warrior);
  assert.equal(profCardGlyphUrl(manifest, 'CASTER'), manifest.prof.battlecard.caster);
  assert.equal(profCardGlyphUrl(manifest, 'NOPE'), null);
  assert.match(css, /\.scard__prof\.is-glyph \{ filter: invert\(1\); mix-blend-mode: screen; \}/);
});

test('Freeze shows the plain snowflake, Unfreeze the struck one', () => {
  assert.match(shopBar, /frzReason \? 'frozen_icon_lock' : frozen \? 'frozen_icon2' : 'frozen_icon'/);
});

test('the open shop\'s funds panel has the robot (no bubble) on bg_close', () => {
  assert.match(shopBar, /<\$\{ShopRobot\} bubble=\$\{false\} \/>/);
  assert.match(shopBar, /'bg-close': 'bg_close'/);
  assert.match(css, /\.shopbar\.is-game \.funds \{[^}]*var\(--sp-bg-close\)/);
});

test('recording sizes: button icon 31, label 16, badges 34 × 27; the elite sweep mirrored to rise', () => {
  assert.match(css, /\.shopbar\.is-game \.toolbtn__img \{ width: \.31rem; height: \.31rem; \}/);
  assert.match(css, /\.shopbar\.is-game \.toolbtn \{ font-size: \.16rem;/);
  assert.match(css, /\.shopbar\.is-game \.toolbtn \.scard__cost \{ top: -\.155rem; width: \.34rem; height: \.27rem;/);
  assert.match(css, /\.shopbar\.is-game \.scard__top \.scard__cost \{ top: -\.13rem; width: \.34rem; height: \.27rem;/);
  assert.match(css, /\.scard__triple-loop, \.scard__triple-outline \{ transform: scaleY\(-1\); \}/);
});
