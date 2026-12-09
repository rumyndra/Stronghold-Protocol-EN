// test/ui/ammo-count.test.js — 设置「显示弹药与能量数量」 (0.3.1, §34.3): one switch for the old 「弹药数量」
// (PR #552 by @IceCodeNew, 0.2.6, DESIGN §31.9) and 「秘术师能量」. Off by default. A saved `ammoCount: true` migrates
// on. The dialog, every language pack, the field view and the diagnostics line. What the renderer draws:
// test/render/hud-readouts.test.js. Migration from `mysticEnergy` alone: test/ui/mystic-energy.test.js.
// Run: node --test test/ui/ammo-count.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../public/js/ui/gameLogic.js';
import { buildDiagnostics } from '../../public/js/diag.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const LABEL = '显示弹药与能量数量';
const HINT = '弹药类技能开启时，在弹药条下方显示剩余弹药 / 总弹药数（如 13/14）；秘术师的血条下方显示储存的攻击能量 / 上限（如 2/3）。官方界面没有这些数字。';

test('the field view and the unit bars read the merged setting, not the old keys', () => {
  const app = read('public/js/render/app.js');
  assert.match(app, /const settings = \{ damageNumbers: true, officialDamageNumbers: false, ammoEnergyCount: false, gfx: GFX_DEFAULT, resolution: 1, \.\.\.\(opts\.settings \|\| \{\}\) \};/);
  assert.match(app, /if \(typeof s\.ammoEnergyCount === 'boolean'\) settings\.ammoEnergyCount = s\.ammoEnergyCount;/);
  assert.equal(/ammoCount|mysticEnergy/.test(app), false);
  const units = read('public/js/render/units.js');
  assert.match(units, /this\._updateAmmoCount\(showSp && !!ammo && this\.ctx\.settings\?\.ammoEnergyCount === true, x0 \+ bw \/ 2, rowsTop, s\)/);
  assert.equal(/settings\?\.ammoCount|settings\?\.mysticEnergy/.test(units), false);
  // the simplified board draws no ammo bar (its SP bar is the tuple's SP), so it has nothing to count under
  assert.doesNotMatch(read('public/js/ui/fallbackField.js'), /ammo/);
});

test('the diagnostics name the merged option when it is on', () => {
  const state = { me: {}, room: null, match: { public: null, battle: null }, connection: { status: 'online' } };
  const line = (settings) => buildDiagnostics({ state, env: {}, settings }).split('\n').find((l) => l.startsWith('settings:'));
  assert.equal(line({ quality: 'high', damageNumbers: true, ammoEnergyCount: true }), 'settings: quality high | damage numbers | ammo and energy counts');
  assert.equal(line({ quality: 'high', damageNumbers: true, ammoEnergyCount: false }), 'settings: quality high | damage numbers');
  assert.equal(line({ quality: 'high', damageNumbers: true, ammoCount: true }), 'settings: quality high | damage numbers', 'a raw old key is not a reader');
});
