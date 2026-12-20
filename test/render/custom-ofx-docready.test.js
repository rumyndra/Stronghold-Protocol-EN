// [CUSTOM 2026-11-28] (owner: "game froze, browser tab became irresponsive … at the start of battle start", caught in the
// debugger as skill ↔ known.burst at battle.js 4555) a skill that starts while the unit's effects are not in waits for
// them and runs again — for an outfit that swaps effects, until its sk_<key> document is in too (OfxBattle._docReady).
// Waiting on the operator's own document, already in, resolved at once while sk_<key> was still fetched: the retry
// queued itself again in the same microtask checkpoint, forever, and the fetch (a task) never got to run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const docs = new Map();
  const base = { key: 'archet', prefabs: { archet_skill_01: {} }, mats: {}, meshes: {}, clips: {} };
  docs.set('archet', base);
  let release;
  // sk_archet: still on its way (a fetch — resolves in a later task)
  const sk = new Promise((res) => { release = () => { const d = { key: 'sk_archet', prefabs: { 'archet_skill_01_sale#14': {} }, mats: {}, meshes: {}, clips: {} }; docs.set('sk_archet', d); res(d); }; });
  docs.set('sk_archet', sk);
  const lib = {
    docs,
    doc: (k) => { const d = docs.get(k); return d && !(d instanceof Promise) ? d : null; },
    load: (k) => { const d = docs.get(k); return d instanceof Promise ? d : Promise.resolve(d ?? null); },
  };
  const skin = { fx: { effects: { archet_skill_01: 'archet_skill_01_sale#14' } } };
  const calls = { skill: 0, ran: 0 };
  Object.assign(o, {
    enabled: true, skills: new Map(), marks: new Map(), lib,
    _key: () => 'archet', _skin: () => skin, _rec: () => ({}), _skillNum: () => 1,
  });
  const orig = OfxBattle.prototype.skill;
  o.skill = function (view, on, opts) {
    calls.skill++;
    if (calls.skill > 50) throw new Error('retry loop');   // the old code: thousands of calls with no task in between
    if (this._doc(view)) { calls.ran++; return { burst: true, aura: true }; }
    return orig.call(this, view, on, opts);
  };
  return { o, calls, release, docs };
}

const view = () => ({ id: 7, alive: true, statuses: new Set(['skill']), info: { spine: 'char_332_archet', skin: 'char_332_archet@sale#14' } });

test('a skill waiting for an outfit\'s sk_<key> runs once it is in, without spinning meanwhile', async () => {
  const { o, calls, release, docs } = fake();
  const v = view();
  o.skill(v, true);
  // a few task turns with sk_archet still loading: no retry has run (the old code had already looped without end)
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.skill, 1);
  release();
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.skill, 2);
  assert.equal(calls.ran, 1);
  // the operator's document with the outfit's effect under the base name
  assert.ok(docs.get('archet@char_332_archet@sale#14').prefabs.archet_skill_01);
});

test('an sk_<key> that cannot be had (a failed request) ends the wait instead of retrying', async () => {
  const { o, calls, docs } = fake();
  docs.set('sk_archet', Promise.resolve(null).then(() => { docs.delete('sk_archet'); return null; }));
  o.lib.load = (k) => { const d = docs.get(k); return d instanceof Promise ? d : Promise.resolve(d ?? null); };
  // a later load of sk_archet fails again (deleted → load gives null without a fetch here)
  o.skill(view(), true);
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  assert.ok(calls.skill <= 2, `retried ${calls.skill} times`);
});

// [CUSTOM 2026-11-30] (owner: "are outfits covered by the preloads? sometimes i see effects fallback on first use") a view's
// preload prepares from the document it plays from: an outfit's swapped effects included (_docReady, not the operator's own)
test('prepare() waits for and prepares the outfit\'s document, not only the operator\'s', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('  prepare(view, warm = false) {'), src.indexOf('  _key(view) {'));
  assert.match(body, /Promise\.all\(\[this\._docReady\(view\), this\.projReady, this\.bindReady\]\)\.then\(\(\[doc\]\) => \{/);
  assert.doesNotMatch(body, /this\.lib\.prepare\(key, /, 'every prepare under the played document\'s key');
});
