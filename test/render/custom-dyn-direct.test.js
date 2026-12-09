// [CUSTOM 2026-11-29] (owner's phone: yellow frames in the frame meter with an animated outfit open) a lone animated
// illustration shows the shared renderer's own canvas — no drawImage copy of a WebGL canvas each frame (a GPU stall on
// a tiled GPU); two or more mounted copy as before
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/render/dynIllust.js', import.meta.url), 'utf8');

test('direct while it is the only one mounted', () => {
  assert.match(src, /setDirect\(s\.list\.size === 1\);/);
  assert.match(src, /if \(direct\) \{ if \(r\.width !== view\.pw \|\| r\.height !== view\.ph\) r\.resize\(view\.pw, view\.ph\); \}/);
});

test('the copy only when not direct', () => {
  assert.match(src, /if \(!direct\) \{\s*ctx\.clearRect\(0, 0, view\.pw, view\.ph\);\s*ctx\.drawImage\(r\.view,/);
});

test('one owner of the renderer canvas; handed back on dispose', () => {
  assert.match(src, /if \(s\.direct && s\.direct !== inst\) s\.direct\.undirect\(\);/);
  assert.match(src, /dead = true;\s*setDirect\(false\);/);
  assert.match(src, /canvas\.style\.display = 'none';/);
  assert.match(src, /v\.style\.pointerEvents = interactive \? 'auto' : 'none';/);
});
