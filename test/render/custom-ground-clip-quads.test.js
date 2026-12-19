// [CUSTOM 2026-12-07] (owner: "passenger s3 border looks off grid" — "okay") a flat quad of a map-frame effect whose material
// depth-tests (异客 S3's pasngr_skill_03_range `biankuang`, ZTest LEqual) is hidden where it runs under a raised tile, as
// the map-frame meshes are (render/ofx/player.js _drawParticles clipQ, FS uClip): its corners carry their board points.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');

test('flat map-frame quads of a depth-tested material are clipped by the board under them', () => {
  assert.match(src, /const clipQ = mode !== 4 && mode !== 1 && \(mode === 2 \|\| mode === 3 \|\| align === 1 \|\| align === 2\) && !!st\.mat && this\._meshClips\(st, b\);/);
  assert.match(src, /b\.uniforms\.uClip = clipQ \? 1 : 0;/);
  assert.match(src, /_qw\[q \* 3\] = _v\[0\] \+ ox; _qw\[q \* 3 \+ 1\] = _v\[1\] \+ oy; _qw\[q \* 3 \+ 2\] = _v\[2\] \+ oz;/);
  // ([CUSTOM 2026-12-19] the board point's height is turned for the ground test only on the clipped quads; a quad
  // over a tile wide is drawn as a grid of cells, each with its own board point: _quadGrid)
  assert.match(src, /if \(clipQ\) for \(let q = 0; q < 4; q\+\+\) _qw\[q \* 3 \+ 2\] = -_qw\[q \* 3 \+ 2\];/);
  assert.match(src, /if \(quadCells\(_qw\) > 1\) \{ this\._quadGrid\(b, cam, _qw, u0, v0, u1, v1, _c, useCustom, clipQ\); continue; \}/);
  assert.match(src, /if \(clipQ && qi >= 0\) for \(let q = 0; q < 4; q\+\+\)/);
  // the border is such a quad: local-aligned, its material depth-tested
  const doc = (() => { try { return JSON.parse(readFileSync(new URL('../../public/assets/ofx/pasngr.json', import.meta.url), 'utf8')); } catch { return null; } })();
  if (!doc) return;   // (no extracted assets here)
  const n = doc.prefabs.pasngr_skill_03_range.nodes.find((x) => x.n === 'biankuang');
  assert.equal(n.pr.m_RenderAlignment, 2);
  assert.equal(doc.mats[n.pr.mats[0]].f._ZTest, 4);
});

// [CUSTOM 2026-12-08] (owner: "Civilight eterna 's s3, the orbiting birds, are flickering sometimes … when it flew past the
// blue box … the tiles with height") a STRETCHED particle is never ground-clipped: its branch writes no board points, so
// with the test on it was cut by stale ones — 魔王's epoque#50 S3 birds blinked out over raised tiles, boxes and models.
test('a stretched particle is not ground-clipped (its branch writes no board points)', () => {
  // the stretched branch ends before the corners' board points are written
  const i1 = src.indexOf('if (mode === 1) {', src.indexOf('const clipQ = '));
  const i2 = src.indexOf('if (clipQ && qi >= 0)', i1);
  const branch = src.slice(i1, src.indexOf('// view-aligned billboard', i1));
  assert.ok(i1 > 0 && i2 > i1);
  assert.ok(branch.indexOf('continue;') < branch.indexOf('_qw['), 'the stretched quads continue before any _qw write');
  const doc = (() => { try { return JSON.parse(readFileSync(new URL('../../public/assets/ofx/sk_cetsyr.json', import.meta.url), 'utf8')); } catch { return null; } })();
  if (!doc) return;
  // the birds: stretched (freeform), Local-aligned, a depth-tested material — the case the guard leaves out
  const nodes = doc.prefabs['cetsyr_skill_03_buff_range_01_epoque#50'].nodes;
  const birds = nodes.filter((x, i) => x.n === 'flower' && nodes[x.p]?.n === 'rotation');
  assert.equal(birds.length, 3);
  for (const n of birds) {
    assert.equal(n.pr.m_RenderMode, 1);
    assert.equal(n.pr.m_RenderAlignment, 2);
    assert.equal(doc.mats[n.pr.mats[0]].f._ZTest, 4);
  }
});
