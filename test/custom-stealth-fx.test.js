// [CUSTOM] (owner's report 2026-11-06: "all invisible effects are a generic transparent effect") each unit's 隐匿 / 迷彩 wears
// the game's own effect while the snapshot's UF.STEALTH holds (ofx/battle.js stealthFx, STEALTH_FX): the grey fog
// common_invisible for most stealth enemies (their 隐匿 buff's overrideEffectKey, battle/enm_pfb_*.ab), the act38side
// pair's enemy_cnvsld_buff_01, 忍冬's vulpis_buff_02 (vulpis_s_3[cam], buff_template_holder.ab).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle, STEALTH_FX, SMOG_FX } from '../public/js/render/ofx/battle.js';
import { UF } from '../shared/constants.js';

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = (key) => ({ key, prefabs: { common_invisible: {}, common_invisible_02: {}, enemy_cnvsld_buff_01: {}, vulpis_buff_02: {} } });
  Object.assign(o, {
    enabled: true, pending: [], statusFx: new Map(), bind: { chars: {}, enemies: {} },
    lib: { doc, ready: () => true, load() {}, prepare() {} },
    _doc: (v) => doc(v.info.side === 'enemy' ? v.info.defId : 'vulpis'),
    _docFor: (name, own) => (name.startsWith('common_') ? doc('common') : own),
    _key: (v) => (v.info.side === 'enemy' ? null : 'vulpis'),
    playFx: (view, d, name, opts) => { const g = { view, doc: d.key, name, opts, stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}
const enemy = (id, defId, flags) => ({ id, flags, isEnemy: true, info: { side: 'enemy', defId, spine: defId } });

test('each stealthed unit loops its own effect once; it ends with the bit, and our icon steps aside meanwhile', () => {
  const { o, played } = fake();
  const lurker = enemy(1, 'enemy_1009_lurker', UF.STEALTH);
  const jazz = enemy(2, 'enemy_10034_cnvsax', UF.STEALTH);
  const vulpis = { id: 3, flags: UF.STEALTH, info: { side: 'ally', spine: 'char_4026_vulpis' } };
  const plain = enemy(4, 'enemy_1007_slime', UF.STEALTH);
  const views = [lurker, jazz, vulpis, plain];
  o.stealthFx(views);
  o.stealthFx(views);
  assert.deepEqual(played.map((g) => [g.view.id, g.doc, g.name, g.opts.loop]), [
    [1, 'common', 'common_invisible', true],
    [2, 'enemy_10034_cnvsax', 'enemy_cnvsld_buff_01', true],
    [3, 'vulpis', 'vulpis_buff_02', true],
  ]);
  assert.ok(lurker.ofxIcons.has('stealth'));
  lurker.flags = 0;
  o.stealthFx(views);
  assert.equal(played[0].stopped, true);
  assert.equal(lurker.ofxIcons.has('stealth'), false);
  assert.ok(!played[1].stopped);
});

test('the table follows the game data; the frame loop drives it', () => {
  assert.equal(STEALTH_FX.enemy_10031_cnvsld, 'enemy_cnvsld_buff_01');
  assert.equal(STEALTH_FX.enemy_1299_ymkilr, 'enemy_ymkilr_buff_01');
  assert.equal(STEALTH_FX.vulpis, 'vulpis_buff_02');
  const app = readFileSync(new URL('../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /ofx\.stealthFx\(views\.values\(\), stageRec\);/);
});

// [CUSTOM] (owner's report 2026-11-25: 潜水员 had no invisible effect in the water) its Swim mode's Invisible talent wears
// common_invisible (enm_pfb_7.ab); the sim's ab:swim buff sets the stealth bit while it is in deep water
test('潜水员: the grey fog while it swims hidden', () => {
  assert.equal(STEALTH_FX.enemy_1158_divman, 'common_invisible');
  const { o, played } = fake();
  o.stealthFx([enemy(5, 'enemy_1158_divman', UF.STEALTH)]);
  assert.deepEqual(played.map((g) => [g.view.id, g.name]), [[5, 'common_invisible']]);
});

// [CUSTOM] (owner's report 2026-11-25: the 排气格栅's effect on the operators it hides was missing) an ally hidden on a
// tile_smog wears the tile buff's overrideEffectKey common_invisible_02 (level_act2autochess_m03 (r,c)#tile_smog _buffs)
test('排气格栅: an ally hidden on the grille wears common_invisible_02; off it, nothing of the tile', () => {
  assert.equal(SMOG_FX, 'common_invisible_02');
  const { o, played } = fake();
  o._key = () => 'archet';
  const stage = { rows: ['ab', 'ba'], tiles: { a: { tileKey: 'tile_road' }, b: { tileKey: 'tile_smog' } } };
  const onGrille = { id: 7, flags: UF.STEALTH, x: 1, y: 0, info: { side: 'ally', spine: 'char_332_archet' } };
  const elsewhere = { id: 8, flags: UF.STEALTH, x: 0, y: 0, info: { side: 'ally', spine: 'char_332_archet' } };
  o.stealthFx([onGrille, elsewhere], stage);
  assert.deepEqual(played.map((g) => [g.view.id, g.doc, g.name]), [[7, 'common', 'common_invisible_02']]);
});

test('no fade: a stealthed model stays solid (the official recording, owner 2026-11-26)', async () => {
  const units = readFileSync(new URL('../public/js/render/units.js', import.meta.url), 'utf8');
  assert.match(units, /export const STEALTH_ALPHA = 1;/);
});

// [CUSTOM 2026-11-26] (owner: "Check those stealth units for official effects") the audit: what each remaining stealth source
// wears in the game's own data
test('the audited stealth effects: embers, the Black Swan\'s second form, Manticore (by unit)', () => {
  assert.equal(STEALTH_FX.enemy_1288_duskls, 'common_invisible');
  assert.equal(STEALTH_FX.enemy_1288_duskls_2, 'common_invisible');
  assert.equal(STEALTH_FX.enemy_1292_duskld, 'common_invisible');
  assert.equal(STEALTH_FX.enemy_1525_blkswb, 'enemy_blkswb_buff_03');
  assert.equal(STEALTH_FX.mantic, 'mantic_buff_01');
  for (const k of ['ines', 'crosly', 'kroos2', 'zebra', 'wisdel', 'mgllan', 'phatm2', 'sleach']) assert.equal(STEALTH_FX[k], undefined, k);
  const ofx = (f) => JSON.parse(readFileSync(new URL(`../public/assets/ofx/${f}.json`, import.meta.url), 'utf8'));
  let docs = null;
  try { docs = [ofx('mantic'), ofx('enemy_1525_blkswb')]; } catch { /* game assets not installed here */ }
  if (docs) {
    assert.ok(docs[0].prefabs.mantic_buff_01, 'Manticore\'s document');
    assert.ok(docs[1].prefabs.enemy_blkswb_buff_03, 'the Black Swan\'s document');
  }
  const { o, played } = fake();
  o._key = (v) => (v.info.side === 'enemy' ? null : 'ines');
  o.stealthFx([enemy(9, 'enemy_1288_duskls', UF.STEALTH), { id: 10, flags: UF.STEALTH, info: { side: 'ally', spine: 'char_4087_ines' } }]);
  assert.deepEqual(played.map((g) => [g.view.id, g.name]), [[9, 'common_invisible']], 'Ines\' own skill effect shows her stealth');
});

// [CUSTOM 2026-11-26] (owner: "the clip I sent shows a dark fog over siracusa operators … every unit and token that has
// stealth plays a stealth effect") the effect the hiding buff names (b.snap `sfx`) comes first
test('a named stealth effect (snapshot sfx) plays over the table, and a change of source swaps it', () => {
  const { o, played } = fake();
  o._key = () => 'archet';
  const op = { id: 11, flags: UF.STEALTH, sfx: 'common_invisible', info: { side: 'ally', spine: 'char_332_archet' } };
  o.stealthFx([op]);
  o.stealthFx([op]);
  assert.deepEqual(played.map((g) => [g.view.id, g.doc, g.name]), [[11, 'common', 'common_invisible']]);
  op.sfx = 'common_buff_micai_01';
  o.stealthFx([op]);   // the old one stops
  assert.equal(played[0].stopped, true);
  o.stealthFx([op]);   // the new one starts
  assert.deepEqual(played.slice(1).map((g) => g.name), ['common_buff_micai_01']);
  const vulpis = { id: 12, flags: UF.STEALTH, sfx: null, info: { side: 'ally', spine: 'char_4026_vulpis' } };
  o._key = () => 'vulpis';
  o.stealthFx([vulpis]);
  assert.equal(played.at(-1).name, 'vulpis_buff_02', 'no name: the per-unit table');
});

test('the official documents hold the named effects', () => {
  const ofx = (f) => JSON.parse(readFileSync(new URL(`../public/assets/ofx/${f}.json`, import.meta.url), 'utf8'));
  let common = null, zebra = null;
  try { common = ofx('common'); zebra = ofx('zebra'); } catch { /* game assets not installed here */ }
  if (!common) return;
  assert.ok(common.prefabs.common_invisible);
  assert.ok(common.prefabs.common_buff_micai_01);
  assert.ok(zebra.prefabs.zebra_buff_01);
});
