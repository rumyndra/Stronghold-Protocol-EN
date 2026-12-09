// [CUSTOM 2026-12-09] (owner: "Sound is clipping when it's busy, is it because there's too many sounds") The mix goes to
// the speakers through a limiter: with no ceiling on the battle's voices a crowded fight summed past full scale and
// clipped. Nothing is dropped; a context without a compressor plays as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../../public/js/audio.js';

function ctxClass(withComp) {
  const links = [];
  class Node { connect(n) { links.push([this.name, n.name]); return n; } disconnect() {} }
  class Param { constructor() { this.value = 0; } setValueAtTime(v) { this.value = v; } linearRampToValueAtTime(v) { this.value = v; } cancelScheduledValues() {} setTargetAtTime(v) { this.value = v; } }
  class Gain extends Node { constructor() { super(); this.name = 'gain'; this.gain = new Param(); } }
  class Comp extends Node { constructor() { super(); this.name = 'limiter'; for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) this[k] = new Param(); } }
  class Ctx {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = Object.assign(new Node(), { name: 'out' }); }
    createGain() { return new Gain(); }
    createBufferSource() { return Object.assign(new Node(), { name: 'src', start() {}, stop() {}, playbackRate: new Param() }); }
    resume() { return Promise.resolve(); }
  }
  if (withComp) Ctx.prototype.createDynamicsCompressor = function () { return new Comp(); };
  return { Ctx, links };
}

test('the mix: master → limiter → speakers, held at −3 dBFS', () => {
  const { Ctx, links } = ctxClass(true);
  const a = new AudioManager({ win: { AudioContext: Ctx, document: { hidden: false, addEventListener() {} }, addEventListener() {}, removeEventListener() {} }, getManifest: () => null });
  a._unlock();
  assert.ok(a.ctx, 'a context');
  assert.ok(a.mixLimiter);
  assert.equal(a.mixLimiter.threshold.value, -3);
  assert.equal(a.mixLimiter.ratio.value, 20);
  assert.ok(links.some(([f, t]) => f === 'gain' && t === 'limiter'));
  assert.ok(links.some(([f, t]) => f === 'limiter' && t === 'out'));
});

test('a context without a compressor: master straight to the speakers', () => {
  const { Ctx, links } = ctxClass(false);
  const a = new AudioManager({ win: { AudioContext: Ctx, document: { hidden: false, addEventListener() {} }, addEventListener() {}, removeEventListener() {} }, getManifest: () => null });
  a._unlock();
  assert.ok(a.ctx);
  assert.equal(a.mixLimiter, null);
  assert.ok(links.some(([f, t]) => f === 'gain' && t === 'out'));
});
