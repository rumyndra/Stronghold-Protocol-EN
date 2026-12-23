// [CUSTOM 2026-12-23] (owner: "audit passenger fully") 异客's effects as the game draws them: S1's cast effects once (not
// again by the attack its ability makes), S1's hits its own projectile's (pasngr_skill_01_hit) though the instant skill
// has ended when they land, and S3's storm strikes as projectile_chr_pasngr_s3 draws them (the first target's special
// hit, each bounce's chain line and hit, no second hit from the damage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');

test('a cast effect its skill activation played is not cast again by the attack', () => {
  assert.match(src, /const SKILL_CAST_DEDUPE_S = 2;/);
  assert.match(src, /const sc = this\.skillCast\?\.get\(src\.id\);\n\s+if \(sc && sc\.names\.has\(name\) && \(this\.gtime \|\| 0\) <= sc\.until\) \{ sc\.names\.delete\(name\); continue; \}/);
  assert.match(src, /else this\.skillCast\.set\(view\.id, \{ names: new Set\(\[n\]\), until \}\);/);
});

test('a chain shot\'s targets take its projectile\'s hit; storm strikes are drawn once', () => {
  assert.match(src, /const chainHit = chain && chain\.src === src && \(this\.gtime \|\| 0\) <= chain\.until && chain\.hit && this\._docFor\(chain\.hit, doc\) \? chain\.hit : null;/);
  assert.match(src, /else if \(chainHit\) hit = \{ name: chainHit \};/);
  assert.match(src, /if \(storm && storm\.src === src && \(this\.gtime \|\| 0\) - storm\.at <= 0\.2\) return true;/);
});

test('S3 storm strike: special hit on the first, line + hit on each bounce', () => {
  assert.match(src, /const sp = d\.from == null && this\._docFor\('pasngr_skill_03_hit', doc\) \? 'pasngr_skill_03_hit' : null;/);
  assert.match(src, /if \(prev && !prev\.destroyed && tgt && !tgt\.destroyed\) this\._stormLine\(prev, tgt, doc\);/);
  assert.match(src, /const name = \(Array\.isArray\(m\) \? m\[0\] : m\) \|\| 'pasngr_attack_line';/);
});
