// [CUSTOM 2026-12-15] (owner: "nothing shows until l2d is fully loaded") an animated illustration with effect layers is
// never shown before they are all in: no time limit lets it show without them (荒芜拉普兰德's outfit lost its backdrop).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

for (const f of ['public/js/render/dynIllust.js', 'public/js/render/dynWorker.js']) {
  test(`${f}: shown only once its effect layers are in`, () => {
    const src = fs.readFileSync(f, 'utf8');
    const live = src.split('\n').filter((l) => /setLive\((inst, )?true\)/.test(l) && /waited/.test(l));
    assert.equal(live.length, 1);
    assert.match(live[0], /!(sc\.)?fxWait &&/);
    assert.doesNotMatch(live[0], /FX_WAIT_MS/);
  });
}

// [CUSTOM 2026-12-15] (owner: "Remove it until it's ready so I don't mistake it for bug again") the place shows the
// still picture only when the animation fails: no timer gives up on a slow one
test('ui/dynArt.js: no time limit on the wait for an animation', () => {
  const src = fs.readFileSync('public/js/ui/dynArt.js', 'utf8');
  assert.doesNotMatch(src, /WAIT_MS|setTimeout/);
  assert.match(src, /\.catch\(\(e\) => \{ console\.warn\('\[dyn illust\]', e\); wait\(false\); parent\?\.removeAttribute\('data-dyn-hold'\); \}\)/);
});
