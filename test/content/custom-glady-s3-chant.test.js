// [CUSTOM] (owner's reference video 2026-11-14) 歌蕾蒂娅 S3 runs as her skeleton's clips do (char_474_glady): the hook
// (Skill_3_Startup's OnAttack, 0.367 s) binds the farthest enemy, the whirlpool (+ Skill_3_Chant 1.333 s + Skill_3_Begin's
// OnAttack 0.367 s = 2.2 s) forms on it and lasts the skill's 8 s from there; the client opens the skill with
// Startup → Chant → Begin, and the whirlpool is drawn once (gladyTornado; the kit no longer sends its own copy).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const ID = 'chess_char_4_12_a';
const fxOf = (h, k) => h.eventsOf('fx').filter((e) => e[1] === k);

test('the hook at 0.367 s, the whirlpool at 2.2 s for the full duration, the net at the end', () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: ID, row: 10, col: 3 }], timeLimit: 200, autoFinish: false, captureNoisy: true });
  h.step();
  const u = h.unit(ID);
  const far = h.spawn('enemy_dummy', { pos: [10, 6] });
  h.step();
  const dur = u.skill.duration;
  assert.ok(u.skill.activate('test', { free: true }));
  const t0 = h.b.time;
  h.run(0.3);
  assert.ok(!far.statuses?.bind && !fxOf(h, 'shot').length, 'nothing before the hook');
  h.run(0.15);
  assert.equal(fxOf(h, 'shot')[0]?.[4].proj, 'projectile_chr_glady_s3_1');
  assert.equal(u.mem.tornado, null, 'no whirlpool while she chants');
  h.run(1.85);
  const tor = fxOf(h, 'tornado');
  assert.equal(tor.length, 1);
  assert.ok(Math.abs(tor[0][4].duration - dur) < 0.1, `the whirlpool lasts the skill's ${dur} s`);
  assert.ok(!h.eventsOf('fx').some((e) => e[1] === 'ofx' && e[4].key === `glady:s3:${u.id}` && !e[4].stop), 'no second whirlpool');
  assert.ok(h.runUntil(() => !u.skill.active, 20));
  assert.ok(Math.abs(h.b.time - t0 - (2.2 + dur)) < 0.1, 'the skill: 2.2 s + its duration');
  assert.equal(fxOf(h, 'shot').at(-1)[4].proj, 'projectile_chr_glady_s3_3', 'the net');
});

test('client: Startup → Chant → Begin when the skeleton has them; the whirlpool answers the kit\'s stop key', () => {
  const sp = readFileSync(new URL('../../public/js/render/spine.js', import.meta.url), 'utf8');
  assert.match(sp, /const pre = this\._skillPrefix\(\), up = `\$\{pre\}_Startup`, chant = `\$\{pre\}_Chant`;/);
  assert.ok(sp.includes('this._queue(chant, false);\n          this._queue(sk.begin, false);'));
  const bt = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.ok(bt.includes('const key = `glady:s3:${view.id}`, z = { x, y, gs };'));
});
