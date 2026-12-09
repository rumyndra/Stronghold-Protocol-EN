// [CUSTOM] (owner's report 2026-11-11: "opfor: armor's missle attack is jittering, and not aiming at the operator its
// heading for correctly") 刺胄之弹's body effect (render/ofx battle.js effectBodies) faces the straight line from where it
// appeared to where it is — the sim flies it straight at the tile it was fired at (kitShell stepToward) — and is not turned
// by each frame's few-thousandths-of-a-tile step (mostly the interpolation's noise).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('the missile faces its target tile and does not turn with frame noise', () => {
  const dirs = [];
  const inst = { opts: {}, setDir: (d) => dirs.push(d) };
  const o = Object.assign(Object.create(OfxBattle.prototype), {
    enabled: true,
    lib: { doc: () => ({ key: 'enemy_9013_acstmk', prefabs: {} }), ready: () => true },
    playFx: () => ({ insts: [inst], stop() {} }),
  });
  // from (9, 3) toward (4, 12): 0.45 tiles/s at 60 fps, ±0.004 tile of jitter each frame
  const from = [9, 3], to = [4, 12], L = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / L, uy = (to[1] - from[1]) / L;
  const v = { id: 5, x: from[0], y: from[1], alive: true, info: { defId: 'enemy_9016_acstmr' } };
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.008;
  for (let f = 0; f <= 600; f++) {
    const s = 0.45 * f / 60;
    v.x = from[0] + ux * s + rnd(); v.y = from[1] + uy * s + rnd();
    o.effectBodies([v]);
  }
  assert.ok(dirs.length >= 1 && dirs.length <= 3, `turned ${dirs.length} times, not every frame`);
  assert.equal(inst.opts.frame, 'dir');
  const [dx, dy] = dirs.at(-1);
  assert.ok(Math.abs(Math.atan2(dy, dx) - Math.atan2(uy, ux)) < 0.05, 'faces the target tile');
});
