// [CUSTOM 2026-12-04] (owner: "three different choices for bots, recruit, tactician, strategist"; "ai takeover difficulty
// will be able to be chosen in ai settings"; "legacy will be legacy, as in won't be in play unless custom server
// parameters") an AI teammate's difficulty level (room.setBotStyle, room.state seats[].botStyle → its match seat's
// strategy, PlayerState.botStrategyId → Match.botOf), the room's AI 托管 level (room.setAiTakeoverLevel → the match
// strategy), and SP_BOT_STRATEGY overriding both.
import { describe, test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { startServer } from '../server/index.js';
import { StubMatch } from '../server/match/StubMatch.js';
import { TestClient } from './helpers/wsClient.js';
import { ERR } from '../shared/constants.js';
import { BOT_STYLES, DEFAULT_BOT_STYLE } from '../shared/protocol.js';
import { BOT_STRATEGIES } from '../server/match/botStrategies.js';
import { botOfForTest } from './helpers/botOf.js';
import { applyStyle, BOT_LEVEL_DIALS, mainTier } from '../server/match/botStyles.js';
import { BOT_DIALS, dialsOf } from '../server/match/bot.js';

const quietLog = () => ({ info() {}, warn() {}, debug() {}, error() {} });
const ok = async (c, msg) => { const r = await c.request(msg); assert.equal(r.t, 'ok', `${msg.t}: ${JSON.stringify(r)}`); return r; };
const err = async (c, msg, code) => { const r = await c.request(msg); assert.equal(r.t, 'error', JSON.stringify(r)); assert.equal(r.code, code, JSON.stringify(r)); return r; };

class RecordingMatch extends StubMatch {
  constructor(opts) { super(opts); RecordingMatch.last = opts; }
}

describe('AI difficulty levels (lobby)', () => {
  let srv;
  const open = new Set();
  const player = async (name) => {
    const c = await TestClient.connect(`ws://127.0.0.1:${srv.port}/ws`);
    open.add(c);
    const w = await c.hello(name);
    c.id = w.playerId;
    return c;
  };
  before(async () => {
    srv = await startServer({ port: 0, host: '127.0.0.1', log: quietLog(), MatchClass: RecordingMatch, heavyBurst: 400, heavyPerSec: 4, rateBurst: 400 });
  });
  afterEach(async () => {
    delete process.env.SP_BOT_STRATEGY;
    await Promise.all([...open].map((c) => c.terminate().catch(() => {}))); open.clear();
  });
  after(async () => { await srv?.close(); });

  test('every level is a registered match strategy; legacy is not a level', () => {
    for (const id of BOT_STYLES) assert.ok(Object.hasOwn(BOT_STRATEGIES, id), id);
    assert.ok(BOT_STYLES.includes(DEFAULT_BOT_STYLE));
    assert.ok(!BOT_STYLES.includes('legacy'));
  });

  test('an added bot plays the default level and keeps its level on a reroll; the host sets one; the match plays them', async () => {
    const host = await player('Host');
    await ok(host, { t: 'room.create', mode: 'coop', difficulty: 'FUNNY' });
    let st = await host.waitFor('room.state', (s) => s.hostId === host.id);
    assert.equal(st.aiTakeoverLevel, DEFAULT_BOT_STYLE, 'a new room: the default AI 托管 level');
    await ok(host, { t: 'room.addBot' });
    st = await host.waitFor('room.state', (s) => s.seats.some((x) => x && x.isBot));
    const bot = st.seats.find((x) => x && x.isBot);
    assert.equal(bot.botStyle, DEFAULT_BOT_STYLE);
    await ok(host, { t: 'room.setBotStyle', seat: bot.seat, style: 'recruit' });
    st = await host.waitFor('room.state', (s) => s.seats[bot.seat]?.botStyle === 'recruit');
    const roll = st.seats[bot.seat].roll;
    await ok(host, { t: 'room.rerollBot', seat: bot.seat });
    st = await host.waitFor('room.state', (s) => s.seats[bot.seat]?.roll !== roll);
    assert.equal(st.seats[bot.seat].botStyle, 'recruit', 'a reroll keeps the level');
    await err(host, { t: 'room.setBotStyle', seat: bot.seat, style: 'nope' }, ERR.BAD_MSG);
    await err(host, { t: 'room.setBotStyle', seat: bot.seat, style: 'legacy' }, ERR.BAD_MSG);
    const hostSeat = st.seats.find((x) => x && x.playerId === host.id).seat;
    await err(host, { t: 'room.setBotStyle', seat: hostSeat, style: 'recruit' }, ERR.BAD_TARGET);
    await ok(host, { t: 'room.setAiTakeoverLevel', level: 'recruit' });
    await host.waitFor('room.state', (s) => s.aiTakeoverLevel === 'recruit');
    await err(host, { t: 'room.setAiTakeoverLevel', level: 'legacy' }, ERR.BAD_MSG);
    await ok(host, { t: 'room.start' });
    await host.waitFor('room.state', () => !!RecordingMatch.last);
    const opts = RecordingMatch.last;
    assert.equal(opts.botStrategy, 'recruit', 'the match strategy (AI 托管) is the room\'s level');
    assert.equal(opts.seats.find((s) => s.isBot).botStrategy, 'recruit');
    assert.ok(!('botStrategy' in opts.seats.find((s) => !s.isBot)), 'a human seat carries none');
  });

  test('SP_BOT_STRATEGY plays on every seat: no seat level, the match strategy is the server\'s', async () => {
    process.env.SP_BOT_STRATEGY = 'legacy';
    RecordingMatch.last = null;
    const host = await player('Host');
    await ok(host, { t: 'room.create', mode: 'coop', difficulty: 'FUNNY' });
    await host.waitFor('room.state', (s) => s.hostId === host.id);
    await ok(host, { t: 'room.addBot' });
    await host.waitFor('room.state', (s) => s.seats.some((x) => x && x.isBot));
    await ok(host, { t: 'room.start' });
    await host.waitFor('room.state', () => !!RecordingMatch.last);
    assert.equal(RecordingMatch.last.botStrategy, 'legacy');
    assert.ok(!('botStrategy' in RecordingMatch.last.seats.find((s) => s.isBot)));
  });

  test('only the host sets a level', async () => {
    const host = await player('Host');
    const guest = await player('Guest');
    await ok(host, { t: 'room.create', mode: 'coop', difficulty: 'FUNNY' });
    const st0 = await host.waitFor('room.state', (s) => s.hostId === host.id);
    await ok(guest, { t: 'room.join', code: st0.code });
    await ok(host, { t: 'room.addBot' });
    const st = await guest.waitFor('room.state', (s) => s.seats.some((x) => x && x.isBot));
    const bot = st.seats.find((x) => x && x.isBot);
    await err(guest, { t: 'room.setBotStyle', seat: bot.seat, style: 'recruit' }, ERR.NOT_HOST);
    await err(guest, { t: 'room.setAiTakeoverLevel', level: 'recruit' }, ERR.NOT_HOST);
  });
});

test('Match.botOf: a seat\'s own strategy, else the match\'s; an unknown id plays the match\'s', () => {
  const { botOf, match } = botOfForTest();
  assert.equal(botOf({ botStrategyId: 'recruit' }).id, 'recruit');
  assert.equal(botOf({ botStrategyId: null }), match.bot);
  assert.equal(botOf({ botStrategyId: 'nope' }), match.bot);
  assert.equal(botOf({ botStrategyId: 'tactician' }), botOf({ botStrategyId: 'tactician' }), 'resolved once');
});

test('legacy plays the defaults; each level sets its own dials (known BOT_DIALS keys), the same object every time', () => {
  assert.equal(dialsOf({}), BOT_DIALS);
  assert.equal(dialsOf(null), BOT_DIALS);
  for (const [id, dials] of Object.entries(BOT_LEVEL_DIALS)) {
    for (const k of Object.keys(dials)) assert.ok(k in BOT_DIALS, `${id}: unknown dial ${k}`);
    const ps = {};
    const d = applyStyle(id, { round: 1 }, ps);
    assert.equal(ps.botDials, d);
    assert.equal(applyStyle(id, { round: 5 }, ps), d);
    assert.equal(d.key, id);
  }
  assert.equal(BOT_LEVEL_DIALS.recruit.rehearse, false, 'a recruit places by the heuristic plan');
  assert.equal(BOT_DIALS.rehearse, true);
  assert.ok(BOT_LEVEL_DIALS.tactician.learned > 0, 'a tactician knows which operators are good');
});

test('mainTier: the 6-operator tier of a core bond', () => {
  assert.equal(mainTier({ thresholds: [3, 6] }), 2);
  assert.equal(mainTier({ thresholds: [3, 6, 9] }), 2);
  assert.equal(mainTier({ thresholds: [3, 5] }), 2, '阿戈尔: its top tier');
});
