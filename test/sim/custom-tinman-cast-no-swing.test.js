// test/sim/custom-tinman-cast-no-swing.test.js — [CUSTOM] (owner's report 2026-11-20) 锡人 S2: a skill cast from the attack
// check (onAboutToAttack) that disarms the unit (his flask throw) committed a swing in the same check; the client played
// that Attack clip over the Skill_2 throw, the sim dropped the swing (disarmed) and he stood idle until his next attack.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { hasGeneratedData } from '../../server/sim/simdata.js';

test('锡人 S2 cast from the attack check: no swing in its tick, the next one after the throw', { skip: !hasGeneratedData() }, () => {
  const h = makeBattle({ stageId: 'act2autochess_m01', defs: { enemies: { enemy_d: enemyRec({ key: 'enemy_d', hp: 1e7, speed: 0, atk: 0 }) } },
    units: [{ chessId: 'chess_char_2_19_a', row: 12, col: 3 }], enemies: [{ key: 'enemy_d', pos: [12, 5] }],
    autoFinish: false, timeLimit: 60, flags: { allyWindup: true, hitRounds: true } });
  h.step();
  const u = h.unit('chess_char_2_19_a');
  u.skill.sp = 999;   // charged: it casts at its next attack check
  const evs = [];
  const orig = h.b._ev.bind(h.b);
  h.b._ev = (e) => { if (e[1] === u.id) evs.push([h.b.time, e[0], e[2]]); return orig(e); };
  h.run(12);
  const casts = evs.filter((e) => e[1] === 'skill' && e[2] === 1);
  assert.ok(casts.length >= 1, 'S2 cast');
  for (const [t] of casts) {
    assert.ok(!evs.some((e) => e[1] === 'swing' && Math.abs(e[0] - t) < 1e-9), `no swing in the cast's tick (${t})`);
    const next = evs.find((e) => e[1] === 'swing' && e[0] > t);
    if (next) assert.ok(next[0] >= t + 1.5 - 0.05, 'the next swing after the 1.5 s throw clip');
  }
});
