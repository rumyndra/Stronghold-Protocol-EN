// [CUSTOM 2026-12-16] (owner, Samsung A34: "lets try lower resolution tilt only, since with 75% resolution i can see fps
// increase") the tilt's frames draw the board at LOW_RES_MOVE of its size and stretch it over the canvas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOW_RES_MOVE } from '../../public/js/render/board3d/scene.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('the tilt draws the board at 75 %, only while the side-by turn runs and the camera moves', () => {
  assert.equal(LOW_RES_MOVE, 0.75);
  const app = read('public/js/render/app.js');
  assert.match(app, /board3d\.lowResMove = sideBy\.k !== sideBy\.to;\s*\n\s*if \(board3d\.lost\)/);
  const scene = read('public/js/render/board3d/scene.js');
  // (a smoothed whole frame stays the still frames' path; a camera move without the tilt draws as before)
  assert.match(scene, /if \(this\.opts\.fxaa !== false && !this\._camMoved\) this\._drawWholeSmoothed\(cache, W, H\);\s*\n\s*else if \(this\._camMoved && this\.lowResMove\) this\._drawWholeLowRes\(cache, W, H\);\s*\n\s*else R\.render\(this\.scene, C\);/);
  // drawn into the lower left of `frame`, stretched with linear filtering, the viewport put back
  assert.match(scene, /const w = Math\.max\(1, Math\.round\(W \* LOW_RES_MOVE\)\), h = Math\.max\(1, Math\.round\(H \* LOW_RES_MOVE\)\);/);
  assert.match(scene, /F\.viewport\.set\(0, 0, w, h\);/);
  assert.match(scene, /vec2 uv = min\(gl_FragCoord\.xy \/ uOut \* uSub, uMax\); outColor = texture\(tColor, uv\);/);
  assert.match(scene, /F\.viewport\.set\(0, 0, F\.width, F\.height\);\s*\n\s*\}/);
});
