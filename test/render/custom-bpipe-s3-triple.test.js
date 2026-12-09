// [CUSTOM] (owner's report 2026-11-02) 风笛 S3: Skill_2_Begin / _Loop / _End (the game's attack mapping, `official`, no
// idle of its own) is each attack's clip, not a stance: idle between attacks, nothing played as the skill starts or ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakePixi } from './fakepixi.js';

const assets = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url)));
const fake = installFakePixi();
const { SpineActor } = await import('../../public/js/render/spine.js');
fake.restore();
const run = (a, s) => { for (let t = 0; t < s - 1e-9; t += 1 / 60) a.update(1 / 60); };

test('风笛 S3 idles between attacks and attacks with Skill_2_Loop', () => {
  const restore = installFakePixi();
  try {
    const e = assets.chars.char_222_bpipe.spine.front;
    const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
    a.setSkillIndex(2);
    a.setBase('idle');
    run(a, 0.5);
    a.setSkill(true);
    run(a, 0.5);
    assert.equal(a.current, 'Idle', 'no stance at the start');
    a.attack(2.5);
    assert.equal(a.current, 'Skill_2_Loop');
    run(a, 3.2);
    assert.equal(a.mode, 'base', 'the attack is over');
    assert.ok(['Skill_2_End', 'Idle'].includes(a.current), `its End, then idle (${a.current})`);
    a.setSkill(false);
    const before = a.current;
    run(a, 0.05);
    assert.equal(a.mode, 'base', 'no skill End mode');
    assert.equal(a.current, before, 'nothing new plays as the skill ends');
  } finally { restore.restore(); }
});
