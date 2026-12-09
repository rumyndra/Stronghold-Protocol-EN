// [CUSTOM 2026-12-08] (owner: "Degenbrechers s3 border at the skill end does not lineup with tiles … there's another blue
// border popping up, it ignores the camera angle") 锏 S3's finisher is the game's EndAttack (skchr_blkkgt_3 in
// battle/prefabs/[uc]skills.ab: a sequence of MultiAttack, then EndAttack): its casts blkkgt_skill_03_end / _start_03 /
// _start_04 on her as the skill ends — never at the activation — and its hit blkkgt_skill_03_hit_2 on each enemy struck;
// no generic 'finale' blast. The skill's end effect is placed as her other effects (playFx), never raw facing the camera.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { activationCasts, finishCastNames } from '../../public/js/render/ofx/battle.js';

test('锏 S3: the finisher places EndAttack\'s casts and hit as the skill ends; no generic finale', () => {
  const id = 'chess_char_6_19_a';
  const h = makeBattle({ defs: { enemies: { enemy_d: enemyRec({ key: 'enemy_d', hp: 1e8, speed: 0 }) } }, timeLimit: 60,
    captureNoisy: true, hooks: ['damaged'], units: [{ chessId: id, row: 10, col: 4, skillIndex: 2 }], enemies: [{ key: 'enemy_d', pos: [10, 5] }] });
  h.run(0.3);
  const u = h.unit(id);
  assert.equal(u.skill.id, 'skchr_blkkgt_3');
  assert.ok(u.skill.activate('test', { free: true }));
  h.step();
  const ofx = () => h.eventsOf('fx').filter((e) => e[1] === 'ofx' && e[4]?.name);
  assert.equal(ofx().length, 0, 'none at the activation');
  assert.ok(h.runUntil(() => !u.skill.active, 30));
  h.step();
  const names = ofx().filter((e) => e[4].id === u.id).map((e) => e[4].name);
  assert.deepEqual(names, ['blkkgt_skill_03_end', 'blkkgt_skill_03_start_03', 'blkkgt_skill_03_start_04']);
  const hits = ofx().filter((e) => e[4].name === 'blkkgt_skill_03_hit_2');
  assert.ok(hits.length >= 1);
  assert.ok(hits.every((e) => e[4].src === u.id && e[4].mount === 'hit' && e[4].on !== u.id));
  assert.equal(h.eventsOf('fx').filter((e) => e[1] === 'finale').length, 0);
});

test('the real bindings: 锏 S3 casts the slashes\' own effects at the activation, EndAttack\'s held back', () => {
  const b = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  const sr = b.skills.skchr_blkkgt_3;
  assert.deepEqual(activationCasts('skchr_blkkgt_3', sr).flatMap((e) => e[1]), ['blkkgt_skill_03_start_01', 'blkkgt_skill_03_start_02']);
  assert.deepEqual([...finishCastNames('skchr_blkkgt_3', sr)], ['blkkgt_skill_03_end', 'blkkgt_skill_03_start_03', 'blkkgt_skill_03_start_04']);
});

test('the skill\'s end effect is played through playFx (outfit copy, ground frame), never raw; finish casts skipped', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /!fin\.has\(end\.name\) && !fin\.has\(base\)\) this\.playFx\(view, doc, end\.name, \{ def: 'foot', loop: false \}\);/);
  assert.doesNotMatch(src, /this\.player\.play\(doc\.key, end\.name/);
});
