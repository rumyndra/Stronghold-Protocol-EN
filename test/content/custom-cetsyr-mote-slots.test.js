// [CUSTOM] (owner's report 2026-11-14: "the orb should disappear when it collides with an operator … that orb just goes
// through operators") 魔王's T1 微尘 are slots on her orbit (range_radius tiles, dynamic_spd °/s): one vanishes where its
// orb meets an operator (PRTS collision radius 0.4), and b.snap `motes` tells the client which slots are out and slot 0's
// angle, so the orb it draws is the one the sim collides; its hit is the talent projectile's cetsyr_hit_01 on the
// operator — no second orb thrown from her.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { normalizeSnapshot } from '../../public/js/render/interp.js';

const DUMMY = { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e7, speed: 0 }) } };
const MOWANG = 'chess_char_4_25_a', OTHER = 'chess_char_1_01_a';

test('a mote vanishes at the operator its orb meets, and the snapshot carries the slots', () => {
  const h = makeBattle({ defs: DUMMY, timeLimit: 300, seed: 5, autoFinish: false, hooks: [],
    units: [{ chessId: MOWANG, row: 10, col: 3 }, { chessId: OTHER, row: 11, col: 4, uid: 2 }] });
  const her = h.unit(1), other = h.unit(2);
  h.step();
  const row = () => (h.b.snapshot().motes || []).find((e) => e[0] === her.id);
  const r0 = row();
  assert.equal(r0.length, 6);
  assert.deepEqual(r0.slice(0, 5), [her.id, 3, 0, 3, 0b111]);
  assert.ok(h.runUntil(() => !!other.findBuff(`cetsyr:mote:${her.id}`), 13), 'met on its orbit');
  const r = row();
  assert.equal(r[1], 2);
  const k = [0, 1, 2].find((i) => !(r[4] & (1 << i)));
  const ang = r[5] + (2 * Math.PI * k) / 3;
  const d = Math.hypot(her.x + 1.15 * Math.cos(ang) - other.x, her.y + 1.15 * Math.sin(ang) - other.y);
  assert.ok(d <= 0.4 + 0.2, `the vanished slot's orb is at the operator (${d.toFixed(2)})`);
  const evs = h.b.drainEvents();
  assert.ok(!evs.some((e) => e[0] === 'fx' && e[1] === 'shot' && e[4]?.id === her.id), 'no orb thrown from her');
});

test('an operator outside her orbit is never touched', () => {
  const h = makeBattle({ defs: DUMMY, timeLimit: 300, seed: 5, autoFinish: false,
    units: [{ chessId: MOWANG, row: 10, col: 3 }, { chessId: OTHER, row: 10, col: 5, uid: 2 }] });
  h.step();
  h.run(14);
  assert.ok(!h.unit(2).findBuff(`cetsyr:mote:${h.unit(1).id}`));
});

test('interp keeps total / mask / ang', () => {
  const s = normalizeSnapshot({ t: 0, units: [[1, 5, 10, 1000, 1000, 0, 0, 0, 0]], motes: [[1, 2, 0, 3, 5, 1.25]] });
  assert.deepEqual(s.motes.get(1), { n: 2, wide: 0, total: 3, mask: 5, ang: 1.25 });
  const old = normalizeSnapshot({ t: 0, units: [[1, 5, 10, 1000, 1000, 0, 0, 0, 0]], motes: [[1, 3, 0]] });
  assert.deepEqual(old.motes.get(1), { n: 3, wide: 0 });
});

// [CUSTOM 2026-12-10] (owner: "theres three little somthings flying around her … ours still uses default outfit's orbs
// during s3") the hidden 5★ 魔王 (its own kit) carries her ring too, and the slot the client draws at the snapshot's
// angle is the one her kit collides (her orbit turns with her facing)
for (const dir of ['RIGHT', 'UP', 'LEFT', 'DOWN']) {
  test(`the 5★ 魔王's motes are in the snapshot, at the slots her kit collides (${dir})`, () => {
    const h = makeBattle({ defs: DUMMY, timeLimit: 300, seed: 5, autoFinish: false, hooks: [],
      units: [{ chessId: 'chess_char_5_09_a', row: 10, col: 3, dir }, { chessId: OTHER, row: 11, col: 4, uid: 2 }] });
    const her = h.unit(1), other = h.unit(2);
    h.step();
    const row = () => (h.b.snapshot().motes || []).find((e) => e[0] === her.id);
    const r0 = row();
    assert.equal(r0.length, 6);
    assert.deepEqual(r0.slice(0, 5), [her.id, 3, 0, 3, 0b111]);
    assert.ok(h.runUntil(() => !!other.findBuff('cetsyr:mote'), 14), 'met on its orbit');
    const r = row();
    assert.equal(r[1], 2);
    const k = [0, 1, 2].find((i) => !(r[4] & (1 << i)));
    const ang = r[5] + (2 * Math.PI * k) / 3;
    const d = Math.hypot(her.x + 1.15 * Math.cos(ang) - other.x, her.y + 1.15 * Math.sin(ang) - other.y);
    assert.ok(d <= 0.4 + 0.2, `the vanished slot's orb is at the operator (${d.toFixed(2)})`);
  });
}
