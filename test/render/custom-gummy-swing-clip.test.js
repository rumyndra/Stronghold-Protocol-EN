// [CUSTOM 2026-11-22] (owner's report: 古米 threw her ration twice) S1 switching on while a frying-pan swing is under way:
// that swing still strikes with its Attack clip; only her next swing (the heal) throws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakePixi } from './fakepixi.js';

const assets = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url)));

test('a swing keeps its own clip when the skill turns on before its strike', async () => {
  const fake = installFakePixi();
  try {
    const { SpineActor } = await import('../../public/js/render/spine.js');
    const e = assets.chars.char_196_sunbr.spine.front;
    const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
    a.skillOnAttack = true;
    a.setSkillIndex(0);
    a.setBase('idle');
    a.update(0.1);
    a.swing(0.48);
    assert.equal(a.current, 'Attack');
    a.update(0.3);
    a.setSkill(true);            // S1 cast while the pan is in the air
    a.update(0.15);
    a.attack(1.2);               // that swing's strike
    assert.equal(a.current, 'Attack', 'the pan still lands as the pan');
    a.update(0.7);
    a.swing(0.39);               // the heal
    assert.equal(a.current, 'Skill');
    a.update(0.39);
    a.attack(1.2);
    assert.equal(a.current, 'Skill');
  } finally { fake.restore(); }
});

// [CUSTOM 2026-12-04] (owner: "when she uses s1 and attacking, sometimes s1 animation has two animations") the heal throw's
// swing reaches the client before the snapshot that turns S1 on: the swing names its skill (sim ai.js 'swing' e[5] 1) and
// render/app.js pins the skill clip for it (castStrike(skillStrikeClip())) — before, the throw started as the pan swing
// and was cut to Idle at its strike when S1 switched off
test('a heal swing that arrives before the skill flag plays the throw, not the pan cut short', async () => {
  const fake = installFakePixi();
  try {
    const { SpineActor } = await import('../../public/js/render/spine.js');
    const e = assets.chars.char_196_sunbr.spine.front;
    const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
    a.skillOnAttack = true;
    a.setSkillIndex(0);
    a.setBase('idle');
    a.update(0.1);
    const played = [];
    const play = a._play.bind(a);
    a._play = (name, loop, o) => { played.push(name); return play(name, loop, o); };
    assert.equal(a.skillStrikeClip()?.loop, 'Skill', 'the clip an attack plays with S1 on');
    assert.equal(a.skillOn, false, 'asking leaves the skill state alone');
    a.castStrike(a.skillStrikeClip());   // the swing's e[5]: pinned before the skill flag came
    a.swing(0.39);
    assert.equal(a.current, 'Skill');
    a.update(0.05);
    a.setSkill(true);                    // the snapshot that turns S1 on, a beat late
    a.update(0.3);
    a.attack(1.2);                       // the heal's strike
    a.setSkill(false);                   // S1 spent with that attack
    assert.equal(a.current, 'Skill', 'the throw plays out');
    a.update(0.4);
    assert.equal(a.current, 'Skill', 'still its follow-through, not cut to Idle at the strike');
    a.update(1);
    a.swing(0.48);                       // her next pan swing
    assert.equal(a.current, 'Attack', 'the pin was for that swing only');
    assert.deepEqual(played.filter((n) => n !== 'Idle'), ['Skill', 'Attack']);
  } finally { fake.restore(); }
});

// [CUSTOM 2026-12-19] (owner: "gummy's normal attack sometimes gets eclipsed by s1, meaning she does damage like normal,
// but her s1 throw animation plays instead, and the next attack is the real heal, so she throws again") the look-ahead
// wind-up (render/app/windup.js → windUp) of that pan swing's own strike, seen in the snapshot buffer after S1 turned on:
// it took the attack clip with S1 on (Skill) for a new wind-up — the throw over the pan swing still in the air
test('the look-ahead wind-up of a swing\'s own strike leaves that swing\'s clip alone when the skill turns on', async () => {
  const fake = installFakePixi();
  try {
    const { SpineActor } = await import('../../public/js/render/spine.js');
    const e = assets.chars.char_196_sunbr.spine.front;
    const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
    a.skillOnAttack = true;
    a.setSkillIndex(0);
    a.setBase('idle');
    a.update(0.1);
    const played = [];
    const play = a._play.bind(a);
    a._play = (name, loop, o) => { played.push(name); return play(name, loop, o); };
    a.swing(0.48);                        // the pan
    a.update(0.2);
    a.setSkill(true);                     // S1 cast while the pan is in the air
    assert.equal(a.windUp(1.2, 0.2), false, 'its strike is the swing\'s own: no new wind-up');
    assert.equal(a.current, 'Attack');
    a.update(0.28);
    a.attack(1.2);                        // the pan's strike
    assert.equal(a.current, 'Attack', 'the pan lands as the pan');
    a.update(1);
    a.swing(0.39);                        // the heal: the one throw
    assert.equal(a.current, 'Skill');
    assert.deepEqual(played.filter((n) => n !== 'Idle'), ['Attack', 'Skill']);
  } finally { fake.restore(); }
});
