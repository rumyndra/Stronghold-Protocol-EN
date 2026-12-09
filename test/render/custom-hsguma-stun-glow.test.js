// [CUSTOM 2026-11-27] (owner: "When Hoshiguma gets stunned during s3, make sure her effect stops glowing") her S3's running
// effects hide while she is stunned and come back as she recovers (render/ofx/battle.js _updateStunnedSkills).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle, STUN_HIDES_SKILL_FX } from '../../public/js/render/ofx/battle.js';

test('星熊 S3: the skill glow hides while stunned, shows again after; other skills are left alone', () => {
  assert.deepEqual([...STUN_HIDES_SKILL_FX.char_136_hsguma], [2]);
  let stunned = true;
  const fx = () => ({ container: { visible: true }, back: { visible: true } });
  const hs = { info: { spine: 'char_136_hsguma' }, _stunLook: () => stunned };
  const other = { info: { spine: 'char_002_amiya' }, _stunLook: () => true };
  const s3 = { num: 3, loops: [fx(), fx()], view: hs };
  const s2 = { num: 2, loops: [fx()], view: hs };
  const amiya = { num: 3, loops: [fx()], view: other };
  const self = { skills: new Map([[1, s3], [2, amiya], [3, s2]]) };
  OfxBattle.prototype._updateStunnedSkills.call(self);
  assert.ok(s3.loops.every((it) => !it.container.visible && !it.back.visible), 'hidden while stunned');
  assert.ok(amiya.loops[0].container.visible && s2.loops[0].container.visible, 'another model / another skill untouched');
  stunned = false;
  OfxBattle.prototype._updateStunnedSkills.call(self);
  assert.ok(s3.loops.every((it) => it.container.visible && it.back.visible), 'back as she recovers');
});
