// [CUSTOM 2026-12-05] (owner: "in search bar, special characters that do not match normal english letters cannot be
// found, like aegir. make it so that special characters are searchable through their common english letter")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foldSearch } from '../../shared/searchFold.js';
import { filterRoster } from '../../public/js/ui/loadoutModel.js';
import { diyOptionMatches } from '../../public/js/screens/diy.js';

test('foldSearch: accents off, the special letters written the English way, CJK left alone', () => {
  assert.equal(foldSearch('Ægir'), 'aegir');
  assert.equal(foldSearch('Pozëmka'), 'pozemka');
  assert.equal(foldSearch('Młynar'), 'mlynar');
  assert.equal(foldSearch('Weißer'), 'weisser');
  assert.equal(foldSearch('Hvít Aska'), 'hvit aska');
  assert.equal(foldSearch('Ｓｋａｄｉ'), 'skadi');
  assert.equal(foldSearch('伊芙利特'), '伊芙利特');
  assert.equal(foldSearch('스카디'), '스카디');
});

test('the loadout search finds Ægir alliance operators and Młynar by plain letters (and the accented spelling still works)', () => {
  const roster = [
    { chessId: 'a', name: 'Skadi', bonds: ['aegir'], tier: 6 },
    { chessId: 'b', name: 'Młynar', bonds: [], tier: 6 },
    { chessId: 'c', name: 'Texas', bonds: [], tier: 2 },
  ];
  const getBond = (id) => (id === 'aegir' ? { name: 'Ægir' } : null);
  const ids = (q) => filterRoster(roster, { query: q }, {}, () => null, getBond).map((c) => c.chessId);
  assert.deepEqual(ids('aegir'), ['a']);
  assert.deepEqual(ids('Ægir'), ['a']);
  assert.deepEqual(ids('mlyn'), ['b']);
  assert.deepEqual(ids('Mły'), ['b']);
});

test('the 自选 picker\'s search folds too', () => {
  const o = { unit: { name: 'Eyjafjalla the Hvít Aska' }, bonds: [] };
  assert.ok(diyOptionMatches(o, { query: 'hvit' }));
  assert.ok(!diyOptionMatches(o, { query: 'zzz' }));
});
