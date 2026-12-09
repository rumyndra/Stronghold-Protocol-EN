// [CUSTOM 2026-11-26] (owner: "graphics preset move to top, affects resolution and fps limit as well now … 60fps in idle prep
// is also affected by presets") the presets and the three display values each one set — [CUSTOM 2026-12-06] (owner:
// "remove graphics preset") gone: 省电模式 packages what they cut, 渲染分辨率 and 帧率上限 are their own three steps
// (test/ui/custom-settings-1206.test.js). What is left to pin here: nothing of the presets remains.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../../public/js/graphics.js';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../public/js/ui/gameLogic/settings.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('no presets: no ids, no per-preset values, no patches; a profile on a preset loads with its values as they were', () => {
  for (const k of ['GFX_PRESET_IDS', 'GFX_PRESETS', 'GFX_PRESET_VIEW', 'GFX_VIEW_KEYS', 'viewOf', 'viewIsPreset', 'gfxPresetPatch', 'gfxViewPatch']) assert.equal(G[k], undefined, k);
  for (const k of ['graphics', 'gfxCustom', 'gfxCustomView']) assert.equal(Object.hasOwn(DEFAULT_SETTINGS, k), false, k);
  // 平衡 on a phone: 75 %, 60, the idle 60 — the same picture, now as 省电模式 on
  const s = sanitizeSettings({ graphics: 'medium', resolution: 0.75, fpsCap: 60, prepIdleHalf: true }, true);
  assert.deepEqual([s.powerSaver, s.resolution, s.fpsCap, s.prepIdleHalf, s.graphics], [true, 0.75, 60, true, undefined]);
  // 完整 on a desktop: native, the screen's rate, no idle 60 — 省电模式 off
  const d = sanitizeSettings({ graphics: 'maximum', resolution: 1, fpsCap: 0, prepIdleHalf: false }, false);
  assert.deepEqual([d.powerSaver, d.resolution, d.fpsCap, d.prepIdleHalf], [false, 1, 0, false]);
  const ui = read('public/js/ui/settings.js');
  assert.doesNotMatch(ui, /function GraphicsSection|GFX_PRESET_LABELS|testid="gfx-preset"/);
});
