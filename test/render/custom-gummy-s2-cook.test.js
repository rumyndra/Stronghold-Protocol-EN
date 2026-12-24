// [CUSTOM 2026-12-24] (owner: "Audit gummy") 古米 S2 食粮烹制 is two abilities in turn ([uc]skills.ab skchr_sunbr_2): Disarm,
// her cooking (Skill_2_Begin / Skill_2_Loop / Skill_2_End for the 10 s she does not attack), then the heal mode (charpack
// mode S2: each heal throws with Skill and rests in Idle). The manifest's slot made the throw an attack triple (Skill_2_Begin
// → Skill → Skill_2_End around every heal) and showed no cooking at all. render/spine.js ROLE_FIX `phase`: the cooking clips
// held from the cast until the kit's cooking → serving `buff` fx (endPhase). Her outfit (summer#1) has the same clips.
// The activation sound: her ON_SKILL_START.skchr_sunbr_2 bank (b_char_healboost) rang nothing — public/js/audio.js now
// plays the bank when the unit's table has no file for it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { installFakePixi } from './fakepixi.js';

const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
const localPath = new URL('../../data/local-assets.json', import.meta.url);
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());

function actor(entry) {
  const a = new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
  a.setSkillIndex(1);
  a.log = [];
  const st = a.spine.state;
  const set = st.setAnimation, add = st.addAnimation;
  st.setAnimation = (i, n, l) => { const e = set(i, n, l); a.log.push(['set', n, !!l]); return e; };
  st.addAnimation = (i, n, l, d) => { const e = add(i, n, l, d); a.log.push(['queue', n, !!l]); return e; };
  return a;
}
const run = (a, s) => { for (let t = 0; t < s - 1e-9; t += 1 / 60) a.update(1 / 60); };

function checkModel(entry) {
  const a = actor(entry);
  assert.equal(a.roles.skill.loop, 'Skill');
  assert.ok(!a.roles.skill.begin && !a.roles.skill.end, 'no Begin / End around the throw');
  a.setSkill(true);
  assert.deepEqual(a.log, [['set', 'Skill_2_Begin', false], ['queue', 'Skill_2_Loop', true]]);
  run(a, 5);
  assert.equal(a.log.length, 2, 'cooking for the whole disarm: nothing replaces the queued loop');
  assert.equal(a._idleName(), 'Skill_2_Loop', 'its resting clip while it lasts');
  a.log.length = 0;
  a.endPhase();
  assert.deepEqual(a.log[0], ['set', 'Skill_2_End', false]);
  run(a, a.dur('Skill_2_End') + 0.1);
  assert.equal(a.current, 'Idle');
  a.log.length = 0;
  a.attack(2.76);
  assert.deepEqual(a.log[0], ['set', 'Skill', false], 'a heal throws with Skill');
  run(a, 2.5);
  assert.equal(a.current, 'Idle', 'and rests in Idle, no Skill_2_End');
  assert.ok(!a.log.some(([, n]) => /^Skill_2_/.test(n)));
  a.endPhase();
  a.setSkill(false);
  assert.equal(a.current, 'Idle');
  // the skill ending while she still cooks closes the cooking
  const b = actor(entry);
  b.setSkill(true);
  run(b, 2);
  b.setSkill(false);
  assert.deepEqual(b.log[b.log.length - 1], ['set', 'Skill_2_End', false]);
}

test('古米 S2: cooking pose until the switch, then a plain throw per heal', () => {
  checkModel(assets.chars.char_196_sunbr.spine.front);
});

test('her outfit (summer#1) the same', { skip: !existsSync(localPath) && 'no local manifest' }, () => {
  const local = JSON.parse(readFileSync(localPath, 'utf8'));
  const skin = local.chars?.char_196_sunbr?.skins?.['char_196_sunbr@summer#1'];
  if (!skin) return;
  checkModel(skin.spine.front);
});

test('the kit marks the cooking → serving switch with its nofx buff fx; the client ends the phase on it', () => {
  const kit = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_1_10-sunbr.js', import.meta.url), 'utf8');
  assert.match(kit, /battle\.fx\('buff', \{[^}]*nofx: true/);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /e\[1\] === 'buff' && e\[4\]\?\.nofx[^\n]*endPhase/);
});

test('a skill start bank with no file in the unit table rings the bank (古米 S2 b_char_healboost)', () => {
  const src = readFileSync(new URL('../../public/js/audio.js', import.meta.url), 'utf8');
  assert.match(src, /if \(!noStart && !started && startBank\) this\._playBank\(startBank, null\);/);
});
