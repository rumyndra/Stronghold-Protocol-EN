// [CUSTOM] (owner's report 2026-11-14: 引星棘刺 S2's effects) a battle's throws and keyed zones end with it: the next
// battle's unit ids and zone keys start over (thorn2:<id>:1), and a stale key swallowed the new zone (zoneLanded updated
// the dead one and drew nothing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('clear() forgets the lobs, shells and keyed zones', () => {
  const noop = { clear() {}, values: () => [], length: 0 };
  const self = new Proxy({
    player: { clear() {} }, charges: new Map(), stock: new Map(), looks: new Map(), statusFx: new Map(), held: new Map(),
    pending: [1], trails: [1], lobs: [{ src: 1 }], shells: [{ src: 1 }], zoneKeys: new Map([['thorn2:1:1', {}]]),
  }, { get: (o, k) => (k in o ? o[k] : noop) });
  OfxBattle.prototype.clear.call(self);
  assert.equal(self.lobs.length, 0);
  assert.equal(self.shells.length, 0);
  assert.equal(self.zoneKeys.size, 0);
});

test('a zone under a reused key lands again after clear()', () => {
  const played = [];
  const self = {
    lobs: [{ src: 1, x: 5, y: 6, proj: 'projectile_chr_thorn2_s2', reached: 'thorn2_skill_02_token', all: [], doc: {}, gt0: 0, flight: 0 }],
    zoneKeys: new Map([['thorn2:1:1', { x: 0, y: 0, gs: [], aura: [] }]]), pending: [], gtime: 0,
    _docFor: () => ({ prefabs: {} }), _spot: (x, y) => ({ x, y }), _placeZone() {},
    playFx(v, d, n) { played.push(n); return { insts: [], stop() {} }; },
  };
  self.zoneKeys.clear();   // (what clear() now does)
  assert.equal(OfxBattle.prototype.zoneLanded.call(self, { id: 1 }, 5, 6, 15, 'thorn2:1:1', { r: 1.1 }), true);
  assert.ok(played.includes('thorn2_skill_02_token'), 'its effects are played');
});

// [CUSTOM] (owner's report 2026-11-14: S2's alchemy unit stayed put while its ring drifted) the effects of a keyed zone
// share one spot, which _placeZone moves: a held effect (thorn2_skill_02_token) follows it
test('a keyed zone\'s held effects follow its spot as it drifts', () => {
  const spots = [];
  const self = {
    lobs: [{ src: 1, x: 5, y: 6, proj: 'projectile_chr_thorn2_s2', reached: null, all: ['thorn2_token_start', 'thorn2_skill_02_token'], doc: {}, gt0: 0, flight: 0 }],
    pending: [], gtime: 0, zoneKeys: new Map(),
    _docFor: () => ({ prefabs: {} }), _depthAt: () => 0,
    _spot: (x, y) => ({ id: -1, x, y, root: { zIndex: 0 } }),
    _placeZone: OfxBattle.prototype._placeZone,
    playFx(v) { spots.push(v); return { insts: [], stop() {} }; },
  };
  OfxBattle.prototype.zoneLanded.call(self, { id: 1 }, 5, 6, 15, 'k', { r: 1.1, vx: 0.1, vy: 0 });
  assert.ok(spots.length >= 2 && spots.every((s) => s === spots[0]), 'one spot for all of them');
  const z = self.zoneKeys.get('k');
  z.x = 6.5; self._placeZone(z);
  assert.equal(spots[0].x, 6.5);
});

// [CUSTOM] (owner's report 2026-11-14: 引星棘刺 S2's stand-in aura flashed as it ended) a keyed zone's send after its end
// draws nothing (true: the generic zone is left out)
test('a send for an ended keyed zone is swallowed', () => {
  const self = { zoneEnded: new Set(['thorn2:1:1']), zoneKeys: new Map(), lobs: [] };
  assert.equal(OfxBattle.prototype.zoneLanded.call(self, { id: 1 }, 5, 6, 0, 'thorn2:1:1', { r: 3 }), true);
});
