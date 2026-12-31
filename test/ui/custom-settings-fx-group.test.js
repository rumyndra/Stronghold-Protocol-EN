// [CUSTOM 2026-11-26] (owner: "have a section for effects under official effects toggle …") — [CUSTOM 2026-12-06] (owner:
// "remove the official effects toggle, and all fallback effect and particle settings from the game") the switch and the
// fallback rows gone: the two official rows remain
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const ui = read('public/js/ui/settings.js');

// [CUSTOM 2026-12-06] (owner: "package … fade extras stacking, effect resolution half … into one toggle named "Power Saver"")
// the two official rows went into 省电模式: no effects rows at all (was: the two official ones, shown with official effects
// on the server; before that a 官方特效 switch with fallback rows)
test('no effects rows: the two official ones follow 省电模式; no 官方特效 switch, no fallback rows', () => {
  assert.doesNotMatch(ui, /GFX_FX_ROWS|GFX_ROWS|fxOk|fxRowState|N_\('(后备特效细节|后备特效粒子上限|官方特效|官方特效叠加|官方特效分辨率)'\)/);
  assert.doesNotMatch(ui, /key: '(officialFx|fxStacking|halfFx|effectDetail|particleCap)'/);
  assert.doesNotMatch(ui, /set-gfx__head|画面特效|set-gfx__fx|set-gfx__features/);
  const gfx = read('public/js/graphics.js');
  for (const k of ['officialFx', 'effectDetail', 'particleCap']) assert.doesNotMatch(gfx, new RegExp(`^  ${k}: Object\\.freeze`, 'm'));
  // ([CUSTOM 2026-12-31] + animHalf, the half rate)
  assert.match(gfx, /on: P\(\{ gfx: P\(\{ boardAnim: 'smooth', boardCache: true, fxStacking: true, halfFx: false, animHalf: true \}\), prepIdleHalf: true \}\),/);
  assert.match(gfx, /off: P\(\{ gfx: P\(\{ boardAnim: 'full', boardCache: false, fxStacking: false, halfFx: false, animHalf: false \}\), prepIdleHalf: false \}\),/);
  assert.match(gfx, /export const PARTICLE_CAP_MAX = 4000;/);
  const parts = read('public/js/render/fx/particles.js');
  assert.match(parts, /get quality\(\) \{ return 'high'; \}/);
  assert.match(parts, /get maxParticles\(\) \{ return PARTICLE_CAP_MAX; \}/);
  const app = read('public/js/render/app.js');
  assert.match(app, /ofx\.enabled = true;/);
  assert.doesNotMatch(app, /\.officialFx !== false/);
});

// ([CUSTOM 2026-12-06] the greyed-out rows went with the segmented graphics rows: nothing in the dialog is disabled that way)
test('no greyed-out graphics rows any more', () => {
  assert.doesNotMatch(ui, /is-disabled|function SegRow/);
  assert.doesNotMatch(read('public/css/screens/game.css'), /\.set-gfx/);
});

test('the stale crowd-snapshot limit line is gone (快照 is its own row)', () => {
  assert.doesNotMatch(ui, /人群快照每 2–4 帧刷新一次/);
});
