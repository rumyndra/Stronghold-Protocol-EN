// [CUSTOM] (owner's audit 2026-11-20) an operator the game ships no effect bundle for (盟约·辅助干员 Pith, char_616_pithst)
// reads the document its projectile's prefabs live in (_proj.json: projectile_chr_pithst → csuppo_attack_01_trail / _hit)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const { OfxBattle } = await import('../../public/js/render/ofx/battle.js');

test('Pith: no pithst document (404) → the csuppo document her projectile plays', () => {
  const key = OfxBattle.prototype._key;
  const self = {
    lib: { docs: new Map([['pithst', null]]) },
    bind: { chars: { char_616_pithst: { projRefs: ['projectile_chr_pithst'] } } },
    _projOf: (n) => (n === 'projectile_chr_pithst' ? { main: 'csuppo_attack_01_trail' } : null),
  };
  assert.equal(key.call(self, { info: { spine: 'char_616_pithst' } }), 'csuppo');
  // a document still loading (undefined) or present keeps the own key
  self.lib.docs = new Map();
  assert.equal(key.call(self, { info: { spine: 'char_616_pithst' } }), 'pithst');
  // and the data says so
  const proj = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_proj.json', import.meta.url), 'utf8'));
  if (existsSync(new URL('../../public/assets/ofx/csuppo.json', import.meta.url))) assert.equal(proj.projectile_chr_pithst.main[0], 'csuppo_attack_01_trail');
});
