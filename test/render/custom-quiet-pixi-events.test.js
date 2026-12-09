// [CUSTOM 2026-11-29] (owner's phone trace while dragging: hitTestMoveRecursive 6 % of the main thread) PIXI's pointer
// features are off for every renderer and the field's stage is pruned: the game's input is its own DOM listeners
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quietPixiEvents } from '../../public/js/render/app/pixi.js';

test('every renderer made after it has PIXI move / click / wheel off', () => {
  class EventSystem {}
  EventSystem.defaultEventFeatures = { move: true, globalMove: true, click: true, wheel: true };
  const P = { EventSystem };
  assert.equal(quietPixiEvents(P), true);
  assert.deepEqual(EventSystem.defaultEventFeatures, { move: false, globalMove: false, click: false, wheel: false });
  assert.equal(quietPixiEvents(P), false);
  assert.equal(quietPixiEvents({}), false);
});

test('called on load, and the field stage takes no hit tests; no game code listens to PIXI events', () => {
  const pixi = readFileSync(new URL('../../public/js/render/app/pixi.js', import.meta.url), 'utf8');
  assert.equal((pixi.match(/quietPixiEvents\(globalThis\.PIXI\);/g) || []).length, 2);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /stage\.eventMode = 'none';\s*stage\.interactiveChildren = false;/);
  for (const f of ['render/app.js', 'render/units.js', 'ui/shopBar.js', 'render/dynIllust.js']) {
    const s = readFileSync(new URL(`../../public/js/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(s, /\.on\(['"](pointer|click|tap|mouse)/, f);
  }
});
