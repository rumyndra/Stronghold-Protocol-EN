// [CUSTOM] (owner's report 2026-11-20) an operator turned from LEFT to UP / DOWN was forced to face right; the game's
// CharacterAnimator.OnFaceChanged turns the model only on a LEFT / RIGHT face, so it keeps the side it faced. On the mirrored
// half of the Final Assault an UP / DOWN unit faces left (sim units.js faceUD, the prep piece info `facing`).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { Unit } from '../../server/sim/units.js';

let fake, UnitView;
before(async () => { fake = installFakePixi(); ({ UnitView } = await import('../../public/js/render/units.js')); });
after(() => fake.restore());
const cam = () => presetCamera('normal', { width: 1280, height: 720 });
const view = (info) => new UnitView(fakeViewCtx(fake.P, { cam }), { id: 1, side: 'ally', kind: 'op', defId: 'x', x: 3, y: 10, maxHp: 1, ...info });

test('UnitView: LEFT then DOWN / UP keeps facing left; RIGHT turns it back', () => {
  const v = view({ dir: 'LEFT' });
  try {
    assert.equal(v.facing, -1);
    v.setDir('DOWN'); assert.equal(v.facing, -1, 'DOWN keeps left');
    v.setDir('UP'); assert.equal(v.facing, -1, 'UP keeps left');
    v.setDir('RIGHT'); assert.equal(v.facing, 1);
    v.setDir('DOWN'); assert.equal(v.facing, 1, 'DOWN keeps right');
  } finally { v.destroy(); }
});

test('an UP / DOWN unit built with facing −1 faces left', () => {
  const v = view({ dir: 'UP', facing: -1 });
  try { assert.equal(v.facing, -1); } finally { v.destroy(); }
  const w = view({ dir: 'DOWN' });
  try { assert.equal(w.facing, 1); } finally { w.destroy(); }
});

test('sim: faceUD gives an UP / DOWN unit its side; the board piece side travels, mirrored on a mirrored half', () => {
  const u = new Unit({ id: 1, side: 'ally', kind: 'op', def: {}, dir: 'UP', base: {} });
  assert.equal(u.facing, 1);
  u.faceUD = -1; assert.equal(u.facing, -1);
  u.dir = 'RIGHT'; assert.equal(u.facing, 1);
  const pl = readFileSync(new URL('../../server/sim/battle/players.js', import.meta.url), 'utf8');
  assert.match(pl, /u\.faceUD = ps && ps\.mirror && ps\.coords !== 'field' \? -bf : bf;/);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /const facing = dir && dir !== 'LEFT' && dir !== 'RIGHT' \? \(prepXf\.dirToDisp\('RIGHT'\) === 'LEFT' \? -bf : bf\) : undefined;/);
  assert.match(app, /v\.setDir\(info\.dir\); v\.setFaceSide\?\.\(info\.facing\);/);
});

test('server board: setPieceDir keeps the side for UP / DOWN; a bench placement starts facing right', async () => {
  const { setPieceDir, pieceFace } = await import('../../server/match/board.js');
  const p = { dir: 'RIGHT' };
  setPieceDir(p, 'LEFT'); assert.equal(pieceFace(p), -1);
  setPieceDir(p, 'DOWN'); assert.equal(pieceFace(p), -1, 'LEFT → DOWN keeps left');
  setPieceDir(p, 'UP'); assert.equal(pieceFace(p), -1);
  setPieceDir(p, 'RIGHT'); setPieceDir(p, 'UP'); assert.equal(pieceFace(p), 1);
  setPieceDir(p, 'DOWN', 1); assert.equal(pieceFace(p), 1);
  const pf = readFileSync(new URL('../../server/match/player/placement.js', import.meta.url), 'utf8');
  assert.equal((pf.match(/setPieceDir\(piece, dir, 1\);/g) || []).length, 2, 'the two bench placements');
});
