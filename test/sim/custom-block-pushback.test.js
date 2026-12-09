// test/sim/custom-block-pushback.test.js — where a newly blocked enemy goes: the game's own rule (GameAssembly
// Character._AddBlockee → BlockBalancer.CalculateBlockOffset → Enemy._MoveToBlockPosition; battle flag blockPushBack,
// Battle._placeBlocked): at least 0.5 tile from its blocker's centre the way it lies (one on the centre stays), turned
// aside from another held enemy within 0.1 tile, slid there in 0.2 s.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, chessRec } from '../helpers/battleHarness.js';

const wall = (blockCnt) => chessRec({ id: 't_wall', profession: 'TANK', skill: null, stats: { atk: 0, maxHp: 1e9, def: 0, blockCnt } });
const field = (flags, blockCnt = 1, n = 2) => makeBattle({
  defs: { chess: { t_wall: wall(blockCnt) }, enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0 }) } },
  units: [{ chessId: 't_wall', row: 10, col: 5, uid: 1 }], enemies: Array.from({ length: n }, () => ({ key: 'enemy_dummy', pos: [10, 5] })),
  autoFinish: false, timeLimit: 30, flags,
});
const near = (a, b) => Math.abs(a - b) < 1e-9;

// radial: straight out from the blocker's centre (5, 10), the way the enemy lies, to 0.5 from it
const radial = (x, y) => { const dx = x - 5, dy = y - 10, d = Math.hypot(dx, dy); return [5 + (dx / d) * 0.5, 10 + (dy / d) * 0.5]; };
for (const [x, y, what] of [[4.8, 10, 'past the centre to the left'], [5.2, 10.1, 'right of the centre'], [5.05, 9.7, 'below the centre'], [5.25, 9.75, 'diagonally inside (bottom right)']]) {
  test(`a slot frees: the next enemy, ${what}, slides straight out to half a tile from the centre in 0.2 s`, () => {
    const h = field({ blockPushBack: true });
    h.step();
    const [a, b] = h.enemies(), w = h.unit(1);
    b.x = x; b.y = y;
    h.b.dealDamage(null, a, { amount: 1e12, type: 'true' });
    h.step(); h.step();
    assert.equal(b.blockedBy, w);
    const [ex, ey] = radial(x, y);
    assert.ok(!(near(b.x, ex) && near(b.y, ey)), 'still sliding after two ticks');
    h.run(0.3);
    assert.ok(near(b.x, ex) && near(b.y, ey), `at (${b.x}, ${b.y}), expected (${ex}, ${ey})`);
    assert.ok(Math.abs(Math.atan2(b.y - 10, b.x - 5) - Math.atan2(y - 10, x - 5)) < 1e-9, 'same direction from the operator');
  });
}

test('an enemy blocked 0.5 tile or more from the centre is not moved', () => {
  const h = field({ blockPushBack: true });
  h.step();
  const [a, b] = h.enemies(), w = h.unit(1);
  b.x = 5.45; b.y = 9.55;                                  // bottom right, 0.64 from the centre
  h.b.dealDamage(null, a, { amount: 1e12, type: 'true' });
  h.run(0.4);
  assert.equal(b.blockedBy, w);
  assert.ok(near(b.x, 5.45) && near(b.y, 9.55), `stays at (${b.x}, ${b.y})`);
});

test('an enemy exactly on the centre stays there (no way to push it)', () => {
  const h = field({ blockPushBack: true });
  h.step();
  const [a, b] = h.enemies(), w = h.unit(1);
  b.x = 5; b.y = 10;
  h.b.dealDamage(null, a, { amount: 1e12, type: 'true' });
  h.run(0.4);
  assert.equal(b.blockedBy, w);
  assert.ok(near(b.x, 5) && near(b.y, 10), `at (${b.x}, ${b.y})`);
});

test('a second enemy landing on the first one\'s spot is turned aside at the same distance', () => {
  const h = field({ blockPushBack: true }, 3, 3);
  h.step();
  const w = h.unit(1);
  for (const e of h.enemies()) h.b._unblock(e);
  const [a, b] = h.enemies();
  a.x = 4.8; a.y = 10; b.x = 4.7; b.y = 10;
  h.b._checkBlock(a);
  h.run(0.3);
  assert.ok(near(a.x, 4.5) && near(a.y, 10), `first at (${a.x}, ${a.y})`);
  h.b._checkBlock(b);
  h.run(0.3);
  assert.equal(b.blockedBy, w);
  assert.ok(Math.abs(Math.hypot(b.x - 5, b.y - 10) - 0.5) < 1e-9, 'half a tile from the centre');
  assert.ok(Math.abs(b.y - 10) > 0.05, `turned aside: (${b.x}, ${b.y})`);
});

test('flag off (harness default): the enemy stays where it was blocked', () => {
  const h = field({});
  h.step();
  const [a, b] = h.enemies();
  b.x = 4.8;
  h.b.dealDamage(null, a, { amount: 1e12, type: 'true' });
  h.run(0.4);
  assert.equal(b.x, 4.8);
});
