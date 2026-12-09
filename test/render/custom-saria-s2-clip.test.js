// [CUSTOM] (owner's report 2026-11-02) 塞雷娅 S2 急救: the game's anim key Heal is her clip Attack_2 (chararts
// char_202_demkni.ab SpineAnimator _animations) — played once for the cast, front and back models.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakePixi } from './fakepixi.js';
import { PREFAB_SPINE_ROLES } from '../../tools/assets/spine.mjs';

const assets = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url)));

test('her S2 slot is Attack_2 on both models; S1 / S3 keep theirs', () => {
  for (const side of ['front', 'back']) {
    const a = assets.chars.char_202_demkni.spine[side].anims;
    assert.equal(a.skills['1'].loop, 'Attack_2', side);
    assert.equal(a.skills['1'].begin, null);
    assert.equal(a.skill.loop, 'Attack_2', side);
  }
  assert.equal(assets.chars.char_202_demkni.spine.front.anims.skills['2'].loop, 'Skill_Loop');
  assert.ok(PREFAB_SPINE_ROLES.char_202_demkni, 'the generator keeps it');
});

test('the cast plays Attack_2', async () => {
  const fake = installFakePixi();
  try {
    const { SpineActor } = await import('../../public/js/render/spine.js');
    const e = assets.chars.char_202_demkni.spine.front;
    const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
    a.setSkillIndex(1);
    a.setBase('idle');
    a.update(0.1);
    a.setSkill(true);
    a.update(0.05);
    assert.equal(a.current, 'Attack_2');
  } finally { fake.restore(); }
});
