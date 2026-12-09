// [CUSTOM] (owner's requests 2026-11-09) the operator banner, the shop and the tier chips from the game's own UI sprites:
//  * ui/operatorBanner.js — the status subpanel's boxes (act2autochess_character_info_subpanel_status), the 9-slice
//    borders, the class-icon / elite-icon sprites of the local group ui/battlecommon;
//  * ui/shopBar.js — the shop's sprites (autochess_shop / _card_item / _cost_item, local group ui/battle) as CSS custom
//    properties, the card frame (ThreeStateToggle _charLevelFrame);
//  * render/textures.js — the chips over the pieces (autochess_level_N);
//  * tools/local-extract — the ui/battlecommon job keeps the banner's sprites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

test('the banner places its boxes where the game\'s status subpanel does', async () => {
  const { STATUS_LAYOUT, SLICES, profBoxUrl, eliteIconUrl } = await import('../../public/js/ui/operatorBanner.js');
  assert.equal(STATUS_LAYOUT.origin, 183);
  assert.deepEqual({ ...STATUS_LAYOUT.prof }, { l: 15, t: -211.5, w: 128, h: 128 });
  assert.deepEqual({ ...STATUS_LAYOUT.range }, { l: 166.8, t: 18, w: 135.9, h: 105 });
  assert.equal(STATUS_LAYOUT.camps.l, 309);
  assert.deepEqual({ ...STATUS_LAYOUT.hp }, { l: 0, t: 139, w: 555, h: 22 }); // (owner's report 2026-11-10: lower than the prefab's 129)
  assert.equal(STATUS_LAYOUT.panel.w, 803.4);
  assert.deepEqual([...SLICES.image_round_corner_bkg], [6, 6, 6, 6]);
  assert.deepEqual([...SLICES.text_back_alpha_80], [2, 0, 233, 0]);
  // no local art in the test: no URL (the sprites come only from the local client's manifest)
  assert.equal(profBoxUrl('SNIPER'), null);
  assert.equal(eliteIconUrl(2), null);
});

test('the operator card renders as the banner (no frame, no close button) and lets a drag through when passive', () => {
  const src = readFileSync(new URL('../../public/js/ui/detailPanel.js', import.meta.url), 'utf8');
  assert.match(src, /<aside class=\$\{cx\('obanner', passive && 'is-passive'\)\}/);
  assert.match(src, /banner: true \}\)\} \/>/);
  const css = readFileSync(new URL('../../public/css/screens/game-panels.css', import.meta.url), 'utf8');
  assert.match(css, /\.obanner\.is-passive, \.obanner\.is-passive \* \{ pointer-events: none !important; \}/);
  // ([CUSTOM 2026-11-27] owner: "Player list no longer needs to hide during board interaction") the list stays
  assert.doesNotMatch(css, /\n\.gm\.has-banner \.team \{/);
});

test('the shop hands the game\'s sprites to its CSS; the card frame follows hasSame / canComb', async () => {
  const { SHOP_SPRITES, shopSkin, cardFrame } = await import('../../public/js/ui/shopBar.js');
  for (const n of ['frame_lv1', 'frame_lv2', 'frame_lv3', 'bg_common', 'bg_black', 'repeat_line', 'cost_bg_1', 'cost_bg_2', 'refresh_bg_normal', 'frozen_bg_unselect', 'bg_money', 'bg_empty', 'ice_matte']) {
    assert.ok(Object.values(SHOP_SPRITES).includes(n), n);
  }
  assert.equal(shopSkin(), '', 'no local art: no custom properties (the CSS keeps its own look)');
  assert.equal(cardFrame(0, false), 1);
  assert.equal(cardFrame(1, false), 2);
  assert.equal(cardFrame(2, true), 3);
  const css = readFileSync(new URL('../../public/css/screens/game-shop.css', import.meta.url), 'utf8');
  assert.match(css, /\.shopbar\.is-game \.scard \{ width: 1\.58rem; height: 1\.76rem;/);
  assert.match(css, /\.shopbar\.is-game \.lvcard \{ width: 1\.11rem; height: 1\.75rem;/);
});

test('the chips over the pieces are the game\'s autochess_level sprites when listed', () => {
  const tex = readFileSync(new URL('../../public/js/render/textures.js', import.meta.url), 'utf8');
  assert.match(tex, /export function setTierChipArt\(fn\)/);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /setTierChipArt\(\(n\) => \(typeof assets\?\.localUrl === 'function' \? assets\.localUrl\('ui\/battle', `autochess_level_\$\{n\}`\) : null\)\)/);
});

test('the extractor keeps the banner\'s sprites of arts/ui/[uc]battlecommon.ab', () => {
  const py = readFileSync(new URL('../../tools/local-extract/extract.py', import.meta.url), 'utf8');
  const m = /\('arts\/ui\/\[uc\]battlecommon\.ab', 'ui\/battlecommon', \{'Sprite'\},\s*r'([^']+)'\s*r'([^']+)'\s*r'([^']+)'\)/.exec(py);
  assert.ok(m, 'job');
  const re = new RegExp(m[1] + m[2] + m[3]);
  for (const n of ['sprite_skill_range_on', 'icon_profession_sniper_lighten', 'icon_evolve_2', 'slider_hp_back', 'sprite_hp_thumb', 'image_round_corner_bkg', 'black_back', 'text_back_alpha_80', 'image_skill_tag_bkg']) {
    assert.ok(re.test(n), n);
  }
  assert.ok(!re.test('icon_profession_sniper'), 'only the lit class icons');
});

// [CUSTOM] (owner's request 2026-11-10 "pull the robot") the folded shop's robot: the extractor writes the Spine models a
// UI bundle carries (export_bundle_spines → write_spine, a JSON skeleton as .json) and the folded box draws it
test('the folded shop draws the game\'s robot (trap_1096_acshopup) where fold_mask_spine puts it', async () => {
  const { SHOP_ROBOT } = await import('../../public/js/ui/shopBar.js');
  assert.equal(SHOP_ROBOT.skel, 'trap_1096_acshopup.json');
  assert.equal(SHOP_ROBOT.anim, 'Idle');
  assert.equal(SHOP_ROBOT.flipX, true);
  assert.equal(SHOP_ROBOT.scale, 0.42135);
  assert.deepEqual({ ...SHOP_ROBOT.mask }, { w: 166, h: 181.7 });
  const py = readFileSync(new URL('../../tools/local-extract/extract.py', import.meta.url), 'utf8');
  assert.match(py, /n \+= export_bundle_spines\(objects, sub, out_root, manifest, log, rel\)/);
  assert.match(py, /skel_name = f'\{stem\}\.json' if /);
});

// [CUSTOM] (owner's report 2026-11-10, screen recording) the shop's size and effects
test('the game-skinned shop grows to 1.3× as far as the room right of the corner buttons allows; the camera band follows', async () => {
  const { shopScaleFor, SHOP_SCALE, SHOP_FX } = await import('../../public/js/ui/shopBar.js');
  assert.equal(SHOP_SCALE.max, 1.17); // (owner's report 2026-11-10: 1.5 overshot; 2026-11-20: the game's card size)
  assert.equal(shopScaleFor(600, 1920, 100), 1.17);
  assert.equal(shopScaleFor(1050, 1600, 83.3), Math.round((1600 - 83.3 * (SHOP_SCALE.reserveRem + SHOP_SCALE.rightRem)) / 1050 * 1000) / 1000);
  assert.equal(shopScaleFor(1500, 1600, 83.3), 1, 'never smaller than the game\'s own size');
  assert.deepEqual(Object.keys(SHOP_FX), ['fx-sweep', 'fx-alphamask', 'fx-outline']);
  const host = readFileSync(new URL('../../public/js/ui/fieldHost.js', import.meta.url), 'utf8');
  assert.match(host, /gameBarTop = rem \* \(HUD_REM\.shopBarBottom \+ HUD_REM\.shopCardTop \* k\) \+ HUD_REM\.shopBarBorderPx;/);
  const css = readFileSync(new URL('../../public/css/screens/game-shop.css', import.meta.url), 'utf8');
  assert.match(css, /\.shopbar\.is-game, \.shopbar-tab\.is-game \{ --shop-k: 1\.3; scale: var\(--shop-k\); transform-origin: right bottom; \}/);
  assert.match(css, /\.shopbar\.is-game \.toolbtn \{ width: 1\.28rem; min-width: 0;/);
  // loop_line: offset.y −0.528 → −0.118 → 0.495 → 1 at 0 / 0.667 / 1.167 / 2 s of 2.5 s, tiling 0.6
  assert.match(css, /@keyframes triple-sweep \{ 0% \{ top: -154\.67%; \} 26\.67% \{ top: -86\.3%; \} 46\.67% \{ top: 15\.8%; \} 80%, 100% \{ top: 100%; \} \}/);
  assert.match(css, /@keyframes lv-burst-arrows/);
  assert.match(css, /@keyframes shop-bubble/);
  const py = readFileSync(new URL('../../tools/local-extract/extract.py', import.meta.url), 'utf8');
  assert.match(py, /\('arts\/ui\/\[uc\]fxcommon\.ab', 'ui\/fx', \{'Texture2D'\}/);
  assert.match(py, /\('ui\/autochess\/\[uc\]autochessbattle\.ab', 'ui\/battlefx', \{'Texture2D'\}, r'\^frame_outline_notag\$'\)/);
});

// [CUSTOM] (owner's report 2026-11-10) "the banner for tokens is still our stand-in, and items cannot be used on the operator
// if its behind the banner. make it the game's style, transluscent, and able to use equipement behind it"
test('items and summons show as the side banner too; a passive card of either kind lets a drag through', () => {
  const src = readFileSync(new URL('../../public/js/ui/detailPanel.js', import.meta.url), 'utf8');
  assert.match(src, /if \(detail\.type === 'item' && detail\.item\) \{/);
  assert.match(src, /<aside class=\$\{cx\('obanner', 'obanner--item', passive && 'is-passive'\)\}/);
  assert.match(src, /if \(detail\.type === 'token' && detail\.token && detail\.token\.kind !== 'mapChar'\) \{/);
  assert.match(src, /export function TokenBannerBlocks\(/);
  const css = readFileSync(new URL('../../public/css/screens/game-panels.css', import.meta.url), 'utf8');
  assert.match(css, /\.dpanel\.is-passive, \.dpanel\.is-passive \* \{ pointer-events: none !important; \}/);
  const ob = readFileSync(new URL('../../public/js/ui/operatorBanner.js', import.meta.url), 'utf8');
  assert.match(ob, /export function BannerItemHead\(/);
});

// [CUSTOM 2026-11-27] (owner: "…when shop width becomes wider (because of level up giving more slots) reduce the shop size.
// I do not want shop and battle analytics to overlap") the shop line the 作战统计 panel ends on, and the bar's scale beside it
test('the shop line (a 5-card bar\'s left edge) and the bar shrunk to stay right of the analytics panel', async () => {
  const { shopLineAt, shopFitScale, SHOP_LINE_SLOTS, SHOP_FIT_MIN } = await import('../../public/js/ui/shopBar.js');
  assert.equal(SHOP_LINE_SLOTS, 5);
  // a 5-card bar: its own left edge; 6 or 7 cards: where it would start without the extra ones
  assert.equal(shopLineAt({ right: 840, width: 500, k: 1.17, slots: 5, step: 70 }), 840 - 1.17 * 500);
  assert.equal(shopLineAt({ right: 840, width: 570, k: 1.17, slots: 6, step: 70 }), 840 - 1.17 * 500);
  assert.equal(shopLineAt({ right: 840, width: 400, k: 1, slots: 3, step: 70 }), 440, 'fewer cards: its own edge');
  // the bar right of the panel: natural size when it fits, smaller when it would reach under the panel
  assert.equal(shopFitScale(1.17, { right: 840, width: 500, clearX: 200 }), 1.17);
  assert.equal(shopFitScale(1.17, { right: 840, width: 570, clearX: 840 - 1.17 * 500 }), Math.round(1.17 * 500 / 570 * 1000) / 1000);
  assert.equal(shopFitScale(1.17, { right: 840, width: 570, clearX: 830 }), SHOP_FIT_MIN);
  assert.equal(shopFitScale(1.17, { right: 840, width: 570, clearX: NaN }), 1.17, 'no panel');
});
