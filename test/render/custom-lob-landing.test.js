// [CUSTOM] (owner's report 2026-11-02: 锡人's skill effects were missing) a thrown projectile's every arrival effect plays
// where it lands — each looping as its prefab does, the loops until the zone ends — once its flight is over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('the flask lands after its flight: ring + flask (looping, to the zone end) and the splash (once)', () => {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { enabled: true, gtime: 10, pending: [], lobs: [] });
  const prefabs = { ring: { fx: { loop: 1 } }, splash: { fx: { loop: 0 } }, flask: { fx: { loop: 1 } } };
  const doc = { key: 'tinman', prefabs };
  o._docFor = () => doc;
  o._spot = (x, y) => ({ id: 'spot', x, y });
  const plays = [];
  o.playFx = (v, d, n, c) => { const g = { n, loop: c.loop, stop() { this.stopped = true; } }; plays.push(g); return g; };
  o.lobs.push({ src: 1, x: 6, y: 9, reached: 'ring', all: ['ring', 'splash', 'flask'], doc, gt0: 10, flight: 0.6 });
  assert.equal(o.zoneLanded({ id: 1 }, 6, 9, 8), true);
  assert.equal(plays.length, 0, 'still in the air');
  assert.equal(o.pending.length, 1);
  assert.ok(Math.abs(o.pending[0].t - 0.6) < 1e-9);
  o.pending.shift().fn();
  assert.deepEqual(plays.map((g) => [g.n, g.loop]), [['ring', true], ['splash', false], ['flask', true]]);
  assert.deepEqual(o.pending.map((p) => +p.t.toFixed(3)), [7.4, 7.4], 'the loops end with the zone');
});

// [CUSTOM] (owner's report 2026-11-03: 引星棘刺 S2) a zone re-sent under its key as it drifts moves the landed effects
test('a keyed zone: its landed effects move with the zone\'s later updates', () => {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { enabled: true, gtime: 0, pending: [], lobs: [] });
  const doc = { key: 'thorn2', prefabs: { a: { fx: { loop: 1 } }, b: { fx: { loop: 1 } } } };
  o._docFor = () => doc;
  o._spot = (x, y) => ({ id: 'spot', x, y });
  const moved = [];
  o.playFx = (v, d, n) => ({ n, insts: [{ move: (x, y) => moved.push([n, x, y]) }], stop() {} });
  o.lobs.push({ src: 3, x: 6, y: 9, reached: 'a', all: ['a', 'b'], doc, gt0: 0, flight: 0 });
  assert.equal(o.zoneLanded({ id: 3 }, 6, 9, 12, 'thorn2:3:1'), true);
  assert.equal(o.zoneLanded({ id: 3 }, 6.4, 9, 11, 'thorn2:3:1'), true, 'the update is this zone');
  assert.deepEqual(moved, [['a', 6.4, 9], ['b', 6.4, 9]]);
});
