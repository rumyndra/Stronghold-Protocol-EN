// [CUSTOM] (owner's report 2026-10-31) 星熊's attack flash: an effect spawned on a bone it does not follow takes the bone's
// position when its first part appears (its particle start delay), not at the swing's first frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const DOC = new URL('../../public/assets/ofx/hsguma.json', import.meta.url);
const doc = fs.existsSync(DOC) ? JSON.parse(fs.readFileSync(DOC)) : null;
const o = Object.create(OfxBattle.prototype);
const view = { muzzlePoint: () => ({ x: 0, y: 0, z: 0 }) };

test('hsguma_attack_01_start (MUZZLE, not held, particles from 0.3 s) is placed 0.3 s in', { skip: !doc }, () => {
  const name = 'hsguma_attack_01_start';
  assert.equal(o._quietLead(view, doc, name, doc.prefabs[name].fx, {}), 0.3);
});

test('a held or followed effect, an effect drawn from the start, and an input effect are placed at once', () => {
  const ps = (d) => ({ n: 'a', ps: { startDelay: d, EmissionModule: {} } });
  const d = (nodes) => ({ prefabs: { x: { nodes } } });
  assert.equal(o._quietLead(view, d([ps(0.3)]), 'x', { loc: 3, hold: 1 }, {}), 0);
  assert.equal(o._quietLead(view, d([ps(0.3)]), 'x', { loc: 3, mp: 2 }, {}), 0);
  assert.equal(o._quietLead(view, d([ps(0.3), { n: 'm', mr: {} }]), 'x', { loc: 3 }, {}), 0);
  assert.equal(o._quietLead(view, d([ps(0.3)]), 'x', { loc: 1 }, {}), 0, 'on the feet');
  assert.equal(o._quietLead(view, d([ps(0.3)]), 'x', { loc: 3 }, { input: true }), 0);
  assert.equal(o._quietLead(view, d([ps(0.2), ps(0.5)]), 'x', { loc: 8 }, {}), 0.2, 'a special point: the earliest part');
});
