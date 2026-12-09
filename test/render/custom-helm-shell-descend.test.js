// [CUSTOM] (owner's report 2026-11-15: 假想敌：胄's missile flew to the space above the operator and burst there) the
// 刺胄之弹 body (a FLY unit drawn at its hover) comes down along its flight: at its launch it is at the hover, at the
// target tile (sim fx 'shell' tx / ty) on the ground — where the sim lands it (render/ofx/battle.js shellAim / effectBodies).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi } from './fakepixi.js';

let fake, OfxBattle;
before(async () => { fake = installFakePixi(); ({ OfxBattle } = await import('../../public/js/render/ofx/battle.js')); });
after(() => fake.restore());

test('the shell body loses its hover as it nears its target', () => {
  const inst = { opts: { lift: 0.3 } };
  const self = Object.create(OfxBattle.prototype);
  Object.assign(self, { enabled: true, lib: { doc: () => ({ prefabs: { enemy_acstmr_move: {} } }), ready: () => true, load() {}, prepare() {} },
    playFx: () => ({ insts: [inst], stop() {} }) });
  const v = { id: 7, info: { defId: 'enemy_9016_acstmr' }, x: 0, y: 0, hover: 1.3, alive: true };
  self.shellAim(7, 0, 0, 4, 0);
  self.effectBodies([v]);
  assert.ok(Math.abs(inst.opts.lift() - 0.3) < 1e-9, 'at the launch: its hover kept');
  v.x = 2;
  assert.ok(Math.abs(inst.opts.lift() - (0.3 - 0.65)) < 1e-9, 'half way: half of it');
  v.x = 4;
  assert.ok(Math.abs(inst.opts.lift() - (0.3 - 1.3)) < 1e-9, 'at the target: on the ground');
});
