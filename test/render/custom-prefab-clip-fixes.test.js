// [CUSTOM] (owner's report 2026-11-03: Big Bob only revved his chainsaw) clips from the enemies' battle prefabs (their
// Graphic component's anim key → clip table, enm_pfb_*.ab): Big Bob's Attack is the clip Attack2 (lift and swing down),
// 碎骨's Move is Move_02; the sim's attack timing follows (enemies.json attackAnim).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PREFAB_SPINE_ROLES } from '../../tools/assets/spine.mjs';

const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
const enemies = JSON.parse(readFileSync(new URL('../../data/enemies.json', import.meta.url), 'utf8'));

test('Big Bob swings Attack2; the sim times his strike on it', () => {
  assert.equal(PREFAB_SPINE_ROLES.enemy_1001_bigbo.attack.loop, 'Attack2');
  const a = assets.enemies.enemy_1001_bigbo.spine.anims;
  assert.equal(a.attack.loop, 'Attack2');
  assert.equal(a.skill.loop, 'Attack2');
  assert.deepEqual(enemies.enemy_1001_bigbo.attackAnim, { clip: 'Attack2', dur: 1.9, hit: 0.733 });
});

test('Skullshatterer walks on Move_02', () => {
  assert.equal(PREFAB_SPINE_ROLES.enemy_1500_skulsr.move.loop, 'Move_02');
  assert.equal(assets.enemies.enemy_1500_skulsr.spine.anims.move.loop, 'Move_02');
});
