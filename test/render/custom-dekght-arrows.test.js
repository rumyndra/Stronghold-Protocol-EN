// [CUSTOM 2026-11-27] (owner approved: "add the official 爆炸箭 visuals for 凋零骑士: the 3 official arrow trails") 凋零骑士's
// TripleAttack plays the game's own effects (bindings enemies.enemy_1513_dekght_2.skills.TripleAttack): its cast effects
// dekght_2_skill_01_start / _02 / _03 (advanced by its Skill clip's strike when the cast came on it), and each of the sim's
// 3 'shot' fx flies the skill projectile projectile_enemy_dekght_s (dekght_2_skill_01_trail) at its target. The game has
// no explosion effect for it (the projectile has no hit / reached).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const BIND = JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
const PROJ = JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/_proj.json', import.meta.url), 'utf8'));
const A = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
const KEY = 'enemy_1513_dekght_2';

function rig() {
  const b = Object.create(OfxBattle.prototype);
  const played = [], launched = [];
  const doc = { key: 'enemy_1513_dekght', prefabs: new Proxy({}, { get: () => ({ fx: {} }) }) };
  Object.assign(b, { enabled: true, pending: [], trails: [], proj: PROJ, ctx: {}, _rec: () => BIND.enemies[KEY], _doc: () => doc, _docFor: (n, d) => d,
    _face: () => 1, _key: () => KEY, playFx: (at, d, name, c) => { played.push([name, c.lead ?? 0]); return {}; },
    _launch: (from, tgt, kind, d, name) => { launched.push([from.id, tgt.id, name]); b.trails.push({ dur: 0.2 }); return true; } });
  const view = { id: 7, isEnemy: true, info: { defId: KEY }, actor: { entry: A.enemies[KEY].spine } };
  return { b, view, played, launched };
}

test('凋零骑士 爆炸箭: its official cast effects, advanced by the Skill clip\'s strike', () => {
  const { b, view, played } = rig();
  const strike = A.enemies[KEY].spine.hits.Skill[0];
  assert.equal(b.enemyCast(view, 'TripleAttack', null, { strike: true }), 3);
  assert.deepEqual(played, ['dekght_2_skill_01_start', 'dekght_2_skill_01_start_02', 'dekght_2_skill_01_start_03'].map((n) => [n, strike]));
});

test('凋零骑士 爆炸箭: each sim shot flies the skill projectile\'s trail to its target (no hit effect: none in the game)', () => {
  const { b, view, launched, played } = rig();
  const tgt = { id: 9, x: 3, y: 4, alive: true };
  const views = new Map([[7, view], [9, tgt]]);
  assert.equal(b.shot(3, 4, { id: 7, to: 9, proj: 'projectile_enemy_dekght_s' }, (id) => views.get(id) || null), true);
  assert.deepEqual(launched, [[7, 9, 'dekght_2_skill_01_trail']]);
  for (const fn of b.pending.map((p) => p.fn)) fn();
  assert.deepEqual(played, [], 'no hit / reached effect');
});
