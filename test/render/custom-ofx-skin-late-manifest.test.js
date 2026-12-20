// [CUSTOM 2026-12-20] (owner: "vigil's s3 effects sometimes defaults back to default outfit with outfit equipped" —
// "maybe it's first time the page is loaded") a view whose outfit record was asked for before the manifest arrived
// kept "no record" for its whole life: its effects were the default ones. Now "none" is kept only once the manifest is in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('_skin: no record before the manifest is in is asked again; once in, it is kept', () => {
  const rec = { fx: { effects: { vigil_skill_03_hit_1: 'vigil_skill_03_hit_1_epoque#27' } } };
  const a = { loaded: false, skinRecord: () => (a.loaded ? rec : null), tokenSkin: () => null };
  const view = { info: { spine: 'char_427_vigil', skin: 'char_427_vigil@epoque#27' }, ctx: { assets: a } };
  const skin = (v) => OfxBattle.prototype._skin.call({}, v);
  assert.equal(skin(view), null);
  a.loaded = true;
  assert.equal(skin(view), rec, 'asked again once the manifest is in');
  const b = { loaded: true, skinRecord: () => null, tokenSkin: () => null };
  const v2 = { info: { spine: 'char_x', skin: 'char_x@a' }, ctx: { assets: b } };
  assert.equal(skin(v2), null);
  assert.deepEqual(v2._ofxSkin, { id: 'char_x@a', rec: null }, 'a real "none" is kept');
});
