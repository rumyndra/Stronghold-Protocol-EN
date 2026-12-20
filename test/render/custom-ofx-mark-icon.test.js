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
