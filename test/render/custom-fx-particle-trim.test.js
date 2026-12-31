// [CUSTOM 2026-12-31] (owner: "what tricks can we do to optimize it better, generate less heat and use less battery while
// maintaining quality and performance" → "yes, fix") the field's own particle containers draw only up to their last live
// particle: a freed one stays in the container as a zero-size transparent quad (particles.js _freeParticle) and Pixi's
// ParticleRenderer drew and uploaded every child — ~128 KB a frame for the two containers in a bench fight with none
// live. A container with no live particle is not drawn; one with some draws its children up to the last visible one, in
// their order; a particle born later in the frame draws that frame (the whole container).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trimmed, liveEnd, PC_BATCH } from '../../public/js/render/fx/system.js';

function pc(vis) {
  const drawn = [];
  const c = {
    children: vis.map((v, i) => ({ id: i, visible: v })), renderable: true,
    render() { drawn.push(this.children.map((x) => x.id)); },
  };
  trimmed(c);
  return { c, drawn };
}

test('no live particle: not drawn at all', () => {
  const { c } = pc([false, false, false]);
  liveEnd(c);
  assert.equal(c.renderable, false);
});

test('some live: the children up to the last visible one, in order; the array itself untouched', () => {
  const { c, drawn } = pc([false, true, false, true, false, false]);
  const arr = c.children;
  liveEnd(c);
  assert.equal(c.renderable, true);
  c.render({});
  assert.deepEqual(drawn[0], [0, 1, 2, 3]);
  assert.equal(c.children, arr, 'restored after the draw');
  assert.equal(arr.length, 6);
});

test('all live, or before the first liveEnd: everything', () => {
  const a = pc([true, true]);
  liveEnd(a.c);
  a.c.render({});
  assert.deepEqual(a.drawn[0], [0, 1]);
  const b = pc([false, true]);
  b.c.render({});
  assert.deepEqual(b.drawn[0], [0, 1]);
});

test('batches of PC_BATCH; a particle born after liveEnd opens the whole container for the frame', () => {
  assert.equal(PC_BATCH, 128);
  const src = readFileSync(new URL('../../public/js/render/fx/particles.js', import.meta.url), 'utf8');
  assert.match(src, /pc\.renderable = true; pc\._spEnd = Infinity;/);
  const sys = readFileSync(new URL('../../public/js/render/fx/system.js', import.meta.url), 'utf8');
  assert.match(sys, /this\._updateParticles\(dt\);\n\s*liveEnd\(this\.addPc\); liveEnd\(this\.normPc\);/);
});
