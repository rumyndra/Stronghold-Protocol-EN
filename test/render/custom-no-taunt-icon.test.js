// [CUSTOM] (owner's request 2026-11-20) no taunt triangle of ours: 刺玫 S2's protégé wears the game's own mark only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusIconKey } from '../../public/js/render/style.js';

test('taunt statuses map to no icon', () => {
  for (const k of ['taunt', 'vendla:taunt', 'ab:taunt', 'talent:mint_taunt']) assert.equal(statusIconKey(k), null, k);
  assert.equal(statusIconKey('stun'), 'stun');
});
