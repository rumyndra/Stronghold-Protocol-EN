// [CUSTOM] (owner's request 2026-11-14) 缄默德克萨斯's talent recast (德克萨斯传统: her first kill restores HP and
// re-applies the passive's effects — skill start reason 'kill') does not send her jumping again.
// [CUSTOM 2026-12-08] (owner: Raid "change it to how the game does it") now by the game's own rule: her skills are
// PASSIVE (skill data skillType), and a PASSIVE member jumps once per deployment (act1autochess_bond_eff_raid: only
// while she does not carry the [spawn] buff her jump gives) — a recast is no new deployment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

test('a kill recast does not jump her again; a new deployment does', () => {
  const h = makeBattle({
    autoFinish: false, hooks: ['deploy'],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e9, atk: 0, speed: 0 }) } },
    bonds: { raidShip: { count: 2, active: true, tier: 1, layers: 0 } },
    units: [{ chessId: 'chess_char_4_16_a', row: 10, col: 4 }],
    enemies: [{ key: 'dummy', pos: [9, 8] }],
  });
  h.step();
  const u = h.unit('chess_char_4_16_a');
  const jumps = () => h.hooksOf('deploy').filter((c) => c.unit === u && !c.initial).length;
  h.run(0.3);
  assert.equal(jumps(), 1, 'her deployment: one jump');
  if (u.skill.active) u.skill.end('recast');
  u.skill.activate('kill', { free: true });
  h.run(1);
  assert.equal(jumps(), 1, 'the talent recast: no jump');
  h.b.kill(u, null);
  assert.ok(h.b.redeploy(u, { free: true }));
  const n = jumps();
  h.run(0.3);
  assert.equal(jumps(), n + 1, 'a new deployment: a new jump');
});
