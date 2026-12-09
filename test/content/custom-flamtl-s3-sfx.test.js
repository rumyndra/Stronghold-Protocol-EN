// [CUSTOM] (owner's report 2026-11-15: 焰尾 S3's sounds missing) 焰尾's abilities sign their banks by their place
// (tools/assets/unitsfx.py PLACE_SIGNED, MAIN_ABILITY): her normal attack is Default's `Attack` (attack.3 —
// p_atk_lightsword_n / p_imp_lightsword_n), her S3 slashes the S3 mode's (attack.1.3 — p_atk_lightsword_h /
// p_imp_lightsword_h); S1 keeps her normal attack's sounds beside its cast sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SFX = JSON.parse(readFileSync(path.join(ROOT, 'public/assets/audio/_unitsfx.json'), 'utf8'));

test('焰尾: normal attack, S1 and S3 sound tables', () => {
  const t = SFX.chars.char_420_flamtl;
  assert.match(t['0'].on[0][0], /p_atk_lightsword_n/);
  assert.match(t['0'].hit[0][0], /p_imp_lightsword_n/);
  assert.match(t['1'].on[0][0], /p_atk_lightsword_n/);
  assert.ok(t['1'].act);
  assert.match(t['3'].on[0][0], /p_atk_lightsword_h/);
  assert.match(t['3'].hit[0][0], /p_imp_lightsword_h/);
});
