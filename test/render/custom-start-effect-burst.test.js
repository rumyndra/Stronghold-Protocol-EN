// [CUSTOM 2026-12-08] (owner: "Lappland s3 is missing something or doesn't look right", with the game's video) a skill
// whose cast burst is its mode buff's [start_effect] (荒芜拉普兰德 S3's whitw2_m3_t[start_effect] →
// whitw2_skill_03_buff_start, the black wolves bursting out of her) has the game's own burst: no generic gold pillar and
// hex ring (render/fx/rings.js skill) over it — the start effect set only res.aura, so app.js still drew the gold burst.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');

test('a played [start_effect] counts as the cast\'s official burst', () => {
  assert.match(src, /if \(!resume\) \{ const g1 = this\.playFx\(view, doc, n, \{ def: 'foot', loop: false \}\); if \(g1\) \{ res\.aura = true; res\.burst = true; \} \}/);
  // and app.js keeps the generic burst out whenever the official one played
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /fx\.skill\(v, on, \{ noBurst: resume \|\| o\.burst \|\| custom, noAura: o\.aura \|\| custom \}\)/);
});

test('her S3 is such a skill: its mode\'s start effect, a one-shot prefab', { skip: !existsSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url)) }, () => {
  const b = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  const s3 = b.chars.char_1038_whitw2.modes.S3;
  assert.ok(s3.buffs.some(([k, n]) => k === 'whitw2_m3_t[start_effect]' && n === 'whitw2_skill_03_buff_start'));
  assert.equal((b.skills.skchr_whitw2_3.cast || []).length, 0, 'no cast effect of the skill itself: the start effect is its burst');
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/whitw2.json', import.meta.url), 'utf8'));
  assert.equal(doc.prefabs.whitw2_skill_03_buff_start.fx.loop, 0);
});
