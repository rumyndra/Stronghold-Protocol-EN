// [CUSTOM] (owner's report 2026-11-14: "Sarkaz Greatswordsman and sarkaz Greatswordsman leader attack animation supposed to
// be unsheath their sword only on first attack, then subsequent attacks are just up and down swing") 萨卡兹大剑手 / 大剑组长:
// the first attack of a fight plays the draw (Attack, strike 0.9 s); the next ones Attack_NoPre (strike 0.5 s), holding
// Attack_Idle between — sim ai.js ENEMY_ATTACK_NO_PRE, the 'swing' event naming the clip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle } from '../helpers/battleHarness.js';
import { ENEMY_ATTACK_NO_PRE } from '../../server/sim/ai.js';

for (const key of ['enemy_1010_demon', 'enemy_1010_demon_2']) {
  test(`${key}: draws on the first attack only; its next swings are Attack_NoPre with their shorter wind-up`, () => {
    const h = makeBattle({ autoFinish: false, timeLimit: 400, seed: 4,
      units: [{ uid: 1, chessId: 'chess_char_1_08_a', row: 10, col: 5, dir: 'LEFT' }],
      enemies: [{ key, route: { motion: 'WALK', start: [10, 9], end: [10, 3], checkpoints: [] } }] });
    h.step();
    const u = h.unit(1), e = h.b.enemies[0];
    u.s.atk = 0;
    const sw = [];
    for (let i = 0; i < 30 * 30 && sw.length < 4; i++) {
      h.step(1);
      u.hp = u.s.maxHp;
      for (const x of h.events.splice(0)) {
        if (x[0] === 'swing' && x[1] === e.id) sw.push({ t: h.b.time, clip: x[4], end: x[5], lead: x[3] });
      }
    }
    assert.ok(sw.length >= 3, `swings ${sw.length}`);
    assert.equal(sw[0].clip, 'Attack');
    assert.ok(sw.slice(1).every((s) => s.clip === 'Attack_NoPre'), sw.map((s) => s.clip).join(' '));
    assert.ok(sw.every((s) => s.end === 'Attack_Idle'));
    const np = ENEMY_ATTACK_NO_PRE[key];
    assert.ok(sw.slice(1).every((s) => s.lead <= np.hit + 1e-6), 'the no-draw wind-up (0.5 s at most)');
    assert.ok(sw[0].lead > np.hit, 'the draw is longer');
  });
}

test('client: the named clip is the strike, its end held', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /typeof e\[4\] === 'string' && src\?\.actor\?\.has\?\.\(e\[4\]\)/);
  const sp = readFileSync(new URL('../../public/js/render/spine.js', import.meta.url), 'utf8');
  assert.match(sp, /if \(clip && clip\.holds && this\.has\(clip\.end\) && this\.base !== 'move'\) \{ this\._play\(clip\.end, false/);
});
