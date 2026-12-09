// [CUSTOM 2026-11-26] (owner: "gpu usage going up … when settings is open in front of map" — "can it just be rendered at a
// lower resolution? rendering full then blurring it seems silly") a dialog with the usual veil over the match field: the
// field drawn at a quarter of its resolution and a few times a second, the veil's live blur off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('components: a dialog with the usual veil counts as covering; its own veil (the downed plate) does not', () => {
  const c = read('public/js/ui/components.js');
  assert.match(c, /const token = \{ cover: !veilClass \};\n\s*modalStack\.push\(token\);\n\s*notifyCover\(\);/);
  assert.match(c, /if \(i >= 0\) modalStack\.splice\(i, 1\);\n\s*notifyCover\(\);/);
  assert.match(c, /export function onFieldCover\(fn\)/);
});

test('game screen: covered → setCovered, the field held, the class that drops the blur', () => {
  const g = read('public/js/screens/game.js');
  assert.match(g, /useEffect\(\(\) => onFieldCover\(setFieldCovered\), \[\]\);/);
  assert.match(g, /view\?\.setCovered\?\.\(fieldCovered\)/);
  assert.match(g, /root\?\.classList\.toggle\('sp-field-covered', fieldCovered\)/);
  assert.match(g, /holdField\(bootShown\); return \(\) => holdField\(false\); \}, \[bootShown\]\);/);
  assert.match(g, /coverField\(fieldCovered\); return \(\) => coverField\(false\); \}, \[fieldCovered\]\);/);
  assert.match(read('public/css/screens/game.css'), /\.sp-field-covered \.modal \{ -webkit-backdrop-filter: none; backdrop-filter: none; \}/);
  assert.match(read('public/js/ui/fieldHost.js'), /'setCovered'\]/);
});

test('render app: half the resolution and 60 frames a second while covered', async () => {
  const app = read('public/js/render/app.js');
  assert.match(app, /export const COVER_SCALE = 0\.5;/);
  // [CUSTOM 2026-11-26] (owner: "Make opening settings hold 60fps instead of 30")
  const { COVER_FPS, coverCap, frameDue } = await import('../../public/js/render/fpsCap.js');
  assert.equal(COVER_FPS, 60);
  assert.equal(coverCap(0, true), 60);
  assert.equal(coverCap(120, true), 60);
  assert.equal(coverCap(45, true), 45);
  assert.equal(coverCap(0, false), 0);
  assert.equal(coverCap(90, false), 90);
  // a 60 Hz screen with refresh jitter keeps every frame under the cover cap; a 120 Hz screen draws every other one
  const run = (gap, n) => { const st = { last: -Infinity }; let d = 0, t = 0; for (let i = 0; i < n; i++) { t += gap + (i % 2 ? 0.2 : -0.2); if (frameDue(st, t, coverCap(0, true))) d++; } return d; };
  assert.equal(run(1000 / 60, 600), 600);
  assert.ok(Math.abs(run(1000 / 120, 1200) - 600) <= 2);
  assert.match(app, /\* \(settings\.resolution > 0 \? settings\.resolution : 1\) \* coverScale;/);
  assert.match(app, /setCovered\(on\) \{\n\s*const k = on \? COVER_SCALE : 1;/);
  assert.match(app, /resize\(\);\n[^\n]*\n[^\n]*\n\s*try \{ frame\(\); app\.render\(\); \}/, 'redrawn at once: no black frame');
});
