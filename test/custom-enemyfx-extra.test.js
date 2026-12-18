// [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") the enemies' effects their bindings never name — those
// their buff templates create and their prefab's skill / talent components carry (tools/ofx/enemyfx_extra.py) — are in
// the effects build's list (tools/ofx/spec.json), each in its enemy's document, so tools/ofx/build.py exports them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(`../tools/ofx/${p}`, import.meta.url), 'utf8'));

test('every effect the extra step added is in its enemy document of the build list', () => {
  const spec = read('spec.json').docs, { added, named } = read('enemyfx_extra.json');
  let n = 0;
  for (const [doc, names] of Object.entries(added)) {
    assert.ok(doc.startsWith('enemy_'), doc);
    const have = new Set(spec[doc] || []);
    for (const x of names) { assert.ok(have.has(x), `${doc}: ${x}`); n += 1; }
  }
  assert.ok(n >= 171, `${n} effects`);
  // where the game names them is kept for the wiring (a template or a prefab component)
  for (const [eff, v] of Object.entries(named)) assert.ok(v.doc && v.by.length && v.by.every((b) => /^(template|prefab) /.test(b)), eff);
  // e.g. enemy_10029_vtshld's shield (its buff template's effect)
  assert.ok(spec.enemy_10029_vtshld.includes('enemy_vtshld_shield_01'));
});
