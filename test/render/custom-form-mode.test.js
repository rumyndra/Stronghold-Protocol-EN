// [CUSTOM 2026-11-22] a sim form puts an operator in one of its official modes (render/ofx battle.js _formMode): 乌尔比安's
// S3_Respawn_A after his S3 anchor, a 傀儡师's 替身 ('doll') in 归溟幽灵鲨's Stand mode — that mode's attacks and every buff
// effect of it (formLooks), not the skill's / base mode's
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle, formLooks } from '../../public/js/render/ofx/battle.js';

const op = (form) => ({ form, info: { side: 'ally', kind: 'op', defId: 'x', spine: 'char_x' } });
const fm = (view, rec) => OfxBattle.prototype._formMode.call({}, view, rec);

test('a form named as a mode is that mode; doll → Stand; nothing else', () => {
  const ulp = { modes: { Default: {}, S3: {}, S3_Respawn_A: { buffs: [['ulpia_t_2', ''], ['ulpia_s3_respawn_buff', 'ulpia_skill_03_buff_01']] } } };
  const ghost = { modes: { Default: {}, Stand: { buffs: [['ghost2_standin[switch]', 'ghost2_beidong_buff_01'], ['ghost2_t_1[stand]', 'ghost2_beidong_buff_02']] } } };
  assert.equal(fm(op('S3_Respawn_A'), ulp), 'S3_Respawn_A');
  assert.equal(fm(op('doll'), ghost), 'Stand');
  assert.equal(fm(op('doll'), ulp), null, 'no Stand mode');
  assert.equal(fm(op(null), ulp), null);
  assert.equal(fm({ ...op('S3_Respawn_A'), info: { side: 'enemy', defId: 'enemy_x' } }, ulp), null, 'not an enemy');
  assert.deepEqual(formLooks(ghost.modes.Stand), ['ghost2_beidong_buff_01', 'ghost2_beidong_buff_02']);
  assert.deepEqual(formLooks(ulp.modes.S3_Respawn_A), ['ulpia_skill_03_buff_01']);
});

test('the form wins over the skill in _modeKey', () => {
  const rec = { modes: { Default: {}, S3: {}, S3_Respawn_A: {} }, modeOrder: ['Default', 'S3', 'S3_Respawn_A'] };
  const o = Object.create(OfxBattle.prototype);
  o.bind = { skills: {} };
  assert.equal(o._modeKey(op('S3_Respawn_A'), rec, 3), 'S3_Respawn_A');
  assert.equal(o._modeKey(op(null), rec, 3), 'S3');
});
