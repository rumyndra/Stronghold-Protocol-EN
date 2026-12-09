// [CUSTOM 2026-11-28] (owner: "update the extractor to include all relevant outfits to our project … when the outfit for
// an operator switches, switch the skin's image to that one for all places where that image would be used. update all
// reference points to that skins (like a position it uses for operator card is an example). there are live 2d skins as
// well") the official outfits the extractor writes (tools/local-extract/skins.py → chars[<charId>].skins / dynE2), as the
// client reads them: names in the viewer's language, the game's order, each picture and its own placement, the animated
// illustration and where it sits over the still picture, a summon in its summoner's outfit.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { data } from '../../public/js/data.js';
import { availableSkins, skinText, setSkins } from '../../public/js/ui/skins.js';
import { chessAvatarUrl, chessPortraitUrl, chessArtUrl, chessArtLayout, chessDynArt } from '../../public/js/ui/assetUrls.js';
import { dynBox } from '../../public/js/render/dynIllust.js';
import { spineEntry, hasBackSpine, tokenSkinRecord } from '../../public/js/assets.js';
import { liveArtOn } from '../../public/js/ui/dynArt.js';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../public/js/ui/gameLogic/settings.js';
import { registerLangs, setLang, getLang } from '../../shared/i18n.js';

const OP = 'char_113_cqbw', TOKEN = 'token_10005_mgllan_drone1';
const A = `${OP}@epoque#7`, B = `${OP}@sale#3`, C = `${OP}@plain#1`;
const model = (stem) => ({ skel: `/assets/local/spine/skin/${stem}/front/${stem}.skel`, atlas: `/assets/local/spine/skin/${stem}/front/${stem}.atlas`, textures: [`/assets/local/spine/skin/${stem}/front/${stem}.png`], pma: false, anims: { idle: 'Idle' } });
const DYN = { skel: '/assets/local/dyn/illust/a/a.skel', atlas: '/assets/local/dyn/illust/a/a.atlas', textures: ['/assets/local/dyn/illust/a/a.webp'], animation: 'Idle',
  pos: [1.37, -6.45], scale: [1, 1], unit: 0.01, camera: 12.5, max: [2048, 2048], adjust: [[-78.3, -14.5, 2535.4, 2535.4], [0, 0, 1500, 1500]], fx: 'a' };
const MANIFEST = {
  chars: {
    [OP]: {
      avatar: '/a/w.png', avatarE2: '/a/w_2.png', portrait: '/p/w_1.png', portraitE2: '/p/w_2.png', art: '/art/w_1.webp', artE2: '/art/w_2.webp',
      spine: { front: { skel: '/s/w/front.skel', atlas: '/s/w/front.atlas', textures: ['/s/w/front.png'], anims: { idle: 'Idle' } } },
      dynE2: { ...DYN, skel: '/assets/local/dyn/illust/w2/w2.skel', adjust: [], fx: undefined },
      skins: {
        [B]: { name: '乙', group: '系列乙', sort: 20, i18n: { en: { name: 'Second', group: 'Series B' } }, avatar: '/sa/b.png', portrait: '/sp/b.png', illust: '/si/b.webp',
          art: { w: 2048, h: 2048, ui: [10, 20, 2048, 2048], battle: [30, 40, 1500, 1500] }, spine: { front: model('b') } },
        [A]: { name: '甲', group: '系列甲', sort: 10, i18n: { en: { name: 'First', group: 'Series A' }, ja: { name: 'いち', group: 'シリーズA' } },
          avatar: '/sa/a.png', portrait: '/sp/a.png', illust: '/si/a.webp', art: { w: 2048, h: 2048, ui: [0, 0, 2048, 2048] }, dyn: DYN,
          spine: { front: model('a'), back: { ...model('a'), skel: '/assets/local/spine/skin/a/back/a.skel' } },
          tokens: { [TOKEN]: { skin: `${TOKEN}_epoque#7`, spine: { front: { ...model('tok'), anims: { idle: 'Idle' } }, back: { ...model('tokb'), anims: { idle: 'Idle' } } } } } },
        // (a plugin's outfit: no `sort`, no `i18n`, no `art`)
        [C]: { name: '丙', avatar: '/sa/c.png', portrait: '/sp/c.png', illust: '/si/c.png' },
      },
    },
  },
  tokens: { [TOKEN]: { owner: 'char_248_mgllan', spine: { skel: '/s/tok.skel', atlas: '/s/tok.atlas', textures: ['/s/tok.png'], anims: { idle: 'Idle' } } } },
};
const LOCAL = { groups: { 'char/art': { [`${OP}_1`]: { path: '/assets/local/char/art/w_1.webp', ui: [1, 2, 1304, 1304] }, [`${OP}_2`]: { path: '/assets/local/char/art/w_2.webp', ui: [-9.4, -51.92, 2048, 2048], battle: [5, 6, 900, 900] } } } };
const chess = { charId: OP, assets: { avatar: OP, portrait: `${OP}_1` } };
const golden = { ...chess, isGolden: true };

let lang0;
before(() => { lang0 = getLang(); registerLangs([{ code: 'en', name: 'English' }, { code: 'ja', name: '日本語' }, { code: 'ko', name: '한국어' }]); data.setContent({ id: 'o'.repeat(64), values: { assets: MANIFEST } }); });
after(() => { data.setContent(null); setSkins({}); setLang(lang0); });

describe('official outfits: the catalogue', () => {
  test('names are the viewer\'s language: its own, then English, the record\'s for Chinese and for a plugin\'s outfit', () => {
    const rec = MANIFEST.chars[OP].skins[A];
    assert.deepEqual(skinText(rec, 'en'), { name: 'First', group: 'Series A' });
    assert.deepEqual(skinText(rec, 'ja'), { name: 'いち', group: 'シリーズA' });
    assert.deepEqual(skinText(rec, 'ko'), { name: 'First', group: 'Series A' }, 'no Korean name: English');
    assert.deepEqual(skinText(rec, 'zh'), { name: '甲', group: '系列甲' });
    assert.deepEqual(skinText(MANIFEST.chars[OP].skins[C], 'en'), { name: '丙', group: null });
  });

  test('the rows: the game\'s order (sort), outfits without one after them; the animated mark', () => {
    setLang('en');
    const rows = availableSkins(OP);
    assert.deepEqual(rows.map((r) => r.id), ['', A, B, C]);
    assert.deepEqual(rows.map((r) => r.name), ['', 'First', 'Second', '丙']);
    assert.deepEqual(rows.map((r) => !!r.animated), [false, true, false, false]);
    assert.equal(rows[1].group, 'Series A');
    assert.ok(rows.every((r) => r.playable));
    setLang(lang0);
  });
});

describe('official outfits: every picture and its placement', () => {
  test('avatar, portrait and full picture are the outfit\'s', () => {
    assert.equal(chessAvatarUrl(MANIFEST, chess, { skin: A }), '/sa/a.png');
    assert.equal(chessPortraitUrl(MANIFEST, chess, { skin: A }), '/sp/a.png');
    assert.equal(chessArtUrl(MANIFEST, chess, { skin: A, local: LOCAL }), '/si/a.webp');
    assert.equal(chessAvatarUrl(MANIFEST, golden, { skin: A }), '/sa/a.png', 'an outfit has one look for both forms');
    assert.equal(chessArtUrl(MANIFEST, chess, { local: LOCAL }), '/assets/local/char/art/w_1.webp');
  });

  test('the placement is the outfit\'s own: its RectTransform, the battle card\'s ILLUST_OFFSET / SIZE where it has them', () => {
    assert.deepEqual(chessArtLayout(MANIFEST, chess, { skin: B, local: LOCAL }), [10, 20, 2048, 2048]);
    assert.deepEqual(chessArtLayout(MANIFEST, chess, { skin: B, local: LOCAL, battle: true }), [30, 40, 1500, 1500]);
    assert.deepEqual(chessArtLayout(MANIFEST, chess, { skin: A, local: LOCAL, battle: true }), [0, 0, 2048, 2048], 'no battle placement: the RectTransform');
    assert.equal(chessArtLayout(MANIFEST, chess, { skin: C, local: LOCAL }), null, 'a plugin\'s outfit keeps the caller\'s framing');
    assert.deepEqual(chessArtLayout(MANIFEST, chess, { local: LOCAL }), [1, 2, 1304, 1304], 'no outfit: the operator\'s own');
  });
});

describe('animated illustrations', () => {
  test('an outfit\'s, with the still picture\'s default placement; the operator\'s own only for its 精英二 picture', () => {
    assert.deepEqual(chessDynArt(MANIFEST, chess, { skin: A, local: LOCAL }), { dyn: DYN, ui: [0, 0, 2048, 2048] });
    assert.equal(chessDynArt(MANIFEST, chess, { skin: B, local: LOCAL }), null, 'an outfit without one never plays the operator\'s');
    assert.equal(chessDynArt(MANIFEST, chess, { local: LOCAL }), null, 'the 精英一 picture has none');
    const e2 = chessDynArt(MANIFEST, golden, { local: LOCAL });
    assert.equal(e2.dyn.skel, '/assets/local/dyn/illust/w2/w2.skel');
    assert.deepEqual(e2.ui, [-9.4, -51.92, 2048, 2048]);
    assert.equal(chessDynArt(MANIFEST, golden, {}), null, 'without the install\'s placement of the still picture: none');
    assert.equal(chessDynArt(MANIFEST, { charId: 'char_x_none' }, { skin: A }), null);
  });

  test('dynBox: the animated square inside the still picture\'s box (DynIllustAdjustType.DEFAULT, else `max` at the centre)', () => {
    // the square 2535.4 wide centred (−78.3, −14.5) over a 2048 picture centred (0, 0), y up
    const b = dynBox(DYN, [0, 0, 2048, 2048]);
    assert.ok(Math.abs(b.width - 2535.4 / 2048) < 1e-9 && Math.abs(b.height - 2535.4 / 2048) < 1e-9);
    assert.ok(Math.abs(b.left - (-78.3 - 2535.4 / 2 + 1024) / 2048) < 1e-9);
    assert.ok(Math.abs(b.top - (1024 - (-14.5 + 2535.4 / 2)) / 2048) < 1e-9);
    // no adjust entry (or a disabled one: −3.4e38): the 2048 square at the picture container's centre
    for (const adjust of [[], [[-3.4028234663852886e+38, -3.4028234663852886e+38, -3.4028234663852886e+38, -3.4028234663852886e+38]]]) {
      const c = dynBox({ ...DYN, adjust }, [-9.4, -51.92, 2048, 2048]);
      assert.ok(Math.abs(c.width - 1) < 1e-9);
      assert.ok(Math.abs(c.left - 9.4 / 2048) < 1e-9, 'the picture sits 9.4 left of the centre: the square starts 9.4 right of its edge');
      assert.ok(Math.abs(c.top - (-51.92 / 2048)) < 1e-9);
    }
    assert.equal(dynBox(DYN, null), null);
    assert.equal(dynBox({ camera: 10 }, [0, 0, 2048, 2048]), null);
  });

  test('设置「播放动态立绘」: on by default, off only by an explicit false — and with 界面动画 off', () => {
    assert.equal(DEFAULT_SETTINGS.liveArt, true);
    assert.equal(sanitizeSettings({}).liveArt, true);
    assert.equal(sanitizeSettings({ liveArt: 'no' }).liveArt, true);
    assert.equal(sanitizeSettings({ liveArt: false }).liveArt, false);
    assert.equal(liveArtOn({ liveArt: true, gfx: { hudAnim: true } }), true);
    assert.equal(liveArtOn({ liveArt: false, gfx: { hudAnim: true } }), false);
    assert.equal(liveArtOn({ liveArt: true, gfx: { hudAnim: false } }), false);
  });
});

describe('a summon in its summoner\'s outfit', () => {
  test('spineEntry: the outfit\'s model of the token (front / back); any other outfit or owner: the token\'s own', () => {
    assert.equal(spineEntry(MANIFEST, TOKEN, { skin: A, skinOf: OP }).skel, MANIFEST.chars[OP].skins[A].tokens[TOKEN].spine.front.skel);
    assert.equal(spineEntry(MANIFEST, TOKEN, { skin: A, skinOf: OP, back: true }).skel, MANIFEST.chars[OP].skins[A].tokens[TOKEN].spine.back.skel);
    assert.equal(spineEntry(MANIFEST, TOKEN, { skin: B, skinOf: OP }).skel, '/s/tok.skel');
    assert.equal(spineEntry(MANIFEST, TOKEN, { skin: A }).skel, '/s/tok.skel', 'no summoner named');
    assert.equal(spineEntry(MANIFEST, TOKEN, { skin: A, skinOf: 'char_248_mgllan' }).skel, '/s/tok.skel');
    assert.equal(spineEntry(MANIFEST, TOKEN).skel, '/s/tok.skel');
    assert.equal(hasBackSpine(MANIFEST, TOKEN, A, OP), true);
    assert.equal(hasBackSpine(MANIFEST, TOKEN, B, OP), false);
    assert.equal(tokenSkinRecord(MANIFEST, TOKEN, { skin: A, skinOf: OP }).skin, `${TOKEN}_epoque#7`);
    assert.equal(tokenSkinRecord(MANIFEST, 'token_x', { skin: A, skinOf: OP }), null);
  });

  test('the operator\'s own outfit model still resolves (and its Back)', () => {
    assert.equal(spineEntry(MANIFEST, OP, { skin: A }).skel, model('a').skel);
    assert.equal(spineEntry(MANIFEST, OP, { skin: A, back: true }).skel, '/assets/local/spine/skin/a/back/a.skel');
    assert.equal(spineEntry(MANIFEST, OP, { skin: C }).skel, '/s/w/front.skel', 'a picture-only outfit keeps the operator\'s model');
    assert.equal(hasBackSpine(MANIFEST, OP, A), true);
  });
});
