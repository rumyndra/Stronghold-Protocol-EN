// [CUSTOM] (owner's report 2026-11-03: 自制投石机's 3 stones and splashes were missing) a throw with `land` (no field
// after it) flies its projectile and plays its arrival effect once where it lands, after its flight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('a landing throw: the stone flies, then enemy_mnctpt_attack_hit plays once at the spot', () => {
  const o = Object.create(OfxBattle.prototype);
  const doc = { key: 'enemy_10162_mnctpt', prefabs: { enemy_mnctpt_attack_trail: {}, enemy_mnctpt_attack_hit: {} } };
  Object.assign(o, { enabled: true, gtime: 0, pending: [], lobs: [], trails: [], proj: {
    projectile_enemy_mnctpt: { arc: [0.3, 0, 1.3], main: ['enemy_mnctpt_attack_trail'], mv: [8, 0, 0.25, 0, 0], reached: ['enemy_mnctpt_attack_hit'], rot: 1 },
  } });
  o._doc = () => doc;
  o._docFor = (n) => (doc.prefabs[n] ? doc : null);
  o._spot = (x, y) => ({ id: 'spot', x, y });
  o._ts = () => 1;
  const launched = [];
  o._launch = (src, spot, kind, md, name) => { launched.push(name); o.trails.push({}); return true; };
  const plays = [];
  o.playFx = (v, d, n, c) => { plays.push([n, v.x, v.y, c.loop]); return {}; };
  assert.equal(o.lob({ id: 7 }, 5, 10, { proj: 'projectile_enemy_mnctpt', t: 0.375, land: 1 }), true);
  assert.deepEqual(launched, ['enemy_mnctpt_attack_trail']);
  assert.equal(o.lobs.length, 0, 'no zone waits for it');
  assert.equal(plays.length, 0, 'still in the air');
  assert.ok(Math.abs(o.pending[0].t - 0.375) < 1e-9);
  o.pending.shift().fn();
  assert.deepEqual(plays, [['enemy_mnctpt_attack_hit', 5, 10, false]]);
});
