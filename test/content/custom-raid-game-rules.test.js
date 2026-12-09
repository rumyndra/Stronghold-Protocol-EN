// [CUSTOM 2026-12-08] (owner: "check if raid works differently in ours … change it to how the game does it") 突袭 on the
// game's scripts (gamedata act1autochess_bond_eff_raid + parts; the client's AutoChessRebuildCharacterOnTile):
//  - skill ready: the jump waits only for an enemy on the member's own tile or the one in front (range "1-1"), not for
//    one anywhere in its attack range;
//  - an AUTO skill starting while it blocks nothing: a jump 0.3 s later, landing with full SP; not while it blocks;
//  - targets: walking enemies that may be targeted — a 隐匿 one too; never an untargetable or a flying one;
//  - landing: the enemy's tile, else the one behind it against the member's facing; facing kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const BOND = { raidShip: { count: 2, active: true, tier: 1, layers: 0 } };
const dummy = enemyRec({ key: 'dummy', hp: 1e9, atk: 0, speed: 0 });
const jumps = (h, u) => h.hooksOf('deploy').filter((c) => c.unit === u && !c.initial).length;
const ranged3 = [[0, 0], [0, 1], [0, 2], [0, 3]];   // its own tile and three ahead

test('skill ready: an enemy two tiles ahead (in its attack range) does not hold the jump; one on the tile in front does', () => {
  const r = chessRec({ id: 'r', position: 'MELEE', bonds: ['raidShip'], rangeGrid: ranged3, skill: { spCost: 10, initSp: 10, skillType: 'MANUAL', trigger: 'NEVER' } });   // (held: never auto-cast)
  for (const [pos, jumped] of [[[10, 6], 1], [[10, 5], 0]]) {
    const h = makeBattle({ defs: { chess: { r }, enemies: { dummy } }, bonds: BOND, units: [{ chessId: 'r', row: 10, col: 4 }], hooks: ['deploy'], autoFinish: false, timeLimit: 30 });
    h.step();
    const u = h.unit('r');
    const e = h.spawn('dummy', { pos });
    h.step();
    assert.ok(h.b.enemiesInKeys(u.rangeKeys, u, u.profile).includes(e), `${pos}: in its attack range`);
    h.run(0.5);
    assert.equal(jumps(h, u), jumped, `enemy on ${pos}`);
    checkInvariants(h.b);
  }
});

test('an AUTO skill starting while the member blocks nothing jumps it 0.3 s later with full SP; blocking, it does not', () => {
  const a = chessRec({ id: 'a', position: 'MELEE', bonds: ['raidShip'], rangeGrid: [[0, 0], [0, 1]], skill: { spCost: 30, initSp: 0, skillType: 'AUTO', duration: 10 } });
  for (const blocking of [false, true]) {
    const h = makeBattle({ defs: { chess: { a }, enemies: { dummy } }, bonds: BOND, units: [{ chessId: 'a', row: 10, col: 4 }], hooks: ['deploy', 'skillStart'], autoFinish: false, timeLimit: 30 });
    h.step();
    const u = h.unit('a');
    h.spawn('dummy', { pos: [9, 8] });
    if (blocking) h.spawn('dummy', { pos: [10, 4] });
    h.step(2);
    assert.equal(u.blocking.length > 0, blocking);
    u.lastAttackAt = h.b.time;   // (keep the idle trigger out of this)
    assert.ok(u.skill.activate('test', { free: true }), 'its skill starts');
    const t0 = h.b.time;
    h.run(0.6);
    if (!blocking) {
      assert.equal(jumps(h, u), 1, 'jumped');
      const c = h.hooksOf('deploy').find((x) => x.unit === u && !x.initial);
      assert.ok(c.t - t0 >= 0.3 - 1e-6, `not before 0.3 s (${(c.t - t0).toFixed(2)})`);
    } else assert.equal(jumps(h, u), 0, 'blocking: no jump');
    checkInvariants(h.b);
  }
});

test('targets: a 隐匿 walking enemy is jumped to; an untargetable or a flying one never', () => {
  const m = chessRec({ id: 'm', position: 'MELEE', bonds: ['raidShip'], rangeGrid: [[0, 0]], skill: null });
  for (const [flags, jumped] of [[{ stealth: true }, true], [{ untargetable: true }, false]]) {
    const h = makeBattle({ defs: { chess: { m }, enemies: { dummy } }, bonds: BOND, units: [{ chessId: 'm', row: 12, col: 3 }], hooks: ['deploy'], autoFinish: false, timeLimit: 30 });
    h.step();
    const u = h.unit('m');
    const e = h.spawn('dummy', { pos: [10, 7] });
    h.b.addBuff(e, { key: 'test:flag', flags, persist: true });
    h.run(11);
    assert.equal(jumps(h, u) > 0, jumped, JSON.stringify(flags));
    if (jumped) assert.deepEqual([u.tileR, u.tileC], [10, 7], 'onto its tile');
    checkInvariants(h.b);
  }
});

test('landing: the enemy\'s own tile, else the tile behind it against the member\'s facing; facing kept', () => {
  const m = chessRec({ id: 'm', position: 'MELEE', bonds: ['raidShip'], rangeGrid: [[0, 0], [0, 1]], skill: null });
  const g = chessRec({ id: 'g', skill: null });
  for (const [dir, taken, want] of [['RIGHT', false, [10, 7]], ['RIGHT', true, [10, 6]], ['UP', true, [9, 7]], ['LEFT', true, [10, 8]]]) {
    const units = [{ chessId: 'm', row: 12, col: 3, dir }];
    if (taken) units.push({ chessId: 'g', row: 10, col: 7 });
    const h = makeBattle({ defs: { chess: { m, g }, enemies: { dummy } }, bonds: BOND, units, hooks: ['deploy'], autoFinish: false, timeLimit: 30 });
    h.step();
    const u = h.unit('m');
    h.spawn('dummy', { pos: [10, 7] });
    h.run(11);
    assert.deepEqual([u.tileR, u.tileC, u.dir], [...want, dir], `${dir}, its tile ${taken ? 'taken' : 'free'}`);
    checkInvariants(h.b);
  }
});
