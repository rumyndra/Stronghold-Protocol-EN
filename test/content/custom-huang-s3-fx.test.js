// [CUSTOM 2026-12-19] (owner: "then wire up the 6 effects?") 煌 S3 沸腾爆裂's finish burst places the game's own effects of
// the skill's _extraEventGroup (bindings skchr_huang_3 play, event 7): huang_skill_03_range (`now`: its own 2.2 s delay
// leads to the burst) and huang_skill_03_end, in place of the generic 'aoe' blast.
// Run: node --test test/content/custom-huang-s3-fx.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const HUANG = 'char_017_huang';

test('煌 S3: the finish burst plays huang_skill_03_range (now) and huang_skill_03_end on her, no generic aoe', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }) } },
    timeLimit: 900, autoFinish: false, seed: 5, flags: { dpInit: 99, dpPerSec: 0, dpMax: 999 },
    units: [{ uid: 1, diy: { slot: 'chess_char_6_diy1_a', charId: HUANG, skillIndex: 2, uniEquipId: null }, elite: false, row: 10, col: 2 }],
  });
  h.step();
  const u = h.unit(1);
  h.spawn('enemy_dummy', { row: 10, col: 3 });
  assert.equal(u.skill.id, 'skchr_huang_3');
  assert.ok(u.skill.activate('test', { free: true }));
  h.run(11);
  const fx = h.eventsOf('fx').filter((e) => e[4]?.id === u.id);
  const named = fx.filter((e) => e[1] === 'ofx' && /^huang_skill_03_/.test(e[4].name));
  assert.deepEqual(named.map((e) => [e[4].name, !!e[4].now]), [['huang_skill_03_range', true], ['huang_skill_03_end', false]]);
  assert.equal(fx.filter((e) => e[1] === 'aoe').length, 0, 'no generic blast');
  checkInvariants(h.b);
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
});
