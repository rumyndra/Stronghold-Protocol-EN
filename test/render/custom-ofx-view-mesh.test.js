// [CUSTOM 2026-12-06] (owner: "mountain's normal attacks have a thing very high above him, using outfit") a mesh particle
// of a View-aligned renderer (m_RenderAlignment 0) faces the camera plane, as Unity draws it: its frame is the camera's
// axes (x mirrored with the owner), not the system's — 山's Dark Cloud hit `lang` (a wave mesh at size 100 turned so its
// x runs up) stood 5 tiles tall above his target (render/ofx/player.js _instFrame / _meshParticle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Camera } from '../../public/js/render/projection.js';
import { OfxInstance } from '../../public/js/render/ofx/player.js';
import { mat4, compose } from '../../public/js/render/ofx/core.js';

test('a View-aligned mesh particle: the camera\'s right, up and forward whatever the system\'s turn; mirrored x with the owner', () => {
  const W = compose(mat4(), [3, 4, 0], [-0.6113, -0.3553, -0.6113, -0.3553], [1, 1, 1]);
  const me = {}, b = { instG: { data: new Float32Array(28) }, inst: () => 0 };
  const cam = new Camera({ tx: 5, ty: 9.5, tz: 0, tilt: 30, dist: 13, scale: 107, cx: 900, cy: 600 });
  OfxInstance.prototype._testCam.call(me, cam);
  for (const fl of [1, -1]) {
    OfxInstance.prototype._instFrame.call(me, W, true, fl);
    // a mesh vertex 1 along x, then 1 along y: where the instance puts it from the particle at `pos`
    const pos = [3, 4, 0];
    OfxInstance.prototype._meshInstance.call(me, b, pos, { r: [0, 0, 0] }, [1, 1, 1], 1, [1, 1, 1, 1], 0, 0, 1, 1, false, null);
    const I = b.instG.data;
    const at = (v) => { const d = I[8] * v[0] + I[9] * v[1] + I[10] * v[2] + I[11]; return [cam.cx + (I[0] * v[0] + I[1] * v[1] + I[2] * v[2] + I[3]) / d, cam.cy + (I[4] * v[0] + I[5] * v[1] + I[6] * v[2] + I[7]) / d]; };
    const o = at([0, 0, 0]), x = at([1, 0, 0]), y = at([0, 1, 0]);
    assert.ok(Math.sign(x[0] - o[0]) === fl && Math.abs(x[1] - o[1]) < 1e-3, `x along the screen's ${fl > 0 ? 'right' : 'left'}`);
    assert.ok(y[1] < o[1] && Math.abs(y[0] - o[0]) < 1e-3, 'y up the screen');
  }
});

test('the draw gives View alignment to every mesh-mode system, both paths', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  assert.match(src, /if \(mode === 4 && mesh\) this\._instFrame\(W, !prep\.world \|\| st_alignLocal\(prep\), align === 0 \? flipSign : 0\);/);
  assert.match(src, /const x = _v2\[0\], y = _v2\[1\], z = _v2\[2\], D = _wd;/);
});
