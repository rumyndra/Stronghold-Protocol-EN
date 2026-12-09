// [CUSTOM 2026-12-04] (owner: "specter alter had some weird streaks coming from the bottom of screen") 归溟幽灵鲨 生而为一's
// 替身 glyph columns (ghost2_beidong_buff_01_boc#6 zifu: Stretched Billboard, length scale 5, rising): Unity stretches
// the quad along the velocity in the world, so the battle camera foreshortens it. Both particle paths take the screen
// length from the screen pixels a world unit along the travel spans (render/ofx/player.js _drawParticles, stream.js
// VS_PART — custom-ofx-stream.test.js checks they agree corner by corner), not from the camera-facing scale.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const has = (p) => fs.existsSync(new URL('../../' + p, import.meta.url));

test('stretched billboards: the length × the px of a world unit along the travel, in both paths', () => {
  assert.match(read('public/js/render/ofx/player.js'), /const along = dl < 1e-5 \? 0 : dl \/ 0\.05;\n\s+const len = \(sy \* \(pr\.m_LengthScale \?\? 2\) \+ spd \* \(pr\.m_VelocityScale \?\? 0\)\) \* along;/);
  assert.match(read('public/js/render/ofx/stream.js'), /float alongPx = \(dl < 1e-5 \|\| dn <= 0\.0\) \? 0\.0 : dl \/ 0\.05;\n\s+float len = \(sy \* lenScale \+ spd \* velScale\) \* alongPx;/);
});

test('installed: the 替身 glyph columns are stretched billboards rising (the case that showed it)', { skip: !has('public/assets/ofx/sk_ghost2.json') && 'no extracted effects' }, () => {
  const d = JSON.parse(read('public/assets/ofx/sk_ghost2.json'));
  const z = d.prefabs['ghost2_beidong_buff_01_boc#6'].nodes.find((n) => n.n === 'zifu');
  assert.equal(z.pr.m_RenderMode, 1);
  assert.equal(z.pr.m_LengthScale, 5);
});
