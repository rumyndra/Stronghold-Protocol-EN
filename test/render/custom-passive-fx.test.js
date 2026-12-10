// [CUSTOM 2026-12-10] (owner: "i think we are missing her aura when she isn't using skills, is it tied to her talent or
// something?") the looks of the buffs a prefab's CommonAbilities keep on the unit whatever its mode (tools/ofx/bindings.py
// passive_fx → bindings passiveFx), drawn while it stands (ofx/battle.js _updateLooks); and an outfit's own landing
// (fx.effects common_char_birth_01 → 「悼词」's cetsyr_brith_01_epoque#50) in place of the generic one (deploy)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const B = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));

test('bindings: 魔王\'s standing range look and the other plain passive looks', () => {
  assert.deepEqual(B.chars.char_4134_cetsyr.passiveFx, [['cetsyr_buff_effect_2', 'cetsyr_buff_range_01']]);
  assert.equal(B.chars.char_1041_angel2.passiveFx.length, 7);
  assert.ok(!B.chars.char_498_inside?.passiveFx, 'a target-choosing ability (深靛 AddAmmo) is not a standing look');
});

function fake(rec) {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key: 'cetsyr', prefabs: { cetsyr_buff_range_01: {}, common_char_birth_01: {} } };
  Object.assign(o, {
    enabled: true, time: 0, ctx: {}, skills: new Map(), looks: new Map(),
    lib: { doc: () => doc, ready: () => true, load() {}, prepare() {} },
    _rec: () => rec, _doc: () => doc, _docFor: () => doc, _mode: () => 'S3', _base: () => rec.modes.Default, _formMode: () => null,
    _swapFx: (v, n) => n,
    playFx: (view, d, name, opts) => { const g = { name, opts, insts: [{}], stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played, doc };
}

test('a passive look loops while she stands, whatever her mode, and goes when she is down', () => {
  const rec = { modes: { Default: { buffs: [] }, S3: { buffs: [] } }, passiveFx: [['cetsyr_buff_effect_2', 'cetsyr_buff_range_01']] };
  const { o, played } = fake(rec);
  const v = { id: 1, alive: true };
  o.looks.set(1, { view: v, mode: undefined, on: new Map(), pass: new Map() });
  o.skills.set(1, { num: 3 });
  o._updateLooks(); o._updateLooks();
  assert.deepEqual(played.map((g) => [g.name, g.opts.loop]), [['cetsyr_buff_range_01', true]]);
  v.alive = false; o._updateLooks();
  assert.ok(played[0].stopped);
});
