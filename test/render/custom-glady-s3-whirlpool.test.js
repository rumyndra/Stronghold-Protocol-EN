// [CUSTOM] (owner's report 2026-11-13: "Gladiia s3 should have textures on the whirlpool but ours is just pure white")
// 歌蕾蒂娅 S3's 'tornado' plays projectile_chr_glady_s3_2's reached effects (glady_skill_03_range / _02, looping) at the
// point for the skill's duration, instead of the generic white zone; its pulses draw nothing while it spins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('the whirlpool: both reached effects, looping, stopped at the end; pulses covered meanwhile', () => {
  const played = [], pending = [];
  const self = {
    enabled: true, pending,
    proj: { projectile_chr_glady_s3_2: { reached: ['glady_skill_03_range', 'glady_skill_03_range_02'] } },
    _doc: () => ({ key: 'glady', prefabs: { glady_skill_03_range: {}, glady_skill_03_range_02: {} } }),
    _spot: (x, y) => ({ x, y }),
    playFx(v, doc, n, c) { const g = { n, c, stopped: false, stop() { this.stopped = true; } }; played.push(g); return g; },
  };
  const view = { id: 7, info: { spine: 'char_474_glady' } };
  const t = OfxBattle.prototype.gladyTornado;
  assert.equal(t.call(self, view, 'tornado', 3, 4, { duration: 10 }), true);
  assert.deepEqual(played.map((g) => [g.n, g.c.loop]), [['glady_skill_03_range', true], ['glady_skill_03_range_02', true]]);
  assert.equal(t.call(self, view, 'tornadoPulse', 3, 4, {}), true, 'pulse covered');
  assert.equal(pending[0].t, 10);
  pending[0].fn();
  assert.ok(played.every((g) => g.stopped));
  assert.equal(t.call(self, view, 'tornadoPulse', 3, 4, {}), false, 'after: nothing to cover');
  assert.equal(t.call(self, { id: 8, info: { spine: 'char_293_thorns' } }, 'tornado', 0, 0, {}), false, 'only hers');
});

test('app.js routes tornado / tornadoPulse to it before the generic fx', () => {
  const src = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  const i = src.indexOf('ofx.gladyTornado?.('), j = src.indexOf('fx.simFx(e[1]');
  assert.ok(i > 0 && j > i);
});
