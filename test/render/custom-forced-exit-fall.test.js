// [CUSTOM 2026-12-08] (owner: "Looks like it gets deploy sound and animation, but only gets down animation, no sound?")
// an operator entering 联防 down (sim 'die' reason FORCED_EXIT) falls with its death clip, as the game's footage shows —
// no burst, no sound; held at once only when the event comes late.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deathSfxUrl } from '../../public/js/audio.js';
import { FORCED_EXIT, showsDeathFx } from '../../public/js/render/app/info.js';

test('the live die event: a fall (held only when late), no generic burst', () => {
  const src = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(src, /v\.die\(e\[2\] === FORCED_EXIT && \(LATE\.get\(e\) \|\| 0\) > 0\)/);
  assert.equal(showsDeathFx({ kind: 'op' }, false, FORCED_EXIT), false);
});

test('no knocked-out sound for it', () => {
  const m = { audio: { sfx: { battle: { charDie: '/x/b_char_dead.mp3' }, units: {} } } };
  assert.equal(deathSfxUrl(m, { side: 'ally', kind: 'op', def: 'char_x' }, { reason: FORCED_EXIT }), null);
  assert.equal(deathSfxUrl(m, { side: 'ally', kind: 'op', def: 'char_x' }, { reason: 'killed' }), '/x/b_char_dead.mp3');
});
