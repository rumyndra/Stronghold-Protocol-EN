// [CUSTOM 2026-11-28] (owner: "update the extractor to include all relevant outfits … for the skins that you suspect would
// look or sound different from base skin, do a audit against game install code") the official outfits in battle and on the
// server: a summon reports its summoner's outfit, the served manifests, an outfit's effect swaps, mounts and shot mount.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unitInfo } from '../server/sim/snapshot.js';
import { renderInfo } from '../public/js/render/app/info.js';
import { mergeLocalChars } from '../server/plugins/artReferences.js';
import { rewriteManifest } from '../server/http/assetViews.js';
import { OfxBattle } from '../public/js/render/ofx/battle.js';

test('a summon\'s UnitInfo carries its summoner\'s outfit — only when the summoner wears one', () => {
  const stats = { s: { maxHp: 100, interval: 1 }, x: 1, y: 2, side: 'ally' };
  const owner = { id: 1, kind: 'op', defId: 'chess_a', def: { spine: 'char_248_mgllan', charId: 'char_248_mgllan' }, skin: 'char_248_mgllan@kitchen#1', ...stats };
  const drone = { id: 2, kind: 'token', defId: 'token_10005_mgllan_drone1', def: {}, ownerUnit: owner, skin: null, ...stats };
  const info = unitInfo(drone);
  assert.equal(info.skin, 'char_248_mgllan@kitchen#1');
  assert.equal(info.skinOf, 'char_248_mgllan');
  const ri = renderInfo(JSON.parse(JSON.stringify(info)));
  assert.equal(ri.skin, 'char_248_mgllan@kitchen#1');
  assert.equal(ri.skinOf, 'char_248_mgllan');
  // no outfit: the wire is what it was (no `skin`, no `skinOf` key at all)
  const plain = JSON.parse(JSON.stringify(unitInfo({ ...drone, ownerUnit: { ...owner, skin: null } })));
  assert.ok(!('skin' in plain) && !('skinOf' in plain));
  // an operator's own info never names skinOf
  assert.ok(!('skinOf' in JSON.parse(JSON.stringify(unitInfo(owner)))));
});

test('the served manifests: outfits merge into /data/assets.json once; a JSON-skeleton model is hashed as one model', () => {
  const skin = { name: 'x', illust: '/assets/local/char/skin/x.webp', dyn: { skel: '/assets/local/dyn/illust/x/x.json', atlas: '/assets/local/dyn/illust/x/x.atlas', textures: ['/assets/local/dyn/illust/x/x.webp'] } };
  const base = { chars: { char_1_a: { avatar: '/assets/a.png', skins: { 'char_1_a@p#1': { name: 'plugin' } } }, char_2_b: { avatar: '/assets/b.png' } } };
  const local = { groups: { 'char/art': {} }, chars: { char_1_a: { skins: { 'char_1_a@s#1': skin }, dynE2: skin.dyn }, char_2_b: { skins: { 'char_2_b@s#1': skin } } } };
  const merged = mergeLocalChars(base, local);
  assert.deepEqual(Object.keys(merged.chars.char_1_a.skins).sort(), ['char_1_a@p#1', 'char_1_a@s#1'], 'the install\'s outfits next to the base\'s');
  assert.equal(merged.chars.char_2_b.skins['char_2_b@s#1'], skin);
  assert.equal(merged.chars.char_1_a.avatar, '/assets/a.png');
  const index = { hashOf: (rel) => (rel.endsWith('.webp') && rel.includes('char/skin') ? 'a'.repeat(16) : null), modelHash: () => 'b'.repeat(16) };
  const view = rewriteManifest(merged, 'assets.json', index).doc;
  const d = view.chars.char_1_a.skins['char_1_a@s#1'].dyn;
  assert.equal(d.skel, `/assets/~${'b'.repeat(16)}/local/dyn/illust/x/x.json`);
  assert.equal(d.atlas, `/assets/~${'b'.repeat(16)}/local/dyn/illust/x/x.atlas`, 'the atlas under the skeleton\'s own hashed folder');
  assert.deepEqual(d.textures, [`/assets/~${'b'.repeat(16)}/local/dyn/illust/x/x.webp`]);
  // the local manifest's own view leaves the outfits out (the client reads them from assets.json)
  const lv = rewriteManifest(local, 'local-assets.json', index).doc;
  assert.deepEqual(lv.chars, { char_1_a: {}, char_2_b: {} });
  assert.ok(lv.groups['char/art']);
});

test('an outfit\'s effect document: swapped names point at the outfit\'s prefabs, everything else is the operator\'s', () => {
  const base = { v: 1, key: 'texas2', prefabs: { texas2_attack_01_hit: { nodes: [1] }, texas2_skill_01_start: { nodes: [2] }, texas2_buff: { nodes: [3] } }, mats: { m1: {} }, meshes: { q: {} }, clips: {} };
  const sk = { v: 1, key: 'sk_texas2', prefabs: { 'texas2_attack_01_hit_epoque#36': { nodes: [10], fx: { sub: ['texas2_sub_epoque#36'] } }, 'texas2_sub_epoque#36': { nodes: [11] }, 'texas2_own_hit_epoque#36': { nodes: [12] } }, mats: { m2: {} }, meshes: {}, clips: { c2: {} } };
  const docs = new Map([['texas2', base]]);
  const loads = [];
  const self = { lib: { docs, load: (k) => { loads.push(k); } } };
  const view = { info: { skin: 'char_1028_texas2@epoque#36', spine: 'char_1028_texas2' } };
  const map = { texas2_attack_01_hit: 'texas2_attack_01_hit_epoque#36', Common_Hit_01: 'texas2_own_hit_epoque#36', texas2_skill_01_start: 'texas2_missing_epoque#36', x: 'texas2_sub_epoque#36' };
  const call = () => OfxBattle.prototype._skinDoc.call(self, view, base, map);
  // not loaded yet: asked for, nothing to play with (as while the operator's own document loads)
  assert.equal(call(), null);
  assert.deepEqual(loads, ['sk_texas2']);
  docs.set('sk_texas2', sk);
  const doc = call();
  assert.equal(doc.key, 'texas2@char_1028_texas2@epoque#36');
  assert.equal(doc.prefabs.texas2_attack_01_hit, sk.prefabs['texas2_attack_01_hit_epoque#36'], 'the swap');
  assert.equal(doc.prefabs.common_hit_01, sk.prefabs['texas2_own_hit_epoque#36'], 'a common effect swapped for the outfit\'s own (names are lower case)');
  assert.equal(doc.prefabs['texas2_sub_epoque#36'], sk.prefabs['texas2_sub_epoque#36'], 'the outfit\'s prefabs under their own names (sub-effects)');
  assert.equal(doc.prefabs.texas2_skill_01_start, base.prefabs.texas2_skill_01_start, 'a swap the install lacks keeps the operator\'s effect');
  assert.equal(doc.prefabs.texas2_buff, base.prefabs.texas2_buff);
  assert.deepEqual(Object.keys(doc.mats).sort(), ['m1', 'm2']);
  assert.deepEqual(Object.keys(doc.clips), ['c2']);
  assert.equal(call(), doc, 'built once');
  assert.equal(docs.get('texas2'), base, 'the operator\'s own document is untouched');
  assert.deepEqual(Object.keys(base.prefabs), ['texas2_attack_01_hit', 'texas2_skill_01_start', 'texas2_buff']);
  // an install without the outfits' effects: the operator's document
  const docs2 = new Map([['texas2', base], ['sk_texas2', null]]);
  assert.equal(OfxBattle.prototype._skinDoc.call({ lib: { docs: docs2, load() {} } }, view, base, map), base);
});

test('an outfit\'s mounts replace the operator\'s per face; its shots leave from the outfit\'s fake muzzle', () => {
  const rec = { mounts: { front: { muzzle: 'F_Weapon', sp: ['A'], hit: [0, 1] }, back: { muzzle: 'B_Weapon' } } };
  const skin = { mounts: { front: { muzzle: 'F_Gun', sp: ['S0', 'S1'] } }, fx: { projectiles: [{ from: 'p', graphic: 'p_graphic', logic: 'p_logic', muzzle: 5, on: true }] } };
  const assets = { skinRecord: (c, s) => (c === 'char_1_a' && s === 'char_1_a@x#1' ? skin : null), tokenSkin: () => null };
  const self = Object.create(OfxBattle.prototype);
  self._rec = () => rec;
  const view = { info: { skin: 'char_1_a@x#1', spine: 'char_1_a', side: 'ally', kind: 'op' }, ctx: { assets } };
  const m = self._mounts(view);
  assert.deepEqual(m.front, { muzzle: 'F_Gun', sp: ['S0', 'S1'], hit: [0, 1] });
  assert.deepEqual(m.back, { muzzle: 'B_Weapon' });
  assert.equal(self._mounts(view), m, 'kept per view');
  assert.equal(self._shotMount(view), 'sp0', 'MountPointType 5 = SPECIAL_0');
  assert.equal(self._shotMount(view, 'sp3'), 'sp3', 'a mount the caller names wins');
  const plain = { info: { skin: null, spine: 'char_1_a', side: 'ally', kind: 'op' }, ctx: { assets } };
  assert.equal(self._mounts(plain), rec.mounts);
  assert.equal(self._shotMount(plain), 'muzzle');
  // an outfit this install has no record of: the operator's own
  const other = { info: { skin: 'char_1_a@y#2', spine: 'char_1_a', side: 'ally', kind: 'op' }, ctx: { assets } };
  assert.equal(self._mounts(other), rec.mounts);
});
