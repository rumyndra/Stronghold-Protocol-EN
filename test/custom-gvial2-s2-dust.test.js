// [CUSTOM] (owner's reports 2026-11-07) effect rotate types as the game names them (ParticleEffect.RotateType, il2cpp dump:
// 0 NONE, 1 FLIP_TWO_SIDE, 2 FOUR_DIRECTION, 3 FIXED_DIRECTION, 4 ANY_DIR) — ofx/battle.js _placeFx:
//  * "gavial the invincible's s2 effect is offset by 90 degrees": a FOUR_DIRECTION ground effect turns from its prefab's
//    _mainDir to the facing — gvial2_skill_2_start_03 is drawn facing DOWN (MAIN_DIR), wildmn_skill_02_start RIGHT;
//  * "effects like pepe's s3 are rotated 90 degrees when she is placed facing down": FLIP_TWO_SIDE (1) is only mirrored,
//    never turned for up / down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle, MAIN_DIR } from '../public/js/render/ofx/battle.js';

// (the exported fx of public/assets/ofx/<key>.json — gitignored)
const gvial = { key: 'gvial2', prefabs: { gvial2_skill_2_start_03: { fx: { fin: 0.5, loc: 5, rot: 2, hold: 0, loop: 0, bodyRot: 1 } } } };
const wild = { key: 'wildmn', prefabs: { wildmn_skill_02_start: { fx: { loc: 5, rot: 2, hold: 0, loop: 0 } } } };
const pepe = { key: 'pepe', prefabs: { pepe_skill_03_buff_01: { fx: { fin: 0, loc: 1, rot: 1, hold: 1, loop: 1, face: 1 } } } };

function placer(face = 1) {
  const o = Object.create(OfxBattle.prototype);
  o._flip = () => false; o._before = () => 0; o._face = () => face;
  return o;
}
const view = (dir) => ({ x: 3, y: 10, z: 0, dir, alive: true, info: { dir } });

test('FOUR_DIRECTION ground effects turn from their main direction: Gavial\'s S2 dust lies ahead of her', () => {
  assert.equal(MAIN_DIR.gvial2_skill_2_start_03, 'DOWN');
  const g = placer()._placeFx(view('RIGHT'), gvial, 'gvial2_skill_2_start_03');
  assert.equal(g.frame, 'map');
  assert.equal(g.aimed, true);
  assert.ok(Math.abs(g.rot - Math.PI / 2) < 1e-9, 'facing RIGHT: a quarter turn from DOWN');
  const left = placer(3)._placeFx(view('LEFT'), gvial, 'gvial2_skill_2_start_03');
  assert.ok(Math.abs(left.rot - 1.5 * Math.PI) < 1e-9, 'facing LEFT');
  const w = placer()._placeFx(view('RIGHT'), wild, 'wildmn_skill_02_start');
  assert.equal(w.aimed, true);
  assert.equal(w.rot, 0, 'drawn facing RIGHT: no extra turn');
});

test('FLIP_TWO_SIDE effects are never turned for up / down: Pepe\'s S3 keeps covering her facing DOWN or UP', () => {
  for (const [face, dir] of [[2, 'DOWN'], [0, 'UP'], [1, 'RIGHT']]) {
    const o = placer(face)._placeFx(view(dir), pepe, 'pepe_skill_03_buff_01');
    assert.ok(!o.rotY, `${dir}: no quarter turn`);
  }
});
