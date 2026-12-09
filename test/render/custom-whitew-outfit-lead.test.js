// [CUSTOM 2026-12-01] (owner: "Check Lappland (not alter), with her outfit, attack projectile is missing") the projectile
// lead (render/ofx/battle.js PROJ_LEAD: her default wave drawn 2.1 tiles back so its crescent leaves her hand) is keyed by
// the prefab drawn — its root node's name — not by the effect name the projectile asks for: her boc#1 outfit swaps its own
// wave in under that name, with its streak at its root; drawn 2.1 tiles back it started behind her and faded out short of
// the enemy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('the lead follows the prefab drawn: the default wave keeps it, the outfit’s has none', () => {
  const src = read('public/js/render/ofx/battle.js');
  assert.match(src, /const leadKey = \(doc, name\) => doc\?\.prefabs\?\.\[name\]\?\.nodes\?\.\[0\]\?\.n \|\| name;/);
  assert.match(src, /const lk = leadKey\(doc, name\);\n\s+const p0 = leadBack\(lk,/);
  assert.match(src, /if \(tr\.lead && PROJ_LEAD\.has\(tr\.lead\) && !tr\.returning\) \{ const q = leadBack\(tr\.lead,/);
  const base = JSON.parse(read('public/assets/ofx/whitew.json'));
  assert.equal(base.prefabs.whitew_attack_02_trail.nodes[0].n, 'whitew_attack_02_trail', 'the default wave: its own name, the lead applies');
  if (existsSync(new URL('../../public/assets/ofx/sk_whitew.json', import.meta.url))) {
    const sk = JSON.parse(read('public/assets/ofx/sk_whitew.json'));
    assert.equal(sk.prefabs['whitew_attack_02_trail_boc#1'].nodes[0].n, 'whitew_attack_02_trail_boc#1', 'the outfit’s: another name, no lead');
  }
});
