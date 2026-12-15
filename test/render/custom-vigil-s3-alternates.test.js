// [CUSTOM 2026-12-15] (owner, after a clip of the game: "vigil's s3 … when he shoots, he alternates between three
// different shot poses. in our project, he only does one of them") 伺夜's S3 shots take Skill3_Attack_A, _B and _C in turn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakePixi } from './fakepixi.js';

const assets = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url)));

async function actorOf(id, skill) {
  const { SpineActor } = await import('../../public/js/render/spine.js');
  const e = assets.chars[id].spine.front;
  const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
  a.setSkillIndex(skill);
  a.setBase('idle');
  a.update(0.1);
  a.setSkill(true);
  a.update(2);
  return a;
}

test('vigil S3: each shot takes the next of A, B, C', async () => {
  const fake = installFakePixi();
  try {
    const a = await actorOf('char_427_vigil', 2);
    const seen = [];
    for (let i = 0; i < 6; i++) {
      assert.ok(a.swing(0.3), `swing ${i}`);
      seen.push(a.swingClip);
      a.attack(1);
      a.update(2);
    }
    assert.deepEqual(seen, ['Skill3_Attack_A', 'Skill3_Attack_B', 'Skill3_Attack_C', 'Skill3_Attack_A', 'Skill3_Attack_B', 'Skill3_Attack_C']);
  } finally { fake.restore(); }
});

test('a model not on the list keeps its first clip (晓歌 S3)', async () => {
  const fake = installFakePixi();
  try {
    const a = await actorOf('char_1046_sbell2', 2);
    const seen = new Set();
    for (let i = 0; i < 4; i++) { a.swing(0.3); seen.add(a.swingClip); a.attack(1); a.update(2); }
    assert.equal(seen.size, 1);
  } finally { fake.restore(); }
});
