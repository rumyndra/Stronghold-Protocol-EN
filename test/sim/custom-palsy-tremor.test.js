// [CUSTOM 2026-12-08] (owner: "when enemies are disrupted, when they attack, they have a little bit shake effect right" —
// "yes") 麻痹震颤: an attack a 麻痹 stack cancels leaves the enemy palsying for 0.5 s (buff_table palsying, blackboard
// duration 0.5): it neither walks nor starts an attack (the client's Enemy.States.PalsyState), and the client shakes it
// (sim fx 'palsy' `dur`; render/units.js palsyStep — DOShakePosition(5 s, (0.05, 0, 0), vibrato 10, fade out)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { palsyStep, PALSY_SHAKE } from '../../public/js/render/units.js';

test('a 麻痹-cancelled attack: 0.5 s with no move and no new attack, then it goes on', () => {
  const wall = chessRec({ id: 'wall', skill: null, stats: { maxHp: 1e9, atk: 0, def: 0, blockCnt: 0 } });
  const h = makeBattle({
    defs: { chess: { wall }, enemies: { r: enemyRec({ key: 'r', hp: 1e9, atk: 10, speed: 1, range: 3, ranged: true, interval: 1 }) } },
    units: [{ chessId: 'wall', row: 10, col: 2 }], autoFinish: false, timeLimit: 60, captureNoisy: true,
  });
  h.step();
  const e = h.spawn('r', { pos: [10, 4] });
  h.b.applyStatus(e, 'palsy', { duration: 60, stacks: 1, source: h.unit('wall') });
  assert.ok(h.runUntil(() => h.eventsOf('fx').some((x) => x[1] === 'palsy' && x[4].id === e.id), 10), 'its attack cancelled');
  const fx = h.eventsOf('fx').find((x) => x[1] === 'palsy' && x[4].id === e.id);
  assert.equal(fx[4].dur, 0.5);
  const t0 = h.b.time, x0 = e.x, y0 = e.y, a0 = e.stats.attacks;
  assert.ok(e.palsyUntil > t0);
  h.run(0.45);
  assert.deepEqual([e.x, e.y], [x0, y0], 'still while palsying');
  assert.equal(e.stats.attacks, a0, 'no attack while palsying');
  assert.ok(h.runUntil(() => e.stats.attacks > a0 || e.x !== x0 || e.y !== y0, 5), 'acts again after it');
  assert.ok(h.b.time - t0 >= 0.5 - 1e-6);
  checkInvariants(h.b);
});

test('the client shake: sideways, the game\'s strength, only while it lasts; the fx starts it', () => {
  const v = {};
  assert.equal(palsyStep(v, 1 / 60), 0, 'nothing without a palsy');
  v.palsyLeft = 0.5; v.palsyT = 0;
  let max = 0;
  for (let i = 0; i < 29; i++) max = Math.max(max, Math.abs(palsyStep(v, 1 / 60)));
  assert.ok(max > 0 && max <= PALSY_SHAKE.shake + 1e-9, `shakes (${max.toFixed(4)})`);
  assert.equal(PALSY_SHAKE.shake, 0.05 / 0.27);
  for (let i = 0; i < 3; i++) palsyStep(v, 1 / 60);
  assert.equal(palsyStep(v, 1 / 60), 0, 'over after 0.5 s');
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(e\[1\] === 'palsy' && e\[4\]\?\.id != null && !\(late > 0\)\) views\.get\(e\[4\]\.id\)\?\.palsy\?\.\(Number\(e\[4\]\.dur\) \|\| 0\);/);
});
