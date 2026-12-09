// [CUSTOM] (owner's footage 2026-11-02) 跃跃's boomerang on its way back homes on her hand: when her muzzle bone jumps
// (throw pose → idle hand as her attack ends) the boomerang turns towards it and never moves by the jump at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('a returning boomerang never jumps when the catch point moves', () => {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { enabled: true, time: 0, gtime: 0, pending: [], held: new Map(), orbs: new Map(), statusFx: new Map(), stock: new Map(), trails: [], _mz: {} });
  for (const k of ['_updateCharges', '_updateStock', '_updateChannels', '_updateFunnels']) o[k] = () => {};
  o._ts = () => 1;
  o.player = { update() {} };
  let hand = { x: 1.6, y: 2, z: 0.5 };               // her throw pose: the hand on her right
  o._boneFn = () => () => hand;
  const pos = [];
  const inst = { opts: {}, move(x, y) { pos.push([x, y]); }, release() { this.dead = true; } };
  const back = { x: 1, y: 2, alive: true };
  o.trails.push({ inst, t: 0, dur: 1, from: [4, 0, 0.5], to: [1.6, 2, 0.5], bend: 0, back, backSp: 0, returning: true, rev: 1 });
  for (let i = 0; i < 20; i++) {
    if (i === 16) hand = { x: 0.4, y: 2, z: 0.5 };   // her attack ends: the hand (and the bone) on her left
    o.update(0.05);
  }
  let maxStep = 0;
  for (let i = 1; i < pos.length; i++) maxStep = Math.max(maxStep, Math.hypot(pos[i][0] - pos[i - 1][0], pos[i][1] - pos[i - 1][1]));
  assert.ok(maxStep < 0.6, `largest step ${maxStep.toFixed(2)} tiles`);
  const last = pos[pos.length - 1];
  assert.ok(Math.hypot(last[0] - 0.4, last[1] - 2) < 1e-6, 'caught in her hand');
  assert.equal(o.trails.length, 0);
});
