// [CUSTOM] (owner's report 2026-11-03) 猎手 (雪猎, 莱伊 …): the magazine rides in b.snap `mag` for the bullet bar; 雪猎's
// S2 names its official shot / impact banks for the client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

function battle(skillIndex = 1) {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    units: [{ uid: 1, chessId: 'chess_char_3_11_a', row: 9, col: 4, dir: 'RIGHT', skillIndex }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 6] }],
  });
  h.step();
  return h;
}

test('the magazine is in the snapshot and empties as she shoots', () => {
  const h = battle();
  const u = h.unit(1);
  const snap = () => { const s = h.b.snapshot(); return (s.mag || []).find((e) => e[0] === u.id); };
  const a = snap();
  assert.ok(a, 'mag listed');
  assert.equal(a[2], u.profile.ammoMax ?? 8);
  assert.ok(a[1] <= a[2] && a[1] >= a[2] - 1, 'full at deployment (one shot fired at most)');
  u.trait.ammo = 3;
  assert.deepEqual(snap().slice(1), [3, a[2]]);
});

test('雪猎 S2 rings its shot and impact banks', () => {
  const h = battle(1);
  const sk = h.unit(1).skill;
  assert.equal(sk.id, 'skchr_snhunt_2');
  sk.manual = false; sk.sp = sk.spCost; sk.charges = Math.max(1, sk.maxCharges || 1);
  assert.ok(sk.activate('test'));
  for (let i = 0; i < 40; i++) h.step();
  const sfx = h.eventsOf('fx').filter((x) => x[1] === 'ofx').map((x) => x[4].sfx);
  assert.ok(sfx.includes('battle.ON_ABILITY_ON.skchr_snhunt_2'));
  assert.ok(sfx.includes('battle.ON_PROJECTILE_HIT.projectile_chr_snhunt_02'));
});
