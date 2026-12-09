// [CUSTOM] (owner's call 2026-11-13: "make it capped at whatever the screens refresh rate is … because its different on
// my computer") the field is drawn on every animation frame — the screen's own refresh rate (120 Hz phone, 144 Hz
// monitor) — with no cap of its own (the 60 fps pacer tried the same night is gone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('no frame cap of the game own: the ticker runs on every refresh', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /framePacer|tk\.update = /);
  assert.doesNotMatch(app, /ticker\.maxFPS\s*=/);
});
