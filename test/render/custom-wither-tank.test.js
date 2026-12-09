// [CUSTOM] (owner's report 2026-11-11 "sarkaz wither tank's attack isn't using the wither effect") 萨卡兹枯朽战车's 秽蚀轰击
// (sim fx 'zone' kind pollution with its id) plays its polluted shell's pool (projectile_enemy_nhtank_polluted → reached
// enemy_nhtank_attack_range) where it lands, looped for the zone's life.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('pollutedShot: the polluted projectile\'s arrival effect, after its flight, looped for the zone', () => {
  const played = [], pending = [];
  const doc = { key: 'enemy_1272_nhtank', prefabs: { enemy_nhtank_attack_range: { fx: { loop: true } } } };
  const o = Object.assign(Object.create(OfxBattle.prototype), {
    enabled: true, pending,
    _rec: () => ({ skills: { PollutedRangedAtk: { abilities: [{ name: 'Attack', proj: 'projectile_enemy_nhtank' }, { name: 'AttackPolluted', proj: 'projectile_enemy_nhtank_polluted' }] } } }),
    _doc: () => doc,
    _projOf: (k) => (k === 'projectile_enemy_nhtank_polluted' ? { mv: [4, 0, 0.25, 0, 0], reached: ['enemy_nhtank_attack_range'] } : null),
    _docFor: (n) => (doc.prefabs[n] ? doc : null),
    _spot: (x, y) => ({ id: -1, x, y }),
    playFx: (at, d, name, opt) => { played.push([name, at.x, at.y, opt.loop]); return { stop: () => played.push(['stop', name]) }; },
  });
  const tank = { id: 2, x: 7, y: 10, info: { kind: 'enemy', side: 'enemy' } };
  assert.equal(o.pollutedShot(tank, 3, 10, 10), true);
  assert.equal(played.length, 0, 'not before the shell lands');
  assert.equal(pending.length, 1);
  assert.ok(Math.abs(pending[0].t - 1) < 1e-9, '4 tiles at speed 4');
  pending.shift().fn();
  assert.deepEqual(played[0], ['enemy_nhtank_attack_range', 3, 10, true]);
  assert.ok(Math.abs(pending[0].t - 9) < 1e-9, 'the pool stops with the zone');
});
