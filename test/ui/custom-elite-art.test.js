// [CUSTOM] (owner's report 2026-11-25: "the game's using the elite art for the cards, and we use non elite") the operator
// card's full-size art follows the piece's promotion as the game's default outfit does: 精英二 (status.phase 2 — every
// tier 3+ piece, normal or golden; its recording: 空弦 chess_char_3_21_a) or golden → `<charId>_2`, else `_1`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eliteArt, chessArtUrl } from '../../public/js/ui/assetUrls.js';

const local = { groups: { 'char/art': { char_332_archet_1: { path: '/a1.webp' }, char_332_archet_2: { path: '/a2.webp' } } } };

test('精英二 or golden → the elite picture; 精英一 normal → the base one', () => {
  assert.equal(eliteArt({ status: { phase: 2 } }), true);
  assert.equal(eliteArt({ status: { phase: 1 } }), false);
  assert.equal(eliteArt({ status: { phase: 1 }, isGolden: true }), true);
  assert.equal(eliteArt({ status: { phase: 1 } }, true), true);
  assert.equal(chessArtUrl({}, { charId: 'char_332_archet', status: { phase: 2 } }, { local }), '/a2.webp');
  assert.equal(chessArtUrl({}, { charId: 'char_332_archet', status: { phase: 1 } }, { local }), '/a1.webp');
});

// [CUSTOM] (owner's report 2026-11-25: "swire the elegant wit's face is blocked … find the placement setting from the game
// for the art") the battle card's placement: the prefab's ILLUST_OFFSET / ILLUST_SIZE when it has them, else its
// RectTransform; drawn in panel_illust (785-wide panel, moved (−20, −68), scaled 1.5)
test('the battle card places the art as UICharacterInfoPanel does', async () => {
  const { chessArtLayout } = await import('../../public/js/ui/assetUrls.js');
  const { bannerArtStyle } = await import('../../public/js/ui/detailPanel.js');
  const loc = { groups: { 'char/art': {
    char_1033_swire2_2: { path: '/s.webp', ui: [-136.7, 197.38, 2048, 2048], battle: [-164.74, 179.54, 1538.6, 1538.6] },
    char_332_archet_2: { path: '/a.webp', ui: [9, 160, 1411, 1411] } } } };
  const swire = { charId: 'char_1033_swire2', status: { phase: 2 } };
  assert.deepEqual(chessArtLayout({}, swire, { local: loc, battle: true }), [-164.74, 179.54, 1538.6, 1538.6]);
  assert.deepEqual(chessArtLayout({}, swire, { local: loc }), [-136.7, 197.38, 2048, 2048]);
  assert.deepEqual(chessArtLayout({}, { charId: 'char_332_archet', status: { phase: 2 } }, { local: loc, battle: true }), [9, 160, 1411, 1411]);
  // centre (372.5 + 1.5·9, 68 − 1.5·160) = (386, −172); size 2116.5 — ([CUSTOM 2026-11-28] then 65 units left:
  // BANNER_ART_SHIFT, the card's plate cut from 803.4 to 650 units)
  assert.equal(bannerArtStyle([9, 160, 1411, 1411]),
    'left:calc(var(--ob-u) * -737.25);top:calc(50% + calc(var(--ob-u) * -1230.25));width:calc(var(--ob-u) * 2116.5);height:calc(var(--ob-u) * 2116.5)');
});
