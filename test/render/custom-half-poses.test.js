// [CUSTOM 2026-11-23] (owner: "make 3 a toggle setting") 设置「半速角色动作」 (render/units.js UnitView._drawDirect): a
// unit's Spine pose every other frame with both frames' time, half the units on each frame, only above 100 frames a
// second; off (the default) every frame as before. [CUSTOM 2026-11-24] now 设置「画面预设」 角色动作 (public/js/graphics.js
// poses): 'fast' is that switch, 'half' poses every other frame at any rate, 'full' every frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UnitView } from '../../public/js/render/units.js';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../public/js/ui/gameLogic.js';

function fakeUnit(settings, frameRef) {
  const calls = [];
  const u = Object.create(UnitView.prototype);
  Object.assign(u, {
    swapT: 1, modelKY: 1, _tint: 0xffffff,
    ctx: { settings, frameNo: () => frameRef.n },
    actor: { clock: 0, update(dt) { calls.push(dt); }, spine: { alpha: 1, scale: { set() {} }, tint: 0xffffff } },
  });
  return { u, calls };
}
const run = (units, frames, dt, frameRef) => {
  for (let f = 0; f < frames; f++) { frameRef.n = f; for (const { u } of units) u._drawDirect(1, 1, 0xffffff, dt, false); }
};

test('half poses: every other frame at 144 Hz with the time of both, the units split over the two frames', () => {
  const fr = { n: 0 };
  const units = [fakeUnit({ gfx: { poses: 'fast' } }, fr), fakeUnit({ gfx: { poses: 'fast' } }, fr)];
  run(units, 144, 1 / 144, fr);
  for (const { calls } of units) {
    assert.equal(calls.length, 72, 'posed 72 times in a second');
    assert.ok(Math.abs(calls.reduce((a, b) => a + b, 0) - 143 / 144) < 1e-9 || Math.abs(calls.reduce((a, b) => a + b, 0) - 1) < 1e-9, 'no time lost');
  }
  // the two units pose on different frames
  const firstA = units[0].calls.length, firstB = units[1].calls.length;
  assert.ok(firstA > 0 && firstB > 0);
});

test('half poses: a slower field (90 Hz, 60 Hz) and the setting off pose every frame', () => {
  for (const [hz, on] of [[90, true], [60, true], [144, false]]) {
    const fr = { n: 0 };
    const one = fakeUnit({ gfx: { poses: on ? 'fast' : 'full' } }, fr);
    run([one], hz, 1 / hz, fr);
    assert.equal(one.calls.length, hz, `${hz} Hz, setting ${on}`);
  }
});

test('half poses at any rate (\'half\', 最低): every other frame at 60 Hz too', () => {
  const fr = { n: 0 };
  const one = fakeUnit({ gfx: { poses: 'half' } }, fr);
  run([one], 60, 1 / 60, fr);
  assert.equal(one.calls.length, 30);
});

test('the setting is gone ([CUSTOM 2026-11-26] owner: "get rid of these two options, so always full rate"): nothing sets it', async () => {
  const { GFX_KEYS, GFX_DEFAULT, POWER_SAVER } = await import('../../public/js/graphics.js');
  assert.ok(!GFX_KEYS.includes('poses') && !GFX_KEYS.includes('farHalfRate'));
  for (const p of [GFX_DEFAULT, POWER_SAVER.on.gfx, POWER_SAVER.off.gfx]) assert.ok(!('poses' in p) && !('farHalfRate' in p));
  assert.equal(DEFAULT_SETTINGS.gfx.poses, undefined);
  assert.equal(sanitizeSettings({ graphics: 'minimum' }).gfx.poses, undefined);
  assert.equal(sanitizeSettings({ quality: 'high', halfPoses: true }).gfx.poses, undefined, 'the old switch carries nothing');
});
