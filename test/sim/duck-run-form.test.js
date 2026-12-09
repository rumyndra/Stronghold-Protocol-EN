// [CUSTOM] (owner's report 2026-11-03: the duck's running clip did not play) 鸭爵 hurt runs (+move speed) and switches to
// its 'run' form (fx 'duckRun' form 'run': render/units.js FORMS plays its Run clip for its walk).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { FORMS } from '../../public/js/render/units.js';

for (const key of ['enemy_2001_duckmi', 'enemy_2001_duckmi_2']) {
  test(`${key}: hurt, it runs in its run form`, () => {
    const h = makeBattle({ seed: 1, autoFinish: false, timeLimit: 30, units: [] });
    h.step();
    const e = h.spawn(key, { pos: [10, 8] });
    assert.equal(e.form ?? null, null);
    h.b.dealDamage(null, e, { amount: 1, type: 'true' });
    h.step();
    assert.equal(e.form, 'run');
    const fx = h.eventsOf('fx').filter((x) => x[1] === 'duckRun' && x[4]?.id === e.id);
    assert.equal(fx.length, 1);
    assert.equal(fx[0][4].form, 'run');
    assert.equal(FORMS[key].run.roles.move.loop, 'Run');
    h.b.dealDamage(null, e, { amount: 1, type: 'true' });
    assert.equal(h.eventsOf('fx').filter((x) => x[1] === 'duckRun').length, 1, 'once');
  });
}
