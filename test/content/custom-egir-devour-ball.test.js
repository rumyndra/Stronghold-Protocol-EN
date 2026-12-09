// [CUSTOM 2026-12-08] (owner: Ægir devour review) the ball a devour's layers send to the bond bar (sim event 'layer',
// its tile → render/ofx/battle.js bondFly) starts at the DEVOURED operator: the game's garrison refresh runs on the eat
// mark's owner (AutoChessGarrisonManager._TriggerGarrisonStatusRefresh(target) → EmitPluginEvent with its tile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec } from '../helpers/battleHarness.js';

const defs = { chess: Object.fromEntries(['A', 'B', 'C'].map((id) => [id, chessRec({ id, bonds: ['egirShip'], stats: { atk: 100, def: 0, maxHp: 30000, blockCnt: 1 } })])) };

test('阿戈尔 devour: each layer ball flies from the operator devoured, not from the 阿戈尔', () => {
  const units = [['A', 10, 3], ['B', 10, 4], ['C', 10, 5]].map(([chessId, row, col]) => ({ chessId, row, col, dir: 'RIGHT' }));
  const h = makeBattle({ defs, units, bonds: { egirShip: { count: 3, active: true, tier: 1, layers: 0 } }, autoFinish: false, captureNoisy: true });
  h.step(1);
  const balls = h.eventsOf('layer').filter((e) => e[2] === 'egirShip');
  const at = (id) => { const u = h.unit(id); return [u.tileR, u.tileC]; };
  assert.deepEqual(balls.map((e) => e[4]), [at('B'), at('C')], 'B (A\'s), C (A\'s, through B): once each');
});
