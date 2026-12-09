// test/render/custom-hsguma-s3-spin.test.js — [CUSTOM] (user report 2026-10-14) 星熊 S3 力之锯: the Skill loop spins
// non-stop at its own speed for the whole skill; her attacks neither restart nor slow it. Her S2 / other skills unchanged.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());
const run = (a, s, dt = 1 / 60) => { for (let t = 0; t < s - 1e-9; t += dt) a.update(dt); };
const actor = (slot) => {
  const e = assets.chars.char_136_hsguma.spine.front;
  const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
  a.setSkillIndex(slot);
  return a;
};

test('星熊 S3: Skill_Begin, then the Skill loop at its own speed through every attack until the skill ends', () => {
  const a = actor(2);
  a.setSkill(true);
  assert.equal(a.current, 'Skill_Begin');
  run(a, 0.8);
  // (the queued Skill loop takes over on the real runtime; the fake one does not advance tracks) — a stun and back
  // lands on the resting clip, which is the spin while the skill runs
  a.setBase('stun'); a.setBase('idle');
  assert.equal(a.current, 'Skill');
  for (let i = 0; i < 5; i++) { a.attack(1.2); assert.equal(a.current, 'Skill'); assert.notEqual(a.mode, 'attack', 'no attack mode'); run(a, 1.2); }
  assert.equal(a.current, 'Skill', 'still spinning between attacks');
  assert.equal(a.spine.state.tracks[0].timeScale, 1, 'at its own speed');
  a.setSkill(false);
  assert.equal(a.current, 'Skill_End');
});

// (星熊 S1: 0.3.3 merge — upstream's held skill loop, test/render/skill-loop-hold.test.js '星熊 S1')
