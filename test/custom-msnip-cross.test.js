// [CUSTOM] (owner's report 2026-11-06: 重弩突袭者 showed no attack and no bolt) its 直击 is shown as the model's skill
// state (UF.SKILL while it charges) and its 'cast' swings no Attack clip; the bolt comes with an 'atk' event
import test from 'node:test';
import assert from 'node:assert/strict';
import { UF } from '../shared/constants.js';
import { flagsOf } from '../server/sim/snapshot.js';
import { attackSkillOf } from '../server/sim/content/enemies/helpers.js';
import { readFileSync } from 'node:fs';

test('直击 is an attack-turn skill shown as the skill state', () => {
  assert.deepEqual(attackSkillOf('enemy_1404_msnip', 'CrossAttack'), { atk: true, clip: 0, own: true, state: true });
  assert.equal(attackSkillOf('enemy_1517_xi', 'CrossAttack').state, undefined, '“自在” keeps its own clip');
});

test('an enemy\'s skillAnim flag is the SKILL bit; an ally\'s is not', () => {
  const e = { side: 'enemy', blockedBy: null, buffs: [], s: { flags: { skillAnim: true }, shield: 0 }, skill: null, motion: 'WALK' };
  assert.ok(flagsOf(e) & UF.SKILL);
  e.side = 'ally'; e.blocking = [];
  assert.equal(flagsOf(e) & UF.SKILL, 0);
});

test('the kit charges with skillAnim and sends the bolt\'s atk', () => {
  const src = readFileSync(new URL('../server/sim/content/enemies/invisible.js', import.meta.url), 'utf8');
  assert.match(src, /key: 'ab:crossCharge', duration: CROSS_CHARGE, flags: \{ skillAnim: true \}/);
  assert.match(src, /b\._ev\(\['atk', e\.id, tt\.id, 'enemy'\]\)/);
});
