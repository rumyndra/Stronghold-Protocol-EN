// [CUSTOM 2026-11-27] (owner: "There's a -N sp number animation for when operator use skills, remove that" … "the -n sp
// number is like a damage number, appears on screen when texas used her s2") 德克萨斯's 剑雨 sends ['fx', 'dp', x, y,
// { n: cost, id }] at her cast (server kit chess_char_1_08-texas.js), and render/fx/simfx.js drew it as a light-blue "+N"
// floating label (numberAt). The label is gone; the DP shard stays, and other labels ('!' of a mark) still draw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FxSim } from '../../public/js/render/fx/simfx.js';

function fakeFx() {
  const calls = { particle: [], numberAt: [] };
  const fx = {
    ctx: { view: () => null, cam: () => ({ project: (x, y, z, out = {}) => Object.assign(out, { x: x * 10, y: y * 10 - z * 10, s: 100 }) }), timeScale: () => 2 },
    locks: [], _p: {}, _q: {}, quality: 'high',
    _groundZ: () => 0,
    particle: (...a) => { calls.particle.push(a); return {}; },
    numberAt: (...a) => { calls.numberAt.push(a); },
  };
  for (const k of ['_viewOf', '_where', '_point', 'simFx']) fx[k] = FxSim.prototype[k];
  return { fx, calls };
}

test('texas S2 dp fx: the shard, no floating "+N" number', () => {
  const { fx, calls } = fakeFx();
  fx.simFx('dp', 4, 12, { n: 10, id: 8 });
  assert.equal(calls.numberAt.length, 0, 'no number label for a DP gain');
  assert.equal(calls.particle.length, 1);
  assert.equal(calls.particle[0][0], 'shard');
});

test('other labels keep drawing: a mark still shows its "!"', () => {
  const { fx, calls } = fakeFx();
  fx.simFx('taunt', 4, 12, { id: 8 });
  assert.deepEqual(calls.numberAt.map((c) => c[2]), ['!']);
});
