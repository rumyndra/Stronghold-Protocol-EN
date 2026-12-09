// [CUSTOM] (owner's report 2026-11-06: the swamp tiles lacked the game's effect) every tile_mire plays the game's own tile
// effect mapeff_mud_ground_01 (the scene's (r,c)#tile_mire objects: Tile._effect; pkgrps/btl_pfb_fx_mapeff_4.ab →
// public/assets/ofx/mapeff_mud.json), looping, once per stage and clear(); on an official scene our sludge sheet steps
// aside while it plays (board3d setMireFx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle, MIRE_FX } from '../public/js/render/ofx/battle.js';

const STAGE = { id: 'act2autochess_m02', rows: ['##mm#', '#m###'], tiles: { '#': { tileKey: 'tile_floor' }, m: { tileKey: 'tile_mire' } } };

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  Object.assign(o, {
    enabled: true, gen: 0, mire: null, pending: [],
    lib: { doc: () => ({ prefabs: { [MIRE_FX.name]: {} } }), ready: () => true, load() {}, prepare() {} },
    player: { play: (doc, name, opts) => { played.push({ doc, name, opts }); return { stop() { this.stopped = true; } }; } },
    _depthAt: () => 0,
  });
  return { o, played };
}

test('one looping mud effect per swamp tile, at its tile, placed once', () => {
  const { o, played } = fake();
  o.mireTiles(STAGE);
  o.mireTiles(STAGE);
  assert.equal(played.length, 3);
  assert.deepEqual(played.map((p) => [p.opts.y, p.opts.x]), [[0, 2], [0, 3], [1, 1]]);
  for (const p of played) {
    assert.equal(p.doc, 'mapeff_mud');
    assert.equal(p.name, 'mapeff_mud_ground_01');
    assert.equal(p.opts.loop, true);
    assert.equal(p.opts.frame, 'map');
    assert.equal(p.opts.dropRoot, true, 'the tile places the effect (its prefab root sits at (4, 1))');
  }
});

test('a new board (clear: gen+1) or another stage places them again; effects off: none', () => {
  const { o, played } = fake();
  o.mireTiles(STAGE);
  o.gen++; o.mireTiles(STAGE);
  assert.equal(played.length, 6);
  o.mireTiles({ ...STAGE, id: 'other', rows: ['###'] });
  assert.equal(played.length, 6);
  const f = fake(); f.o.enabled = false; f.o.mireTiles(STAGE);
  assert.equal(f.played.length, 0);
});

test('the official scene hides our sludge sheet while the effect plays; the frame loop keeps them in step', () => {
  const scene = readFileSync(new URL('../public/js/render/board3d/scene.js', import.meta.url), 'utf8');
  assert.match(scene, /this\.meshes\.mire\.visible = !\(this\.official && this\.mireFx\);/);
  assert.match(scene, /setMireFx\(on\) \{/);
  const app = readFileSync(new URL('../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /ofx\.mireTiles\(stageRec\);\s*\n\s*if \(board3d && board3d\.mireFx !== !!ofx\.enabled\) board3d\.setMireFx\(ofx\.enabled\);/);
});
