// [CUSTOM] (owner's report 2026-11-05: 至简's attack showed no projectile) a prefab saved with its root switched off is
// switched on when played (the game activates the effect as it spawns) — only nodes under the root keep their saved off
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('至简 malist_attack_trail: saved with its root off (precondition), and the player switches a root on', () => {
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/malist.json', import.meta.url)));
  for (const name of ['malist_attack_trail', 'malist_attack_start']) assert.equal(doc.prefabs[name].nodes[0].off, 1, name);
  const src = readFileSync(new URL('../../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  assert.match(src, /on: n\.p < 0 \|\| !n\.off/, 'root on, the rest as saved');
});
