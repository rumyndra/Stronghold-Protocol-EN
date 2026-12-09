// [CUSTOM 2026-11-27] (owner: "gavial the invincible s2 supposed to pull enemies to in front of her, with philae in front
// of her, she appears to pull enemies to front of philae. investigate") 百炼嘉维尔 S2's harpoon with 菲莱 on the tile in front
// of her. The official HarpoonProjectile (GameAssembly DoLink) stops its pull only near the pull point or inside HER block
// range (the 0.6708 急停); the only "not blocked" test is the cast's. A target 菲莱 blocked while the harpoon flew used to be
// dropped (left at 菲莱's front); it is pulled in front of 嘉维尔 like any other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from './helpers/battleHarness.js';
import { PULL_STOP_RADIUS, PULL_WEAK_SHARE, PULL_ORIGIN } from '../server/sim/constants.js';
import { HARPOON_SPEED } from '../server/sim/battle/displacement.js';

const PHILAE = 'chess_char_3_06_a';
const GAVIALS = [['chess_char_4_23_a', 1], ['chess_char_5_18_a', null]];

function field(gid, skillIndex, mass = 1) {
  const h = makeBattle({
    defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0, atk: 0, mass }) } },
    units: [{ chessId: gid, row: 10, col: 4, ...(skillIndex != null ? { skillIndex } : {}) }, { chessId: PHILAE, row: 10, col: 5 }],
    timeLimit: 300, seed: 3, captureNoisy: true, hooks: ['damaged', 'blocked'],
    flags: { blockPushBack: true }, // (the production block placement: Battle._placeBlocked)
  });
  h.step();
  return { h, u: h.unit(gid), p: h.unit(PHILAE) };
}

/** Pulled in front of her: between her and 菲莱, within her 急停 radius (re-blocked there by 菲莱 or by her). */
function inFrontOfHer(e, u, p, msg) {
  assert.ok(e.x > u.x && e.x < p.x, `${msg}: between her (${u.x}) and 菲莱 (${p.x}) — at ${e.x.toFixed(3)}`);
  assert.ok(e.x - u.x <= PULL_STOP_RADIUS + 1e-6, `${msg}: inside her 急停 radius (${(e.x - u.x).toFixed(3)})`);
  assert.ok(Math.abs(e.y - u.y) < 0.25, `${msg}: on her row (${e.y})`);
}

test('百炼嘉维尔 harpoon: a target 菲莱 blocks while it flies is still pulled in front of her, not left at 菲莱\'s front', () => {
  for (const [gid, si] of GAVIALS) {
    const { h, u, p } = field(gid, si);
    const e = h.spawn('enemy_dummy', { pos: [10, 5.75] }); // just outside 菲莱's block radius (0.7071)
    h.step();
    assert.equal(e.blockedBy, null, 'unblocked at the cast');
    assert.equal(h.b.harpoonPull(e, u, 1), true, 'thrown');
    e.x = 5.65; // walks into 菲莱's block radius while the harpoon is in the air
    h.step();
    assert.equal(e.blockedBy, p, `${gid}: 菲莱 blocks it before the harpoon lands`);
    h.run((5.75 - u.x) / HARPOON_SPEED + 0.5);
    inFrontOfHer(e, u, p, gid);
  }
});

test('百炼嘉维尔 S2 with 菲莱 in front: her hits drag unblocked enemies past 菲莱 to her front (also when 菲莱 blocks them mid-flight)', () => {
  for (const [gid, si] of GAVIALS) {
    for (const late of [false, true]) {
      const { h, u, p } = field(gid, si);
      const e = h.spawn('enemy_dummy', { pos: [10, 6] });
      h.step();
      assert.ok(u.skill.activate('test', { free: true }), `${gid}: S2`);
      assert.ok(h.runUntil(() => h.hooksOf('damaged').some((c) => c.source === u && c.target === e), 5), `${gid}: hits it`);
      assert.equal(e.blockedBy, null);
      if (late) { e.x = 5.65; h.step(); assert.equal(e.blockedBy, p, 'blocked by 菲莱 meanwhile'); }
      h.run(0.6);
      inFrontOfHer(e, u, p, `${gid}${late ? ' (blocked by 菲莱 mid-flight)' : ''}`);
    }
  }
});

test('百炼嘉维尔 S2: a weight-2 enemy (中力 − 2 = 受力等级 −1) comes only 35 % of the way — official (PRTS 拉力表), not 菲莱\'s doing', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0, atk: 0, mass: 2 }) } },
    units: [{ chessId: 'chess_char_4_23_a', row: 10, col: 4, skillIndex: 1 }], timeLimit: 300, seed: 3, flags: { blockPushBack: true },
  });
  h.step();
  const u = h.unit('chess_char_4_23_a');
  const e = h.spawn('enemy_dummy', { pos: [10, 6] });
  h.step();
  const d0 = e.x - (u.x + PULL_ORIGIN);
  assert.equal(h.b.harpoonPull(e, u, 1), true);
  h.run((e.x - u.x) / HARPOON_SPEED + 0.05);
  assert.ok(Math.abs((6 - e.x) - PULL_WEAK_SHARE * d0) < 1e-6, `moved ${6 - e.x} ≈ 0.35 × ${d0}`);
});
