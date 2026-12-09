// [CUSTOM] (owner's reference video 2026-11-14) 歌蕾蒂娅 S3: the whirlpool at once (with its sounds), the water swirl
// (glady_skill_03_buff_to_enemy) on her, no attacks while it runs (her S3 mode has no attack ability), the 捕网 on
// Skill_3_Begin's OnAttack 0.367 s after the end, her swirl and no attacks through Begin + Loop (1.966 s); the client's clips Startup → Chant (held) → Begin; the Disturb Origin
// rings keep 2 × colour × alpha after their fade-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const ID = 'chess_char_4_12_a';
const fx = (h, k) => h.eventsOf('fx').filter((e) => e[1] === k);

test('sim: at once, her swirl on her, sounds, no attacks, the net 0.367 s after', () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: ID, row: 10, col: 3 }], timeLimit: 200, autoFinish: false, captureNoisy: true, hooks: ['attack'] });
  h.step();
  const u = h.unit(ID);
  h.spawn('enemy_dummy', { pos: [10, 4] });
  h.spawn('enemy_dummy', { pos: [10, 6] });
  h.step();
  assert.ok(u.skill.activate('test', { free: true }));
  const tor = fx(h, 'tornado');
  assert.equal(tor.length, 1, 'the whirlpool at once');
  assert.equal(tor[0][4].sfx, 'battle.ON_ABILITY_ON.skchr_glady_3.2');
  assert.equal(fx(h, 'shot')[0][4].sfx, 'battle.ON_ABILITY_START.skchr_glady_3.1');
  const sw = fx(h, 'ofx').find((e) => e[4].name === 'glady_skill_03_buff_to_enemy');
  assert.equal(sw[4].on, u.id, 'the swirl on her');
  h.run(0.6);   // (an attack already wound up as she casts may still land)
  const a0 = h.hooksOf('attack').filter((c) => c.attacker === u).length;
  assert.ok(h.runUntil(() => !u.skill.active, 20));
  assert.equal(h.hooksOf('attack').filter((c) => c.attacker === u).length, a0, 'no attacks during S3');
  assert.ok(fx(h, 'tornadoPulse').some((e) => e[4].sfx === 'battle.ON_PROJECTILE_HIT.projectile_chr_glady_s3_2'));
  const tEnd = h.b.time;
  assert.ok(!fx(h, 'shot').some((e) => e[4].proj === 'projectile_chr_glady_s3_3'));
  assert.ok(h.runUntil(() => fx(h, 'shot').some((e) => e[4].proj === 'projectile_chr_glady_s3_3'), 2));
  assert.ok(Math.abs(h.b.time - tEnd - 0.367) < 0.07, 'the net on Begin\'s OnAttack');
  // her finish (Begin + Loop, 1.966 s): the swirl stays, no attack meanwhile
  const a1 = h.hooksOf('attack').filter((c) => c.attacker === u).length;
  h.run(1.5);
  assert.equal(h.hooksOf('attack').filter((c) => c.attacker === u).length, a1, 'no attack during her finish');
  assert.ok(!fx(h, 'ofx').some((e) => e[4].key === `glady:s3bind:${u.id}` && e[4].stop), 'the swirl still on');
  assert.ok(h.runUntil(() => fx(h, 'ofx').some((e) => e[4].key === `glady:s3bind:${u.id}` && e[4].stop), 1));
});

test('client: her S3 clips and the Disturb Origin tint', () => {
  const sp = readFileSync(new URL('../../public/js/render/spine.js', import.meta.url), 'utf8');
  assert.ok(sp.includes("2: { begin: 'Skill_3_Startup', loop: 'Skill_3_Chant', end: 'Skill_3_Begin', after: 'Skill_3_Loop', index: 2, idle: null }"));
  assert.ok(sp.includes('if (sk.after && this.has(sk.after)) { this._queue(sk.after, false); this.skillEndUntil += this.dur(sk.after); }'));
  const pl = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  assert.ok(pl.includes("if (animCol && /\\/Disturb\\/Disturb Origin$/.test(st.mat.sh || '')) {"));
  assert.ok(pl.includes('for (let i = 0; i < 4; i++) tint[i] = 2 * col[i] * col[3];'));
});
