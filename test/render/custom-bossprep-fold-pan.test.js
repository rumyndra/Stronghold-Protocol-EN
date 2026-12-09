// [CUSTOM] (owner's report 2026-11-20, the official boss-round recording) the boss prep's shop-collapsed camera is the game's
// left/right_boss_prepare_camera_param as it is: no HUD-clearing pan lifts it, so the board comes down as far as the game's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presetCamera } from '../../public/js/render/projection.js';

test('boss prep folded: the HUD band does not move the official camera; the shop camera still clears its bar', () => {
  const vp = { width: 1920, height: 1080 };
  for (const side of ['L', 'R']) {
    const raw = presetCamera('bossPrep', vp, { side, shop: false });
    const withHud = presetCamera('bossPrep', vp, { side, shop: false, hud: { top: 0, bottom: 108 } });
    assert.equal(withHud.project(5, 0).y.toFixed(3), raw.project(5, 0).y.toFixed(3), side);
    // the front row near 0.9 of the screen height, as in the recording (shop open: ~0.69)
    assert.ok(withHud.project(5, 0).y / 1080 > 0.86, side);
  }
});
