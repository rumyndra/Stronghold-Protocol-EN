// [CUSTOM] (owner's report 2026-11-13: "Thorns the lodestar s2 he should throw out a projectile, the projectile changes to
// like a spinning thing and also has a large circle for range, this thing moves forward slowly in the direction it was
// thrown in, and its range slowly expands, enemies taking damage by it should have a black ish effect on them")
// 引星棘刺 S2: the zone the sim sends carries its drift and growth (the client glides it and grows the official range
// effect thorn2_skill_02_range between sends); each damage tick plays the buff template's thorn2_skill_hit on the enemy
// with its sound (thorn2_s2_projectile_hit), instead of the generic hit spark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { OfxBattle, ZONE_AURA } from '../../public/js/render/ofx/battle.js';

const DEFS = { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e7, speed: 0 }) } };

test('S2: the zone carries its drift and growth; each tick plays the official hit on the enemy, no generic spark', () => {
  const h = makeBattle({ defs: DEFS, autoFinish: false, timeLimit: 400, seed: 5,
    units: [{ chessId: 'chess_char_5_15_a', row: 10, col: 3, carryState: { sp: 60 } }],
    enemies: [{ key: 'enemy_dummy', pos: [10, 5] }] });
  const u = h.unit('chess_char_5_15_a');
  const ev = [];
  for (let i = 0; i < 30 * 10; i++) { h.step(1); ev.push(...h.events.splice(0)); }
  const zones = ev.filter((e) => e[0] === 'fx' && e[1] === 'zone' && e[4].id === u.id && e[4].key);
  assert.ok(zones.length >= 3, 'the zone, then its re-sends');
  for (const z of zones) {
    assert.ok(z[4].vx > 0 && Math.abs(z[4].vy) < 1e-9, 'drifts away from her (to the right)');
    assert.ok(Math.abs(Math.hypot(z[4].vx, z[4].vy) - 0.1) < 1e-9, 'projectile_move_speed');
    assert.equal(z[4].grow, 0.13, 'the radius grows by `value` a second');
  }
  const enemy = h.b.units.find((e) => e.defId === 'enemy_dummy');
  const hits = ev.filter((e) => e[0] === 'fx' && e[1] === 'ofx' && e[4].name === 'thorn2_skill_hit');
  assert.ok(hits.length >= 2, 'a hit effect each tick');
  assert.ok(hits.every((e) => e[4].id === u.id && e[4].on === enemy.id && e[4].sfx === 'battle.ON_CUSTOM_TRIGGER.thorn2_s2_projectile_hit'));
  const dmg = ev.filter((e) => e[0] === 'dmg' && e[1] === enemy.id && e[5] === u.id && e[3] === 'arts');
  assert.ok(dmg.length >= 2 && dmg.every((e) => e[6] === 2), 'its ticks draw no generic hit');
});

test('client: a keyed zone glides at its drift and its range effect grows with the radius', () => {
  assert.equal(ZONE_AURA.projectile_chr_thorn2_s2, 'thorn2_skill_02_range');
  const moved = [];
  const mk = () => ({ opts: {}, move(x, y) { moved.push([x, y, this.opts.scale]); this.x = x; this.y = y; } });
  const token = mk(), ring = mk();
  const self = { zoneKeys: new Map(), _placeZone: OfxBattle.prototype._placeZone };
  const gT = { insts: [token] }, gR = { insts: [ring] };
  const z = { x: 6, y: 10, vx: 0.1, vy: 0, grow: 0.13, r: 1.1, r0: 1.1, gs: [gT, gR], aura: [gR] };
  self.zoneKeys.set('k', z);
  OfxBattle.prototype._updateZones.call(self, 0.5);
  assert.ok(Math.abs(token.x - 6.05) < 1e-9 && Math.abs(ring.x - 6.05) < 1e-9);
  assert.ok(Math.abs(ring.opts.scale - (1.1 + 0.065) / 1.1) < 1e-9, 'the ring grows');
  assert.equal(token.opts.scale, undefined, 'the unit keeps its size');
});
