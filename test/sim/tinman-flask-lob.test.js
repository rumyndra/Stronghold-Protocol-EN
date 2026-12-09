// [CUSTOM] (owner's report 2026-11-02: 锡人's S2 effects were missing) his skills throw a flask: the client gets a 'lob'
// with the official projectile (its flight at the projectile's speed) before the area's 'zone' at the same spot.
// (owner's report 2026-11-05) The flask leaves at the skill clip's throw event (Skill 0.6 s / Skill_2 0.567 s), he attacks
// nothing meanwhile, and the area opens where it lands — not at the cast.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

for (const [skillIndex, proj] of [[1, 'projectile_chr_tinman_s2'], [0, 'projectile_chr_tinman_s1']]) {
  test(`skill ${skillIndex + 1}: lob ${proj}, then the zone where it lands`, () => {
    const h = makeBattle({
      autoFinish: false, timeLimit: 60,
      units: [{ uid: 1, chessId: 'chess_char_2_19_a', row: 9, col: 4, dir: 'RIGHT', skillIndex }],
      defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
      enemies: [{ key: 'dummy', pos: [9, 6] }],
    });
    h.step();
    const sk = h.unit(1).skill;
    sk.sp = sk.spCost; sk.charges = Math.max(1, sk.maxCharges || 1);
    const t0 = h.b.time;
    assert.ok(sk.activate('test'), 'cast');
    assert.ok(h.unit(1).s.flags.disarm, 'no attack cuts the throw clip');
    assert.equal(h.eventsOf('fx').filter((e) => e[1] === 'lob' || e[1] === 'zone').length, 0, 'nothing thrown, no area at the cast');
    const at = skillIndex === 1 ? 0.567 : 0.6;
    h.runUntil(() => h.eventsOf('fx').some((e) => e[1] === 'lob'), 2);
    assert.ok(Math.abs(h.b.time - t0 - at) < 0.07, `thrown at the clip's event, within 2 ticks (${(h.b.time - t0).toFixed(3)} s)`);
    assert.equal(h.eventsOf('fx').filter((e) => e[1] === 'zone').length, 0, 'the area waits for the landing');
    const tThrow = h.b.time;
    h.runUntil(() => h.eventsOf('fx').some((e) => e[1] === 'zone'), 3);
    const fx = h.eventsOf('fx');
    const lob = fx.findIndex((e) => e[1] === 'lob'), zone = fx.findIndex((e) => e[1] === 'zone');
    assert.ok(lob >= 0 && zone > lob, 'the lob comes first');
    assert.equal(fx[lob][4].proj, proj);
    assert.deepEqual([fx[lob][2], fx[lob][3]], [fx[zone][2], fx[zone][3]], 'same spot');
    const u = h.unit(1);
    assert.ok(Math.abs(fx[lob][4].t - Math.hypot(fx[lob][2] - u.x, fx[lob][3] - u.y) / 3) < 1e-3, `the flask speed 3 tiles/s (${fx[lob][4].t})`);
    assert.ok(Math.abs(h.b.time - tThrow - fx[lob][4].t) < 0.07, `the area opens as the flask lands (${(h.b.time - tThrow).toFixed(3)} s)`);
  });
}

test('[CUSTOM] (owner\'s report 2026-11-08) the flask flies to where the target stood at the cast, even if it is pushed away before the throw', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    units: [{ uid: 1, chessId: 'chess_char_2_19_a', row: 9, col: 4, dir: 'RIGHT', skillIndex: 1 }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 6] }],
  });
  h.step();
  const u = h.unit(1), e = h.b.enemies[0];
  const at = { x: e.x, y: e.y };
  const sk = u.skill;
  sk.sp = sk.spCost; sk.charges = Math.max(1, sk.maxCharges || 1);
  assert.ok(sk.activate('test'));
  e.x += 4; e.tileC = Math.round(e.x);   // shoved far out of his range before the throw event
  h.runUntil(() => h.eventsOf('fx').some((f) => f[1] === 'lob'), 2);
  const lob = h.eventsOf('fx').find((f) => f[1] === 'lob');
  assert.ok(Math.abs(lob[2] - at.x) < 0.01 && Math.abs(lob[3] - at.y) < 0.01, `the spot of the cast (${lob[2]}, ${lob[3]})`);
});
