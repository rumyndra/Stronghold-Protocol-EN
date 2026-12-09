// [CUSTOM 2026-12-01] (owner, with a clip of the game: "For vendela, I was wrong. S2 plays the same attack animation as normal
// attack, with a skill start animation that plays very very fast, almost invisible") 刺玫 S2 (skchr_vendla_2): the skill
// prefab switches no mode (bindings: modes none) and plays its anim Skill once as it starts — render/skillAttack.js
// NORMAL_ATTACK_SKILLS; her attacks stay her Attack, and the sim winds them up on it (shared/allyAttackClips.js: no skill clip).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi } from './fakepixi.js';
import { ALLY_ATTACK_CLIPS } from '../../shared/allyAttackClips.js';
import { SKILL_CLIP_LIMITS } from '../../shared/animScale.js';

const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
const bind = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());

test('the game data: S2 switches no mode and names Skill as its start clip', () => {
  assert.deepEqual(bind.skills.skchr_vendla_2.modes, []);
  assert.deepEqual(bind.skills.skchr_vendla_2.anims, ['Skill']);
  assert.equal(bind.chars.char_494_vendla.modes.Default.abilities[0].anim, 'Attack');
});

test('S2: Skill once as it starts, then her attacks play Attack; the sim winds up on Attack', () => {
  const entry = assets.chars.char_494_vendla.spine.front;
  const a = new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
  a.setSkillIndex(1);
  const played = [];
  const st = a.spine.state, set = st.setAnimation;
  st.setAnimation = (i, n, l) => { played.push(n); return set(i, n, l); };
  a.skillAttackMode = () => ({ animKey: 'Attack' });   // (render/units.js wires skillAttack.js skillAttackMode)
  assert.equal(a.roles.skill.loop, 'Skill');
  a.setSkill(true);
  assert.equal(played.at(-1), 'Skill', 'the start clip as the skill turns on');
  for (let t = 0; t < 0.6; t += 1 / 60) a.update(1 / 60);
  a.attack(1.6);
  assert.equal(played.at(-1), 'Attack', 'her attacks: the normal attack clip');
  assert.equal(ALLY_ATTACK_CLIPS.char_494_vendla.s, undefined, 'no skill clip for the sim: the Attack wind-up');
  assert.equal(SKILL_CLIP_LIMITS.char_494_vendla, undefined, 'the 2026-11-30 Skill limits are gone');
});
