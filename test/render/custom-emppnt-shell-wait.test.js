// [CUSTOM] (owner's report 2026-11-14: the big drone's lock was sometimes a red line from the drone to the operator)
// 帝国炮火先兆者's shell: while its document / textures load, ofx shell() waits for them (within the flight) and still
// claims the fx — the generic mortar (its launch streak and rings) is not drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('a shell whose effect is still loading waits, then plays; the generic one is never drawn', () => {
  let ready = false; const played = [], pending = [];
  const doc = { key: 'enemy_1112_emppnt', prefabs: { enemy_emppnt_shell: {} } };
  const self = {
    enabled: true, pending, shells: [], time: 0, gen: 1,
    _doc: () => doc, _projOf: () => ({ main: 'enemy_emppnt_shell', at: [0, 0, 1] }), _docFor: () => doc,
    lib: { ready: () => ready, prepare() {} }, _spot: (x, y) => ({ x, y }),
    playFx: (v, d, n) => { played.push(n); return { stop() {} }; },
  };
  self.shell = OfxBattle.prototype.shell;
  const src = { id: 3 };
  assert.equal(self.shell(src, 4, 5, { proj: 'projectile_enemy_emppnt', t: 3 }), true, 'claimed while loading');
  assert.equal(played.length, 0);
  ready = true;
  pending.shift().fn();
  assert.deepEqual(played, ['enemy_emppnt_shell']);
});
