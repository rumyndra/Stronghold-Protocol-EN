// [CUSTOM] (owner's report 2026-10-31) 灵知 S2: the effects its buffs show by the charges she stores (bindings `stock`:
// range_02 when cast with 2, else range_01; buff_01 with 1 stored, buff_02 with 2). 野鬃 S2: a ground effect that points
// any way (ANY_DIR) is aimed by its root, its `rotation_z` child's rest quarter turn dropped (player `aimed`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle, stockHolds, stockCount } from '../../public/js/render/ofx/battle.js';

const BIND = new URL('../../public/assets/ofx/_bindings.json', import.meta.url);
const bind = fs.existsSync(BIND) ? JSON.parse(fs.readFileSync(BIND)) : null;

test('stock conditions and the stored count', () => {
  assert.equal(stockHolds([['GE', 2]], 2), true);
  assert.equal(stockHolds([['GE', 2]], 1), false);
  assert.equal(stockHolds([['NE', 1], ['GE', 2]], 2), true);
  assert.equal(stockHolds([['EQUALS', 1]], 2), false);
  assert.equal(stockCount({ charges: [2, 2] }), 2);
  assert.equal(stockCount({ charges: null, sp: 10, spMax: 10, statuses: new Set() }), 1, 'a ready single skill counts 1');
  assert.equal(stockCount({ charges: null, sp: 10, spMax: 10, statuses: new Set(['skill']) }), 0);
  assert.equal(stockCount({ charges: null, sp: 3, spMax: 10, statuses: new Set() }), 0);
});

test('灵知 S2 bindings: range by the cast charges, marks by the stored ones', { skip: !bind?.skills?.skchr_gnosis_2?.stock }, () => {
  const st = bind.skills.skchr_gnosis_2.stock;
  const cast = (n) => st.cast.filter((e) => stockHolds(e[0], n)).map((e) => e[1]);
  const held = (n) => st.held.filter((e) => stockHolds(e[0], n)).map((e) => e[1]);
  assert.deepEqual(cast(1), ['gnosis_skill_02_range_01']);
  assert.deepEqual(cast(2), ['gnosis_skill_02_range_02']);
  assert.deepEqual(held(0), []);
  assert.deepEqual(held(1), ['gnosis_skill_02_buff_01']);
  assert.deepEqual(held(2), ['gnosis_skill_02_buff_02']);
});

test('the held marks follow the stored count', () => {
  const o = Object.create(OfxBattle.prototype);
  o.enabled = true;
  const played = [];
  const inst = (n) => ({ n, dead: false, stop() { this.stopped = true; } });
  o.lib = { doc: () => ({ key: 'gnosis', prefabs: {} }), ready: () => true };
  o._docFor = (n, d) => d;
  o.playFx = (v, d, n) => { const it = inst(n); played.push(it); return it; };
  const view = { id: 1, charges: [1, 2], alive: true };
  o.stock = new Map([[1, { view, key: 'gnosis', held: [[[['EQUALS', 1]], 'b1'], [[['NE', 1], ['GE', 2]], 'b2']], on: new Map() }]]);
  o._updateStock();
  assert.deepEqual(played.map((p) => p.n), ['b1']);
  view.charges = [2, 2];
  o._updateStock();
  assert.equal(played[0].stopped, true);
  assert.deepEqual(played.map((p) => p.n), ['b1', 'b2']);
  o._updateStock();
  assert.equal(played.length, 2, 'kept while the count holds');
  view.charges = [0, 2];
  o._updateStock();
  assert.equal(played[1].stopped, true);
});

test('a ground ANY_DIR effect is aimed by its root (rotation_z rest turn dropped); others keep it', () => {
  const o = Object.create(OfxBattle.prototype);
  o._flip = () => false; o._before = () => 0; o._face = () => 1;
  const view = { x: 3, y: 4, z: 0, dir: 'UP' };
  const doc = { prefabs: { a: { fx: { loc: 5, rot: 2, hold: 1 } }, b: { fx: { loc: 5, rot: 0 } } } };
  const g = o._placeFx(view, doc, 'a', {});
  assert.equal(g.frame, 'map');
  assert.equal(g.aimed, true);
  assert.equal(g.rot, Math.PI / 2);
  assert.ok(!o._placeFx(view, doc, 'b', {}).aimed);
});
