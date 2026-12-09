// test/render/custom-stun-hold.test.js — [CUSTOM 2026-11-27] (owner: "Bubble kept looping her stun/down animation when the
// green elemental damage icon was recovering") a "Stun" clip that does not close (its last pose is not its first — 泡泡's is
// her collapse) plays once and holds; a seamless one loops (render/spine.js clipLoopsSeamlessly / SpineActor._enterStun).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clipLoopsSeamlessly, SEAM_FRAC } from '../../public/js/render/spine.js';

/** a one-bone skeleton whose clip moves the bone from y = 0 to y = `drop` over its duration */
function fakeData(clips) {
  const data = {
    height: 400,
    findAnimation: (n) => (n in clips ? {
      duration: 1,
      apply: (sk, t) => { sk.bones[0].y = clips[n] * t; },
    } : null),
  };
  class Skeleton {
    constructor(d) { this.data = d; this.bones = [{ y: 0, worldX: 0, worldY: 0 }]; }
    setToSetupPose() { this.bones[0].y = 0; }
    updateWorldTransform() { for (const b of this.bones) b.worldY = b.y; }
  }
  return { data, Skeleton };
}

test('a clip that ends where it starts loops; a collapse (last pose ≠ first) is held', () => {
  const { data, Skeleton } = fakeData({ Loop: 0, Fall: 129, Wobble: 8 });
  assert.equal(clipLoopsSeamlessly(data, Skeleton, 'Loop', 422), true);
  assert.equal(clipLoopsSeamlessly(data, Skeleton, 'Fall', 422), false, '泡泡: 129 units off over a 422-unit model');
  assert.equal(clipLoopsSeamlessly(data, Skeleton, 'Wobble', 422), true, 'a small seam (凯尔希 alter, 8 units) still loops');
  assert.equal(clipLoopsSeamlessly(data, Skeleton, 'Missing', 422), true, 'unknown: loops as before');
  assert.equal(clipLoopsSeamlessly(data, null, 'Fall', 422), false, 'cached per data and clip');
  assert.ok(SEAM_FRAC > 0 && SEAM_FRAC < 0.25);
});

test('the stun clip is played with that answer, and a form switch shows a held collapse at its end', () => {
  const src = readFileSync(new URL('../../public/js/render/spine.js', import.meta.url), 'utf8');
  assert.match(src, /const loops = this\._stunLoops\(s\.loop\);\n\s+if \(this\.has\(s\.begin\)\) \{ this\._play\(s\.begin, false\); this\._queue\(s\.loop, loops\); \}\n\s+else this\._play\(s\.loop, loops\);/);
  assert.match(src, /else this\._play\(name, false, \{ \.\.\.opts, start: this\.dur\(name\) \}\);/);
  // 泡泡's Stun is as long as her Die (0.867 s): the collapse the owner saw repeat
  const bubble = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8')).chars.char_381_bubble.spine.front;
  assert.equal(bubble.anims.stun.loop, 'Stun');
  assert.equal(bubble.animations.Stun, bubble.animations.Die);
});
