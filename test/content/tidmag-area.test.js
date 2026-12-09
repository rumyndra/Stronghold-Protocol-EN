// [CUSTOM] (user report 2026-10-31) 控潮术师 / 领潮员 "攻击时对目标及其周围四格内的所有我方单位造成伤害": one shot at the
// target, its 周围四格 hit as it lands — one 'atk' (one projectile, the game's cross hit effect once, on the target), the
// area victims' damage events flagged (7th 1: the client draws no hit effect on them), each taking the full attack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, checkInvariants } from '../helpers/battleHarness.js';

const wall = chessRec({ id: 'wall', skill: null, stats: { maxHp: 1e7, atk: 0, def: 0, res: 0, blockCnt: 0 } });

for (const key of ['enemy_1161_tidmag', 'enemy_1161_tidmag_2']) {
  test(`${key}: one shot at the target, its four neighbours hit as it lands with no shot or hit effect of their own`, () => {
    const h = makeBattle({ autoFinish: false, hooks: ['damaged'], captureNoisy: true, defs: { chess: { wall } },
      // the target (9,7) — the nearest — and its neighbours (9,6), (10,7); (11,7) and (9,5) are two tiles away: not hit
      units: [{ uid: 1, chessId: 'wall', row: 9, col: 7 }, { uid: 2, chessId: 'wall', row: 9, col: 6 }, { uid: 3, chessId: 'wall', row: 10, col: 7 },
        { uid: 4, chessId: 'wall', row: 11, col: 7 }, { uid: 5, chessId: 'wall', row: 9, col: 5 }],
      timeLimit: 60 });
    h.step();
    const e = h.spawn(key, { pos: [9, 9], mods: { hpMul: 1e4, speedMul: 0 } });
    h.run(12);
    const atk = h.eventsOf('atk').filter((x) => x[1] === e.id);
    assert.ok(atk.length >= 1, 'it attacked');
    const main = new Set(atk.map((x) => x[2]));
    assert.equal(main.size, 1, 'every shot is at one target');
    const hits = h.hooksOf('damaged').filter((c) => c.source === e && c.dmg.type !== 'element' && c.dmg.isAttack);
    const byAttack = new Map();
    for (const c of hits) { if (!byAttack.has(c.dmg.attackId)) byAttack.set(c.dmg.attackId, []); byAttack.get(c.dmg.attackId).push(c); }
    const first = [...byAttack.values()][0];
    const t0 = h.b.units.find((u) => u.id === [...main][0]);
    const near = h.b.units.filter((u) => u.side === 'ally' && Math.abs(u.tileR - t0.tileR) + Math.abs(u.tileC - t0.tileC) === 1);
    assert.ok(near.length >= 2, `a target with neighbours (${t0.tileR},${t0.tileC})`);
    assert.equal(first.length, 1 + near.length, 'the target and its neighbours');
    assert.deepEqual(new Set(first.map((c) => c.target)), new Set([t0, ...near]), 'exactly those');
    const mainId = [...main][0];
    const dmg = h.eventsOf('dmg').filter((x) => x[5] === e.id);
    assert.ok(dmg.some((x) => x[1] === mainId && x[6] !== 1), 'the target: its hit effect');
    for (const id of first.map((c) => c.target.id).filter((id) => id !== mainId)) {
      assert.ok(dmg.some((x) => x[1] === id && x[6] === 1), `neighbour ${id}: flagged, no hit effect`);
    }
    const amounts = new Set(first.map((c) => Math.round(c.dealt ?? c.amount ?? 0)));
    assert.equal(amounts.size, 1, 'each takes the full attack');
    checkInvariants(h.b);
  });
}
