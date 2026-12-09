// [CUSTOM] (owner's report 2026-11-05: 至简 looked like he was missing his drone) his funnel ability has no _idleEffect;
// his Default mode's buff malist_effect draws the drone (malist_drone, at F_Fly) — kept at home like a drone's idle
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { funnelLooks } from '../../public/js/render/ofx/battle.js';

test('funnelLooks: 至简\'s Default mode → malist_drone; a mode whose funnels have their own idle → none', () => {
  const B = JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  const malist = B.chars?.char_4054_malist;
  if (malist) assert.deepEqual(funnelLooks(malist.modes.Default), ['malist_drone']);
  assert.deepEqual(funnelLooks({ abilities: [{ proj: 'projectile_chr_malist_funnel' }], buffs: [['malist_effect', 'malist_drone']] }), ['malist_drone']);
  assert.deepEqual(funnelLooks({ abilities: [{ proj: 'p_whitw2_funnel', idle: ['whitw2_token_01'] }], buffs: [['x', 'whitw2_drone']] }), []);
  assert.deepEqual(funnelLooks({ abilities: [{ proj: 'projectile_chr_x' }], buffs: [['b', 'x_drone']] }), [], 'no funnel ability');
  assert.deepEqual(funnelLooks(null), []);
});
