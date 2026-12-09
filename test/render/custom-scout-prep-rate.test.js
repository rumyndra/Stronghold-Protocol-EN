// [CUSTOM] (owner's report 2026-11-20) a teammate's board scouted in preparation (enterBattle with field.prep) ran its idle
// clips and the elite golden shimmer at the battle's default game rate (2×): it runs at the preparation's speed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('render app: a prep scouting field animates at 1×', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /animRate: \(\) => \(mode === 'battle' && !battleMeta\?\.prep \? interp\.rate : 1\)/);
  assert.match(app, /timeScale: \(\) => \(opts\.playbackTime \? 1 : mode === 'battle' && !battleMeta\?\.prep \? interp\.rate : 1\)/);
  assert.match(app, /prep: meta\.prep === true \}/);
  const game = readFileSync(new URL('../../public/js/screens/game.js', import.meta.url), 'utf8');
  assert.match(game, /view\.enterBattle\(\{ \.\.\.field, units \}\)/);
});

// [CUSTOM] (owner's report 2026-11-20) a lone helper's 联防: a tap where the hidden half's tiles would be opens no tile card
test('render app: a ground tap outside the lit field is ignored in battle', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /const d = mode === 'battle' \? pickTile\(cam, ev\.x, ev\.y, heightAt, tiles\.levels\) : null;\s*const F = d \? tiles\.focus : null;\s*if \(F && !\(d\.row >= F\.r0 && d\.row <= F\.r1 && d\.col >= F\.c0 && d\.col <= F\.c1\)\) return;/);
});
