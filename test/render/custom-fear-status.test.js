// [CUSTOM] (owner's request 2026-11-11 "the fear status should have an effect … remove the stand-in after") 恐惧 draws the
// game's common_buff_fear (effects/common.ab, exported into public/assets/ofx/buff.json) and no icon of ours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_FX } from '../../public/js/render/ofx/battle.js';
import { statusIconKey } from '../../public/js/render/style.js';
import { STATUS_KEYS } from '../../public/js/render/textures.js';

test('fear: the game\'s own mark, no stand-in icon', () => {
  assert.equal(STATUS_FX.fear, 'common_buff_fear');
  assert.equal(statusIconKey('fear'), null);
  assert.ok(!STATUS_KEYS.includes('fear'));
});
