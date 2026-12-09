// [CUSTOM 2026-12-08] (owner: "I saw the tentacle boss bug again, the one with streaks that are drawn towards the left
// side of the two side board. It looks like it's attached to his tentacles") A world-space particle trail of a
// local-space system — 盐风主教昆图斯's G2 buff enemy_dslily_buff_02_start_02, node `xian`: simulation Local
// (moveWithTransform 0), TrailModule worldSpace 1 — keeps its past points in world space, and its head (the particle)
// is put in world space too: it was drawn at the particle's system-space position taken as a world one, near the
// field's origin, so every streak ran from his tentacles to the field's left corner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxInstance } from '../../public/js/render/ofx/player.js';

function draw(trailWorld, simWorld) {
  const o = Object.create(OfxInstance.prototype);
  // the system 40 units right of the world origin (its emitter on the boss)
  const W = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 40, 3, 0, 1];
  const p = { p: [0.5, 0.2, 0], age: 0.3, life: 1, c: [1, 1, 1, 1], sz: [0.2, 0.2, 0.2], rnd: 0.5 };
  // its past points, kept as _ptrailStep keeps them (world space for a world-space trail)
  p.th = trailWorld ? [{ x: 40.1, y: 3.1, z: 0, a: 0 }, { x: 40.3, y: 3.15, z: 0, a: 0.15 }] : [{ x: 0.1, y: 0.1, z: 0, a: 0 }, { x: 0.3, y: 0.15, z: 0, a: 0.15 }];
  const st = { W, ptrail: { worldSpace: trailWorld ? 1 : 0, lifetime: 1, widthOverTrail: 1 }, em: { prep: { world: simWorld }, parts: [p] } };
  const xs = [];
  const cam = { project: (x, y, z, out) => { xs.push(x); return { x, y, s: 1 }; } };
  const b = { pos: new Float32Array(64), uv: new Float32Array(64), col: new Float32Array(128), verts: () => 0, tri() {} };
  o._drawPTrails(cam, st, b);
  return xs;
}

test('a world-space trail of a local system: its head where the particle is in the world, not near the origin', () => {
  const xs = draw(true, false);
  assert.equal(xs.length, 3);
  for (const x of xs) assert.ok(x > 39 && x < 41.5, `every point by the emitter (x ${x})`);
});

test('the other spaces as they were: a local trail turned with its system; a world system as it is', () => {
  for (const x of draw(false, false)) assert.ok(x > 39 && x < 41.5, `local: ${x}`);
  // (a world-space system keeps its particles in world space: the head as it is)
  const xs = draw(true, true);
  assert.ok(Math.abs(xs[0] - 0.5) < 1e-9);
});

test('昆图斯\'s xian is such a system', () => {
  const d = JSON.parse(readFileSync(new URL('../../public/assets/ofx/enemy_1521_dslily.json', import.meta.url), 'utf8'));
  const n = d.prefabs.enemy_dslily_buff_02_start_02.nodes.find((x) => x.n === 'xian');
  assert.equal(n.ps.moveWithTransform, 0);
  assert.equal(n.ps.TrailModule.worldSpace, 1);
});
