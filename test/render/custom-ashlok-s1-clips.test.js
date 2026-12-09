// test/render/custom-ashlok-s1-clips.test.js — [CUSTOM] (owner's report 2026-11-14) 灰毫 S1 attacks and idles with her
// normal clips; only S2 (the charpack's S2 mode _replaceAnimPairs) takes the Skill_Idle / Skill_Loop stance
// (render/spine.js ROLE_FIX char_431_ashlok). Real manifest entries (data/assets.json), headless fake PIXI.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const M = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());

function run(side, slot) {
  const e = M.chars.char_431_ashlok.spine[side];
  const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
  a.setSkillIndex(slot);
  a.setSkill(true);
  a.update(0.5);
  const idle = a.current;
  a.swing(0.3);
  return [idle, a.current];
}

test('灰毫 S1: normal idle and attack, front and back', () => {
  assert.deepEqual(run('front', 0), ['Idle', 'Attack01']);
  assert.deepEqual(run('back', 0), ['Idle', 'Attack01']);
});

test('灰毫 S2: the Skill_Idle / Skill_Loop stance', () => {
  assert.deepEqual(run('front', 1), ['Skill_Idle', 'Skill_Loop']);
  assert.deepEqual(run('back', 1), ['Skill_Idle_Up', 'Skill_Loop_Up']);
});
