// [CUSTOM 2026-11-27] (owner: "fix the side bugs you found" — the 耶拉 audit's finding) the S2 drone's return sound
// (battle.ON_PROJECTILE_BEHAVIOUR_TRIGGER.projectile_chr_kjera_funnel_s2_1 → p_imp_funnel_end_h), named by the sim
// (chess_char_3_20-kjera.js KJERA_DRONE_END_SFX) as her first drone's lock ends — its enemy dies — and as the skill ends
// with it locked [ASSUMED moment]; it plays through the client's audio manager (fx `sfx`, _unitsfx.json `named`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { KJERA_DRONE_END_SFX } from '../../server/sim/content/kits/ops/chess_char_3_20-kjera.js';
import { AudioManager } from '../../public/js/audio.js';

const table = JSON.parse(readFileSync(new URL('../../public/assets/audio/_unitsfx.json', import.meta.url), 'utf8'));
const ends = (h, u) => h.eventsOf('fx').filter((e) => e[1] === 'ofx' && e[4]?.sfx === KJERA_DRONE_END_SFX && e[4]?.id === u.id);

test('the bank is the official one, in the shipped table', () => {
  const b = table.named[KJERA_DRONE_END_SFX];
  assert.ok(b && /p_imp_funnel_end_h\.mp3$/.test(b[0][0]));
});

for (const id of ['chess_char_3_20_a', 'chess_char_4_03_a']) {
  test(`${id} 耶拉 S2: the return sound as the first drone's enemy dies and as the skill ends with it locked — none outside S2`, () => {
    const h = makeBattle({
      defs: { enemies: { tough: enemyRec({ key: 'tough', hp: 1e8, speed: 0, def: 0, res: 0 }) } },
      timeLimit: 120, seed: 2, autoFinish: false, units: [{ chessId: id, row: 10, col: 2 }],
    });
    const u = h.unit(id);
    h.step();
    const tough = h.spawn('tough', { pos: [10, 4] });
    h.run(3);
    assert.equal(ends(h, u).length, 0, 'no drone return outside the skill');
    u.skill.gainSp(u.skill.spCost * u.skill.maxCharges + 1, 'test');
    assert.ok(h.runUntil(() => u.skill.active, 5));
    h.run(1);
    const first = u.mem.kjeraRel.drones[0];
    assert.ok(first.lock, 'the first drone is locked');
    // its enemy dies: the lock ends → one return
    const n0 = ends(h, u).length;
    h.b.dealDamage(null, first.lock, { amount: 1e9, type: 'true' });
    assert.ok(!tough.alive, 'its enemy died');
    h.run(0.5);
    assert.equal(ends(h, u).length, n0 + 1, 'its lock ended: one return');
    // the skill ends with it locked (a new enemy) → one more
    h.spawn('tough', { pos: [10, 4] });
    h.run(1);
    assert.ok(u.mem.kjeraRel?.drones[0].lock, 'locked again');
    const n1 = ends(h, u).length;
    assert.ok(h.runUntil(() => !u.skill.active, 40));
    h.step();
    assert.equal(ends(h, u).length, n1 + 1, 'the skill ended with it locked: a return');
    checkInvariants(h.b);
    assert.deepEqual(h.b.errors, []);
  });
}

test('耶拉 S2 drone return: rung by the audio manager (fx sfx → its named bank)', () => {
  const a = new AudioManager({ win: null, getManifest: () => ({}), random: () => 0.5 });
  a.ctx = {};
  a.official = table.chars;
  a.namedBanks = table.named;
  a._bankOf = () => null;
  const played = [];
  a._play = (url) => { played.push(String(url).split('/').pop()); };
  a.handleBattleEvents([['fx', 'ofx', 0, 0, { x: 0, y: 0, id: 1, sfx: KJERA_DRONE_END_SFX }]]);
  assert.deepEqual(played, ['p_imp_funnel_end_h.mp3']);
});
