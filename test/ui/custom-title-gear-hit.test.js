// [CUSTOM 2026-11-27] (owner: "In start menu, the settings icon has a bigger tap hitbox than expected. When tapping bottom
// right of start it goes in settings") the start screen gear's touch area (css/devices.css): the generic 44 px touch square
// (left/top 50 %, translate −50 %) must not survive under the gear's own inset, or the area shifts up-left over START.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CSS = readFileSync(path.join(ROOT, 'public/css/devices.css'), 'utf8');

test('the start screen gear: its touch area is its inset only, and stays under START', () => {
  const at = CSS.indexOf('.sp-coarse .title-conn .settings-btn.btn--square.btn--sm::before {');
  assert.ok(at >= 0, 'the gear touch rule');
  const body = CSS.slice(at, CSS.indexOf('}', at));
  assert.match(body, /inset: -4px -10px -10px -\.06rem;/, 'only 4 px up: START ends 7 px above the row');
  assert.match(body, /width: auto; height: auto; transform: none;/, 'the generic 44 px square is undone');
  const generic = CSS.indexOf('.set-fit__step)::before {');
  assert.ok(generic >= 0 && generic < at, 'the gear rule comes after the generic touch square it overrides');
});
