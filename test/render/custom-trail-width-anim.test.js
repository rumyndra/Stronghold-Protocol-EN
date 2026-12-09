// [CUSTOM] (owner's report 2026-11-15: 德克萨斯 S2's yellow streak left an orange thing lingering ~0.5 s) the effect clip's
// TrailRenderer track m_Parameters.widthMultiplier (texas_skill_01_hit: the `lizi` trail 0.1 → 0 by 0.4 s, its trail
// time 1 s) drives the trail's width — the player ignored it and the trail stayed full width until it faded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matAttr } from '../../public/js/render/ofx/player.js';

test('the width track is applied to trails and lines', () => {
  assert.equal(matAttr('m_Parameters.widthMultiplier'), 'm_Parameters.widthMultiplier', 'not taken for a material property');
  const src = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  assert.match(src, /else if \(a === 'm_Parameters\.widthMultiplier'\) st\.wmOv = _row\[0\];/);
  assert.equal(src.match(/const wm = st\.wmOv \?\? par\.widthMultiplier \?\? 1;/g)?.length, 2, 'trail and line');
});
