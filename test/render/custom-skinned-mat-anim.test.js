// [CUSTOM 2026-12-19] (owner: "skadi's sharks are swimming extremely far away from her") a SkinnedMeshRenderer's animated
// material properties are read like a MeshRenderer's: 斯卡蒂 S3's shark (skadi_skill_03_buff Plane001) has its
// _TintColor (r g b, and an alpha fading to 0 at 2.2 s of the 7 s loop) on such a track — unread, the shark stayed
// visible, untinted, where its leap ends, 2.6 tiles from her.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matAttr } from '../../public/js/render/ofx/player.js';

test('the shark\'s clip binding #1895888582 is _TintColor alpha; prepareDoc resolves it on a SkinnedMeshRenderer track', () => {
  assert.equal(matAttr('#1895888582'), 'material._TintColor.a');
  assert.equal(matAttr('#1090582214'), 'material._TintColor.r');
  const src = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  const line = src.split('\n').find((l) => /tr\.attr = matAttr\(tr\.attr\)/.test(l));
  assert.ok(line && line.includes("tr.type === 'SkinnedMeshRenderer'"), 'SkinnedMeshRenderer tracks resolved');
});
