// [CUSTOM 2026-12-21] (owner: "when viewing teammates boards, the effects dont appear in time, stuff like frozen ice on
// enemies or some operator effects" — "can the player's client just wait a little bit until the stuff is loaded before
// viewing?") OfxBattle.preloadUnits loads a field's units' effects and the shared status effects ('buff') and resolves
// once nothing is still loading (or at its time limit); screens/game.js holds a teammate's battle until then
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const docs = new Map(), tex = new Map();
  const warm = [], prepared = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  docs.set('buff', { key: 'buff', prefabs: { buff_frozen: {}, buff_stun: {} } });
  const pending = gate.then(() => { tex.get('ice').ready = true; });
  tex.set('ice', { ready: false, promise: pending });
  Object.assign(o, {
    lib: { docs, tex, load: (k) => Promise.resolve(docs.get(k)), prepare: (k, n) => prepared.push(`${k}/${n}`), listReady: () => Promise.resolve() },
    bindReady: null, projReady: null,
    prepare: (view, w) => warm.push([view.info.id, w]),
  });
  return { o, warm, prepared, release };
}

test('waits for the files in flight, prepares each unit warm and the status effects', async () => {
  const { o, warm, prepared, release } = fake();
  let done = false;
  const p = o.preloadUnits([{ id: 7, spine: 'char_1012_skadi2' }, { id: 9, side: 'enemy', spine: 'enemy_1007_slime' }], 2000).then(() => { done = true; });
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(done, false);
  assert.deepEqual(warm, [[7, true], [9, true]]);
  assert.ok(prepared.includes('buff/buff_frozen') && prepared.includes('buff/buff_stun'));
  release();
  await p;
  assert.equal(done, true);
});

test('gives up at its time limit', async () => {
  const { o } = fake();
  let done = false;
  o.preloadUnits([], 300).then(() => { done = true; });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(done, true);
});

test('a teammate\'s battle is entered once preloadUnits has resolved', () => {
  const src = readFileSync(new URL('../../public/js/screens/game.js', import.meta.url), 'utf8');
  const i = src.indexOf('view.preloadUnits(field.units)');
  const j = src.indexOf('enteredFieldRef.current = field;', i);
  assert.ok(i > 0 && j > i);
  assert.match(src, /holdSeq, fxReadySeq\]\);/);
});
