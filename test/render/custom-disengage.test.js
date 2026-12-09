// test/render/custom-disengage.test.js — [CUSTOM] an operator whose target is gone (snapshot UF.NOTARGET) ends its
// attack loop with the swing in progress, not ~1.4 attack intervals later (no extra swing at nothing).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());

function actor(charId) {
  const entry = assets.chars[charId].spine.front;
  return new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
}
const run = (a, s, dt = 1 / 60) => { for (let t = 0; t < s - 1e-9; t += dt) a.update(dt); };

test('no target: the attack ends within one swing', () => {
  const id = Object.keys(assets.chars).find((k) => assets.chars[k].spine?.front?.animations?.Attack_Loop || assets.chars[k].spine?.front?.animations?.Attack);
  const iv = 1.2;
  const a = actor(id), b = actor(id);
  for (const x of [a, b]) { x.attack(iv); run(x, iv); x.attack(iv); }
  // the target falls with this last attack: `a` is told, `b` is not
  let ta = 0, tb = 0;
  for (let t = 0; t < 4; t += 1 / 60) {
    a.disengage(); a.update(1 / 60); b.update(1 / 60);
    if (a.mode === 'attack') ta = t;
    if (b.mode === 'attack') tb = t;
  }
  assert.ok(ta <= iv + 0.05, `ends within the swing (${ta.toFixed(2)} s)`);
  // (0.3.3 merge: upstream's #506 plays one clip per attack, so without the flag the clip ends there too)
  assert.ok(tb <= iv + 0.05, `one clip per attack (${tb.toFixed(2)} s)`);
});

test('惊蛰 with her skill on: the skill attack loop ends within the swing too', () => {
  const iv = 2.3;
  const a = actor('char_306_leizi');
  a.setSkillIndex(1);
  a.setSkill(true);
  for (let t = 0; t < 0.5; t += 1 / 60) a.update(1 / 60);
  a.attack(iv);
  let ta = 0;
  for (let t = 0; t < 5; t += 1 / 60) { a.disengage(); a.update(1 / 60); if (a.mode === 'attack') ta = t; }
  assert.ok(ta <= iv + 0.05, `ends within the swing (${ta.toFixed(2)} s, old timing ${(iv * 1.4).toFixed(2)} s)`);
});
