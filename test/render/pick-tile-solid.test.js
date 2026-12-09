// [CUSTOM 2026-11-23] (owner: "clicking anywhere on the tile brings up tile banner, taller tiles like barricade would have a
// bigger hitbox than flat tile due to its height") render/projection.js pickTileSolid: a raised tile is picked as the box
// from the ground to its top — the first box along the pointer's ray, else the ground tile it meets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickTileSolid } from '../../public/js/render/projection.js';

// a camera whose ray through screen point (sx, sy) meets height z at world (sx, sy + z): a higher plane is further front
const cam = { unproject: (sx, sy, z, out = { x: 0, y: 0 }) => { out.x = sx; out.y = sy + z; return out; } };
const heights = new Map([['5,5', 1]]);
const heightAt = (r, c) => heights.get(`${r},${c}`) ?? 0;

test('a press on a raised tile\'s side picks that tile, not the ground tile the ray would reach', () => {
  // the ray from (5, 4) runs from row 4 on the ground up to row 5 at height 1: inside tile (5, 5)'s box from height 0.5 up
  const t = pickTileSolid(cam, 5, 4, heightAt, [1, 0]);
  assert.deepEqual([t.row, t.col], [5, 5]);
  // and one that only crosses the box's side (heights 0.2–0.5 of it)
  heights.set('5,5', 0.5);
  const side = pickTileSolid(cam, 5, 4.3, heightAt, [0.5, 0]);
  heights.set('5,5', 1);
  assert.deepEqual([side.row, side.col], [5, 5]);
  assert.deepEqual([pickTileSolid(cam, 5, 3.9, () => 0, [0]).row], [4], 'flat: the ground tile');
});

test('a press missing every box picks the ground tile under it', () => {
  const t = pickTileSolid(cam, 5, 3.4, heightAt, [1, 0]);
  assert.deepEqual([t.row, t.col], [3, 5]);
  assert.deepEqual([pickTileSolid(cam, 2, 3.4, heightAt, [1, 0]).row, pickTileSolid(cam, 2, 3.4, heightAt, [1, 0]).col], [3, 2]);
});

test('flat ground and off-grid points', () => {
  const flat = pickTileSolid(cam, 7.2, 8.6, () => 0, [0]);
  assert.deepEqual([flat.row, flat.col], [9, 7]);
  assert.equal(pickTileSolid(cam, -3, 4, heightAt, [1, 0]), null);
});
