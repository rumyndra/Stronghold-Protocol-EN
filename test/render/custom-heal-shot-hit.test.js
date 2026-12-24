// [CUSTOM 2026-12-24] (owner: "she throws projectiles when she heals? and they are visible and audible?" → "ok") A heal shot
// (an operator's projectile on an ally) plays its projectile's own hit effect on the ally as it arrives — the game plays a
// projectile's hit effects when it reaches its target — and the generic heal glow stays off (officialHeal). 古米's ration
// (projectile_sunbr → sunbr_skill_01_hit) drew its trail and then only the glow. Not for a shot on an enemy (its 'dmg'
// draws the hit), an enemy's shot, or a projectile without a hit effect.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function battle() {
  const played = [];
  const o = Object.assign(Object.create(OfxBattle.prototype), {
    enabled: true, gtime: 10, pending: [], trails: [{ dur: 0.4 }],
    _ts: () => 1,
    _docFor: (name, doc) => (doc.prefabs[name] ? doc : null),
    playFx: (v, doc, name) => { played.push([v.id, doc.key, name]); return {}; },
  });
  return { o, played };
}
const doc = { key: 'sunbr', prefabs: { sunbr_skill_01_trail: {}, sunbr_skill_01_hit: {} } };
const pj = { main: 'sunbr_skill_01_trail', hit: 'sunbr_skill_01_hit' };
const gummy = { id: 1, x: 4, y: 9, alive: true, info: { defId: 'chess_char_1_10_a' } };
const ally = { id: 2, x: 3, y: 9, alive: true, info: { defId: 'chess_char_1_10_a' } };
const slime = { id: 9, x: 2, y: 9, alive: true, isEnemy: true, info: { defId: 'enemy_1007_slime' } };

test('a heal shot: its hit on the ally when the flight ends, the generic glow off', () => {
  const { o, played } = battle();
  o._healShotHit(gummy, ally, doc, pj);
  assert.equal(o.pending.length, 1);
  assert.equal(o.pending[0].t, 0.4, 'at the end of the trail');
  assert.equal(o.officialHeal(ally), true, 'the heal is drawn by the official hit');
  o.pending[0].fn();
  assert.deepEqual(played, [[2, 'sunbr', 'sunbr_skill_01_hit']]);
});

test('on herself too; nothing on an enemy, for an enemy shooter, or without a hit effect', () => {
  const a = battle();
  a.o._healShotHit(gummy, gummy, doc, pj);
  assert.equal(a.o.pending.length, 1);
  const b = battle();
  b.o._healShotHit(gummy, slime, doc, pj);
  b.o._healShotHit(slime, ally, doc, pj);
  b.o._healShotHit(gummy, ally, doc, { main: 'sunbr_skill_01_trail' });
  b.o._healShotHit(gummy, ally, { key: 'x', prefabs: {} }, pj);
  assert.equal(b.o.pending.length, 0);
});

test('the attack path calls it after a launch on an ally, and not for a chain healer (its chain plays it)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /if \(ok && !chainHeal && tgt && !tgt\.isEnemy && !isEnemyView\(tgt\)\) this\._healShotHit\(src, tgt, doc, pj\);/);
  assert.match(src, /if \(okR && !isEnemyView\(tgt\)\) this\._healShotHit\(src, tgt, doc, pj\);/);
});
