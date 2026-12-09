// [CUSTOM] (owner's report 2026-11-20) 萨卡兹大剑手 slid along in his Attack_Idle stance: the walk (setBase 'move') came
// while the swing played, so when the clip ended he held Attack_Idle and the unchanged base never brought Move back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi } from './fakepixi.js';

const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());

function actor() {
  const entry = assets.enemies.enemy_1010_demon.spine;
  const a = new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
  a.clipPerAttack = true;
  return a;
}
const run = (a, s) => { for (let t = 0; t < s; t += 1 / 60) a.update(1 / 60); };
const strike = { begin: null, loop: 'Attack_NoPre', end: 'Attack_Idle', holds: true };

test('a walk that starts during the swing: Move once the clip is over, not the held Attack_Idle', () => {
  const a = actor();
  a.setBase('idle');
  a.castStrike(strike);
  a.attack(1.1, false);
  a.setBase('move');   // unblocked mid-swing
  run(a, 2);
  assert.equal(a.mode, 'base');
  assert.equal(a.current, a._baseName(), 'walking clip');
  assert.notEqual(a.current, 'Attack_Idle');
});

test('standing after the swing holds Attack_Idle, and a later walk replaces it', () => {
  const a = actor();
  a.setBase('idle');
  a.castStrike(strike);
  a.attack(1.1, false);
  run(a, 2);
  assert.equal(a.current, 'Attack_Idle', 'the sword kept out');
  a.setBase('move');
  assert.equal(a.current, a._baseName());
  assert.notEqual(a.current, 'Attack_Idle');
});
