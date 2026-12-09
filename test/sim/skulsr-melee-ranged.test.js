// [CUSTOM] (owner's report 2026-11-02) 碎骨: his blocked attack is his melee one (the official Combat ability: no shell,
// 'atk' kind 'none' — the client's melee clip); unblocked he fires his grenade (a shot) whose splash names him (`id`,
// `shot`: the client shows the official projectile's hit there instead of a tile grid).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

test('unblocked he shoots (splash named for the client), blocked he strikes in melee', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 120,
    units: [{ uid: 1, chessId: 'chess_char_4_10_a', row: 9, col: 2, dir: 'RIGHT' }],
    enemies: [{ key: 'enemy_1500_skulsr', pos: [9, 6] }],
  });
  const seen = { shot: 0, melee: 0, wrong: [] };
  let n = 0;
  let wasBlocked = false;
  for (let i = 0; i < 1500 && !(seen.shot && seen.melee); i++) {
    wasBlocked = !!h.b.enemies[0]?.blockedBy;
    h.step();
    const all = h.eventsOf('atk');
    const e = h.b.enemies[0];
    if (!e) break;
    for (const x of all.slice(n)) {
      if (x[1] !== e.id) continue;
      const blocked = !!e.blockedBy || wasBlocked;   // (a block that ended within the step)
      if (blocked && x[3] === 'none') seen.melee++;
      else if (!blocked && x[3] === 'enemy') seen.shot++;
      else seen.wrong.push([blocked, x[3]]);
    }
    n = all.length;
  }
  assert.deepEqual(seen.wrong, []);
  assert.ok(seen.shot > 0, 'shots while unblocked');
  assert.ok(seen.melee > 0, 'melee once blocked');
  const ex = h.eventsOf('fx').filter((x) => x[1] === 'explode' && x[4]?.kind === 'grenade');
  assert.ok(ex.length && ex.every((x) => x[4].id === h.b.enemies[0].id && x[4].shot === 1), 'the grenade splash names him');
});
