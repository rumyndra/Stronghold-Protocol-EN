// [CUSTOM] (owner's report 2026-11-08) "the scene tilting when you click on an operator" and "the side banner of a higher
// quality operator art asset … the banner becoming more transparent to the right … the different tabs":
//  * render/projection.js SIDE_BY — the game's side-by camera (battle/[pack]common.ab CameraController: Placeholders/SideBy
//    local position (−0.75, −0.5, −1), rotation (0, −10, 0), _moveTime 0.2 s, _easeType 12 = OutQuart), applied to the
//    projection.js Camera (Camera.project / unproject / liftFor / threeCameraParams / vfx boardViewProj agree);
//  * render/app.js view.setSideBy, ui/fieldHost.js OPTIONAL, screens/game.js (an operator on the field with its card open);
//  * ui/assetUrls.js chessArtUrl (manifest chars[].art / artE2), ui/detailPanel.js bannerGroups / BANNER_TABS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Camera, presetCamera, syncThreeCamera, lerpCamera, SIDE_BY, GAME_SIDE_BY_SHIFT, sideByPose, easeOutQuart, DEG } from '../../public/js/render/projection.js';
import { boardViewProj } from '../../public/js/render/vfx/system.js';
import { chessArtUrl, chessArtLayout } from '../../public/js/ui/assetUrls.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const W = 1600, H = 900;

test('SIDE_BY carries the game\'s placeholder and tween', () => {
  // Unity (−0.75, −0.5, −1) with z = −up; (owner's report 2026-11-10) only the sideways step is applied: no zoom out
  assert.deepEqual([...SIDE_BY.shift], [-0.75, 0, 0]);
  assert.equal(SIDE_BY.yaw, -10);
  assert.deepEqual([...SIDE_BY.pivot], [10, 9]);
  assert.equal(SIDE_BY.ms, 200);
  assert.equal(easeOutQuart(0.5), 1 - 0.5 ** 4);
});

test('the side-by turn keeps the board\'s size (owner\'s report 2026-11-10: "it should only be a tilt")', () => {
  assert.deepEqual([...GAME_SIDE_BY_SHIFT], [-0.75, -0.5, 1]);
  const plain = presetCamera('prep', { width: W, height: H });
  const tilt = new Camera({ ...plain.params(), sb: 1 });
  // ([CUSTOM] 2026-11-20: the turn pivots on the rig root) the own board's rows (7 … 12): the far rows of the whole map
  // tilt away by the turn itself, not a zoom
  const h = (cam) => cam.project(5, 12, 0).y - cam.project(5, 7, 0).y;
  assert.ok(Math.abs(h(tilt) / h(plain) - 1) < 0.02, `board height ${h(tilt)} vs ${h(plain)}`);
});

test('sb = 0 is the plain camera; sb = 1 puts the camera where the Unity rig puts it', () => {
  const plain = presetCamera('normal', { width: W, height: H });
  const off = new Camera({ ...plain.params(), sb: 0 });
  for (const [x, y, z] of [[3, 10, 0], [12, 11, 0.42], [6, 7, 0.16]]) {
    const a = plain.project(x, y, z), b = off.project(x, y, z);
    assert.ok(near(a.x, b.x) && near(a.y, b.y));
  }
  const cam = new Camera({ ...plain.params(), sb: 1 });
  // the rig ([CUSTOM] 2026-11-20): the CameraController root sits at the camera param, the Camera hangs under Offset at
  // OFFICIAL.base (Unity (0, −4.81, −7.76)); Offset = SideBy placeholder: R_y(−10°) about the root, then + the shift.
  // Unity frame about the root: u = camera − root = base
  const P0 = plain.position();
  const root = { x: P0.x, y: P0.y + 4.81, z: P0.z - 7.76 };
  const u = [P0.x - root.x, P0.y - root.y, -(P0.z - root.z)];
  const th = -10 * DEG;
  const r = [u[0] * Math.cos(th) + u[2] * Math.sin(th), u[1], -u[0] * Math.sin(th) + u[2] * Math.cos(th)];
  const [sx, sy, sz] = SIDE_BY.shift;
  const want = { x: r[0] + sx + root.x, y: r[1] + sy + root.y, z: -r[2] + sz + root.z };
  const P = cam.position();
  assert.ok(near(P.x, want.x) && near(P.y, want.y) && near(P.z, want.z), JSON.stringify({ P, want }));
  // the view direction turned the same way (Unity forward of the 30° pitched camera)
  const s = Math.sin(30 * DEG), c = Math.cos(30 * DEG);
  const f0 = [0, s, c];
  const fu = [f0[0] * Math.cos(th) + f0[2] * Math.sin(th), f0[1], -f0[0] * Math.sin(th) + f0[2] * Math.cos(th)];
  const { f } = cam.basis();
  assert.ok(near(f[0], fu[0]) && near(f[1], fu[1]) && near(f[2], -fu[2]));
  // mirrored for a card docked on the right
  const m = new Camera({ ...plain.params(), sb: 1, sbDir: -1 });
  assert.ok(m.basis().f[0] * f[0] < 0, 'the turn goes the other way');
  assert.equal(sideByPose(1, -1).shift[0], 0.75);
});

test('with the side-by turn the board still projects identically through Camera, THREE and the vfx matrix', () => {
  for (const kind of ['prep', 'normal', 'boss']) {
    for (const k of [0.4, 1]) {
      const cam = presetCamera(kind, { width: W, height: H });
      cam.sb = k; cam.update();
      const three = syncThreeCamera(cam, new THREE.PerspectiveCamera(), W, H);
      const vp = boardViewProj(cam, W, H);
      const v = new THREE.Vector3();
      let worst = 0, worstVfx = 0;
      for (let r = 0; r < 19; r++) for (let col = 0; col < 21; col++) for (const z of [0, 0.42]) {
        if (cam.depthOf(col, r, z) < 0.5) continue;
        const p = cam.project(col, r, z);
        v.set(col, r, z).project(three);
        worst = Math.max(worst, Math.abs((v.x + 1) / 2 * W - p.x), Math.abs((1 - v.y) / 2 * H - p.y));
        // (the vfx matrix is a Float32Array: ~1e-4 px of rounding)
        const X = vp[0] * col + vp[4] * r + vp[8] * z + vp[12], Y = vp[1] * col + vp[5] * r + vp[9] * z + vp[13], Wc = vp[3] * col + vp[7] * r + vp[11] * z + vp[15];
        worstVfx = Math.max(worstVfx, Math.abs((X / Wc + 1) / 2 * W - p.x), Math.abs((1 - Y / Wc) / 2 * H - p.y));
      }
      assert.ok(worst < 1e-6, `${kind} ${k} three: ${worst}`);
      assert.ok(worstVfx < 5e-3, `${kind} ${k} vfx: ${worstVfx}`);
      // picking: unproject is the inverse of project on the ground
      for (const [x, y] of [[4, 10], [9, 12], [2, 9]]) {
        const p = cam.project(x, y, 0);
        const w = cam.unproject(p.x, p.y, 0);
        assert.ok(near(w.x, x, 1e-6) && near(w.y, y, 1e-6), `${kind} unproject ${x},${y}`);
      }
      // liftFor still exact: the lifted point sits the asked px higher
      const h = cam.liftFor(5, 10, 0, 40);
      assert.ok(near(cam.project(5, 10, 0).y - cam.project(5, 10, h).y, 40, 1e-6));
    }
  }
});

test('the blend survives camera flights (lerp / copy / params)', () => {
  const a = presetCamera('prep', { width: W, height: H });
  const b = new Camera({ ...a.params(), sb: 1, sbDir: -1 });
  const m = lerpCamera(a, b, 0.5);
  assert.ok(near(m.sb, 0.5));
  assert.equal(new Camera().copy(b).sbDir, -1);
  assert.equal(b.params().sb, 1);
});

test('view.setSideBy: the render app eases it on top of the shown camera; the host and the game screen drive it', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /function setSideBy\(on, options\)/);
  assert.match(app, /stepCamera\(now\);\s*\n\s*stepSideBy\(now\);/);
  assert.match(app, /sideBy\.ease = easeOutQuart;/);
  // (owner's report 2026-11-09 "the tilt and zoom in are awkwardly mistimed") a tilt and a camera flight that start within
  // SIDE_BY_SYNC_MS run as one: the tilt takes the flight's start, length and easing
  assert.match(app, /function syncSideByTo\(t0, ms\) \{\s*sideBy\.from = sideBy\.k; sideBy\.t0 = t0; sideBy\.ms = ms; sideBy\.ease = easeInOutCubic; sideBy\.synced = true;\s*\}/);
  // (owner's report 2026-11-13 "it's still laggy when it tilts" on a phone) a turn of its own is paced by the frames drawn,
  // SIDE_BY_STEP_MS at most a frame, so a slow frame of the card opening does not eat it
  assert.match(app, /const dt = Math\.min\(SIDE_BY_STEP_MS, Math\.max\(0, now - sideBy\.last\)\);/);
  // [CUSTOM 2026-12-16] (owner: "try real clock") the cap lifted: the turn follows the clock
  assert.match(app, /const SIDE_BY_STEP_MS = Infinity;/);
  assert.match(app, /if \(sideBy\.k !== sideBy\.to && camT0 - sideBy\.t0 < SIDE_BY_SYNC_MS\) syncSideByTo\(camT0, camMs\);/);
  const host = readFileSync(new URL('../../public/js/ui/fieldHost.js', import.meta.url), 'utf8');
  assert.match(host, /const OPTIONAL = \[[^\]]*'setSideBy'/);
  const game = readFileSync(new URL('../../public/js/screens/game.js', import.meta.url), 'utf8');
  // (owner's report 2026-11-09) every board interaction: a clicked operator or item, a drag, the direction step
  // (owner's report 2026-11-10) the banner cards: an operator, an item, a summon — isBannerDetail
  // [CUSTOM 2026-11-26] 设置「动态镜头」 off keeps the camera in place
  assert.match(game, /const sideByOn = playerSettings\.dynamicCamera !== false && !!\(drag \|\| facing \|\| \(resolved && boardTouch && isBannerDetail\(resolved\)\)\);/);
  // (owner 2026-11-20) band map characters show the banner too
  assert.match(game, /export const isBannerDetail = \(d\) => !!d && \(d\.type === 'chess' \|\| d\.type === 'item' \|\| d\.type === 'token'\);/);
  // a drag passes through the open banner (owner's report 2026-11-10: equipment onto an operator behind it)
  assert.match(game, /onClose=\$\{\(\) => \{ setDetail\(null\); setSel\(null\); \}\} passive=\$\{!!drag\}/);
  assert.match(game, /view\?\.setSideBy\?\.\(!!sideByOn\)/);
  // [CUSTOM 2026-12-16] a dragged piece's banner shows in the kept banner slot (key "banner"); other kinds keep key "hand"
  assert.match(game, /!resolved && isBannerDetail\(handShown\) \? html`<\$\{DetailPanel\} key="banner" detail=\$\{handShown\} passive=\$\{true\}/);
  assert.match(game, /handShown && !resolved && !isBannerDetail\(handShown\) \? html`<\$\{DetailPanel\} key="hand" detail=\$\{handShown\} passive=\$\{true\}/);
});

test('chessArtUrl: the full art from the manifest, E2 for a golden piece, a skin\'s own picture first', () => {
  const m = { chars: {
    char_a: { art: '/assets/char/art/char_a_1.webp', artE2: '/assets/char/art/char_a_2.webp', skins: { s1: { illust: '/x/s1.png' } } },
    char_b: { art: '/assets/char/art/char_b_1.webp' },
    char_c: { portrait: '/p.png' },
  } };
  assert.equal(chessArtUrl(m, { charId: 'char_a' }), '/assets/char/art/char_a_1.webp');
  assert.equal(chessArtUrl(m, { charId: 'char_a' }, { golden: true }), '/assets/char/art/char_a_2.webp');
  assert.equal(chessArtUrl(m, { charId: 'char_a', isGolden: true }), '/assets/char/art/char_a_2.webp');
  assert.equal(chessArtUrl(m, { charId: 'char_b' }, { golden: true }), '/assets/char/art/char_b_1.webp', 'no E2 art: the base art');
  assert.equal(chessArtUrl(m, { charId: 'char_a' }, { skin: 's1' }), '/x/s1.png');
  assert.equal(chessArtUrl(m, { charId: 'char_c' }), null, 'no art: the caller shows the portrait');
  // [CUSTOM 2026-11-22] the install's full-size picture (data/local-assets.json char/art) comes first; `web` skips it
  const local = { groups: { 'char/art': { char_a_1: { path: '/assets/local/char/art/char_a_1.webp' }, char_a_2: { path: '/assets/local/char/art/char_a_2.webp' }, char_c_1: { path: '/l/c1.webp' } } } };
  assert.equal(chessArtUrl(m, { charId: 'char_a' }, { local }), '/assets/local/char/art/char_a_1.webp');
  assert.equal(chessArtUrl(m, { charId: 'char_a' }, { local, golden: true }), '/assets/local/char/art/char_a_2.webp');
  assert.equal(chessArtUrl(m, { charId: 'char_a' }, { local, web: true }), '/assets/char/art/char_a_1.webp');
  assert.equal(chessArtUrl(m, { charId: 'char_a' }, { local, skin: 's1' }), '/x/s1.png', 'a worn outfit still wins');
  assert.equal(chessArtUrl(m, { charId: 'char_c' }, { local, golden: true }), '/l/c1.webp', 'no local E2: the local base');
  assert.equal(chessArtUrl(m, { charId: 'char_b' }, { local }), '/assets/char/art/char_b_1.webp', 'not extracted: the manifest copy');
  // the game's own placement of that picture (the illust prefab's RectTransform), E2 for a golden piece
  local.groups['char/art'].char_a_1.ui = [6, -110.8, 1170.9, 1173.2];
  local.groups['char/art'].char_a_2.ui = [-312.6, -15.3, 2044.9, 2044.9];
  assert.deepEqual(chessArtLayout(m, { charId: 'char_a' }, { local }), [6, -110.8, 1170.9, 1173.2]);
  assert.deepEqual(chessArtLayout(m, { charId: 'char_a' }, { local, golden: true }), [-312.6, -15.3, 2044.9, 2044.9]);
  assert.equal(chessArtLayout(m, { charId: 'char_a' }, { local, skin: 's1' }), null, 'an outfit\'s own picture: no placement');
  assert.equal(chessArtLayout(m, { charId: 'char_a' }), null, 'no local manifest');
  assert.equal(chessArtLayout(m, { charId: 'char_c' }, { local }), null, 'no placement recorded');
  // the committed manifest lists the extracted arts
  const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
  assert.match(assets.chars.char_4134_cetsyr.art, /^\/assets\/char\/art\/char_4134_cetsyr_1\.webp$/);
  assert.match(assets.chars.char_4134_cetsyr.artE2, /_2\.webp$/);
});

test('the banner groups ChessDetail\'s blocks under the game\'s tabs (AUTOCHESS_EQUIP, SKILL, SUBPROFESSION_TRAIT, TALENT)', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { bannerGroups, BANNER_TABS } = await import('../../public/js/ui/detailPanel.js');
  assert.deepEqual(BANNER_TABS.map((x) => x.id), ['equip', 'skill', 'trait', 'talent']);
  assert.equal(BANNER_TABS[0].label, '属性');
  const b = (key) => ({ key });
  const g = bannerGroups([b('head'), b('merge'), [b('g1'), b('g2')], b('trait'), b('stats'), b('skill'), b('module'), b('equip'), b('talents'), b('actions')]);
  assert.deepEqual(g.status.map((x) => x.key), ['head', 'stats']);
  assert.deepEqual(g.tabs.map((x) => x.id), ['equip', 'skill', 'trait', 'talent']);
  // [CUSTOM 2026-11-26] (owner: "remove the bottom equipment section") the equipment list is left out (the plates at the operator's bottom left: render/units.js itemPipAt)
  assert.deepEqual(g.tabs[0].blocks.map((x) => x.key), ['merge', 'g1', 'g2', 'module']);
  assert.deepEqual(g.actions.map((x) => x.key), ['actions']);
  // tabs without content are left out
  assert.deepEqual(bannerGroups([b('head'), b('skill')]).tabs.map((x) => x.id), ['skill']);
});
