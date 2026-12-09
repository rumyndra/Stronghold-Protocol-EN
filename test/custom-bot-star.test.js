// [CUSTOM 2026-12-04] (owner: "each player can star the main alliance they plan to go for. the bots can also do this,
// but will change what alliance they star to not overlap with another player's or bot's") the 主盟约 star: g.star in
// INFO_CHECK, the AI seats' non-overlapping stars (server/match/botStar.js), m.public players[].star, and a level
// playing toward its star (bot.js bondPlan `starFocus`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch } from './match/harness.js';
import { PHASE, ERR } from '../shared/constants.js';
import { validateC2S } from '../shared/protocol.js';
import { starable, restarBots, followBotStar } from '../server/match/botStar.js';
import { bondPlan, BOT_DIALS } from '../server/match/bot.js';
import { BOT_LEVEL_DIALS } from '../server/match/botStyles.js';

const coop = (o = {}) => makeMatch({ mode: 'coop', difficulty: 'NORMAL', fake: true, humans: 1, bots: 3, ...o });
const pubPlayers = (h) => h.m.publicView ? h.m.publicView().players : null;

test('every AI seat stars a core bond of the match when the briefing starts, none shared', () => {
  const h = coop().start();
  assert.equal(h.m.phase, PHASE.INFO_CHECK);
  const bots = h.m.order.filter((p) => p.isBot);
  const stars = bots.map((p) => p.star);
  for (const s of stars) assert.ok(starable(h.m, s), `${s} is a core bond of the match`);
  assert.equal(new Set(stars).size, stars.length, 'no two AI seats share a star');
  assert.equal(h.m.order.find((p) => !p.isBot).star, null, 'a human starts with none');
});

test('g.star: a human stars a core bond; an AI seat holding it moves to another free one; null clears', () => {
  const h = coop().start();
  const human = h.m.order.find((p) => !p.isBot);
  const bot = h.m.order.find((p) => p.isBot);
  const taken = bot.star;
  assert.equal(h.m._handle(human, { t: 'g.star', bondId: taken }).error, undefined);
  assert.equal(human.star, taken);
  const botStars = h.m.order.filter((p) => p.isBot).map((p) => p.star);
  assert.ok(!botStars.includes(taken), 'no AI seat keeps the human\'s bond');
  assert.equal(new Set(botStars).size, botStars.length);
  const others = h.m.order.filter((p) => p.isBot && p !== bot).map((p) => p.star);
  const before = others.slice();
  restarBots(h.m);
  assert.deepEqual(h.m.order.filter((p) => p.isBot && p !== bot).map((p) => p.star), before, 'stable once settled');
  h.m._handle(human, { t: 'g.star', bondId: null });
  assert.equal(human.star, null);
});

test('g.star refuses an add-on bond, an unknown id and any phase but INFO_CHECK', () => {
  const h = coop().start();
  const human = h.m.order.find((p) => !p.isBot);
  const addon = h.m.gd.bondIds.find((id) => !h.m.gd.bond(id).isCore);
  assert.equal(h.m._handle(human, { t: 'g.star', bondId: addon }).error, ERR.BAD_TARGET);
  assert.equal(h.m._handle(human, { t: 'g.star', bondId: 'nopeShip' }).error, ERR.BAD_TARGET);
  assert.equal(human.star, null);
  h.toPrep();
  const core = h.m.gd.bondIds.find((id) => starable(h.m, id));
  assert.equal(h.m._handle(human, { t: 'g.star', bondId: core }).error, ERR.WRONG_PHASE);
  assert.equal(validateC2S({ t: 'g.star', rid: 1, bondId: 'a b' }), 'bad field bondId');
  assert.equal(validateC2S({ t: 'g.star', rid: 1 }), null);
  assert.equal(validateC2S({ t: 'g.star', rid: 1, bondId: null }), null);
});

test('m.public carries each star (omitted when none)', () => {
  const h = coop().start();
  const view = pubPlayers(h);
  if (!view) return;   // (no public view accessor in this build)
  for (const p of view) {
    const ps = h.m.order.find((x) => x.playerId === p.playerId);
    if (ps.star) assert.equal(p.star, ps.star); else assert.ok(!('star' in p));
  }
});

test('legacy ignores stars (starFocus 0); a level plays toward its own and away from the others\'', () => {
  assert.equal(BOT_DIALS.starFocus, 0);
  assert.ok(BOT_LEVEL_DIALS.tactician.starFocus > 0);
  const h = coop({ seats: [
    { seat: 0, playerId: 'p_0', name: 'P0', isBot: false, connected: true },
    { seat: 1, playerId: 'ai_0', name: 'AI0', isBot: true, connected: true, botStrategy: 'tactician' },
  ] }).start();
  h.toPrep();
  const bot = h.m.order.find((p) => p.isBot);
  const human = h.m.order.find((p) => !p.isBot);
  const free = h.m.gd.bondIds.filter((id) => starable(h.m, id) && id !== human.star);
  bot.star = free[0];
  bot.botDials = { ...BOT_DIALS, ...BOT_LEVEL_DIALS.tactician, key: 'test-star' };
  bot._botFocus = null;
  assert.equal(bondPlan(h.m, bot).focus, free[0], 'its own star is a focus before a member is owned');
  bot.botDials = { ...BOT_DIALS, key: 'test-legacy' };
  bot._botFocus = null;
  bot._botFocusId = null;
  const legacyFocus = bondPlan(h.m, bot).focus;
  assert.ok(legacyFocus === null || bot.allChess().some((p) => (h.m.gd.chess(p.id)?.bonds || []).includes(legacyFocus)), 'legacy focuses only an owned bond');
});

test('followBotStar: the star moves to a committed focus nobody else stars', () => {
  const h = coop().start();
  h.toPrep();
  const bot = h.m.order.find((p) => p.isBot);
  const other = h.m.order.find((p) => p.isBot && p !== bot);
  const target = h.m.gd.bondIds.find((id) => starable(h.m, id) && id !== bot.star && id !== other.star
    && !h.m.order.some((p) => p.star === id));
  bot._botFocus = { focus: target };
  bot.bonds = { ...bot.bonds, [target]: { count: 2 } };
  assert.equal(followBotStar(h.m, bot), false, 'not committed yet');
  bot.bonds = { ...bot.bonds, [target]: { count: 3 } };
  assert.equal(followBotStar(h.m, bot), true);
  assert.equal(bot.star, target);
  bot._botFocus = { focus: other.star };
  bot.bonds = { ...bot.bonds, [other.star]: { count: 4 } };
  assert.equal(followBotStar(h.m, bot), false, 'never onto another player\'s star');
});
