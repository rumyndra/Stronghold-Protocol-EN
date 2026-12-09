// [CUSTOM 2026-11-26] (owner: "I want enemies animating half rate in prep, but when the enemy preview button is clicked, that
// limit is lifted … Far units half rate needs to be removed from the project entirely") 设置「画面预设」 待战敌人半速
// (penHalfRate): the upcoming wave's enemies animate every 2nd frame, every frame while the enemy preview camera looks at
// them; the old far-units half rate is gone
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GFX_FEATURES, GFX_DEFAULT, GFX_KEYS, sanitizeGraphics } from '../../public/js/graphics.js';

const read = (f) => readFileSync(new URL(`../../public/js/${f}`, import.meta.url), 'utf8');

// [CUSTOM 2026-11-30] (owner: "remove … waiting enemies half rate") no longer a setting: always half rate (its default)
test('the option is gone: the pen always at half rate', () => {
  assert.ok(!GFX_KEYS.includes('penHalfRate'));
  assert.equal(GFX_FEATURES.penHalfRate, undefined);
  assert.equal(GFX_DEFAULT.penHalfRate, undefined);
  assert.equal(sanitizeGraphics({ gfx: { penHalfRate: true } }).gfx.penHalfRate, undefined, 'a saved one is dropped');
  assert.doesNotMatch(read('ui/settings.js'), /key: 'penHalfRate'/);
});

test('the pen\'s figures: every 2nd frame unless the preview camera looks at them', () => {
  const units = read('render/units.js');
  assert.match(units, /if \(this\.lodIdle && !this\.ctx\.penFocus\?\.\(\)\) \{/);
  assert.match(units, /if \(this\.ctx\.tiledGpu && !\(interval > 0\)\) halfPose = true;\s*else interval = Math\.max\(interval, 2\);/);
  assert.match(read('render/app.js'), /penFocus: \(\) => viewKind\(camKind, camOpts\) === 'pen',/);
});

test('the far-units half rate is gone everywhere', () => {
  assert.ok(!GFX_KEYS.includes('farHalfRate'));
  for (const f of ['render/units.js', 'graphics.js', 'ui/settings.js', 'render/app.js']) assert.doesNotMatch(read(f), /farHalfRate|远处单位/, f);
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) {
    const pack = JSON.parse(readFileSync(new URL(`../../public/i18n/${lang}.json`, import.meta.url), 'utf8'));
    assert.equal(pack['远处单位动作'], undefined, lang);
    assert.ok(pack['待战敌人半速'], lang);
  }
});

// [CUSTOM 2026-11-29] (owner's phone: snapshots off 66–95 fps vs on 50–70) the pen's figures posed every other frame drawn
// directly; [CUSTOM 2026-11-30] (owner: "remove snapshots") no snapshots on any device
test('no snapshots; the pen half rate posed directly', () => {
  const app = read('render/app.js');
  assert.match(app, /const tiledGpu = apple \|\| mobile;/);
  assert.match(app, /function pickImpostorInterval\(\) \{[\s\S]*?return 0;\n  \}/);
  assert.match(app, /impostorInterval: \(\) => impInterval,\s*tiledGpu,/);
  const units = read('render/units.js');
  assert.match(units, /this\._drawDirect\(sc, flip, tint, animDt, held, false, halfPose\);/);
  assert.match(units, /const every = !halfPose && /);
});
