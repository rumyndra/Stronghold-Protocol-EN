// [CUSTOM 2026-12-02] (owner: "Audit withering collector disciple bounty enemy and his summons") 枯朽萃聚使徒's BornBugs
// plays its official cast (anim Skill, enemy_wdarft_skill_start_01); a diving 枯朽之种 dies on Die_2 (its prefab's DieMode)
// with no generic phase puff
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FORMS } from '../../public/js/render/units.js';
import { fxSpec } from '../../public/js/render/fx/kinds.js';

test('枯朽萃聚使徒 is an enemy whose skill cast plays its official effect and clip', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  for (const set of ['ENEMY_CAST_FX', 'ENEMY_CAST_ANIM']) {
    const line = src.split('\n').find((l) => l.startsWith(`const ${set} = new Set(`));
    assert.ok(line.includes("'enemy_1321_wdarft'"), set);
  }
});

test('枯朽之种 dieMode: Die → Die_2, silent', () => {
  assert.equal(FORMS.enemy_1269_nhfly.dieMode.roles.die, 'Die_2');
  assert.equal(fxSpec('phase', { kind: 'dieMode' }).a, 'none');
});
