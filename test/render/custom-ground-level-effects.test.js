// [CUSTOM 2026-12-19] (owner: "never cut, stay flat. however, the effects should stay flat on ground level, never raised or
// lowered based on tile height. The dashed lines range tiles should operator similarly. Never raised by the tile's height,
// always stay flat on ground level, and always visible over the tile") — 安洁莉娜's outfit S3 andi cut off abruptly, 铃兰
// S3's range ring cut by raised tiles: an operator's ground effects lie on the ground level (z 0) and only what is under
// the floor is hidden; the striped range tiles lie on the ground level and draw over the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (f) => readFileSync(new URL('../../public/js/render/' + f, import.meta.url), 'utf8');

test('the effects\' ground test is the ground level, not the tile\'s top', () => {
  const p = src('ofx/player.js');
  assert.match(p, /float g = 0\.0;\n\s*if \(vC2\.z - g < -0\.01\) discard;/);
  assert.doesNotMatch(p, /vec4 gt = texture2D\(uGround/, 'no tile height read');
});

test('a ground spawn (and the range picks) on the ground level; following keeps it there', () => {
  const b = src('ofx/battle.js');
  assert.match(b, /z: atHeight \? view\.hover \|\| 0 : 0, frame: 'map', rot, flip: mirror, loop: o\.loop, rotY: o\.rotY, dropRootZ: true, groundLevel: true/);
  assert.match(b, /this\.player\.play\(key, p\.name, \{ x: view\.x, y: view\.y, z: 0, frame: 'map', rot, loop: p\.loopy \}\)/);
  const p = src('ofx/player.js');
  assert.match(p, /const z = this\.opts\.groundLevel \? \(this\.opts\.ground \? 0 : \(f\.hover \|\| 0\) \+ lift\)/);
});

test('the striped range tiles: ground level on both boards, no depth test on the 3D one', () => {
  const s = src('board3d/scene.js');
  assert.match(s, /const z = \(st\.stripes \? 0 : this\._surfaceZ\(r, c, Number\.isFinite\(h\) \? h : 0\)\) \+ lift;/);
  assert.match(s, /depthTest: !flat/);
  assert.match(src('tiles.js'), /const h = style\.stripes \? 0 : this\.highlightAt\(r, c\);/);
});
