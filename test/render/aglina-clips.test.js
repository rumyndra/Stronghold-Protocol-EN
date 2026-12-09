// test/render/aglina-clips.test.js — (user reports, last 2026-10-30) 安洁莉娜's S3 attacks with her Skill1 clip set and
// her S1 with the plain Attack, whatever the manifest build pairs (render/spine.js ROLE_FIX sets both slots).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withRoleFix } from '../../public/js/render/spine.js';

const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));

test('安洁莉娜 front / back: S1 → Attack, S3 → Skill1_Begin / Loop / End', () => {
  for (const side of ['front', 'back']) {
    const entry = assets.chars.char_291_aglina.spine[side];
    if (!entry || !Object.hasOwn(entry.animations || {}, 'Skill1_Loop')) continue;
    const a = withRoleFix(entry).anims;
    assert.equal(a.skills['0'].loop, 'Attack', `${side} S1`);
    assert.deepEqual([a.skills['2'].begin, a.skills['2'].loop, a.skills['2'].end], ['Skill1_Begin', 'Skill1_Loop', 'Skill1_End'], `${side} S3`);
    assert.equal(a.skills['1'].loop, 'Skill2_Loop', `${side} S2 unchanged`);
    if (a.skill?.index === 2) assert.equal(a.skill.loop, 'Skill1_Loop', `${side} primary skill (S3)`);
  }
});
