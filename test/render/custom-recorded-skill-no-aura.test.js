// [CUSTOM 2026-12-08] (owner: "Vendela s2 has generic hexagon?" — "Our standin must go") a skill the game's bindings
// record has neither the generic turning hex aura (render/fx/rings.js _aura) nor the generic gold activation burst
// (rings.js skill): the game draws only what the record names. 刺玫 S2 casts vendla_skill_02_start_01 and marks the
// protégé (vendla_skill_02_buff_01, `others`), nothing under her.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');

test('a recorded skill reports its burst and aura as the game\'s own (no generic pillar, ring or hex)', () => {
  // ([CUSTOM 2026-12-09] a deploy-time passive's view built mid-battle holds its INFINITY effects after: thenHold)
  assert.match(src, /\n      if \(sr\) \{ res\.burst = true; res\.aura = true; \}\n(?:      \/\/ .*\n      if \(opts\?\.thenHold\) this\.skill\(view, false, \{ held: true \}\);\n)?      return res;\n    \}\n    const back = view\.dir === 'UP'/);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /noBurst: resume \|\| o\.burst \|\| custom, noAura: o\.aura \|\| custom/);
});

test('刺玫 S2: a cast and the protégé\'s mark, no loop of her own', { skip: !existsSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url)) }, () => {
  const b = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  const s = b.skills.skchr_vendla_2;
  assert.deepEqual(s.cast.map((c) => c[1]), [['vendla_skill_02_start_01']]);
  assert.deepEqual(s.others, ['vendla_skill_02_buff_01']);
  for (const k of ['buffs', 'attach', 'aura', 'play']) assert.equal((s[k] || []).length, 0, k);
});
