// [CUSTOM 2026-12-02] (owner: "l2d appear … jagged … if the mouth is like a thin black line parts of it would cut out")
// render/dynPma.js: the animated illustrations' atlas pages are mipmapped (the .atlas files say Linear,Linear: no
// mipmaps, and a ~2048 px illustration shown at a few hundred px skipped texels — thin lines broke up).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixPmaPages, DYN_MIPMAP } from '../../public/js/render/dynPma.js';

const PIXI = { MIPMAP_MODES: { OFF: 0, POW2: 1, ON: 2 }, SCALE_MODES: { NEAREST: 0, LINEAR: 1 }, ALPHA_MODES: { PMA: 2 } };
const page = () => ({ mipmap: 0, scaleMode: 1, updates: 0, update() { this.updates++; } });
const data = (pages) => ({ skins: [{ attachments: [{ a: { region: { texture: { baseTexture: pages[0] } } } }, { b: { region: { texture: { baseTexture: pages[1] } } }, c: { region: { texture: { baseTexture: pages[0] } } } }] }] });

test('every atlas page of an illustration is mipmapped once, sampled linearly; the switch leaves them as they were', async () => {
  const p = [page(), page()];
  await fixPmaPages(PIXI, data(p));
  assert.deepEqual(p.map((x) => [x.mipmap, x.scaleMode, x.updates]), [[2, 1, 1], [2, 1, 1]], 'ON (any size on WebGL 2), re-uploaded once');
  await fixPmaPages(PIXI, data(p));
  assert.deepEqual(p.map((x) => x.updates), [1, 1], 'once per page');
  DYN_MIPMAP.on = false;
  try {
    const q = [page(), page()];
    await fixPmaPages(PIXI, data(q));
    assert.deepEqual(q.map((x) => [x.mipmap, x.updates]), [[0, 0], [0, 0]]);
  } finally { DYN_MIPMAP.on = true; }
});
