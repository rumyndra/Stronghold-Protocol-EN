// [CUSTOM 2026-12-06] (owner: "her drones supposed to lock on to enemy until they cannot be targeted, but enemies walk
// outside her range drones stop attacking" / "Match the game installs decomped code") 荒芜拉普兰德 S2: her S2 attack takes
// its targets through the drones' selectors, which always keep their current target (charpack char_1038_whitw2:
// M2FunnelRemoteAttack _alwaysUseFunnelSelector 1, S2FunnelN _alwaysIncludeTarget 1) — a locked enemy that left the skill
// range is still struck by its drone; once the skill ends, nothing out of range is. Her own shot is separate (owner: "Should
// only be the drones attack. And her attacks are separate from the drones"): it goes to an enemy of her range, once a
// volley, and with none in range she makes none ('atk' — her shot — absent; the drones' 'dmg' 'd' alone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

function hunt(skillIndex, seconds = 9, moveAt = 3) {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 400, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: 'chess_char_6_18_b', row: 9, col: 4, carryState: { sp: 999 }, skillIndex }], enemies: [{ key: 'e', pos: [9, 6] }] });
  h.step();
  const u = h.unit('chess_char_6_18_b');
  const e = h.b.enemies[0];
  const after = [], shots = [], inRangeShots = [];
  let endAt = Infinity;
  for (let i = 0; i < 30 * seconds; i++) {
    if (i === 30 * moveAt) { e.x = 12; e.y = 4; }   // out of every range of hers
    h.step();
    for (const ev of h.events.splice(0)) {
      if (ev[0] === 'dmg' && ev[5] === u.id && ev[7] === 'd' && h.b.time > moveAt + 0.1) after.push(h.b.time);
      if (ev[0] === 'atk' && ev[1] === u.id) (h.b.time > moveAt + 0.1 ? shots : inRangeShots).push(h.b.time);
      if (ev[0] === 'skill' && ev[1] === u.id && ev[2] === 0) endAt = Math.min(endAt, h.b.time);
    }
  }
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
  return { h, u, after, endAt, shots, inRangeShots };
}

test('S2: a drone locked on an enemy that left the range keeps striking it; she shoots only while it is in range', () => {
  const { h, u, after, shots, inRangeShots } = hunt(1);
  assert.equal(u.skill.id, 'skchr_whitw2_2');
  assert.ok(u.skill.active);
  assert.equal(h.b.enemiesInKeys(u.rangeKeys, u, u.profile).length, 0, 'the enemy is out of range');
  assert.ok(after.length >= 4, `drone strikes after it left: ${after.length}`);
  assert.deepEqual(shots, [], 'no shot of hers at an enemy out of her range');
  assert.ok(inRangeShots.length >= 2, 'she shot while it was in range');
  assert.equal(new Set(inRangeShots).size, inRangeShots.length, 'one shot of hers a volley, however many drones strike');
});

test('S2 over: nothing out of range is attacked', () => {
  const { u, after, endAt } = hunt(1, 30, 3);
  assert.ok(!u.skill.active && Number.isFinite(endAt), 'the skill ended');
  assert.ok(after.some((t) => t < endAt), 'it attacked while the skill ran');
  assert.ok(after.every((t) => t <= endAt + 1e-6), JSON.stringify(after.filter((t) => t > endAt)));
});

// [CUSTOM 2026-12-06] (owner: "Why would her own attack not do dmg") her S2 shot deals her own 100 % ATK hit (a normal
// attack), on the enemy of her range she shoots — never the drones' 'd' hit, never an enemy out of range
test('S2: her own shot hits for 100 % ATK on her in-range enemy; the drones strike apart', () => {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 400, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0, def: 0, res: 0 }) } },
    units: [{ chessId: 'chess_char_6_18_b', row: 9, col: 4, carryState: { sp: 999 }, skillIndex: 1 }],
    enemies: [{ key: 'e', pos: [9, 6] }, { key: 'e', pos: [9, 7] }] });
  h.step();
  const u = h.unit('chess_char_6_18_b');
  const [far, near] = h.b.enemies;
  const own = [], drone = [];
  for (let i = 0; i < 30 * 8; i++) {
    if (i === 60) { far.x = 12; far.y = 4; }
    h.step();
    for (const ev of h.events.splice(0)) {
      if (ev[0] !== 'dmg' || ev[5] !== u.id) continue;
      (ev[7] === 'd' ? drone : own).push({ t: h.b.time, id: ev[1], v: ev[2] });
    }
  }
  assert.ok(own.length >= 4, `her own hits: ${own.length}`);
  for (const x of own) assert.ok(Math.abs(x.v - u.s.atk) <= 1, `${x.v} ≈ her ATK ${u.s.atk}`);
  assert.ok(own.filter((x) => x.t > 2.2).every((x) => x.id === near.id), 'out of range: never her shot');
  assert.ok(drone.some((x) => x.id === far.id && x.t > 2.2), 'the drone on the far one strikes on');
});

// [CUSTOM 2026-12-06] (owner: "I hope that doesn't mean you ignored the general attack commit rule") an attack she started
// on an enemy of her range lands on it at the strike even if it stepped out during her wind-up (ai.js committed attack):
// her shot included — only her NEXT attack finds it out of range
test('S2 with the wind-up: an enemy that steps out during her swing still takes that shot; the next makes none', () => {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 400, captureNoisy: true, flags: { allyWindup: true },
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: 'chess_char_6_18_b', row: 9, col: 4, carryState: { sp: 999 }, skillIndex: 1 }], enemies: [{ key: 'e', pos: [9, 6] }] });
  h.step();
  const u = h.unit('chess_char_6_18_b');
  const e = h.b.enemies[0];
  let swingAt = null, moved = false;
  const own = [], drone = [];
  for (let i = 0; i < 30 * 8; i++) {
    h.step();
    for (const ev of h.events.splice(0)) {
      if (ev[0] === 'swing' && ev[1] === u.id && !moved && h.b.time > 1) swingAt = h.b.time;
      if (ev[0] === 'dmg' && ev[5] === u.id) (ev[7] === 'd' ? drone : own).push(h.b.time);
    }
    // out of range the tick after a swing started, before its strike
    if (swingAt != null && !moved) { e.x = 12; e.y = 4; moved = h.b.time; }
  }
  assert.ok(moved, 'a swing started and the enemy left');
  assert.equal(h.b.enemiesInKeys(u.rangeKeys, u, u.profile).length, 0);
  const ownAfter = own.filter((t) => t > moved);
  assert.ok(ownAfter.length >= 1, 'the committed shot landed');
  assert.ok(ownAfter.every((t) => t < moved + 1.2), `no later shot of hers: ${ownAfter}`);
  assert.ok(drone.some((t) => t > moved + 1.5), 'the drones strike on');
});
