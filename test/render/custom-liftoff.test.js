// [CUSTOM] (owner's report 2026-11-06: 蒂比 stayed on the ground in her S2) 起飞: the sim's `liftoff` flag goes out as
// UF.LIFTOFF and the view rises LIFTOFF.height over LIFTOFF.time (charpack tippi_height_ctrl[tween]), down again after
import test from 'node:test';
import assert from 'node:assert/strict';
import { UF } from '../../shared/constants.js';
import { flagsOf } from '../../server/sim/snapshot.js';
import { LIFTOFF } from '../../public/js/render/units.js';

test('the sim\'s liftoff flag is in the snapshot bits', () => {
  const u = { side: 'ally', blocking: [], buffs: [], s: { flags: { liftoff: true }, shield: 0 }, skill: null, motion: 'WALK' };
  assert.ok(flagsOf(u) & UF.LIFTOFF);
  u.s.flags.liftoff = false;
  assert.equal(flagsOf(u) & UF.LIFTOFF, 0);
});

test('the official height and time: 0.8 over 0.8333 s', () => {
  assert.deepEqual({ ...LIFTOFF }, { height: 0.8, time: 0.8333 });
});
