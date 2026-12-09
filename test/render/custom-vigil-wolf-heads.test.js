// [CUSTOM 2026-12-01] (owner, with a video of the game: "The wolf token also has heads based on how many lives it has …
// outfit and default, we only have fallback dots") 伺夜's 狼群 shows a spectral head per 狼影 beyond the wolf
// (OfxBattle.wolfHeadsFx): vigil_token_sub_start_<i> looping while left ≥ i + 1, vigil_token_sub_die_<i> once when lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key: 'vigil', prefabs: { vigil_token_sub_start_1: {}, vigil_token_sub_start_2: {}, vigil_token_sub_die_1: {}, vigil_token_sub_die_2: {} } };
  Object.assign(o, {
    enabled: true, statusFx: new Map(),
    _doc: () => doc, _docFor: (n, d) => (d?.prefabs?.[n] ? d : null),
    playFx: (view, d, name, opts) => { const g = { view, name, opts, stopped: false, stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}

test('a head per 狼影 beyond the wolf, held and looping; a lost one stops and plays its death', () => {
  const { o, played } = fake();
  const wolf = { id: 5, wolves: [3, 3], alive: true };
  const other = { id: 6, alive: true };
  o.wolfHeadsFx([wolf, other]);
  o.wolfHeadsFx([wolf, other]);
  assert.deepEqual(played.map((g) => [g.name, g.opts.loop, g.opts.hold]), [['vigil_token_sub_start_1', true, true], ['vigil_token_sub_start_2', true, true]]);
  wolf.wolves = [2, 3];
  o.wolfHeadsFx([wolf]);
  assert.equal(played[1].stopped, true);
  assert.equal(played[0].stopped, false);
  assert.deepEqual(played.slice(2).map((g) => [g.name, g.opts.loop]), [['vigil_token_sub_die_2', false]]);
  wolf.wolves = [1, 3];
  o.wolfHeadsFx([wolf]);
  assert.equal(played[0].stopped, true);
  assert.deepEqual(played.slice(3).map((g) => g.name), ['vigil_token_sub_die_1']);
  // the pack regrows (the talent's 狼影 back): its head again
  wolf.wolves = [2, 3];
  o.wolfHeadsFx([wolf]);
  assert.equal(played.at(-1).name, 'vigil_token_sub_start_1');
});

test('the wolf down or effects off: the heads go without a death effect; enemies never', () => {
  const { o, played } = fake();
  const wolf = { id: 5, wolves: [3, 3], alive: true };
  o.wolfHeadsFx([wolf]);
  wolf.alive = false;
  o.wolfHeadsFx([wolf]);
  assert.ok(played.slice(0, 2).every((g) => g.stopped));
  assert.equal(played.length, 2, 'no death effect for the wolf itself going');
  const { o: o2, played: p2 } = fake();
  o2.wolfHeadsFx([{ id: 9, wolves: [3, 3], alive: true, isEnemy: true }]);
  assert.equal(p2.length, 0);
});

test('the frame loop drives it', () => {
  assert.match(readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8'), /ofx\.wolfHeadsFx\(views\.values\(\)\);/);
});

// [CUSTOM 2026-12-02] (owner: "theres no heads just the placeholder dots") the bindings name no document for the wolf
// (token_10028_vigil_wolf): the heads come from 伺夜's own (vigil.json), with the outfit's swaps when the wolf wears one
test('the wolf has no document of its own: 伺夜\'s is used, the outfit\'s swaps over it', () => {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const vigil = { key: 'vigil', prefabs: { vigil_token_sub_start_1: {}, vigil_token_sub_start_2: {} } };
  const outfit = { key: 'vigil@skin', prefabs: { vigil_token_sub_start_1: { o: 1 }, vigil_token_sub_start_2: { o: 1 } } };
  let skinned = null;
  Object.assign(o, {
    enabled: true, statusFx: new Map(),
    lib: { doc: (k) => (k === 'vigil' ? vigil : null), load() {} },
    _doc: () => null,
    _skin: (v) => (v.outfit ? { fx: { effects: { vigil_token_sub_start_1: 'vigil_token_sub_start_1_epoque#27' } } } : null),
    _skinDoc: (v, base, map) => { skinned = [base.key, Object.keys(map)]; return outfit; },
    _docFor: (n, d) => (d?.prefabs?.[n] ? d : null),
    playFx: (view, d, name) => { const g = { d, name, stop() {} }; played.push(g); return g; },
  });
  o.wolfHeadsFx([{ id: 1, wolves: [2, 3], alive: true }]);
  assert.deepEqual(played.map((g) => [g.d.key, g.name]), [['vigil', 'vigil_token_sub_start_1']]);
  o.wolfHeadsFx([{ id: 2, wolves: [2, 3], alive: true, outfit: true }]);
  assert.deepEqual([played[1].d.key, played[1].name], ['vigil@skin', 'vigil_token_sub_start_1']);
  assert.deepEqual(skinned, ['vigil', ['vigil_token_sub_start_1']]);
});
