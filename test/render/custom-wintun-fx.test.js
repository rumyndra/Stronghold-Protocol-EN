// [CUSTOM 2026-11-22] (owner: "garum gourmet is missing some effects") 咸鳞汁推荐者's official effects (battle/enm_pfb_1.ab):
// enemy_wintun_move while it carries the barrel (M1), the blow's cast enemy_wintun_attack_1_start and hit _1_hit, the
// zone enemy_wintun_range, the zone buff enemy_wintun_range_buff, then M2 (B_ clips, enemy_wintun_attack_2_hit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { OfxBattle, BOOM_ZONE, BOOM_ZONE_HIT, ENEMY_CAST_EXTRA, DOC_STATUS_FX } from '../../public/js/render/ofx/battle.js';
import { FORMS } from '../../public/js/render/units.js';

test('咸鳞汁推荐者: its effects tables and the M2 form', () => {
  assert.equal(BOOM_ZONE.enemy_10044_wintun, 'enemy_wintun_range');
  assert.equal(BOOM_ZONE_HIT.enemy_10044_wintun, 'enemy_wintun_attack_1_hit');
  assert.deepEqual([...ENEMY_CAST_EXTRA.enemy_10044_wintun.BlockedBoom], ['enemy_wintun_attack_1_start']);
  assert.deepEqual([...DOC_STATUS_FX['ab:barrelZone']], ['enemy_10044_wintun', 'enemy_wintun_range_buff']);
  assert.equal(FORMS.enemy_10044_wintun.M2.roles.attack.loop, 'B_Attack');
  assert.equal(FORMS.enemy_10044_wintun.M2.roles.idle, 'B_Idle');
  const doc = new URL('../../public/assets/ofx/enemy_10044_wintun.json', import.meta.url);
  if (existsSync(doc)) {
    const d = JSON.parse(readFileSync(doc, 'utf8'));
    for (const n of ['enemy_wintun_move', 'enemy_wintun_attack_1_start', 'enemy_wintun_attack_1_hit', 'enemy_wintun_range', 'enemy_wintun_range_buff', 'enemy_wintun_attack_2_hit']) assert.ok(d.prefabs[n], n);
  }
});

test('enemyForm: a form naming one of its modes switches it there (attacks and looping buffs)', () => {
  const o = Object.create(OfxBattle.prototype);
  const rec = { baseMode: 'M1', modes: { M1: { buffs: [['wintun_m0_t[move_speed]', 'enemy_wintun_move']] }, M2: { abilities: [{ hit: [] }], buffs: [] } } };
  o.enabled = true;
  o.bind = { enemies: {} };
  o._rec = () => rec;
  o._doc = () => null;
  o._key = () => 'enemy_10044_wintun';
  o.lib = { load() {} };
  const v = { id: 7, info: { side: 'enemy', defId: 'enemy_10044_wintun' } };
  assert.equal(o.enemyForm(v, 'M2'), true);
  assert.equal(o._modeKey(v, rec, 0), 'M2');
  assert.equal(o.enemyForm(v, 'run'), false, 'not one of its modes');
});
