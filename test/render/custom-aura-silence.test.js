// [CUSTOM 2026-12-21] (owner: "enemy drone "defender-4" has a blue aura when it buffs other drones, but even when silenced
// this aura is still playing" — "for the always on effects, investiage the game's prefab for a rule on if an always on
// effect is silenceable" — "defender-4's defence buff aura is definitely silenceable") the game's rule is its talent
// component's _isSilenceable (御4 DefUp, 寒霜 atkSpeedDown, 护障 magdef_add: 1; 深溟巢涌者 AOE, 愧悔魂灵圣杯 takeDmg: no such
// field); tools/ofx/bindings.py writes those talents' effects as `auraSil`, and the client keeps them off while the unit is
// silenced (ofx/battle.js _always / _auraSilence)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function rig(rec) {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  Object.assign(o, {
    enabled: true, statusFx: new Map(), pending: [],
    _rec: () => rec, _doc: () => ({ key: 'd', prefabs: {} }), _swapFx: (v, n) => n, _docFor: () => ({ key: 'd' }),
    lib: { ready: () => true, prepare: () => {} },
    playFx: (v, d, n) => { const g = { n, stopped: false, stop() { this.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}

test('the silenceable aura is off while silenced and back after; the rest stays', () => {
  const { o, played } = rig({ aura: ['ring', 'idle'], auraSil: ['ring'] });
  const v = { id: 5, statuses: new Set(), alive: true };
  o._always(v);
  assert.deepEqual(played.map((g) => g.n), ['ring', 'idle']);
  v.statuses.add('silence');
  o._auraSilence();
  assert.equal(played[0].stopped, true);
  assert.equal(played[1].stopped, false, 'not a silence-proof one');
  o._auraSilence();
  assert.equal(played.length, 2, 'nothing replayed while silenced');
  v.statuses.delete('silence');
  o._auraSilence();
  assert.equal(played.length, 3);
  assert.equal(played[2].n, 'ring');
});

test('a unit silenced as its aura would start shows only the rest', () => {
  const { o, played } = rig({ aura: ['ring', 'idle'], auraSil: ['ring'] });
  o._always({ id: 6, statuses: new Set(['silence']), alive: true });
  assert.deepEqual(played.map((g) => g.n), ['idle']);
});

test('the extractor reads the talent component\'s _isSilenceable', () => {
  const src = readFileSync(new URL('../../tools/ofx/bindings.py', import.meta.url), 'utf8');
  assert.match(src, /t\.get\('_isSilenceable'\) == 1/);
  assert.match(src, /res\['auraSil'\]/);
});
