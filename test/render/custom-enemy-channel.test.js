// [CUSTOM] (owner's report 2026-11-02) 节日爵士乐手's fire channel: its official line held while the sim's 'beam' ticks
// come (one line, a hit per tick), dropped CHANNEL_HOLD game s after the last; “碎铳之簧”'s bullet flies its projectile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function rig() {
  const o = Object.create(OfxBattle.prototype);
  o.enabled = true; o.gtime = 0; o.pending = []; o.trails = []; o._mz = { x: 0, y: 0, z: 0 };
  const doc = { key: 'enemy_10034_cnvsax', prefabs: { line: { fx: { loc: 3 } }, hit: { fx: { loc: 2 } } } };
  o._doc = () => doc;
  o.proj = { projectile_enemy_cnvsax: { main: ['line'], hit: ['hit'] } };
  o.lib = { ready: () => true, prepare() {} };
  o._boneFn = () => () => ({ x: 1, y: 2, z: 0.5 });
  o._placeFx = () => ({ x: 1, y: 2, z: 0.5, frame: 'char' });
  o._bodyZ = () => 0.5;
  const plays = [], hits = [];
  o.player = { play: (k, n, opts) => { const it = { n, opts, dead: false, stop() { this.stopped = true; } }; plays.push(it); return it; } };
  o.playFx = (v, d, n) => { hits.push(n); return {}; };
  return { o, plays, hits };
}

test('one line per channel, a hit per tick, dropped after the ticks stop', () => {
  const { o, plays, hits } = rig();
  const src = { id: 1, x: 1, y: 2 }, tgt = { id: 2, x: 4, y: 2, alive: true };
  assert.equal(o.channelTick(src, tgt, 'projectile_enemy_cnvsax'), true);
  o.gtime = 0.5;
  assert.equal(o.channelTick(src, tgt, 'projectile_enemy_cnvsax'), true);
  assert.equal(plays.length, 1, 'the line is held');
  assert.equal(hits.length, 2);
  const [a, b] = plays[0].opts.line();
  assert.deepEqual([a[0], a[1], b[0], b[1]], [1, 2, 4, 2], 'muzzle → target');
  o.gtime = 1.0; o._updateChannels();
  assert.ok(!plays[0].stopped);
  o.gtime = 2.0; o._updateChannels();
  assert.equal(plays[0].stopped, true);
});
