// [CUSTOM] (owner's report 2026-11-14: Civilight Eterna's orbs did not orbit right) each orb is drawn behind her model on
// the far half of its ring (deeper from the camera than her) and in front of it on the near half.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('far-half orbs behind her, near-half in front', () => {
  const insts = [0, 1, 2, 3].map(() => ({ opts: {}, anchor: [0, 0, -1], move() {} }));
  const gs = insts.map((it) => ({ insts: [it], stop() {} }));
  const v = { id: 'p:1', x: 5, y: 5, z: 0, motes: { n: 4 }, root: { zIndex: 10 } };
  const self = {
    enabled: true, time: 0, motes: new Map([[v.id, { v, gs, phase: 0, t: 0 }]]),
    lib: { doc: () => ({}), ready: () => true },
    ctx: { cam: () => ({ depthOf: (x, y) => 100 - y }) },   // (farther = smaller y, as the board's rows)
    playFx: () => null,
  };
  OfxBattle.prototype.moteFx.call(self, [v]);
  // orbs at angles 0, π/2, π, 3π/2: dy 0, +r, 0, −r
  const z = insts.map((it) => it.opts.depth());
  assert.ok(z[1] > 10, 'the near one (dy > 0) in front');
  assert.ok(z[3] < 10, 'the far one (dy < 0) behind');
});
