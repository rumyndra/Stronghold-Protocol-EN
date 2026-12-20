// [CUSTOM 2026-12-20] (owner: "gnosis talent effect now shows a ring on operators that gets the buff, remove the shield
// icon on the buffed operators that get the "resist"") a kit's held mark that is the game's own drawing of a status
// (`marks`) hides our icon for that status on the unit while it holds
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('place(): `marks` hides the status icon while the keyed mark holds, back when it stops', () => {
  const on = { id: 7, destroyed: false };
  const self = Object.create(OfxBattle.prototype);
  Object.assign(self, { enabled: true, pending: [], lib: { doc: () => ({}) },
    _doc: () => ({ key: 'gnosis', prefabs: {} }), _docFor: (n, d) => d, _docKey: () => 'common',
    playFx: () => ({ insts: [], stop() {} }) });
  const viewOf = (id) => (id === 7 ? on : { id });
  assert.equal(self.place(0, 0, { id: 1, on: 7, name: 'common_ resistance_01', key: 'k', marks: 'resist' }, viewOf), true);
  assert.ok(on.ofxIcons.has('shield'));
  self.place(0, 0, { id: 1, key: 'k', stop: true }, viewOf);
  assert.ok(!on.ofxIcons.has('shield'));
});

test('灵知\'s talent ring names the status it draws', () => {
  const src = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_4_13-gnosis.js', import.meta.url), 'utf8');
  assert.match(src, /name: RESIST_MARK, key: markKey\(a\), marks: 'resist' \}/);
});

// [CUSTOM 2026-12-20] (owner: "blaze alter's talent prevents her from dying once and gives her a shield. this effect
// persists even after death") a kit's held effect on a unit ends with the unit
test('_endPlacedWithUnits: a held effect on a unit that died stops; one on a live unit stays', () => {
  const dead = { id: 1, alive: true }, live = { id: 2, alive: true };
  const stopped = [];
  const self = Object.create(OfxBattle.prototype);
  Object.assign(self, { enabled: true, pending: [], lib: { doc: () => ({}) },
    _doc: () => ({ key: 'blaze2', prefabs: {} }), _docFor: (n, d) => d, _docKey: () => 'common',
    playFx: (v, d, n) => ({ insts: [], stop() { stopped.push(n); } }) });
  const viewOf = (id) => (id === 1 ? dead : id === 2 ? live : null);
  self.place(0, 0, { id: 1, name: 'blaze2_revive_buff_03', key: 'a' }, viewOf);
  self.place(0, 0, { id: 2, name: 'x_buff', key: 'b' }, viewOf);
  dead.alive = false;
  self._endPlacedWithUnits();
  assert.deepEqual(stopped, ['blaze2_revive_buff_03']);
  assert.ok(!self.placed.has('a') && self.placed.has('b'));
});

// [CUSTOM 2026-12-20] (owner: "this effect doesn't go away on death, i think enemy applied it") an operator knocked out and
// waiting to redeploy (view.down) loses its held effects as at a death
test('_endPlacedWithUnits: a downed operator\'s held effect stops too', () => {
  const op = { id: 3, alive: true };
  const stopped = [];
  const self = Object.create(OfxBattle.prototype);
  Object.assign(self, { enabled: true, pending: [], lib: { doc: () => ({}) },
    _doc: () => ({ key: 'x', prefabs: {} }), _docFor: (n, d) => d, _docKey: () => 'common',
    playFx: (v, d, n) => ({ insts: [], stop() { stopped.push(n); } }) });
  self.place(0, 0, { id: 3, name: 'common_darkdamage_debuff', key: 'c' }, (id) => (id === 3 ? op : null));
  op.down = { until: 10, total: 20, state: 0 };
  self._endPlacedWithUnits();
  assert.deepEqual(stopped, ['common_darkdamage_debuff']);
});
