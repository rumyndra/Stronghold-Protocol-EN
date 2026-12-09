// [CUSTOM] (owner's report 2026-11-07) 魔王 S3 「微尘不再消失」: her orbs (base mode's cetsyr_common_effect → cetsyr_buff_01) keep
// looping while S3 runs (ofx/battle.js _updateLooks, LOOKS_THROUGH_SKILL); other skills still follow the mode rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle, LOOKS_THROUGH_SKILL } from '../public/js/render/ofx/battle.js';

const REC = { modes: {
  Default: { abilities: [], buffs: [['cetsyr_heal', 'cetsyr_buff_02'], ['cetsyr_common_effect', 'cetsyr_buff_01']] },
  S2: { abilities: [], buffs: [['cetsyr_heal', 'cetsyr_buff_02']] },
  S3: { abilities: [], buffs: [['cetsyr_heal', 'cetsyr_buff_02']] },
} };

function fake(num) {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const v = { id: 1, alive: true, info: { spine: 'char_4134_cetsyr' } };
  const doc = { key: 'cetsyr', prefabs: { cetsyr_buff_01: {} } };
  Object.assign(o, {
    enabled: true, looks: new Map([[1, { view: v, mode: undefined, on: new Map() }]]),
    skills: new Map(num ? [[1, { num }]] : []),
    lib: { ready: () => true, prepare() {} },
    _rec: () => REC, _doc: () => doc, _docFor: () => doc, _key: () => 'cetsyr', _swapFx: (vv, n) => n,
    _modeKey: (vv, rec, n) => (n ? 'S' + n : null),
    playFx: (view, d, name) => { const g = { name, stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}

test('her orbs stay on through S3, not through S2', () => {
  assert.deepEqual(LOOKS_THROUGH_SKILL.cetsyr, [3]);
  const s3 = fake(3); s3.o._updateLooks();
  assert.deepEqual(s3.played.map((g) => g.name), ['cetsyr_buff_01']);
  const s2 = fake(2); s2.o._updateLooks();
  assert.equal(s2.played.length, 0);
  const idle = fake(0); idle.o._updateLooks();
  assert.deepEqual(idle.played.map((g) => g.name), ['cetsyr_buff_01']);
});
