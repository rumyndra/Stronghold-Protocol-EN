// [CUSTOM 2026-12-05] (owner: "something went wrong with vigil's drawings, normally not like this. happens rarely" — white
// cards and a blue square at 伺夜's muzzle) a worker's batch whose textures the page does not have yet draws nothing until
// they are valid: it was bound to white (or to whatever was bound before) for its whole life.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RemotePlayer } from '../../public/js/render/ofx/remote.js';

test('remote _made: a texture the page lacks or has not decoded keeps the batch waiting; once valid, the real one', () => {
  const white = { valid: true, name: 'white' };
  const star = { valid: false, name: 'star_02' };
  const asked = [];
  const lib = {
    white: { baseTexture: white },
    tex: new Map([['star_02', { tex: { baseTexture: star }, ready: false }]]),
    texture(name) { asked.push(name); const e = { tex: { baseTexture: { valid: false, name } }, ready: false }; this.tex.set(name, e); return e; },
    doc: () => null,
  };
  const container = { batches: [], sorted: true };
  const fr = { container, batches: [] };
  const self = { lib, fronts: new Map([[1, fr]]) };
  RemotePlayer.prototype._made.call(self, { inst: 1, k: 0, tex: ['star_02', 'fire_24', null, ''], sortKey: 0 });
  const b = fr.batches[0];
  assert.deepEqual(asked, ['fire_24'], 'the page asks for the texture it never loaded');
  assert.equal(typeof b.retex, 'function', 'waits');
  assert.equal(b.retex(), false, 'star_02 still decoding: nothing drawn');
  star.valid = true;
  assert.equal(b.retex(), false, 'fire_24 still missing');
  lib.tex.get('fire_24').tex.baseTexture.valid = true;
  assert.equal(b.retex(), true);
  assert.equal(b.tb[0], star);
  assert.equal(b.tb[1].name, 'fire_24');
  assert.equal(b.tb[2], null);
  assert.equal(b.tb[3], white, "'' (no texture in the material) stays white");
  assert.equal(b.retex, null);
});

test('stream drawNode skips a waiting batch', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/stream.js', import.meta.url), 'utf8');
  assert.match(src, /if \(b\.retex && !b\.retex\(\)\) continue;/);
});
