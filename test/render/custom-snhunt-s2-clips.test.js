// test/render/custom-snhunt-s2-clips.test.js — [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong
// sound") 雪猎 S2 风雪连弩 is an instant cast whose clips are the whole of it: Skill_2_Begin, Skill_2_Loop once (its two
// OnAttack — the special bullets), Skill_2_End — although the sim turns the skill on and off in one tick (render/spine.js
// ROLE_FIX char_4211_snhunt `once`). Before, the stance rule held the loop and the same-tick off cut straight to the End.
// Real manifest entries (data/assets.json), headless fake PIXI.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const M = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());

function cast(side, slot) {
  const e = M.chars.char_4211_snhunt.spine[side];
  const a = new SpineActor({ animations: Object.keys(e.animations).map((name) => ({ name })) }, e);
  a.setSkillIndex(slot);
  const seq = [];
  const play = a._play.bind(a), queue = a._queue.bind(a);
  a._play = (n, ...r) => { seq.push(['play', n, a.clock]); return play(n, ...r); };
  a._queue = (n, ...r) => { seq.push(['queue', n, a.clock]); return queue(n, ...r); };
  a.setSkill(true);
  a.setSkill(false);   // (the same tick: an instant skill)
  for (let i = 0; i < 60; i++) a.update(1 / 30);
  return { seq, e };
}

test('雪猎 S2: Begin, the Loop once, then End — front and back', () => {
  for (const side of ['front', 'back']) {
    const { seq, e } = cast(side, 1);
    const names = seq.map(([k, n]) => `${k}:${n}`);
    const i = names.indexOf('play:Skill_2_Begin'), j = names.indexOf('queue:Skill_2_Loop'), k = names.indexOf('play:Skill_2_End');
    assert.ok(i >= 0 && j > i && k > j, `${side}: ${names.join(' ')}`);
    // the End only once Begin and the Loop have played (not cut by the same-tick off)
    const want = e.animations.Skill_2_Begin + e.animations.Skill_2_Loop;
    assert.ok(seq[k][2] - seq[i][2] >= want - 1 / 30 - 1e-9, `${side}: End at ${seq[k][2] - seq[i][2]} s, want ≥ ${want}`);
    assert.ok(names.slice(k + 1).some((n) => n === `play:${e.anims.idle}`), `${side}: back to the idle after the End — ${names.join(' ')}`);
  }
});

test('雪猎 S1: its single Skill_1 clip, unchanged', () => {
  const { seq } = cast('front', 0);
  assert.equal(seq[0][1], 'Skill_1', JSON.stringify(seq));
});
