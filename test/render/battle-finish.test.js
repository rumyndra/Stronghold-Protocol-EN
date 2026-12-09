import test from 'node:test';
import assert from 'node:assert/strict';
import { BattlePresentation } from '../../public/js/render/battlePresentation.js';
import { ANIM, UF } from '../../shared/constants.js';

test('completion drains buffered events, then keeps the field\'s last state, its clocks running (owner\'s request 2026-11-02)', () => {
  const p = new BattlePresentation();
  p.finish();
  assert.equal(p.update(9.9, 10, 0.1), false);
  assert.equal(p.ended, false);
  assert.equal(p.update(10, 10, 0.1), true);
  assert.equal(p.ended, true);
  const sample = { hp: 10, anim: ANIM.SKILL, flags: UF.SKILL | UF.FROZEN, vx: 1, vy: 1, x: 4, y: 5 };
  assert.equal(p.sample(sample), sample, 'the last state is kept: skill stance, crowd control, clip');
  assert.equal(p.step(0.1), 0.1, 'the clips and effects play on (not a frozen screen)');
  p.update(10, 10, 0.1);
  assert.equal(p.tail, 0.2);
  const dead = { ...sample, hp: 0, anim: ANIM.DIE };
  assert.equal(p.sample(dead), dead, 'death poses are preserved');
  p.reset();
  assert.equal(p.ended, false);
  assert.equal(p.sample(sample), sample);
});

test('a paused or stalled feed never implies completion; studio zero steps do not run the tail', () => {
  const p = new BattlePresentation();
  for (let i = 0; i < 100; i++) p.update(10, 10, 0.1);
  assert.equal(p.ended, false);
  p.finish();
  p.update(10, 10, 0);
  for (let i = 0; i < 100; i++) p.update(10, 10, 0);
  assert.equal(p.tail, 0);
});

test('a unit keeps its skill and held pose after completion', async () => {
  const { installFakePixi, fakeViewCtx } = await import('./fakepixi.js');
  const fake = installFakePixi();
  try {
    const { UnitView, syncView } = await import('../../public/js/render/units.js');
    const { SpineActor } = await import('../../public/js/render/spine.js');
    const v = new UnitView(fakeViewCtx(fake.P), { id: 1, side: 'ally', kind: 'chess', x: 4, y: 5, maxHp: 100 });
    const a = new SpineActor({ animations: [{ name: 'Idle' }] }, { anims: { idle: 'Idle' }, animations: { Idle: 1 } });
    v.actor = a;
    const s = { x: 4, y: 5, hp: 100, maxHp: 100, sp: 0, spMax: 10, flags: UF.FROZEN | UF.SKILL, anim: ANIM.STUN, vx: 0, vy: 0 };
    syncView(v, s, 10);
    assert.equal(a.frozen, true);
    const p = new BattlePresentation(); p.finish(); p.update(10, 10, 0.1);
    syncView(v, p.sample(s), 10);
    a.update(p.step(0.1));
    assert.equal(a.frozen, true);
    assert.equal(v.flags, UF.FROZEN | UF.SKILL);
    v.destroy();
  } finally { fake.restore(); }
});

test('official completion cancels late loads and persistent loops but lets a hit finish', async () => {
  const { OfficialFx } = await import('../../public/js/render/vfx/system.js');
  let stopped = 0;
  const pending = { cancelled: false };
  const sys = Object.create(OfficialFx.prototype);
  sys.pending = [pending]; sys.timers = [{ fn() { throw new Error('must not run'); } }];
  sys.effects = [
    { def: {}, handle: { opts: { loop: true } }, stop() { stopped++; } },
    { def: { isLoop: false, loops: true }, stop() { stopped++; } },
    { def: {}, stop() { throw new Error('one-shot must finish naturally'); } },
  ];
  sys.finish();
  assert.equal(stopped, 2);
  assert.equal(pending.cancelled, true);
  assert.equal(sys.pending.length, 0);
  assert.equal(sys.timers.length, 0);
});


test('completion preserves flight and the stealth-driven enemy form and keeps the rest as it was', async () => {
  const { installFakePixi, fakeViewCtx } = await import('./fakepixi.js');
  const fake = installFakePixi();
  try {
    const { UnitView, syncView } = await import('../../public/js/render/units.js');
    const v = new UnitView(fakeViewCtx(fake.P), { id: 2, side: 'enemy', kind: 'enemy', defId: 'enemy_9008_acbunn', x: 4, y: 5, maxHp: 100 });
    const sample = { x: 4, y: 5, hp: 100, maxHp: 100, sp: 0, spMax: 0, flags: UF.FLYING | UF.STEALTH | UF.FROZEN | UF.SKILL | UF.SHIELD | UF.INVULN, anim: ANIM.STUN, vx: 1, vy: 0 };
    syncView(v, sample, 10);
    assert.equal(v.flying, true);
    assert.equal(v.form, null);
    const p = new BattlePresentation(); p.finish(); p.update(10, 10, 0.1);
    syncView(v, p.sample(sample), 10);
    assert.equal(v.flying, true, 'a snapshot-only flyer stays aloft after completion');
    assert.equal(v.form, null, 'the stealth-driven three-head form stays unchanged');
    assert.equal(v.flags, sample.flags);
    assert.equal(v.anim, ANIM.STUN);
    v.destroy();
  } finally { fake.restore(); }
});

test('after the end 赤刃明霄陈\'s dragon keeps its length (its body does not catch up to its head); every other trail runs on', async () => {
  const { OfxInstance } = await import('../../public/js/render/ofx/player.js');
  const player = { holdTrails: true };
  const W = new Array(16).fill(0); W[12] = 2;
  const mk = () => ({ src: { tr: { m_Time: 0.5 } }, trail: { pts: [{ x: 0, y: 0, z: 0, age: 0.4 }, { x: 1, y: 0, z: 0, age: 0.1 }], emitting: true }, act: true, W });
  const st = mk();
  OfxInstance.prototype._trailStep.call({ player, holdTrail: true }, st, 0.3);
  assert.deepEqual(st.trail.pts.map((q) => q.x), [0, 1], 'the dragon (holdTrail) held: nothing ages out, nothing added');
  // [CUSTOM 2026-11-23] (owner: "i want that [static streak] gone from everything … chen's dragon stays frozen")
  const other = mk();
  OfxInstance.prototype._trailStep.call({ player }, other, 0.3);
  assert.deepEqual(other.trail.pts.map((q) => q.x), [1, 2], 'any other trail after the end: the oldest ages out, the head adds a point');
  player.holdTrails = false;
  OfxInstance.prototype._trailStep.call({ player, holdTrail: true }, st, 0.3);
  assert.deepEqual(st.trail.pts.map((q) => q.x), [1, 2], 'running: the oldest ages out, the head adds a point');
});
