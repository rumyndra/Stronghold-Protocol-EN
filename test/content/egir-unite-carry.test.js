import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, checkInvariants } from '../helpers/battleHarness.js';
import { makeMatch } from '../match/harness.js';
import { uniteBattleOpts } from '../../server/match/unite.js';
import { FORCED_EXIT } from '../../server/sim/constants.js';

const egir = (layers = 0, count = 5) => ({ count, active: true, tier: count >= 5 ? 2 : 1, layers });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const defs = { chess: Object.fromEntries([['A', 10000], ['B', 7000], ['C', 20000], ['D', 10000], ['E', 10000]]
  .map(([id, maxHp]) => [id, chessRec({ id, bonds: ['egirShip'], stats: { atk: 100, def: 0, maxHp, blockCnt: 1 },
    skill: { spCost: 30, initSp: 5, duration: 10 } })])) };
const units = [['A', 10, 3], ['B', 10, 4], ['C', 10, 5], ['D', 12, 3], ['E', 12, 5]]
  .map(([chessId, row, col], i) => ({ uid: i + 1, kind: 'chess', chessId, row, col, dir: 'RIGHT' }));

function carryInput(t, own, lineup, bonds) {
  const m = makeMatch({ mode: 'coop', humans: 3, fake: true }).m;
  t.after(() => m.dispose());
  const unitsEnd = own.result().perPlayer.p1.unitsEnd;
  const ps = { playerId: 'p1', board: new Map(lineup.map(u => [u.uid, { uid: u.uid, kind: 'chess' }])),
    battleInput: ({ side, colOffset, carry }) => ({ playerId: 'p1', seat: 0, side, colOffset, bonds,
      units: lineup.map(u => ({ ...u, carryState: carry.get(u.uid) })) }) };
  const { players } = uniteBattleOpts({ gd: m.gd, round: 3, lastResults: new Map([['p1', { unitsEnd }]]), dispatch() {} },
    { helpers: [ps], leaked: [] }, 60);
  return { players, unitsEnd };
}

// [CUSTOM 2026-12-08] (owner's 联防 footage: "every operator dies from devour except for the mage girl … three … revived from
// the 5 aegir alliance effect") the 0.2.5 decision (§30.13: a carried survivor spared the opening devour) is reversed: the
// marks are set at the battle start (attributes as before), the carried HP / SP ratios are restored, then the marks land —
// on the survivors too (the game: eat marks at ON_AUTO_CHESS_MODE_CHANGED, _ApplyChessStatus, then ON_BUFF_LATE_ENABLE).
test('normal result → unite rebuilds Egir attributes, restores every living HP ratio and SP, then devours the carried survivors again', t => {
  const own = makeBattle({ defs, units, bonds: { egirShip: egir() }, autoFinish: false });
  own.step(2); own.b.forceEnd();
  const { players, unitsEnd } = carryInput(t, own, units, { egirShip: egir(own.b.getPlayer('p1').bonds.egirShip.layers) });
  const next = makeBattle({ kind: 'unite', defs, players, autoFinish: false, hooks: ['damaged', 'death'], captureNoisy: true }); next.b.start();
  const hits = new Map();
  for (const c of next.hooksOf('damaged')) if (c.dmg?.tags?.includes('bond:egir:devour')) hits.set(c.target.uid, (hits.get(c.target.uid) ?? 0) + 1);
  assert.deepEqual([...hits].sort(), [[2, 1], [3, 2]], 'B by A; C by A and B (through B)');
  for (const old of unitsEnd) {
    const u = next.unit(old.uid);
    assert.equal(u.alive, old.alive);
    assert.deepEqual(u.findBuff('bond:egir:devour')?.mods, own.unit(old.uid).findBuff('bond:egir:devour')?.mods);
    const n = hits.get(old.uid) ?? 0;
    if (!n) { close(u.hpRatio, old.hpPct); close(u.skill.spTotal, old.sp); continue; }
    const down = next.hooksOf('death').some((c) => c.unit === u && c.reason === 'killed');
    // a survivor the marks did not knock out: its restored HP less one 5000 per mark (DEF 0); one they knocked out: back
    // at full HP by the 5-tier revive
    if (down) close(u.hpRatio, 1); else close(u.hp, old.hpPct * u.s.maxHp - n * 5000);
  }
  assert.deepEqual(next.b.result().perPlayer.p1.layerGains, {});
  checkInvariants(next.b);
});

test('a previous full-health survivor is knocked out again by the opening devour in 联防 (no 5-tier: it stays down)', t => {
  const weak = { chess: { ...defs.chess, B: { ...defs.chess.B, stats: { ...defs.chess.B.stats, maxHp: 2000 } } } };
  const three = units.slice(0, 3).map(u => u.uid === 3 ? { ...u, row: 12, col: 7 } : u);
  const own = makeBattle({ defs: weak, units: three, bonds: { egirShip: egir(0, 3) }, autoFinish: false, timeLimit: 120 });
  own.run(80); own.b.forceEnd();
  assert.equal(own.unit(2).hpRatio, 1, 'food redeployed before its old battle ended');
  const { players } = carryInput(t, own, three, { egirShip: egir(own.b.getPlayer('p1').bonds.egirShip.layers, 3) });
  const next = makeBattle({ kind: 'unite', defs: weak, players, autoFinish: false, hooks: ['death'] }); next.b.start();
  assert.equal(next.unit(2).alive, false, 'A\'s mark: 5000 > its restored full HP');
  assert.equal(next.hooksOf('death').filter((c) => c.unit === next.unit(2) && c.reason === 'killed').length, 1);
  close(next.unit(1).findBuff('bond:egir:devour').mods.atkFinal, 100);
});

test('the marks land after the restore: a carried survivor at 40 % pays from that HP, not from a full one', () => {
  const lineup = [{ ...units[0] }, { ...units[1], carryState: { hpPct: 0.4, sp: 3 } }];
  const big = { chess: { ...defs.chess, B: { ...defs.chess.B, stats: { ...defs.chess.B.stats, maxHp: 30000 } } } };
  const next = makeBattle({ kind: 'unite', defs: big, players: [{ playerId: 'p1', units: lineup, bonds: { egirShip: egir(0, 3) } }], autoFinish: false });
  next.b.start();
  const b = next.unit(2);
  close(b.hp, 0.4 * b.s.maxHp - 5000);
});

test('a mark on an operator down since the 联防 start shows the devour\'s water but deals nothing', () => {
  const lineup = units.map(u => ({ ...u, carryState: u.uid === 2 ? { down: true } : { hpPct: 1, sp: 0 } }));
  const next = makeBattle({ kind: 'unite', defs, players: [{ playerId: 'p1', units: lineup, bonds: { egirShip: egir() } }], autoFinish: false, hooks: ['damaged'], captureNoisy: true });
  next.b.start();
  const b = next.unit(2);
  const water = next.eventsOf('fx').filter((e) => e[1] === 'ofx' && e[4]?.name === 'bond_aegir_eat_01' && e[4].on === b.id);
  assert.equal(water.length, 1, 'A\'s mark on B');
  assert.equal(next.hooksOf('damaged').filter((c) => c.target === b).length, 0);
  assert.equal(next.hooksOf('damaged').filter((c) => c.target === next.unit(3) && c.dmg?.tags?.includes('bond:egir:devour')).length, 2, 'the chain goes on through B');
});

test('forced-down carry still contributes devour attributes without consuming any of the three later revives', () => {
  const lineup = units.map(u => ({ ...u, carryState: u.uid === 2 ? { down: true } : { hpPct: 0.4, sp: 17 } }));
  const next = makeBattle({ kind: 'unite', defs, players: [{ playerId: 'p1', units: lineup, bonds: { egirShip: egir() } }], autoFinish: false });
  next.b.start();
  assert.equal(next.unit(2).alive, false); assert.equal(next.unit(2).removeReason, FORCED_EXIT);
  close(next.unit(1).findBuff('bond:egir:devour').mods.atkFinal, 200);
  const survived = [];
  for (const uid of [4, 5, 1, 3]) { next.b.loseHp(next.unit(uid), 1e9); survived.push(next.unit(uid).alive); }
  assert.deepEqual(survived, [true, true, true, false]);
  checkInvariants(next.b);
});

test('carry preserves positive ratios below 1% and fractional HP when the new max HP is smaller', t => {
  const lineup = [{ ...units[0], dir: 'UP' }];
  const own = makeBattle({ defs, units: lineup, bonds: { egirShip: egir() }, autoFinish: false });
  own.b.start(); own.unit(1).hp = 1; own.b.forceEnd();
  const { players, unitsEnd } = carryInput(t, own, lineup, {});
  close(players[0].units[0].carryState.hpPct, unitsEnd[0].hpPct);
  const small = { chess: { A: { ...defs.chess.A, stats: { ...defs.chess.A.stats, maxHp: 1000 } } } };
  const next = makeBattle({ kind: 'unite', defs: small, players, autoFinish: false }); next.b.start();
  assert.ok(next.unit(1).alive && next.unit(1).hp > 0 && next.unit(1).hp < 1);
  close(next.unit(1).hpRatio, unitsEnd[0].hpPct);
});

test('ordinary/boss devour and fresh unite units still receive opening devour damage', () => {
  for (const kind of ['normal', 'unite', 'boss', 'hidden']) {
    const h = makeBattle({ kind, defs, units, bonds: { egirShip: egir() }, autoFinish: false }); h.b.start();
    assert.ok(h.unit(2).hpRatio < 0.5, kind);
    assert.ok(h.unit(3).hpRatio < 0.7, kind);
    checkInvariants(h.b);
  }
});
