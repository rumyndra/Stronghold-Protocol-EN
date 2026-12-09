// [CUSTOM] (owner's report 2026-11-13: "Texas shouldn't be attacking during her s2 animation") 德克萨斯 S2 剑雨: no swing
// or attack of hers while her Skill clip (TEXAS_S2_CLIP 2.167 s) plays; she attacks again after it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { TEXAS_S2_CLIP } from '../../server/sim/content/kits/ops/chess_char_1_08-texas.js';

test('S2: her attacks wait for the skill clip to end', () => {
  const DEFS = { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0 }) } };
  const h = makeBattle({ defs: DEFS, autoFinish: false, timeLimit: 400, seed: 5,
    units: [{ chessId: 'chess_char_1_08_a', row: 10, col: 3 }], enemies: [{ key: 'enemy_dummy', pos: [10, 4] }] });
  const u = h.unit('chess_char_1_08_a');
  let cast = null; const acts = [];
  for (let i = 0; i < 30 * 90 && !(cast != null && h.b.time > cast + 6); i++) {
    h.step(1);
    for (const e of h.events.splice(0)) {
      if (e[0] === 'skill' && e[1] === u.id && e[2] && cast == null) cast = h.b.time;
      else if (cast != null && (e[0] === 'swing' || e[0] === 'atk') && e[1] === u.id) acts.push(h.b.time - cast);
    }
  }
  assert.ok(cast != null, 'S2 cast');
  assert.ok(acts.length, 'she attacks afterwards');
  assert.ok(acts.every((t) => t >= TEXAS_S2_CLIP - 1 / 30), `nothing during the clip (${acts.map((t) => t.toFixed(2)).join(' ')})`);
});
