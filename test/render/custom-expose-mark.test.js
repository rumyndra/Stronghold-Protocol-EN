// [CUSTOM 2026-12-06] (owner: "check if expose has a red mark animation for the exposed operator, remove ours and use
// theirs or if they dont have just remove the effect") 重装侦察兵 / 远眺's 暴露 (sim ab:exposed): their buff templates
// (enemy_tgshd_t, enemy_hummbd_t[expose]) put the DB buff weak[limit] on the operator, overrideEffectKey buff_weak[limit]
// — the game's looped head mark (effects/buff.ab) is drawn while it lasts; our reticle and 易伤 icon are gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_FX } from '../../public/js/render/ofx/battle.js';
import { statusIconKey } from '../../public/js/render/style.js';
import { FX_KINDS } from '../../public/js/render/fx/kinds.js';

test('暴露: the game\'s buff_weak[limit], no reticle, no icon of ours', () => {
  assert.equal(STATUS_FX['ab:exposed'], 'buff_weak[limit]');
  assert.equal(statusIconKey('ab:exposed'), null);
  assert.equal(FX_KINDS.expose.a, 'none');
});
