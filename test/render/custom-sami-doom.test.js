// [CUSTOM 2026-12-01] (owner: "the icicle guy … has a map wide attack … missing the screen wide effect … white or light blue")
// “萨米的意志” (enemy_9033_acdeer)'s Doom: its cast enemy_smdeer_die_hit (the field-wide white-blue burst at its feet) plays
// on the skill's 'cast' event (ofx enemyCast — Doom has a clip of its own, Skill_02, so the boss is in ENEMY_CAST_ANIM),
// and the generic red screen flash of its 'telegraph' fx is left out while official effects are on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('Doom plays its official burst; no generic red flash with official effects on', () => {
  const src = read('public/js/render/ofx/battle.js');
  assert.match(src, /const ENEMY_CAST_ANIM = new Set\(\[[^\]]*'enemy_9033_acdeer'[^\]]*\]\)/);
  assert.match(src, /const ENEMY_CAST_FX = new Set\(\[[^\]]*'enemy_9033_acdeer'/);
  const b = JSON.parse(read('public/assets/ofx/_bindings.json')).enemies.enemy_9033_acdeer;
  assert.deepEqual(b.skills.Doom.abilities[0].cast[0][1], ['enemy_smdeer_die_hit']);
  assert.equal(b.skills.Doom.abilities[0].anim, 'Skill_02');
  assert.match(read('public/js/render/app.js'), /if \(e\[1\] === 'telegraph' && e\[4\]\?\.kind === 'samiDoom' && ofx\.enabled\) break;/);
});
