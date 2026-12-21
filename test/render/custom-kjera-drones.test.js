// [CUSTOM 2026-12-21] (owner: "audit kjera's kit, including battle logic for server, and client side all effects" —
// "against the game's code") 耶拉 S2's drones (charpack char_4013_kjera Modes/S2/Body/Funnel_0 / _1): each stays on the
// enemy it locked — its attached projectile's looping hit groups take over from one another, one at a time — and is away
// from her side the whole time (no coming home between strikes); the Back model's drone is the ability's
// _idleBackEffect (bindings idleBack: kjera_token_b_01 / _02)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function rig({ back = false } = {}) {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const prefabs = {
    hit_l1: { fx: { loop: 1 } }, hit_l2: { fx: { loop: 1 } }, f_01: { fx: { loop: 1 } }, b_01: { fx: { loop: 1 } }, hide_01: {}, show_01: {},
  };
  const doc = { key: 'kjera', prefabs };
  const ab = { name: 'Funnel_0', proj: 'projectile_chr_kjera_funnel_s2_1', idle: ['f_01'], idleBack: ['b_01'], appear: ['show_01'], disappear: ['hide_01'] };
  const mode = { abilities: [ab] };
  let grp = 0;
  Object.assign(o, {
    enabled: true, time: 0, droneSeq: new Map(), funnels: new Map(), skills: new Map(), funnelN: null,
    _funnelAbs: () => [ab], _doc: () => doc, _docFor: (n) => (prefabs[n] ? doc : null), _rec: () => ({ modes: { S2: mode } }),
    _mode: () => mode, _projOf: () => ({}), _groupHit: () => (grp++ % 2 ? 'hit_l2' : 'hit_l1'),
    playFx: (v, d, n) => { const g = { n, stopped: false, stop() { this.stopped = true; }, insts: [{}] }; played.push(g); return g; },
  });
  const src = { id: 1, alive: true, isBackModel: () => back };
  o.funnels.set(1, { view: src, mode: undefined, slots: [] });
  return { o, played, src };
}

test('one looping strike on the enemy at a time, and the drone stays away between strikes', () => {
  const { o, played, src } = rig();
  o._updateFunnels();
  assert.deepEqual(played.map((g) => g.n), ['f_01'], 'home');
  const enemy = { id: 9 };
  o.droneHit(enemy, src);
  assert.deepEqual(played.slice(1).map((g) => g.n), ['hit_l1', 'hide_01']);
  assert.equal(played[0].stopped, true, 'left home');
  for (let t = 0; t < 4; t += 0.1) { o.time = t; o._updateFunnels(); }
  assert.equal(played.filter((g) => g.n === 'show_01').length, 0, 'not back home while it still strikes');
  o.time = 4; o.droneHit(enemy, src);
  const hits = played.filter((g) => /^hit/.test(g.n));
  assert.equal(hits.length, 2);
  assert.equal(hits[0].stopped, true, 'the last strike gave way');
  assert.equal(hits[1].stopped, false);
  assert.equal(played.filter((g) => g.n === 'hide_01').length, 1, 'no second leaving');
});

test('its strike ends (the enemy is gone): home again; the skill ends: the strike stops', () => {
  const { o, played, src } = rig();
  o._updateFunnels();
  o.droneHit({ id: 9 }, src);
  const hit = played.find((g) => g.n === 'hit_l1');
  hit.stopped = true; hit.insts = [];
  o.time = 0.2; o._updateFunnels();
  assert.ok(played.some((g) => g.n === 'show_01'));
  o.droneHit({ id: 9 }, src);
  const h2 = played.filter((g) => /^hit/.test(g.n)).at(-1);
  o._mode = () => null;
  o._updateFunnels();
  assert.equal(h2.stopped, true);
});

test('a Back model shows the drone\'s back version', () => {
  const { o, played } = rig({ back: true });
  o._updateFunnels();
  assert.deepEqual(played.map((g) => g.n), ['b_01']);
});

test('the extractor records _idleBackEffect under _useIdleBackEffect', () => {
  const src = readFileSync(new URL('../../tools/ofx/bindings.py', import.meta.url), 'utf8');
  assert.match(src, /tt\.get\('_useIdleBackEffect'\) == 1/);
});

test('a Back model with no idleBack: the effect\'s own back version (playFx swaps it), no error', () => {
  const { o, played } = rig({ back: true });
  const st = o.funnels.get(1);
  o._mode = () => ({ abilities: [{ name: 'Funnel_0', proj: 'projectile_chr_kjera_funnel_s2_1', idle: ['f_01'] }] });
  o._docFor = () => ({ key: 'kjera', prefabs: { f_01: { fx: { loop: 1, back: 'b_01' } } } });
  o._doc = () => ({ key: 'kjera', prefabs: { f_01: { fx: { loop: 1, back: 'b_01' } } } });
  st.mode = undefined;
  o._updateFunnels();
  assert.deepEqual(played.map((g) => g.n), ['f_01']);
});
