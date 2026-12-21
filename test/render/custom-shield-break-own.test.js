// [CUSTOM 2026-12-21] (owner: "rhine defense senior member has a shield effect, when this shield pops, theres a stand-in
// hexagon shaped effect. investigate whether an effect is missing or the game simply has no effect there") the game has
// no break effect for 莱茵生命防卫科高级成员's lysdb[damage_block_once] (BlockDamage, no _specifyBlockEffect; the buff's
// enemy_lysdb_attack_buff fades out — fin 0.5 s): a 'shieldBreak' that comes with the end of an effect of the game's the
// unit wore draws no stand-in shatter; one on a unit that wore none still does
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function rig() {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { enabled: true, bind: {}, time: 5, statusFx: new Map(), placed: new Map() });
  return o;
}

test('a break that comes with the end of a worn game effect is left to that effect', () => {
  const o = rig();
  const v = { id: 7 };
  o._wornEnded(v);
  assert.equal(o.covers('shieldBreak', 1, 1, { id: 7 }, () => v), true);
  o.time += 0.5;
  assert.equal(o.covers('shieldBreak', 1, 1, { id: 7 }, () => v), false, 'not a later break');
  assert.equal(o.covers('shieldBreak', 1, 1, { id: 8 }, () => ({ id: 8 })), false, 'nor another unit\'s');
});

test('a talent buff\'s effect ending and a kit-placed effect stopping both count', () => {
  const o = rig();
  const v = { id: 3, info: {} };
  const g = { stop() { this.s = 1; } };
  o.statusFx.set('3:t:lysdb:enemy_lysdb_attack_buff', g);
  o.talentState = new Map();
  o._rec = () => ({ talentFx: [] }); o._doc = () => ({ prefabs: {} });
  o.talent(v, 'lysdb[damage_block_once]', 0, 0);
  assert.equal(g.s, 1);
  assert.equal(o._fxEnded.get(3), 5);
  const p = rig();
  const w = { id: 4 };
  p.placed.set('hitShield:4', { gs: [{ stop() {} }], view: w });
  p.place(0, 0, { key: 'hitShield:4', stop: true }, () => null);
  assert.equal(p._fxEnded.get(4), 5);
});
