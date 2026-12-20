// [CUSTOM 2026-12-20] (owner: "when skadi starts first swing, theres a flicker of something. using the outfit") a clip
// blends into the next as the game's model says: its SkeletonDataAsset's defaultMix (0 on every model read) and its
// from / to table (tools/local-extract/extract.py spine_mix → render/spine.js applySpineMix); no blend of our own
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applySpineMix } from '../../public/js/render/spine.js';
import { localSpineEntry } from '../../public/js/assets.js';

const sd = () => ({ defaultMix: 9, pairs: [], setMix(a, b, t) { this.pairs.push([a, b, t]); } });

test('applySpineMix: no blend unless the model has one; its pairs set for the clips it has', () => {
  const a = sd();
  applySpineMix(a, { skel: 'x.skel' }, new Set(['Idle', 'Attack']));
  assert.equal(a.defaultMix, 0);
  assert.deepEqual(a.pairs, []);
  const b = sd();
  applySpineMix(b, { mix: { d: 0, p: [['Attack', 'Idle', 0.2], ['Idle', 'Attack', 0.2], ['Idle', 'Nope', 0.3]] } }, new Set(['Idle', 'Attack']));
  assert.equal(b.defaultMix, 0);
  assert.deepEqual(b.pairs, [['Attack', 'Idle', 0.2], ['Idle', 'Attack', 0.2]]);
});

test('spine.js gives no blend of its own; the extraction carries the model\'s on', () => {
  const src = readFileSync(new URL('../../public/js/render/spine.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /mix: 0\.\d/);
  assert.doesNotMatch(src, /defaultMix = 0\.\d/);
  const py = readFileSync(new URL('../../tools/local-extract/extract.py', import.meta.url), 'utf8');
  assert.match(py, /manifest\[sub\]\[skel_name\]\['mix'\] = mix/);
});

test('localSpineEntry carries the skeleton file\'s blends', () => {
  const local = { groups: { 'enemy/x': {
    'x.skel': { path: '/assets/local/enemy/x/x.skel', mix: { d: 0, p: [['Idle', 'Move', 0.1]] } },
    'x.atlas': { path: '/assets/local/enemy/x/x.atlas' }, 'x.png': { path: '/assets/local/enemy/x/x.png' } } } };
  const e = localSpineEntry({ group: 'enemy/x', skel: 'x.skel', atlas: 'x.atlas', textures: ['x.png'], anims: { idle: 'Idle' } }, local, null);
  assert.ok(e);
  assert.deepEqual(e.mix, { d: 0, p: [['Idle', 'Move', 0.1]] });
});
