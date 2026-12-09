// [CUSTOM] (owner's request 2026-11-14) an operator's attack faces as its ability is set in the game (faceFlags.js, from
// charpack/<charId>.ab's _faceToTarget / _faceToDefault / …): 圣约送葬人's area attacks keep his deployment direction, his
// S3 finish turns; anything unlisted turns to its target.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { attackFacing } from '../../public/js/render/faceFlags.js';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';

test('the table', () => {
  assert.equal(attackFacing('char_1032_excu2', 'Attack_A'), 'default');
  assert.equal(attackFacing('char_1032_excu2_2', 'Attack_B'), 'default', 'a skin counts as its operator');
  assert.equal(attackFacing('char_1032_excu2', 'Skill_3_End'), 'target');
  assert.equal(attackFacing('char_279_excu', 'Attack'), 'target', '送葬人 turns');
  assert.equal(attackFacing('char_213_mostma', 'Attack'), 'keep');
  assert.equal(attackFacing('char_999_none', 'Attack'), 'target');
  // the skills' own abilities ([uc]skills.ab), while that skill runs
  assert.equal(attackFacing('char_2026_yu', 'Skill_3_Begin', 2), 'default', '余 S3 opens facing his deployment direction');
  assert.equal(attackFacing('char_2026_yu', 'Skill_3_Begin', null), 'target', 'not his S3 running: the base table');
  assert.equal(attackFacing('char_4116_blkkgt', 'Skill_1', 0), 'default');
});

let fake, UnitView;
before(async () => { fake = installFakePixi(); ({ UnitView } = await import('../../public/js/render/units.js')); });
after(() => fake.restore());

test('UnitView: a default-facing attack does not turn, a target-facing one does', () => {
  const cam = () => presetCamera('normal', { width: 1280, height: 720 });
  const mk = (spine, clip) => {
    const v = new UnitView(fakeViewCtx(fake.P, { cam }), { id: 1, side: 'ally', kind: 'op', defId: 'x', spine, tier: 6, x: 5, y: 5, maxHp: 1000, dir: 'RIGHT' });
    v.actor = { _attackClip: () => ({ begin: null, loop: clip, end: null }) };
    return v;
  };
  const a = mk('char_1032_excu2', 'Attack_A');
  a._faceAttack(2);
  assert.equal(a.visFacing, 1, 'kept facing right');
  const b = mk('char_279_excu', 'Attack');
  b._faceAttack(2);
  assert.equal(b.visFacing, -1, 'turned left');
  a.actor = null; b.actor = null; a.destroy(); b.destroy();
});
