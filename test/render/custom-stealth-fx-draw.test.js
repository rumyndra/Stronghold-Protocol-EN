// [CUSTOM 2026-11-27] (owner: "Check if the newly implemented stealth effects from earlier are drawn correctly. Remember our
// models are drawn slightly larger") a stealth effect is held on its unit — it follows it and grows with our larger model
// (BONE_FX_SCALE = UNIT.modelScale / the game's 0.01 × 0.27) — whatever its installed prefab says (common_buff_micai_01 and
// zebra_buff_01 had come without their settings: the game's size, left behind by a moving unit), and its ColorModifier
// darkens the model while it plays (common_invisible: 0.502 grey — the official "dark" stealthed Siracusa operators).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle, STEALTH_TINT } from '../../public/js/render/ofx/battle.js';
import { MODEL_VS_GAME } from '../../public/js/render/style.js';
import { UF } from '../../shared/constants.js';
import { installFakePixi } from './fakepixi.js';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key: 'common', prefabs: { common_invisible: {}, common_buff_micai_01: {}, zebra_buff_01: {} } };
  Object.assign(o, {
    enabled: true, pending: [], statusFx: new Map(), bind: { chars: {}, enemies: {} },
    lib: { doc: () => doc, ready: () => true, load() {}, prepare() {} },
    _doc: () => doc, _docFor: () => doc, _key: () => 'archet',
    playFx: (view, d, name, opts) => { const g = { view, name, opts, stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}

test('every stealth effect is played held on its unit (follows it, model-sized), at its feet, looping', () => {
  const { o, played } = fake();
  const op = { id: 1, flags: UF.STEALTH, sfx: 'zebra_buff_01', info: { side: 'ally', spine: 'char_4024_zebra' } };
  o.stealthFx([op]);
  assert.equal(played.length, 1);
  // ([CUSTOM 2026-12-01] + stand: a ground-spawned one — the 排气格栅's veil — is drawn over its unit: custom-smog-veil.test.js)
  assert.deepEqual(played[0].opts, { def: 'foot', loop: true, atFeet: true, keepAlpha: true, hold: true, stand: true });
});

test('a held effect wraps our larger model: _placeFx follows the unit at BONE_FX_SCALE, also for a prefab without settings', () => {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { _flip: () => false, _before: () => () => 0, _pointZ: () => null, _bodyZ: (v, k) => (v.z || 0) + k });
  const view = { id: 1, x: 4, y: 10, z: 0, info: {} };
  const bare = { key: 'zebra', prefabs: { zebra_buff_01: {} } };   // (installed without its `fx`)
  const held = o._placeFx(view, bare, 'zebra_buff_01', { def: 'foot', loop: true, atFeet: true, hold: true });
  assert.equal(held.follow, view);
  assert.ok(Math.abs(held.scale - MODEL_VS_GAME) < 1e-9 && MODEL_VS_GAME > 1.15 && MODEL_VS_GAME < 1.16, `scale ${held.scale}`);
  const loose = o._placeFx(view, bare, 'zebra_buff_01', { def: 'foot', loop: true, atFeet: true });
  assert.equal(loose.follow, undefined, 'without c.hold such a prefab was left where it started');
  assert.equal(loose.scale, undefined, '… at the game\'s size');
  // common_buff_micai_01: the game spawns it at the HIT_POINT (spawn location 2) — at mid-body, lifted with the unit
  const micai = { key: 'common', prefabs: { common_buff_micai_01: { fx: { fin: 0.5, loc: 2, rot: 0, hold: 1, loop: 1 } } } };
  const m = o._placeFx(view, micai, 'common_buff_micai_01', { def: 'foot', loop: true, atFeet: true, hold: true });
  assert.equal(m.follow, view);
  assert.equal(m.z, 0.5);
  assert.equal(m.lift, 0.5);
});

test('the official prefab settings of the named stealth effects (read from effects/common.ab, zebra.ab)', () => {
  const ofx = (f) => JSON.parse(readFileSync(new URL(`../../public/assets/ofx/${f}.json`, import.meta.url), 'utf8'));
  let common = null, zebra = null;
  try { common = ofx('common'); zebra = ofx('zebra'); } catch { /* game assets not installed here */ }
  if (!common) return;
  assert.deepEqual(common.prefabs.common_invisible.fx, { fin: 0.5, loc: 1, rot: 1, hold: 1, loop: 1 });
  assert.deepEqual(common.prefabs.common_buff_micai_01.fx, { fin: 0.5, loc: 2, rot: 0, hold: 1, loop: 1 });
  assert.deepEqual(zebra.prefabs.zebra_buff_01.fx, { fin: 0.5, loc: 1, rot: 0, hold: 1, loop: 1 });
});

test('the ColorModifier tint: common_invisible darkens the model, micai / zebra do not; it is set as the effect starts', () => {
  // (ColorModifier _color [0.502, 0.502, 0.502, 0.894] in each of these prefabs: effects/common.ab, mantic.ab)
  for (const k of ['common_invisible', 'common_invisible_03', 'common_stealth_03', 'mantic_buff_01']) {
    assert.deepEqual({ ...STEALTH_TINT[k] }, { tint: 0x808080, alpha: 0.894 }, k);
  }
  assert.equal(STEALTH_TINT.common_buff_micai_01, undefined);
  assert.equal(STEALTH_TINT.zebra_buff_01, undefined);
  const { o, played } = fake();
  const a = { id: 1, flags: UF.STEALTH, sfx: 'common_invisible', info: { side: 'ally', spine: 'char_1' } };
  const b = { id: 2, flags: UF.STEALTH, sfx: 'common_buff_micai_01', info: { side: 'ally', spine: 'char_2' } };
  o.stealthFx([a, b]);
  assert.equal(a.ofxTint, 0x808080);
  assert.equal(a.ofxModelAlpha, 0.894);
  assert.equal(b.ofxTint, null);
  assert.equal(b.ofxModelAlpha, null);
  assert.ok(a.ofxIcons.has('stealth'));
  // the bit clears: the effect stops and its mark goes (units.js tints only while both hold)
  a.flags = 0;
  o.stealthFx([a, b]);
  assert.equal(played[0].stopped, true);
  assert.equal(a.ofxIcons.has('stealth'), false);
  // official effects off: it stops too
  o.enabled = false;
  o.stealthFx([a, b]);
  assert.equal(played[1].stopped, true);
  assert.equal(b.ofxIcons.has('stealth'), false);
});

test('a named effect replaces one the per-unit table started', () => {
  const { o, played } = fake();
  o._key = () => 'vulpis';
  const v = { id: 3, flags: UF.STEALTH, sfx: null, info: { side: 'ally', spine: 'char_4026_vulpis' } };
  o._docFor = (name) => ({ key: 'x', prefabs: { [name]: {} } });
  o.stealthFx([v]);
  assert.equal(played[0].name, 'vulpis_buff_02');
  v.sfx = 'common_invisible';
  o.stealthFx([v]);
  assert.equal(played[0].stopped, true);
  o.stealthFx([v]);
  assert.equal(played[1].name, 'common_invisible');
  o.stealthFx([v]);
  assert.equal(played.length, 2, 'the same name keeps playing');
});

let fp, mulTint;
before(async () => { fp = installFakePixi(); ({ mulTint } = await import('../../public/js/render/units.js')); });
after(() => fp.restore());

test('units.js multiplies the stealth tint into the model\'s while the effect plays (direct and impostor alike)', () => {
  assert.equal(mulTint(0xffffff, 0x808080), 0x808080);
  assert.equal(mulTint(0xcfe6ff, 0x808080), 0x687380);
  assert.equal(mulTint(0x123456, 0xffffff), 0x123456);
  const units = src('../../public/js/render/units.js');
  assert.match(units, /if \(\(this\.flags & UF\.STEALTH\) && this\.ofxTint != null && this\.ofxIcons\?\.has\('stealth'\)\) tint = mulTint\(tint, this\.ofxTint\);/);
  // (the same `tint` goes to both draw paths)
  assert.match(units, /this\._updateImpostor\(sc, flip, tint, animDt, interval, held\);/);
  assert.match(units, /this\._drawDirect\(sc, flip, tint, animDt, held\);/);
});

test('units.js: the model (body) takes the effect\'s 0.894 alpha while it plays, back to 1 when the effect or the bit goes', async () => {
  const { fakeViewCtx } = await import('./fakepixi.js');
  const { presetCamera } = await import('../../public/js/render/projection.js');
  const { UnitView } = await import('../../public/js/render/units.js');
  const cam = presetCamera('normal', { width: 1280, height: 720 });
  const v = new UnitView(fakeViewCtx(fp.P, { cam: () => cam }), { id: 1, side: 'ally', kind: 'op', defId: 'char_x', tier: 6, x: 5, y: 5, maxHp: 1000, dir: 'RIGHT' });
  try {
    v.flags = UF.STEALTH; v.ofxModelAlpha = 0.894; v.ofxIcons = new Set(['stealth']);
    v.update(1 / 60, cam, 0);
    assert.equal(v.body.alpha, 0.894);
    v.ofxIcons.delete('stealth');   // the effect stopped (official effects off / it died: the mark goes with it)
    v.update(1 / 60, cam, 0);
    assert.equal(v.body.alpha, 1);
    v.ofxIcons.add('stealth'); v.flags = 0;   // the bit cleared
    v.update(1 / 60, cam, 0);
    assert.equal(v.body.alpha, 1);
  } finally { v.destroy(); }
});

test('the mock has a stealth variant (?phase=COMBAT&variant=stealth) sending the flag and `sfx`', () => {
  const mock = src('../../public/dev/game-mock.js');
  assert.match(mock, /VARIANTS\.has\('stealth'\) \? \['common_invisible', 'common_buff_micai_01', 'zebra_buff_01'\]/);
  assert.match(mock, /if \(sfx\.length\) snap\.sfx = sfx;/);
});
