// [CUSTOM] (owner's report 2026-11-06: 魔王's orbs were missing) a mode's effect-only buffs show while the unit is in it
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { modeLooks } from '../../public/js/render/ofx/battle.js';

const B = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url)));

test('魔王 Default: her orbs (cetsyr_common_effect → cetsyr_buff_01), not her heal buff', () => {
  const r = B.chars.char_4134_cetsyr;
  assert.deepEqual(modeLooks(r, r.modes.Default), ['cetsyr_buff_01']);
});

test('a drone caster has none here (its drones are drawn by the funnel code)', () => {
  for (const id of ['char_377_gdglow', 'char_4054_malist', 'char_4013_kjera']) {
    const r = B.chars[id];
    for (const m of Object.values(r.modes)) assert.deepEqual(modeLooks(r, m), [], id);
  }
});
