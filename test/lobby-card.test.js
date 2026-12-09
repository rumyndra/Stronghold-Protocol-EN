// test/lobby-card.test.js — room.card (名片干员, PR #643 split 6) end to end over WebSocket: the wire check, the
// whitelist (only a visible charId of chess.json — not a hidden preset, a stand-in body or a 自选-only operator), storage
// on the session (it follows the player into the next room) and the seat, room.state seats[].card for every member (human seats with a
// card only), '' clearing it, and no phase gate (cosmetic: a running match is neither asked nor refused).
import { describe, test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { startServer } from '../server/index.js';
import { StubMatch } from '../server/match/StubMatch.js';
import { TestClient } from './helpers/wsClient.js';
import { ERR } from '../shared/constants.js';
import { getData } from '../server/data.js';
import { cardOperators } from '../public/js/ui/seatArt.js';

const OPERATOR = 'char_498_inside';   // 隐现 (chess.json)
const OTHER = 'char_1012_skadi2';     // 浊心斯卡蒂 (chess.json)
const STAND_IN = 'char_600_cpione';   // a 补位 body (backups.units), no chess record
const DIY_ONLY = 'char_003_kalts';    // a 自选 operator (backups.diy.ownedPool), no chess record
const HIDDEN = 'char_616_pithst';     // a hidden preset (chess.json visible: false), not in the picker

function clientPool(getUrl) {
  const open = new Set();
  return {
    async player(name, token) {
      const c = await TestClient.connect(getUrl());
      open.add(c);
      const w = await c.hello(name, token);
      c.id = w.playerId;
      c.token = w.token;
      return c;
    },
    async closeAll() {
      await Promise.all([...open].map((c) => c.terminate().catch(() => {})));
      open.clear();
    },
  };
}
const quietLog = () => ({ info() {}, warn() {}, debug() {}, error() {} });
const ok = async (c, msg) => { const r = await c.request(msg); assert.equal(r.t, 'ok', `${msg.t}: ${JSON.stringify(r)}`); return r; };
const err = async (c, msg, code) => { const r = await c.request(msg); assert.equal(r.t, 'error', JSON.stringify(r)); assert.equal(r.code, code, JSON.stringify(r)); return r; };
async function createRoom(c, mode = 'coop') {
  await ok(c, { t: 'room.create', mode, difficulty: 'FUNNY' });
  return c.waitFor('room.state', (s) => s.hostId === c.id && s.mode === mode);
}
const seatOf = (state, id) => state.seats.find((s) => s && s.playerId === id);

describe('room.card (lobby, stub match)', () => {
  let srv;
  let pool;
  before(async () => {
    // a burst large enough for the test that walks the whole picker list
    srv = await startServer({ port: 0, host: '127.0.0.1', log: quietLog(), MatchClass: StubMatch, heavyBurst: 400, heavyPerSec: 4, rateBurst: 400 });
    pool = clientPool(() => `ws://127.0.0.1:${srv.port}/ws`);
  });
  afterEach(async () => { await pool.closeAll(); });
  after(async () => { await srv?.close(); });

  test('the wire check: a charId or "" passes; a chess id, a number, junk or a missing field is BAD_MSG', async () => {
    const c = await pool.player('Wire');
    await ok(c, { t: 'room.card', charId: OPERATOR });
    await ok(c, { t: 'room.card', charId: '' });
    for (const charId of ['chess_char_1_01_a', 7, null, 'char_498 inside', `char_1_${'x'.repeat(70)}`]) {
      await err(c, { t: 'room.card', charId }, ERR.BAD_MSG);
    }
    await err(c, { t: 'room.card' }, ERR.BAD_MSG);
  });

  test('only a visible operator of chess.json: a hidden preset, a stand-in body, a 自选-only operator or an unknown id is refused, the stored card stays', async () => {
    const host = await pool.player('Host');
    await createRoom(host);
    await ok(host, { t: 'room.card', charId: OPERATOR });
    await host.waitFor('room.state', (s) => seatOf(s, host.id)?.card === OPERATOR);
    for (const charId of [HIDDEN, STAND_IN, DIY_ONLY, 'char_999_nobody']) {
      const r = await err(host, { t: 'room.card', charId }, ERR.BAD_MSG);
      assert.match(JSON.stringify(r), /unknown operator/);
    }
    // a later room.state still carries the card the refused ones did not replace
    await ok(host, { t: 'room.addBot' });
    const st = await host.waitFor('room.state', (s) => s.seats.some((x) => x && x.isBot));
    assert.equal(seatOf(st, host.id).card, OPERATOR);
  });

  test('the server takes every operator the client picker lists (ui/seatArt.js cardOperators), in a room too', async () => {
    const list = cardOperators(Object.values(getData().chess)).map((c) => c.charId);
    assert.ok(list.length > 100);
    const c = await pool.player('All');
    await createRoom(c, 'solo');
    for (const charId of list) await ok(c, { t: 'room.card', charId });
  });

  test('every member sees it as room.state seats[].card; "" clears it; card-less seats carry no key, a bot its name\'s operator', async () => {
    const host = await pool.player('Host');
    const guest = await pool.player('Guest');
    const st0 = await createRoom(host);
    assert.ok(!('card' in seatOf(st0, host.id)), 'a room without cards sends what it sent before');
    await ok(guest, { t: 'room.join', code: st0.code });
    await guest.waitFor('room.state', (s) => !!seatOf(s, guest.id));
    await ok(host, { t: 'room.card', charId: OPERATOR });
    const seen = await guest.waitFor('room.state', (s) => seatOf(s, host.id)?.card === OPERATOR);
    assert.ok(!('card' in seatOf(seen, guest.id)), 'the guest picked none');
    await ok(host, { t: 'room.addBot' });
    const withBot = await guest.waitFor('room.state', (s) => s.seats.some((x) => x && x.isBot));
    // [CUSTOM 2026-11-20] an AI teammate's card is the operator it is named after
    assert.ok(withBot.seats.filter((x) => x && x.isBot).every((b) => typeof b.card === 'string' && /^char_/.test(b.card)));
    await ok(host, { t: 'room.card', charId: '' });
    const cleared = await guest.waitFor('room.state', (s) => !!seatOf(s, host.id) && !('card' in seatOf(s, host.id)));
    assert.equal(cleared.code, st0.code);
  });

  // [CUSTOM 2026-11-23] (owner: rerolled AI teammates never take another seat card's operator, and their banner roll is new)
  test('an AI teammate never shows an operator another seat card shows; each add and reroll draws a new banner roll', async () => {
    const host = await pool.player('Host');
    await createRoom(host);
    await ok(host, { t: 'room.card', charId: OPERATOR });
    await ok(host, { t: 'room.addBot' });
    await ok(host, { t: 'room.addBot' });
    let st = await host.waitFor('room.state', (s) => s.seats.filter((x) => x && x.isBot).length === 2);
    const rolls = new Set();
    for (let i = 0; i < 40; i++) {
      const bots = st.seats.filter((x) => x && x.isBot);
      for (const b of bots) { assert.ok(Number.isInteger(b.roll)); rolls.add(b.roll); }
      const cards = st.seats.filter(Boolean).map((x) => x.card);
      assert.ok(!bots.some((b) => b.card === OPERATOR), 'not the host\'s pick');
      assert.equal(new Set(cards).size, cards.length, `two seats share an operator: ${cards}`);
      const prev = bots[0];
      await ok(host, { t: 'room.rerollBot', seat: prev.seat });
      st = await host.waitFor('room.state', (s) => s.seats.filter((x) => x && x.isBot).length === 2 && Number.isInteger(s.seats[prev.seat]?.roll) && s.seats[prev.seat].roll !== prev.roll);
    }
    assert.ok(rolls.size > 30);
  });

  test('a doctor who picks an AI teammate\'s operator: that AI is rerolled (a new operator and banner roll)', async () => {
    const host = await pool.player('Host');
    await createRoom(host);
    await ok(host, { t: 'room.addBot' });
    const st = await host.waitFor('room.state', (s) => s.seats.some((x) => x && x.isBot && x.card));
    const bot = st.seats.find((x) => x && x.isBot);
    await ok(host, { t: 'room.card', charId: bot.card });
    const after = await host.waitFor('room.state', (s) => seatOf(s, host.id)?.card === bot.card);
    const now = after.seats[bot.seat];
    assert.ok(now.isBot && now.playerId === bot.playerId);
    assert.notEqual(now.card, bot.card);
    assert.notEqual(now.name, bot.name);
    assert.notEqual(now.roll, bot.roll);
  });

  test('the card follows the player: picked outside a room it is on the seat of the next room', async () => {
    const c = await pool.player('Early');
    await ok(c, { t: 'room.card', charId: OTHER });
    const st = await createRoom(c);
    assert.equal(seatOf(st, c.id).card, OTHER);
    await ok(c, { t: 'room.leave' });
    const again = await createRoom(c, 'solo');
    assert.equal(seatOf(again, c.id).card, OTHER);
  });

  test('cosmetic, no phase gate: accepted while the match runs and shown in room.state', async () => {
    const host = await pool.player('Solo');
    await createRoom(host, 'solo');
    await ok(host, { t: 'room.start' });
    await host.waitFor('m.public', (p) => p.phase === 'INFO_CHECK');
    await ok(host, { t: 'room.card', charId: OPERATOR });
    const st = await host.waitFor('room.state', (s) => seatOf(s, host.id)?.card === OPERATOR);
    assert.equal(st.inMatch, true);
  });
});
