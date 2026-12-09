// [CUSTOM] (owner's report 2026-11-03: 威龙 drew a fallback projectile) 妖怪MKII / 威龙's official attack fires no
// projectile: the hit lands at the attack ('atk' kind 'none', no projectile in flight).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec } from '../helpers/battleHarness.js';

for (const key of ['enemy_1005_yokai_2', 'enemy_1005_yokai_3']) {
  test(`${key}: a ranged hit with no projectile`, () => {
    const h = makeBattle({
      seed: 1, autoFinish: false, timeLimit: 30,
      defs: { chess: { w: chessRec({ id: 'w', skill: null, stats: { maxHp: 1e6, atk: 0, def: 0, blockCnt: 0 } }) } },
      units: [{ uid: 1, chessId: 'w', row: 10, col: 5 }],
    });
    h.step();
    const e = h.spawn(key, { pos: [10, 6.5], mods: { speedMul: 0 } });
    assert.ok(h.runUntil(() => e.stats.attacks >= 1, 15), 'it attacks');
    const atk = h.eventsOf('atk').filter((x) => x[1] === e.id);
    assert.ok(atk.length >= 1);
    assert.ok(atk.every((x) => x[3] === 'none'), 'no shot drawn');
    assert.ok(h.unit(1).hp < h.unit(1).s.maxHp, 'the hit landed at once');
  });
}
