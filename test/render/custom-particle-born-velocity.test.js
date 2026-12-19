// [CUSTOM 2026-12-19] (owner: "civilight eterna s3 … looks like the swords on the border of her skill turning 90 degrees
// for like one or two frames, then quickly fixes upright") a particle is born moving at its start velocity: the
// drawing's velocity (sv, which a stretched billboard points along) was 0 until the particle's first update, so her
// outfit's (cetsyr …_epoque#50) range swords — one stretched particle each, reborn together every 5 s — lay sideways
// for the frame they were reborn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter, prepareSystem, mat4 } from '../../public/js/render/ofx/core.js';

test('a newly emitted particle carries its start velocity before its first update (the swords\' 0.0001 u/s up)', () => {
  // the sword (cetsyr_skill_03_buff_range_01_epoque#50 jian): one particle, 5 s, a start speed of 0.0001 along +z
  const ps = { lengthInSec: 5, looping: 1, InitialModule: { startLifetime: 5, startSpeed: 0.0001, startSize: 0.3, maxNumParticles: 1 },
    EmissionModule: { enabled: 1, rateOverTime: 1000 } };
  const e = new Emitter(prepareSystem(ps), 3);
  e.emit(1, 0, mat4());
  const p = e.parts[0];
  assert.ok(p, 'emitted');
  assert.deepEqual(Array.from(p.sv), Array.from(p.v), 'drawn velocity = start velocity at birth');
  assert.ok(Math.hypot(...p.sv) > 0, 'not zero: a stretched particle has a direction on its first frame');
});
