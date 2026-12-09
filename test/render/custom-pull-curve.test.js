// [CUSTOM 2026-11-25] (owner: "something about her s2 and the way enemies are pulled in seems off") a pulled enemy is drawn
// moving as the game's pull moves it: the force of its 受力等级 (gamedata_const pullForces) × (distance left / distance)^4
// against friction — a slow start, fastest mid-way, stopped on the sim's spot — not a push's slow-down over the 1 s window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pullProfile, PULL_FRICTION } from '../../public/js/render/units.js';
import { PULL_FORCES, PULL_FORCE_ZERO } from '../../server/sim/constants.js';

test('the pull forces are the game data; 受力等级 0 = 40', () => {
  assert.deepEqual([...PULL_FORCES], [0, 2, 10, 40, 42, 44, 46]);
  assert.equal(PULL_FORCES[0 + PULL_FORCE_ZERO], 40);
});

test('a full pull: slow start, fastest mid-way, arrives within the 1 s window', () => {
  const p = pullProfile(40, 3, 2.3);
  const n = p.s.length - 1, T = n * p.h;
  assert.ok(T > 0.3 && T < 1, `arrives in ${T} s`);
  assert.ok(Math.abs(p.s[n] - 2.3) < 1e-9, 'ends on the spot');
  const v = (i) => (p.s[i + 1] - p.s[i]) / p.h;
  assert.ok(v(2) < v(Math.floor(n / 2)), 'speeds up from rest');
  assert.ok(p.s[Math.floor(n / 4)] < 2.3 / 4, 'less than a quarter of the way after a quarter of the time');
});

test('a 受力等级 −1 pull moves about a third of the way (PRTS 35 %); −2 does not overcome friction', () => {
  const w = pullProfile(PULL_FORCES[-1 + PULL_FORCE_ZERO], 3, 3);
  const frac = w.s[w.s.length - 1] / 3;
  assert.ok(frac > 0.25 && frac < 0.4, `${frac}`);
  assert.equal(PULL_FRICTION, 5.3125);
  const c = pullProfile(PULL_FORCES[-2 + PULL_FORCE_ZERO], 3, 3);
  assert.equal(c.s[c.s.length - 1], 0);
});
