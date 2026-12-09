// [CUSTOM] (user report 2026-10-24) A 'dmg' event's 6th field 2 marks damage no ability hit stands for (a ground zone, a
// periodic tick, an enemy's non-attack damage): the client plays no hit effect for it — 萨卡兹枯朽战士's death cloud
// played the enemy's attack hit on the operators inside it. Enemy attacks keep theirs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

test('dmg event: attacks carry no flag, zone / dot / enemy ability damage carries 2', () => {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 100,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0, atk: 300 }), r: enemyRec({ key: 'r', hp: 1e7, speed: 0, atk: 300, range: 3 }) } },
    units: [{ chessId: 'chess_char_1_04_a', row: 9, col: 4 }], enemies: [{ key: 'e', pos: [9, 4] }, { key: 'r', pos: [9, 6] }] });
  h.run(6);
  const ally = h.unit('chess_char_1_04_a');
  const atk = h.eventsOf('dmg').filter((e) => e[1] === ally.id);
  // ([CUSTOM] 0.3.3 merge: 5th upstream's red mark, 6th the hitter)
  assert.ok(atk.length > 0 && atk.every((e) => e.length === 6), 'melee and ranged enemy attacks: their hit effect');
  const [en] = h.enemies();
  h.battle.dealDamage(en, ally, { amount: 10, type: 'true', tags: ['enemyAbility', 'pollution'] });
  h.battle.dealDamage(en, ally, { amount: 10, type: 'arts', tags: ['enemyAbility'] });
  h.battle.dealDamage(ally, en, { amount: 10, type: 'arts', tags: ['talent', 'dot'] });
  h.battle.dealDamage(ally, en, { amount: 10, type: 'arts', isAttack: true });
  const last = h.eventsOf('dmg').slice(-4);
  assert.deepEqual(last.map((e) => e[6] ?? null), [2, 2, 2, null]);
});
