// [CUSTOM 2026-12-17] (owner: "Find every gnosis vfx sfx that isn't wired, and audit against game" → "Fix both") 灵知's
// skill clips as the game plays them: S3 失温症 its own Skill_4_Begin / _Loop / _End (a stance he fires from, the End's
// OnAttack the finisher's strike), and a fully charged S2 cast Skill_3 (mode S2+) in place of Skill_2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withRoleFix } from '../../public/js/render/spine.js';
import { CHARGED_CAST, UnitView } from '../../public/js/render/units.js';
import { S3_FINAL_AT } from '../../server/sim/content/kits/ops/chess_char_4_13-gnosis.js';

const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));

test('灵知 S3: Skill_4_Begin → Skill_4_Loop (a stance: his attacks play no clip) → Skill_4_End; S1 / S2 unchanged', () => {
  for (const side of ['front', 'back']) {
    const entry = assets.chars.char_206_gnosis.spine[side];
    const a = withRoleFix(entry).anims;
    const s3 = a.skills['2'];
    assert.deepEqual([s3.begin, s3.idle, s3.end], ['Skill_4_Begin', 'Skill_4_Loop', 'Skill_4_End'], side);
    assert.equal(s3.stance, true, `${side}: attacks change nothing while it holds`);
    assert.equal(a.skills['0'].loop, 'Skill', side);
    assert.equal(a.skills['1'].loop, 'Skill_2', side);
  }
});

test('灵知 S3: the finisher strikes on Skill_4_End\'s attack event', () => {
  for (const side of ['front', 'back']) assert.deepEqual(assets.chars.char_206_gnosis.spine[side].hits.Skill_4_End, [S3_FINAL_AT], side);
});

test('灵知 S2: a cast with both charges stored plays Skill_3, one with a single charge its Skill_2', () => {
  assert.deepEqual({ ...CHARGED_CAST.char_206_gnosis }, { index: 1, min: 2, clip: 'Skill_3' });
  for (const side of ['front', 'back']) assert.ok(Object.hasOwn(assets.chars.char_206_gnosis.spine[side].animations, 'Skill_3'), side);
  const clip = (spine, skillIndex, before) => UnitView.prototype._chargedClip.call({ info: { spine }, skillIndex, _chargesBefore: before });
  assert.equal(clip('char_206_gnosis', 1, [2, 2]), 'Skill_3', 'charged');
  assert.equal(clip('char_206_gnosis', 1, [1, 2]), null, 'single charge');
  assert.equal(clip('char_206_gnosis', 2, [2, 2]), null, 'another skill');
  assert.equal(clip('char_206_gnosis@boc#4', 1, [2, 2]), 'Skill_3', 'in his outfit too');
  assert.equal(clip('char_4098_vvana', 1, [2, 2]), null, 'no one else');
});
