// [CUSTOM 2026-12-07] (owner: "Audit operator mint fully") A skill ability the game fires as the skill FINISHES (its buff
// template's ON_SKILL_FINISH → TriggerAbility: mint_s_2 → 薄绿 S2's FinalAttack, gnosis_s_3 → 灵知 S3's) is not cast at
// the activation: the bindings' skill cast list is the union of its abilities', so 薄绿's end burst
// mint_skill_02_range_02 flashed as she cast S2 (render/ofx/battle.js SKILL_FINISH_ABILITIES / activationCasts; the
// kits place those effects as the skill ends).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { activationCasts, SKILL_FINISH_ABILITIES } from '../../public/js/render/ofx/battle.js';

const names = (list) => list.flatMap((e) => e[1]);

test('activationCasts: all of a skill\'s casts but its finish ability\'s', () => {
  assert.deepEqual({ ...SKILL_FINISH_ABILITIES }, { skchr_mint_2: 'FinalAttack', skchr_gnosis_3: 'FinalAttack', skchr_blkkgt_3: 'EndAttack' });
  const sr = { abilities: [{ name: 'FinalAttack', cast: [[0, ['x_end'], 4, 3, 1]] }], cast: [[0, ['x_buff'], 2, 3, 0], [0, ['x_end'], 4, 3, 1]] };
  assert.deepEqual(names(activationCasts('skchr_mint_2', sr)), ['x_buff']);
  assert.deepEqual(names(activationCasts('skchr_other_1', sr)), ['x_buff', 'x_end'], 'any other skill: as it is');
  assert.deepEqual(activationCasts('skchr_mint_2', null), []);
  assert.deepEqual(activationCasts('skchr_mint_2', { cast: [[0, ['a'], 2, 3, 0]] }), [[0, ['a'], 2, 3, 0]], 'no such ability: as it is');
});

test('the real bindings: 薄绿 S2 casts nothing at the activation, 灵知 S3 her three buffs', { skip: !existsSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url)) }, () => {
  const b = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  assert.deepEqual(names(b.skills.skchr_mint_2.cast), ['mint_skill_02_range_02'], 'the bindings name the burst as a cast');
  assert.deepEqual(names(activationCasts('skchr_mint_2', b.skills.skchr_mint_2)), []);
  assert.deepEqual(names(activationCasts('skchr_gnosis_3', b.skills.skchr_gnosis_3)), ['gnosis_skill_03_buff_01', 'gnosis_skill_03_buff_02', 'gnosis_skill_03_buff_03']);
});

test('the activation plays activationCasts, and a held-back cast still counts as the skill\'s own burst', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /for \(const e of resume \|\| shotCasts \? \[\] : activationCasts\(this\._skillKey\(view, num\), sr\)\) \{/);
  assert.match(src, /if \(!resume && \(sr\?\.cast\?\.length \|\| 0\) > activationCasts\(this\._skillKey\(view, num\), sr\)\.length\) res\.burst = true;/);
});
