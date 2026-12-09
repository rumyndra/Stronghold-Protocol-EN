// [CUSTOM 2026-11-28] (owner: "battle analytics should be server based, not local, because viewing other players match shows
// no local battle records if i didn't view their battles before") the server keeps every battle's analytics record:
// a client-run field's authority reports its own (b.metrics), a server-run field (a bot's) is tracked on its headless job
// and released on the field clock; a seat with the panel open (g.metricsSub) gets the whole set, then the changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHASE } from '../../shared/constants.js';
import { cleanCombatRecord, COMBAT_RECORD_LIMITS } from '../../shared/combatRecord.js';
import { validateC2S } from '../../shared/protocol.js';
import { makeMatch } from './harness.js';

const row = (o) => ({ key: JSON.stringify([o.ownerId, `uid:${o.uid ?? 1}`]), ownerId: 'p_0', uid: 1, defId: 'chess_x', name: 'X', kind: 'op',
  picture: { charId: 'char_x', isGolden: false, assets: { avatar: 'char_x' } }, damage: 100, healing: 0, types: { phys: 100, arts: 0, true: 0, elemental: 0 },
  taken: { phys: 5, arts: 0, true: 0, elemental: 0 }, ...o });

test('cleanCombatRecord: types, ranges and sizes; a malformed row is dropped, nothing left is null', () => {
  assert.equal(cleanCombatRecord(null), null);
  assert.equal(cleanCombatRecord({ rows: [] }), null);
  const c = cleanCombatRecord({ owners: ['p_0', 'p_0', 7], seconds: 31.5, rows: [row({}), { key: 'k', ownerId: 'p_0', kind: 'boss' }, row({ damage: -5, types: { phys: NaN }, status: { stun: 2 }, uid: 2 })] });
  assert.deepEqual(c.owners, ['p_0']);
  assert.equal(c.seconds, 31.5);
  assert.equal(c.rows.length, 2, 'the row of an unknown kind is dropped');
  assert.equal(c.rows[1].damage, 0);
  assert.equal(c.rows[1].types.phys, 0);
  assert.ok(!('status' in c.rows[1]), '[CUSTOM 2026-11-30] only what the leaderboard shows is kept');
  const many = cleanCombatRecord({ owners: ['p_0'], rows: Array.from({ length: 500 }, (_, i) => row({ uid: i })) });
  assert.equal(many.rows.length, COMBAT_RECORD_LIMITS.rows);
});

test('protocol: b.metrics and g.metricsSub are accepted client messages', () => {
  assert.equal(validateC2S({ t: 'b.metrics', battleId: 'b1', record: { rows: [] } }), null);
  assert.notEqual(validateC2S({ t: 'b.metrics', battleId: 'b1', record: [] }), null);
  assert.equal(validateC2S({ t: 'g.metricsSub', on: true }), null);
});

test('a bot\'s server-run field is tracked and released on the field clock; the authority\'s own report is kept; the panel gets them', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 2, seed: 4242, clientCombat: true, clients: false, instant: false, verify: 'off' });
  h.start();
  h.drive(() => h.m.phase === PHASE.COMBAT && h.m.round === 1, { ready: true });
  const m = h.m;
  const mine = m.fields.find((f) => f.players.includes('p_0'));
  const bots = m.fields.filter((f) => f !== mine);
  assert.equal(mine.mode, 'client');
  assert.ok(bots.length >= 1 && bots.every((f) => f.mode === 'server'), 'the bots\' fields run on the server');
  assert.ok(bots.every((f) => Array.isArray(f.metricsTimeline) && f.metricsTimeline.length > 1), 'their analytics sampled on the job');
  // the panel opens: the whole set (nothing released yet at the field clock's start)
  assert.deepEqual(m.handle('p_0', { t: 'g.metricsSub', on: true }), { ok: true });
  const full = h.lastTo('p_0', 'm.combat');
  assert.equal(full.full, true);
  // the authority reports its own battle; another seat's report of it is ignored
  const rec = { owners: ['p_0'], seconds: 4, rows: [row({})] };
  m.handle('ai_0', { t: 'b.metrics', battleId: mine.battleId, record: { ...rec, seconds: 9, rows: [row({ damage: 999999 })] } });
  m.handle('p_0', { t: 'b.metrics', battleId: mine.battleId, record: rec });
  // the field clock runs: the bots' records come out as their battles go, once a second
  h.run(() => false, { maxTime: 12000 });
  const got = new Map();
  for (const msg of h.allTo('p_0', 'm.combat')) for (const r of msg.records) got.set(r.battleId, r);
  assert.equal(got.get(mine.battleId)?.record.rows[0].damage, 100, 'the authority\'s report, not the other seat\'s');
  for (const f of bots) {
    const r = got.get(f.battleId);
    assert.ok(r, `${f.fieldId}: its record`);
    const at = m._fieldElapsed(f), end = f.metricsTimeline[f.metricsTimeline.length - 1][0];
    assert.ok(r.record.seconds > 0 && r.record.seconds <= at + 1e-6, `${f.fieldId}: no further than its field clock (${r.record.seconds} ≤ ${at})`);
    assert.ok(f.done || r.record.seconds < end, `${f.fieldId}: not its whole run before its result is released (${r.record.seconds} / ${end})`);
    assert.ok(r.record.rows.length > 0 && r.record.rows.every((x) => f.players.includes(x.ownerId)), `${f.fieldId}: its own players' rows`);
  }
  // the panel closes: nothing more
  m.handle('p_0', { t: 'g.metricsSub', on: false });
  const before = h.allTo('p_0', 'm.combat').length;
  h.run(() => false, { maxTime: 3000 });
  assert.equal(h.allTo('p_0', 'm.combat').length, before);
  m.dispose();
});

test('the runner merges the server\'s records: Match totals, a player\'s latest battle, the last finished one; the panel subscribes', async () => {
  const { createBattleRunner } = await import('../../public/js/battle/runner.js');
  const { createStore, initialState } = await import('../../public/js/store.js');
  const store = createStore(initialState);
  const handlers = new Map(), sent = [];
  const net = { on(t, fn) { handlers.set(t, fn); return () => {}; }, send(t, m) { sent.push([t, m]); }, request() { return Promise.resolve({ t: 'ok' }); } };
  const runner = createBattleRunner({
    net, store, doc: { hidden: false, addEventListener() {} }, now: () => 0,
    raf: () => 1, caf() {}, setInterval: () => 1, clearInterval() {},
    loadSim: async () => { throw new Error('no sim'); }, logger: { error() {}, warn() {}, info() {}, debug() {} },
  });
  runner.subscribeMetrics(true);
  assert.deepEqual(sent.at(-1), ['g.metricsSub', { on: true }]);
  const rec = (pid, dmg, s) => ({ owners: [pid], seconds: s, rows: [row({ ownerId: pid, key: JSON.stringify([pid, 'uid:1']), damage: dmg })] });
  handlers.get('m.combat')({ full: true, records: [
    { battleId: 'r1:n:ai_0', round: 1, kind: 'normal', fieldId: 'n:ai_0', done: true, record: rec('ai_0', 300, 40) },
    { battleId: 'r2:n:ai_0', round: 2, kind: 'normal', fieldId: 'n:ai_0', done: false, record: rec('ai_0', 50, 8) },
  ] });
  assert.equal(runner.combatMetrics({ scope: 'match', ownerId: 'ai_0' }).rows[0].damage, 350, 'both battles in the Match totals');
  assert.equal(runner.combatMetrics({ scope: 'battle', ownerId: 'ai_0' }).rows[0].damage, 50, 'the battle running now');
  assert.equal(runner.combatMetrics({ scope: 'last', ownerId: 'ai_0' }).rows[0].damage, 300, 'the last finished one');
  // a later, longer report of the running battle replaces it; a shorter one does not
  handlers.get('m.combat')({ records: [{ battleId: 'r2:n:ai_0', round: 2, done: false, record: rec('ai_0', 120, 20) }] });
  handlers.get('m.combat')({ records: [{ battleId: 'r2:n:ai_0', round: 2, done: false, record: rec('ai_0', 10, 2) }] });
  assert.equal(runner.combatMetrics({ scope: 'battle', ownerId: 'ai_0' }).rows[0].damage, 120);
  assert.equal(runner.combatMetrics({ scope: 'match', ownerId: 'p_0' }).rows.length, 0, 'nobody else\'s rows');
  runner.subscribeMetrics(false);
  assert.deepEqual(sent.at(-1), ['g.metricsSub', { on: false }]);
  assert.equal(runner.combatMetrics({ scope: 'match', ownerId: 'ai_0' }).rows.length, 0, 'closed: the server\'s set is dropped (sent again on open)');
  runner.dispose?.();
});

test('an authoritative battle is always metered and reports b.metrics; the panel subscribes while open', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../public/js/battle/runner.js', import.meta.url), 'utf8');
  assert.ok(src.includes('if ((metricsEnabled() || e.authoritative) && !e.host.remote) e.combatMetrics = trackCombat(battle);'));
  assert.ok(/function progress\(e, force = false\) \{\n\s+if \(!e\.authoritative \|\| e\.resultSent \|\| !net\) return;\n\s+reportMetrics\(e, force\);/.test(src));
  assert.ok(src.includes("net.send('b.metrics', { battleId: e.battleId, record })"));
  const panel = fs.readFileSync(new URL('../../public/js/ui/combatMetrics.js', import.meta.url), 'utf8');
  assert.ok(panel.includes('runner?.subscribeMetrics?.(true)') && panel.includes('runner?.subscribeMetrics?.(false)'));
});
