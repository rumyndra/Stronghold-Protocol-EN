// test/render/custom-enemy-ofx.test.js — [CUSTOM] (user request 2026-10-23) enemies play their official effects:
// bindings from their battle prefabs (tools/ofx/enemies.py → _bindings.json `enemies`), one effect document each.
// Run: node --test test/render/custom-enemy-ofx.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle, enemyRec } from '../../public/js/render/ofx/battle.js';

const BIND = new URL('../../public/assets/ofx/_bindings.json', import.meta.url);
const PROJ = new URL('../../public/assets/ofx/_proj.json', import.meta.url);
const bind = fs.existsSync(BIND) ? JSON.parse(fs.readFileSync(BIND)) : null;
const proj = fs.existsSync(PROJ) ? JSON.parse(fs.readFileSync(PROJ)) : null;
const has = !!bind?.enemies?.enemy_1021_bslime;

const enemy = (defId, extra = {}) => ({ id: 9, isEnemy: true, alive: true, x: 3, y: 4, info: { side: 'enemy', defId, spine: defId }, ...extra });

function battle() {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { enabled: true, bind, proj, pending: [], skills: new Map(), time: 0, statusFx: new Map(), orbs: new Map() });
  const played = [];
  o.lib = { doc: (k) => ({ key: k, prefabs: new Proxy({}, { get: (_, n) => (typeof n === 'string' ? { fx: {} } : undefined), has: () => true }) }), load() {}, ready: () => true, prepare() {} };
  o.playFx = (view, doc, name, c) => { played.push({ name, doc: doc.key, c }); return { stop() {} }; };
  return { o, played };
}

test('enemyRec: by id, a prefab-less variant by its base enemy, none for an operator', () => {
  const b = { enemies: { enemy_2001_duckmi: { fxDoc: 'enemy_2001_duckmi' } } };
  assert.equal(enemyRec(b, { defId: 'enemy_2001_duckmi_2' })?.fxDoc, 'enemy_2001_duckmi');
  assert.equal(enemyRec(b, { defId: 'enemy_2001_duckmi' })?.fxDoc, 'enemy_2001_duckmi');
  assert.equal(enemyRec(b, { defId: 'char_017_huang' }), null);
  assert.equal(enemyRec(null, { defId: 'enemy_2001_duckmi' }), null);
});

test('高能源石虫: its attack hit, and its death blast from projectile_bslime (the game prefab\'s talent)', { skip: !has }, () => {
  const r = bind.enemies.enemy_1021_bslime;
  assert.equal(r.fxDoc, 'enemy_1021_bslime');
  assert.deepEqual(r.deathProj, ['projectile_bslime']);
  assert.equal(r.modes.Default.abilities[0].hit[0][1][0], 'common_enemy_hit_01');
  assert.equal(proj.projectile_bslime.tstart[0], 'bslime_die_01_start');
  const { o, played } = battle();
  const v = enemy('enemy_1021_bslime');
  assert.equal(o._key(v), 'enemy_1021_bslime', 'its own document');
  assert.ok(o.deathBlast(v));
  assert.equal(played[0].name, 'bslime_die_01_start');
  assert.equal(played[0].c.loop, false, 'played once');
  assert.equal(played[0].c.keepOnDeath, true);
  // an enemy without a death blast plays none (the generic explosion stays)
  assert.equal(o.deathBlast(enemy('enemy_1007_slime')), false);
});

test('W: its death effect (_deadEffect); `common_empty` plays nothing; none set → the game\'s common_enemy_die_01', { skip: !has }, () => {
  const { o, played } = battle();
  assert.ok(o.enemyDeath(enemy('enemy_1504_cqbw')));
  assert.equal(played[0].name, 'enemy_cqbw_die_01_start');
  assert.equal(o.enemyDeath(enemy('enemy_1196_msfyin')), true, 'common_empty: handled (no burst of ours)');
  assert.equal(played.length, 1, 'common_empty: nothing played');
  // [CUSTOM] (2026-11-22) Enemy.get_deadEffect's fallback: the generic burst was ours
  o.enemyDeath(enemy('enemy_1007_slime'));
  assert.equal(played.at(-1)?.name, 'common_enemy_die_01', 'none set ⇒ the default');
});

test("暴鸰: a ranged attack whose mode ability fires nothing takes the ability that does (its Boomb skill's projectile)", { skip: !has }, () => {
  const { o } = battle();
  const v = enemy('enemy_1040_bombd');
  const rec = o._rec(v);
  assert.equal(o._shotAbility(v, rec, 0, 'bomb')?.proj, 'projectile_bombd');
  assert.equal(o._shotAbility(v, rec, 0, 'none')?.name, 'MockCombat', 'a melee strike keeps its mode ability');
});

test('an enemy is no operator: no skill prefab, its document only from its own bindings', { skip: !has }, () => {
  const { o } = battle();
  assert.equal(o._skillRec(enemy('enemy_1504_cqbw', { info: { side: 'enemy', defId: 'enemy_1504_cqbw', spine: 'enemy_1504_cqbw', skillIndex: 0 } }), 1), null);
  assert.equal(o._key(enemy('enemy_0000_nothere')), null);
});

test("萨卡兹枯朽战士: its death cloud (projectile_enemy_nhpbr_polluted) loops for the zone's life, then stops", { skip: !has }, () => {
  const { o, played } = battle();
  let stopped = 0;
  o.playFx = (view, doc, name, c) => { played.push({ name, c }); return { stop() { stopped++; } }; };
  o.lib.doc = (k) => ({ key: k, prefabs: { enemy_nhpbr_attack_range: { fx: { loop: 1 } } } });
  assert.ok(o.deathBlast(enemy('enemy_1267_nhpbr'), 8));
  assert.equal(played[0].name, 'enemy_nhpbr_attack_range');
  assert.equal(played[0].c.loop, true);
  assert.equal(o.pending.length, 1);
  assert.equal(o.pending[0].t, 8);
  o.pending[0].fn();
  assert.equal(stopped, 1);
});

test('[CUSTOM] (owner\'s report 2026-10-31) 炎佑, an ally drawn as an enemy model: its enemy prefab\'s bindings, its own projectile', { skip: !bind?.enemies?.enemy_9012_acloon }, () => {
  const { o } = battle();
  const v = { id: 5, isEnemy: false, alive: true, x: 3, y: 4, info: { side: 'ally', defId: 'enemy_9012_acloon', spine: 'enemy_9012_acloon' } };
  assert.equal(o._rec(v), bind.enemies.enemy_9012_acloon);
  assert.equal(o._key(v), 'enemy_9012_acloon', 'its own document');
  assert.equal(o._abilityOf(v, o._rec(v), 0)?.proj, 'projectile_enemy_acloon', 'not the fallback bolt');
  assert.equal(bind.enemies.enemy_9012_acloon.mounts.front.muzzle, 'C_Muzzle', 'its mouth: the flame jet starts there');
});
