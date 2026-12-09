// [CUSTOM] (owner's report 2026-11-07: "philae's s2 effects and sfx missing") S2's own effects and sounds (PHILAE_S2_FX,
// philae_s_2 / philae_s_2[ep]): the blast on her with its bank, each enemy's hit (the 激怒 one once raged) with the hit
// bank once per blast, and 激怒's start and loop — ended with the skill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from './helpers/battleHarness.js';
import { PHILAE_S2_FX } from '../server/sim/content/kits/ops/chess_char_3_06-philae.js';

function fixture() {
  const h = makeBattle({ autoFinish: false, captureNoisy: true, units: [{ uid: 'philae', chessId: 'chess_char_3_06_a', skillIndex: 1, row: 10, col: 5 }],
    defs: { enemies: { enemy_probe: enemyRec({ key: 'enemy_probe', hp: 1e6, def: 0, res: 0, speed: 0, atk: 0 }) } } });
  h.step();
  const b = h.b, u = h.unit('philae');
  const es = [h.spawn('enemy_probe', { pos: [10, 5.5] }), h.spawn('enemy_probe', { pos: [10, 4.5] })];
  assert.ok(u.skill.activate('test', { free: true }));
  return { h, b, u, es };
}
const ofx = (h) => h.eventsOf('fx').filter((e) => e[1] === 'ofx').map((e) => e[4]);

test('a blast: its effect and sound on her, a hit effect per enemy, the hit sound once', () => {
  const { h, b, u, es } = fixture();
  b.dealDamage({ target: u, amount: 1, type: 'true' });
  h.run(0.1);
  const o = ofx(h);
  assert.deepEqual(o.filter((d) => d.name === PHILAE_S2_FX.blast).map((d) => [d.id, d.sfx]), [[u.id, PHILAE_S2_FX.blastSfx]]);
  const hits = o.filter((d) => d.name === PHILAE_S2_FX.hit);
  assert.deepEqual(hits.map((d) => d.on).sort(), es.map((e) => e.id).sort());
  assert.equal(hits.filter((d) => d.sfx === PHILAE_S2_FX.hitSfx).length, 1);
});

test('激怒: its start and loop once, the raged hit after, the loop stopped as the skill ends', () => {
  const { h, b, u } = fixture();
  b.dealElementDamage({ target: u, element: 'apoptosis', amount: 1 });
  h.run(0.1);
  let o = ofx(h);
  assert.equal(o.filter((d) => d.name === PHILAE_S2_FX.rage).length, 1);
  const loop = o.filter((d) => d.name === PHILAE_S2_FX.rageLoop);
  assert.equal(loop.length, 1);
  h.run(2.1);
  b.dealDamage({ target: u, amount: 1, type: 'true' });
  h.run(0.1);
  assert.ok(ofx(h).some((d) => d.name === PHILAE_S2_FX.hitRaged));
  u.skill.deactivate?.('test') ?? u.skill.end?.('test');
  h.run(0.1);
  assert.ok(ofx(h).some((d) => d.key === loop[0].key && d.stop === true));
});
