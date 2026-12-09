// [CUSTOM 2026-11-28] (owner: "her s3 effect isn't correctly placed") 余's 春日 outfit swaps her S3 fire wall and buff
// for prefabs saved off their origin (yu_skill3_range_01_r_nian#12 6 tiles along x, yu_skill3_range_01_nian#12 2,
// yu_skill3_buff_01_nian#12 −2); the game sets an effect's root position as it places it, so the outfit's root takes the
// operator's (ofx/battle.js placedLike, in _skinDoc), and the wall's pieces are laid with dropRoot (firewall).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { OfxBattle, placedLike } from '../../public/js/render/ofx/battle.js';

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('an outfit prefab saved off its origin takes the operator prefab\'s root position; one the operator also offsets keeps its own', () => {
  const off = { nodes: [{ p: -1, t: [6, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }, { p: 0, t: [0, 1, 0] }], fx: { loop: 1 } };
  const zero = { nodes: [{ p: -1, t: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] }] };
  const out = placedLike(off, zero);
  assert.deepEqual(out.nodes[0].t, [0, 0, 0]);
  assert.equal(out.nodes[1], off.nodes[1], 'the children as they are');
  assert.equal(out.fx, off.fx);
  assert.deepEqual(off.nodes[0].t, [6, 0, 0], 'the document\'s prefab untouched');
  const both = { nodes: [{ p: -1, t: [0, 0, 1] }] };
  assert.equal(placedLike(off, both), off, 'the operator\'s own effect is built on its root position: kept');
  assert.equal(placedLike(off, null), off, 'no operator counterpart: kept');
  assert.equal(placedLike(zero, zero), zero);
  assert.equal(placedLike(null, zero), null);
});

test('余 春日: her S3 pieces and buff in the outfit document sit at the origin, as the base ones', { skip: !existsSync(new URL('../../public/assets/ofx/sk_yu.json', import.meta.url)) && 'no sk_yu' }, () => {
  const base = JSON.parse(read('public/assets/ofx/yu.json'));
  base.key = 'yu';
  const sk = JSON.parse(read('public/assets/ofx/sk_yu.json'));
  const map = JSON.parse(read('data/local-assets.json')).chars.char_2026_yu.skins['char_2026_yu@nian#12'].fx.effects;
  const docs = new Map([['yu', base], ['sk_yu', sk]]);
  const self = { lib: { docs, load() {} } };
  const view = { info: { skin: 'char_2026_yu@nian#12', spine: 'char_2026_yu' } };
  const doc = OfxBattle.prototype._skinDoc.call(self, view, base, map);
  for (const n of ['yu_skill3_buff_01', 'yu_skill3_range_01', 'yu_skill3_range_01_r', 'yu_skill3_range_01_l', 'yu_skill3_range_01_r_end']) {
    const pf = doc.prefabs[n];
    assert.ok(pf && pf !== base.prefabs[n], `${n} swapped`);
    assert.deepEqual(pf.nodes[0].t, [0, 0, 0], n);
  }
  // the wall's pieces are found by the outfit's own names too (its root's gridp)
  assert.deepEqual(doc.prefabs['yu_skill3_range_01_r_nian#12'].nodes[0].t, [0, 0, 0]);
  assert.match(read('public/js/render/ofx/battle.js'), /frame: 'map', stand: true, loop: true, dropRoot: true, depth: this\._depthAt\(c \+ dx, r \+ dy, 0\.005\)/);
});
