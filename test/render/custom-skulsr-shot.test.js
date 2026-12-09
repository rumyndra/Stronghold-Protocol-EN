// [CUSTOM] (owner's report 2026-11-02) 碎骨 (enemy_1500_skulsr) as the official bindings have him: a ranged Attack firing
// projectile_skulsr (hit skulsr_attack_02_hit — the grenade's blast, shown instead of the tile grid) and a melee Combat
// (its own clip and effects for a blocked attack).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const read = (p) => { try { return JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8')); } catch { return null; } };
const bind = read('../../public/assets/ofx/_bindings.json'), proj = read('../../public/assets/ofx/_proj.json');

test('碎骨: melee clip Combat, grenade hit skulsr_attack_02_hit', { skip: !bind || !proj ? 'official bindings not extracted' : false }, () => {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { enabled: true, bind, proj, skills: new Map(), modeNow: new Map() });
  o._doc = () => ({ key: 'enemy_1500_skulsr', prefabs: { skulsr_attack_02_hit: {} } });
  o._docFor = (n, d) => (d.prefabs[n] ? d : null);
  const v = { id: 7, isEnemy: true, info: { side: 'enemy', kind: 'enemy', defId: 'enemy_1500_skulsr', key: 'enemy_1500_skulsr', spine: 'enemy_1500_skulsr' } };
  assert.ok(o._rec(v), 'his bindings');
  assert.equal(o.meleeAnim(v), 'Combat');
  assert.equal(o.shotHitOf(v), 'skulsr_attack_02_hit');
});
