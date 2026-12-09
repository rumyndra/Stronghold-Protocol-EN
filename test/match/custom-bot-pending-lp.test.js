// [CUSTOM 2026-11-25] (owner: "live updates for bots") a bot's field runs on the server ahead of time and is released on the
// field clock: its row's pending LP (m.public players[].pendingLp) now follows the leaks on that clock instead of
// showing nothing until the result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timelineSample } from '../../server/match/fields.js';
import { MatchViews } from '../../server/match/match/views.js';
import { PHASE } from '../../shared/constants.js';

test('a normal field\'s timeline sample carries each player\'s counted leaks', () => {
  const b = { kind: 'normal', time: 12, killed: 3, total: 9, resolved: 4, _perPlayer: { p_2: { leaked: [{ counted: true }, { counted: false }, { counted: true }] } } };
  assert.deepEqual(timelineSample(b), [12, 3, 9, 4, { p_2: 2 }]);
  assert.equal(timelineSample({ kind: 'boss', time: 1, killed: 0, total: 1 }).length, 4, 'boss samples unchanged');
});

test('a server-run (bot) field\'s pending LP follows its timeline on the field clock', () => {
  const f = { kind: 'normal', players: ['p_2'], cc: true, mode: 'server', done: false,
    timeline: [[0, 0, 10, 0, { p_2: 0 }], [5, 1, 10, 1, { p_2: 1 }], [9, 2, 10, 3, { p_2: 3 }]] };
  let at = 0;
  const m = { phase: PHASE.COMBAT, fields: [f], lastResults: new Map(), gd: { lpCapPerRound: 10 }, _uniteLeft: () => null,
    _uniteThrough: () => null, _fieldElapsed: () => at };
  const view = (t) => { at = t; return MatchViews.prototype._pendingLpView.call(m, { playerId: 'p_2', alive: true }); };
  assert.deepEqual(view(2), {});
  // ([CUSTOM 2026-11-27] `leaked`: the same count uncapped, the rows' ×N tag)
  assert.deepEqual(view(6), { pendingLp: 1, leaked: 1 });
  assert.deepEqual(view(20), { pendingLp: 3, leaked: 3 });
  // the result, once released, decides
  f.done = true; f.result = { perPlayer: { p_2: { leaked: [{ counted: true }] } } };
  assert.deepEqual(view(20), { pendingLp: 1, leaked: 1 });
});

test('the server samples at each new leak and refreshes m.public on one', () => {
  const fields = readFileSync(new URL('../../server/match/fields.js', import.meta.url), 'utf8');
  assert.match(fields, /if \(this\.n % this\.every === 0 \|\| b\.leakedCount !== this\._leaks\)/);
  const cc = readFileSync(new URL('../../server/match/match/clientCombat.js', import.meta.url), 'utf8');
  assert.match(cc, /const PROGRESS_LEAK_MS = 200;/);
  assert.match(cc, /if \(now !== mark \|\| since >= 1000\) \{ mark = now; since = 0; this\.markPublic\(\); \}/);
});
