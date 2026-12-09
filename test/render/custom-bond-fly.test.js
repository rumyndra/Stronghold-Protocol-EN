// test/render/custom-bond-fly.test.js — [CUSTOM 2026-11-22] (owner: "a short animation of a ball going up to the alliance
// bar") a bond's layer gain plays the game's garrisonHintEffect (common_067_trail_01) at its source's tile, which flies
// to the bond bar's point in 0.5 s (InQuad) after its 0.2 s delay (render/ofx/battle.js bondFly).
// Run: node --test test/render/custom-bond-fly.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle, BOND_FLY_FX, BOND_ANCHOR_UP } from '../../public/js/render/ofx/battle.js';

const COMMON = new URL('../../public/assets/ofx/common.json', import.meta.url);
const common = fs.existsSync(COMMON) ? JSON.parse(fs.readFileSync(COMMON)) : null;

function battle() {
  const o = Object.create(OfxBattle.prototype);
  const moves = [];
  const inst = { dead: false, released: false, move: (x, y, z) => moves.push([x, y, z]), release() { this.released = true; }, kill() { this.dead = true; } };
  const fx = { fin: 0, loc: 0, rot: 0, hold: 0, loop: 1, delayPlay: 0.2, fly: { loc: 8, dur: 0.5, ease: 5 } };
  Object.assign(o, { enabled: true, pending: [], bondFlies: [], played: [] });
  o.lib = { doc: (k) => (k === 'common' ? { key: 'common', prefabs: { [BOND_FLY_FX]: { fx } } } : null), load() {}, ready: () => true, prepare() {} };
  o.player = { play: (key, name, opts) => { o.played.push({ key, name, opts }); return inst; } };
  o._depthAt = () => 0;
  const step = (dt) => {
    const due = [];
    o.pending = o.pending.filter((p) => { p.t -= dt; if (p.t <= 0) { due.push(p); return false; } return true; });
    for (const p of due) p.fn();
    // (the flight part of update)
    for (let i = o.bondFlies.length - 1; i >= 0; i--) {
      const fl = o.bondFlies[i]; fl.t += dt;
      const u = Math.min(1, fl.t / fl.dur), k = u * u;
      fl.inst.move(fl.from[0] + (fl.to[0] - fl.from[0]) * k, fl.from[1] + (fl.to[1] - fl.from[1]) * k, 0);
      if (u >= 1) { fl.inst.release(); o.bondFlies.splice(i, 1); }
    }
  };
  return { o, inst, moves, step };
}

test('the effect is the game\'s, exported with its fly settings', { skip: !common }, () => {
  const p = common.prefabs[BOND_FLY_FX];
  assert.ok(p, 'common_067_trail_01 in common.json');
  assert.equal(p.fx.delayPlay, 0.2);
  assert.deepEqual(p.fx.fly, { loc: 8, dur: 0.5, ease: 5 });
  assert.ok(p.nodes.some((n) => n.tr), 'its trails');
  assert.ok(Math.abs(BOND_ANCHOR_UP - 325 / 720) < 1e-12);
});

test('bondFly: waits 0.2 s, then flies from the tile to the bar point (InQuad), then is released', () => {
  const { o, inst, moves, step } = battle();
  let asked = 0;
  assert.equal(o.bondFly({ x: 5, y: 6, z: 0.2 }, () => { asked++; return { x: 10, y: -2, z: 0 }; }), true);
  assert.equal(o.played.length, 0, 'not yet: its delay');
  step(0.1); assert.equal(o.played.length, 0);
  step(0.11);
  assert.equal(o.played.length, 1);
  assert.equal(asked, 1, 'the target is asked as it sets off');
  assert.equal(o.played[0].name, BOND_FLY_FX);
  assert.deepEqual([o.played[0].opts.x, o.played[0].opts.y, o.played[0].opts.z], [5, 6, 0.2]);
  step(0.14);   // (0.25 s into the flight: the frame it set off in counts)
  const [x] = moves.at(-1);
  assert.ok(Math.abs(x - (5 + 5 * 0.25)) < 1e-9, 'half-way in time is a quarter of the way (InQuad)');
  step(0.3);
  assert.deepEqual(moves.at(-1).slice(0, 2), [10, -2]);
  assert.equal(inst.released, true);
  assert.equal(o.bondFlies.length, 0);
});

test('bondFly: off when effects are off or without a source', () => {
  const { o } = battle();
  assert.equal(o.bondFly(null, () => ({ x: 0, y: 0 })), false);
  o.enabled = false;
  assert.equal(o.bondFly({ x: 1, y: 1 }, () => ({ x: 0, y: 0 })), false);
});

// [CUSTOM 2026-11-26] (owner: "when you buy an operator and gives you alliance stacks, the timing of the effect is off")
// the game's _EmmitBoundEffect plays the sound and creates the effect back to back: the caller's sound runs as the ball
// is created (before its own 0.2 s delay), not ahead of a ball whose file is still downloading; the file is loaded ahead.
test('bondFly: the sound goes with the ball — at once when its file is in, when it arrives otherwise, never twice', () => {
  const { o, step } = battle();
  let sounds = 0;
  o.bondFly({ x: 1, y: 1 }, () => ({ x: 0, y: 0 }), () => { sounds++; });
  assert.equal(sounds, 1, 'at the gain, with the effect created');
  assert.equal(o.played.length, 0, 'the ball still waits its own delay');
  step(0.3); assert.equal(sounds, 1);
  const late = battle();
  let ready = false, at = null, t = 0;
  late.o.lib.ready = () => ready;
  late.o.bondFly({ x: 1, y: 1 }, () => ({ x: 0, y: 0 }), () => { at = t; });
  for (; t < 0.5; t += 0.1) { if (t > 0.25) ready = true; late.step(0.1); }
  assert.ok(at != null && at > 0.25 && at < 0.45, 'with the ball once its file is in');
  const never = battle();
  let n = 0;
  never.o.lib.ready = () => false;
  never.o.bondFly({ x: 1, y: 1 }, () => ({ x: 0, y: 0 }), () => { n++; });
  for (let i = 0; i < 30; i++) never.step(0.1);
  assert.equal(n, 1, 'a file that never comes: the sound still plays, once');
});

test('wiring: the ball file is loaded at the prep and battle start; the screen passes the sound to bondFly', () => {
  const app = fs.readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.equal(app.match(/ofx\.preloadBondFly\?\.\(\);/g)?.length, 2);
  assert.match(app, /ofx\.bondFly\(\{ x: v\.x, y: v\.y, z: v\.z \|\| 0 \}, bondAnchorBoard, onEmit\)/);
  const game = fs.readFileSync(new URL('../../public/js/screens/game.js', import.meta.url), 'utf8');
  assert.match(game, /fly\(w\.uid, sound\)/);
  assert.ok(!/if \(drawn\) audio\.layerGain/.test(game));
});
