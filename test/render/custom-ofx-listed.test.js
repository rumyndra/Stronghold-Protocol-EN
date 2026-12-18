// [CUSTOM 2026-12-17] (owner: "Pith strategy gives an operator, this operator always plays a standin effect on his first
// attack, doesn't load effect or something, and subsequent attacks are properly loaded") an operator the install has no
// effect document for (盟约·辅助干员, char_616_pithst) plays from its projectile's document (csuppo) from its first attack:
// the effects' index (lib.listed) says so before its own fetch has come back 404.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { OfxBattle } = await import('../../public/js/render/ofx/battle.js');

const pith = (listed) => ({
  lib: { docs: new Map(), listed: (k) => listed(k) },
  bind: { chars: { char_616_pithst: { projRefs: ['projectile_chr_pithst'] } } },
  _projOf: (n) => (n === 'projectile_chr_pithst' ? { main: 'csuppo_attack_01_trail' } : null),
});
const view = { info: { spine: 'char_616_pithst' } };

test('not in the effects index: the projectile\'s document at once, before any fetch', () => {
  assert.equal(OfxBattle.prototype._key.call(pith((k) => k !== 'pithst'), view), 'csuppo');
});

test('in the index, or the index not in yet: its own document (an operator with effects of its own keeps them)', () => {
  assert.equal(OfxBattle.prototype._key.call(pith(() => true), view), 'pithst');
  assert.equal(OfxBattle.prototype._key.call(pith(() => undefined), view), 'pithst');
});

test('prepare waits for the index and the bindings once, then prepares', async () => {
  let calls = 0, resolve;
  const ready = new Promise((r) => { resolve = r; });
  const self = {
    lib: { listed: () => undefined, listReady: () => ready },
    bindReady: Promise.resolve(),
    _key: () => { calls++; return null; },
    prepare: OfxBattle.prototype.prepare,
  };
  const v = { info: { spine: 'char_616_pithst' } };
  self.prepare(v);
  assert.equal(calls, 0, 'nothing keyed before the index');
  resolve();
  await ready; await Promise.resolve(); await Promise.resolve();
  assert.equal(calls, 1, 'keyed once the index is in');
});
