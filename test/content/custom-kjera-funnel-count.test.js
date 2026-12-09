// [CUSTOM 2026-11-27] (owner: "audit kjera her drone missing") 耶拉 S2 心随意动 releases 1 + attack@cnt drones; the snapshot's
// display-only drone count (b.snap `funnels`, battle/events.js) said 1 (her profile's single hit), so the client kept her
// S2 mode's second token (Funnel_1: kjera_token_f_02) hidden. Outside the skill: 1 again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const dummy = (key) => enemyRec({ key, hp: 1e7, speed: 0, def: 0, res: 0 });
const countOf = (h, u) => (h.b.snapshot().funnels || []).find((f) => f[0] === u.id)?.[1];

for (const id of ['chess_char_3_20_a', 'chess_char_3_20_b', 'chess_char_4_03_a']) {
  test(`${id} 耶拉: snapshot drone count 1 → 1 + attack@cnt during 心随意动 → 1 after`, () => {
    const h = makeBattle({ defs: { enemies: { enemy_a: dummy('enemy_a') } }, timeLimit: 120, seed: 2,
      units: [{ chessId: id, row: 10, col: 2 }], enemies: [{ key: 'enemy_a', pos: [10, 4] }] });
    const u = h.unit(id);
    h.step();
    assert.equal(countOf(h, u), 1);
    u.skill.gainSp(u.skill.spCost * u.skill.maxCharges + 1, 'test');
    assert.ok(h.runUntil(() => u.skill.active, 5));
    h.step();
    assert.equal(countOf(h, u), 1 + u.skill.bb['attack@cnt']);
    assert.ok(h.runUntil(() => !u.skill.active, 40));
    h.step();
    assert.equal(countOf(h, u), 1);
    checkInvariants(h.b);
  });
}
