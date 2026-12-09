// [CUSTOM] (owner's report 2026-11-06: “萨米的意志” dropped nothing on the column it attacks) its column attack plays the
// official icicle strike on every tile of the column at 5 tiles/s. (owner's report 2026-11-07, the game's video) from
// the field's top row (r0, the far side) down, each in the map frame — the icicle falls from high above its tile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('columnStrike: one icicle per row of the column, top row first, 1/5 s apart, in the map frame', () => {
  const b = Object.create(OfxBattle.prototype);
  const played = [];
  Object.assign(b, { enabled: true, pending: [], _doc: () => ({ key: 'enemy_9033_acdeer', prefabs: { enemy_smdeer_attack_01_hit: {} } }), _docFor: (n, d) => d,
    _depthAt: () => 0, player: { play: (doc, n, o) => { played.push([o.x, o.y, n, o.frame, o.dropRoot]); return {}; } } });
  const src = { info: { defId: 'enemy_9033_acdeer' } };
  assert.equal(b.columnStrike(src, 7, [0, 5]), true);
  assert.deepEqual(played, [[7, 0, 'enemy_smdeer_attack_01_hit', 'map', true]]);
  assert.deepEqual(b.pending.map((p) => +p.t.toFixed(2)), [0.2, 0.4, 0.6, 0.8, 1]);
  for (const p of b.pending) p.fn();
  assert.deepEqual(played.map((p) => p[1]), [0, 1, 2, 3, 4, 5]);
  assert.equal(b.columnStrike({ info: { defId: 'enemy_x' } }, 7, [0, 5]), false, 'only the enemies the table names');
});
