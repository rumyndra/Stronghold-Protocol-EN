// [CUSTOM] 锡人's skill effects against the install (owner's reports 2026-11-06 and 2026-11-25: a ring before the flask
// landed, then the ring again where it landed). skchr_tinman_1 / _2 `_castEffects` start on ON_CAST_START (the clip's start)
// and their spark carries its own delay (start_03: 0.5 s / 0.6 s ≈ the throw) — no extra hold (CAST_AT is empty); the
// guessed end effect, rings at his feet as the instant skill ended, never plays (NO_END_FX); each cast effect once.
// [CUSTOM 2026-11-25] cast effects on ON_SPELL_ON / ON_SPELL_END / ON_ATTACK_CHECK_POINT wait for the clip's strike
// (莱恩哈特 S2's wave): skillStrikeAt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAST_AT, NO_END_FX, noEndFx, skillStrikeAt } from '../public/js/render/ofx/battle.js';

test('锡人: no extra hold on his cast effects (their own delay times them)', () => {
  assert.equal(CAST_AT.char_4151_tinman, undefined);
});

test('the skill clip strike: the manifest hit of the skill clip, 0 without one', () => {
  const view = { actor: { entry: { hits: { Skill: [0.3] } } } };
  assert.equal(skillStrikeAt(view, { anims: ['Skill'] }), 0.3);
  assert.equal(skillStrikeAt(view, { anims: ['Skill_2'] }), 0);
  assert.equal(skillStrikeAt({}, { anims: ['Skill'] }), 0);
  const src = readFileSync(new URL('../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /if \(\(e\[2\] === 4 \|\| e\[2\] === 5 \|\| e\[2\] === 7 \? 'strike' : 'swing'\) !== phase\) continue;/);
  assert.match(src, /if \(!view\.destroyed && view\.alive !== false && \(!now \|\| now === state\)\) playCast\('strike'\);/);
});

test('锡人: no guessed skill-end effect (its rings at his feet as the instant skill ended)', () => {
  assert.ok(NO_END_FX.has('tinman_skill_01_end_01'));
  assert.ok(NO_END_FX.has('tinman_skill_02_end_01'));
  const src = readFileSync(new URL('../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  // (since 2026-12-08 the end effect is placed by playFx and skipped when it is a finish-ability cast too: still never
  // one of the blocked guesses)
  assert.match(src, /if \(end && end\.grp === 'sk' && !noEndFx\(end\.name\) && [^\n]*\) this\.playFx\(view, doc, end\.name,/);
});

// [CUSTOM 2026-12-01] (owner: "his s2 ring opens up during his throw … I'm using his outfit right now")
test('锡人\'s outfit: its own copies of the end rings (sk_tinman …_sale#11) are blocked too; other effects are not', () => {
  for (const n of ['tinman_skill_01_end_01', 'tinman_skill_02_end_01', 'tinman_skill_02_end_01_sale#11', 'TINMAN_SKILL_01_END_01_SALE#11']) assert.equal(noEndFx(n), true, n);
  for (const n of ['tinman_skill_02_range_01_sale#11', 'tinman_skill_02_start_01', 'other_skill_02_end_01', '', null]) assert.equal(noEndFx(n), false, String(n));
  // every end effect the outfit document has is one of them
  const sk = JSON.parse(readFileSync(new URL('../public/assets/ofx/sk_tinman.json', import.meta.url), 'utf8'));
  const ends = Object.keys(sk.prefabs).filter((n) => /_end_/.test(n));
  assert.ok(ends.length >= 2);
  for (const n of ends) assert.equal(noEndFx(n), true, n);
});
