// [CUSTOM] (owner's report 2026-11-02) stunned operators: their stun clip (a running skill's own first: 迷迭香's
// Stun_Skill_3), else their downed fall (the Die clip, held — owner's correction the same evening), else their idle; a
// freeze holds the pose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakePixi } from './fakepixi.js';

const assets = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url)));
const fake = installFakePixi();
const { SpineActor } = await import('../../public/js/render/spine.js');
fake.restore();
function actor(id, skill = 0) {
  const e = assets.chars[id].spine.front;
  const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
  a.stunIdle = true;
  a.setSkillIndex(skill);
  a.setBase('idle');
  a.update(0.1);
  return a;
}

test('an operator with no stun clip falls (its Die clip, held) while stunned, stands up after, holds its pose while frozen', () => {
  const restore = installFakePixi();
  try {
    const a = actor('char_222_bpipe');
    assert.ok(a.dieClip(), 'her model has a Die clip');
    a.setBase('stun');
    assert.equal(a.frozen, false);
    assert.equal(a.current, a.dieClip());
    assert.equal(a.spine.state.tracks[0]?.loop, false, 'played once, its last frame held');
    a.setBase('idle');
    assert.equal(a.current, 'Idle', 'up again when the stun ends');
    a.setBase('frozen');
    assert.equal(a.frozen, true);
    a.setBase('idle');
    assert.equal(a.frozen, false);
  } finally { restore.restore(); }
});

test('迷迭香 stunned during her S3 plays Stun_Skill_3, else Stun', () => {
  const restore = installFakePixi();
  try {
    const a = actor('char_391_rosmon', 2);
    a.setBase('stun');
    assert.equal(a.current, 'Stun');
    a.setBase('idle');
    a.setSkill(true);
    a.update(2);
    a.setBase('stun');
    assert.equal(a.current, 'Stun_Skill_3');
  } finally { restore.restore(); }
});
