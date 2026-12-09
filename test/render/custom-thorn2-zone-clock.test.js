// [CUSTOM] (owner's report 2026-11-14: 引星棘刺 S2's ball and ring sometimes ran ahead / grew too much and jumped back
// each second; they kept moving after the round; they stayed after his death) the keyed zone glides from the sim's last
// send on the render clock (zoneClock), at most one send interval ahead, inside the board rect the sim clamps it to
// (`lim`); the clock stops with the battle; the sim's 'zoneEnd' on his knock-out ends its effects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const P = OfxBattle.prototype;
const zoneSelf = (z) => {
  const self = { zoneKeys: new Map([['k', z]]), _placeZone() {} };
  self.zoneClock = P.zoneClock; self.zoneEnd = P.zoneEnd;
  return self;
};

test('glides from the last send on the render clock, never past the board edge or one interval', () => {
  const z = { x: 6, y: 1.2, sx: 6, sy: 1.2, sr: 1, r: 1, r0: 1, st: 10, vx: 0, vy: -0.5, grow: 0.13, gs: [], aura: [], lim: [0, 8, 1, 9] };
  const self = zoneSelf(z);
  self.zoneClock(10.6);
  P._updateZones.call(self, 99);   // (frame dt × rate is not used)
  assert.equal(z.y, 1, 'clamped at the board edge, like the sim');
  assert.ok(Math.abs(z.r - 1.078) < 1e-9);
  self.zoneClock(13);
  P._updateZones.call(self, 0.1);
  assert.ok(Math.abs(z.r - 1.13) < 1e-9, 'no more than one send interval ahead');
});

test('the clock stops with the battle: app.js sets it only until the end', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes('if (!presentation.ended) ofx.zoneClock?.(renderT);'));
  assert.ok(app.includes("if (e[1] === 'zoneEnd') { ofx.zoneEnd?.(e[4]?.key ?? null); break; }"));
});

test('zoneEnd stops its effects and swallows later sends', () => {
  let stopped = 0;
  const z = { gs: [{ stop: () => stopped++ }], aura: [] };
  const self = zoneSelf(z);
  self.zoneEnd('k');
  assert.equal(stopped, 1);
  assert.equal(self.zoneKeys.size, 0);
  assert.ok(self.zoneEnded.has('k') && z.dead);
});

test('sim: his S2 unit ends with his knock-out; sends carry the board rect', () => {
  const DEFS = { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e7, speed: 0 }) } };
  const h = makeBattle({ defs: DEFS, autoFinish: false, timeLimit: 400, seed: 5,
    units: [{ chessId: 'chess_char_5_15_a', row: 10, col: 3, carryState: { sp: 60 } }],
    enemies: [{ key: 'enemy_dummy', pos: [10, 5] }] });
  const u = h.unit('chess_char_5_15_a');
  const ev = [];
  for (let i = 0; i < 30 * 3; i++) { h.step(1); ev.push(...h.events.splice(0)); }
  const zone = ev.find((e) => e[0] === 'fx' && e[1] === 'zone' && e[4].key);
  assert.ok(zone, 'thrown');
  const R = h.b.rect;
  assert.deepEqual(zone[4].lim, [R.c0, R.c1, R.r0, R.r1]);
  h.b.kill(u);
  for (let i = 0; i < 3; i++) { h.step(1); ev.push(...h.events.splice(0)); }
  const end = ev.find((e) => e[0] === 'fx' && e[1] === 'zoneEnd');
  assert.ok(end && end[4].key === zone[4].key);
  assert.equal(u.mem.zones.length, 0);
});
