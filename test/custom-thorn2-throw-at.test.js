// [CUSTOM] (owner's report 2026-11-07: "thorns the lodestar's projectile s2 thrown is missing") her alchemy unit leaves her
// hand at the skill clip's OnAttack (data/assets.json spine hits: Skill 0.6, Skill_2 0.567, Skill_3_Loop 0.7) — the client
// launches the sim's cast-time 'lob' then (ofx/battle.js LOB_AT), and the landed effects wait for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle, LOB_AT } from '../public/js/render/ofx/battle.js';

test('the throw times follow her clips', () => {
  const a = JSON.parse(readFileSync(new URL('../data/assets.json', import.meta.url), 'utf8')).chars.char_1039_thorn2.spine.front.hits;
  assert.equal(LOB_AT.projectile_chr_thorn2_s1, a.Skill[0]);
  assert.equal(LOB_AT.projectile_chr_thorn2_s2, a.Skill_2[0]);
  assert.equal(LOB_AT.projectile_chr_thorn2_s3, a.Skill_3_Loop[0]);
});

test('lob: launched after the throw time; the landing waits for throw + flight', () => {
  const o = Object.create(OfxBattle.prototype);
  const launches = [];
  Object.assign(o, {
    enabled: true, pending: [], lobs: [], trails: [], gen: 1, gtime: 10,
    proj: {}, _ts: () => 1, _spot: (x, y) => ({ x, y }),
    _doc: () => ({ key: 'thorn2' }), _docFor: (n, d) => d,
    _projOf: () => ({ main: 'thorn2_attack_trail', reached: 'thorn2_skill_02_token', mv: null }),
    _launch: (...args) => { launches.push(args); o.trails.push({}); return true; },
  });
  const src = { id: 1, alive: true };
  assert.equal(o.lob(src, 5, 6, { proj: 'projectile_chr_thorn2_s2', t: 0.27 }), true);
  assert.equal(launches.length, 0);
  assert.equal(o.pending.length, 1);
  assert.equal(o.pending[0].t, 0.567);
  o.pending[0].fn();
  assert.equal(launches.length, 1);
  assert.ok(Math.abs(o.lobs[0].flight - (0.567 + 0.27)) < 1e-9);
});
