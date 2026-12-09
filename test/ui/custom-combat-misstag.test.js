// [CUSTOM 2026-11-27] (owner: "In solo, not unite, when an enemy passes, the top bar, -N, shows, but xN does not … I want
// leakers to also update live for teammates, including bots, just like -N") a normal battle's ×N tag: the enemies through the
// player's blue gate so far (uncapped), live on the top bar and on every team row — the own from liveLp, a teammate's (bots
// included) from the replica simulated here or m.public players[].leaked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PHASE } from '../../shared/constants.js';
import { liveLp } from '../../public/js/ui/hud.js';
import { rowLp } from '../../public/js/ui/teamPanel.js';

test('liveLp: a normal battle\'s ×N is the leaks so far, uncapped; none before the first or once settled', () => {
  const s = { phase: PHASE.COMBAT, round: 3, lp: 40, statsLeaks: 0, cap: 10 };
  assert.equal(liveLp(null, { ...s, leaks: 0 }).left, null);
  const a = liveLp(null, { ...s, leaks: 2 });
  assert.deepEqual([a.pending, a.left, a.unite], [2, 2, false]);
  const b = liveLp(a.base, { ...s, leaks: 13 });
  assert.deepEqual([b.pending, b.left], [10, 13], '−N stops at the cap, ×N does not');
  const settled = liveLp(b.base, { ...s, lp: 30, statsLeaks: 13, leaks: 13 });
  assert.deepEqual([settled.pending, settled.left], [0, null]);
  assert.equal(liveLp(null, { ...s, phase: PHASE.PREP, leaks: 3 }).left, null);
});

test('rowLp in a normal battle: a teammate\'s ×N from the local replica or the server\'s uncapped leaked, the −N with it', () => {
  const pub = { phase: PHASE.COMBAT, players: [] };
  const bot = { playerId: 'b1', lp: 50, alive: true, pendingLp: 3, leaked: 3 };
  assert.deepEqual(rowLp(bot, pub), { lp: 50, pending: 3, unite: false, left: 3 });
  assert.deepEqual(rowLp({ ...bot, pendingLp: 10, leaked: 14 }, pub, null, { cap: 10 }), { lp: 50, pending: 10, unite: false, left: 14 });
  // the replica here is ahead of the server's last m.public
  assert.deepEqual(rowLp(bot, pub, null, { cap: 10, combatLocal: { b1: 5 } }), { lp: 50, pending: 5, unite: false, left: 5 });
  assert.deepEqual(rowLp({ playerId: 'b2', lp: 50, alive: true }, pub), { lp: 50, pending: 0, unite: false, left: null });
  // the own row: the top bar's numbers
  assert.deepEqual(rowLp({ playerId: 'me', lp: 40 }, pub, { lp: 40, pending: 2, unite: false, left: 2 }), { lp: 40, pending: 2, unite: false, left: 2 });
  // outside a battle nothing
  assert.equal(rowLp(bot, { phase: PHASE.PREP }).left, null);
});

test('the top bar shows the tag in a normal battle, the rows mark it as a battle tag; the server sends `leaked`', () => {
  const hud = fs.readFileSync(new URL('../../public/js/ui/hud.js', import.meta.url), 'utf8');
  assert.ok(hud.includes('(phase === PHASE.UNITE || phase === PHASE.COMBAT) && Number.isFinite(live?.left)'));
  const team = fs.readFileSync(new URL('../../public/js/ui/teamPanel.js', import.meta.url), 'utf8');
  assert.ok(team.includes('through=${pub?.phase === PHASE.COMBAT}'));
  const views = fs.readFileSync(new URL('../../server/match/match/views.js', import.meta.url), 'utf8');
  assert.ok(views.includes('{ pendingLp: loss, leaked }'));
});
