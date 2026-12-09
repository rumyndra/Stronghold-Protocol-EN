// [CUSTOM 2026-12-04] (owner: "three different choices for bots, recruit, tactician, strategist") The difficulty levels
// an AI seat can play (shared/protocol.js BOT_STYLES): the host picks one per AI teammate (lobby room.setBotStyle → its
// match seat's strategy, Match.botOf) and one for the room's AI 托管 (room.setAiTakeoverLevel → the match strategy, which
// plays a human seat under AI 托管). A server started with SP_BOT_STRATEGY (legacy, adaptive …) plays that strategy on every
// seat instead (server/lobby.js).
//   recruit    — a new player: the legacy bot without what a new player does not do yet — no layout rehearsal (the
//                heuristic plan only), the wave's armour unread, no 获得时 buy-and-sell trades, every layer engine worth
//                the same flat bonus, few refreshes. Clears the opening rounds like the others and falls apart from the
//                R7 spike on: 终极 co-op teams, 40 seeds — 10.2 rounds passed against legacy's 10.8 and tactician's 12.4,
//                R7–R9 wiped (> 10 leaks) 42 % against 40 % and 19 %, the Final Assault reached 2 / 40 against 9 and 25.
//   tactician  — a careful player: legacy's actions and lineup on the adaptive placement (botAdaptive.js), valuing an
//                operator by what it did in bot matches (botRatings.js, tools/bot-ratings.mjs) instead of by its tier,
//                layers at their learned points and layer engines by their income (botLayers.js), the leader's damage
//                dealers in and before the Final Assault, the 调度中心 one round after legacy's curve, a small taste per
//                operator and match. docs/BOT_STRATEGIES.md "Difficulty levels" has the measurements.
//   strategist — (planned) builds and stacks toward a late-game board.
// Like legacy, a level reads only what a player sees: its own state, the shop, the shared pool's copies left, every
// player's public board and bond strip, the round's enemy preview and its own last battle's result — and the tactician
// knows which operators are good the way a player does, from matches played. The numbers are [ASSUMED] (tuned on seeded
// bot matches, tools/botbench.mjs --seat-bots).
import { defineBotStrategy, LEGACY_BOT } from './botStrategyContract.js';
import { BOT_DIALS } from './bot.js';
import { ADAPTIVE_BOT } from './botAdaptive.js';

/** The tactician's 调度中心 curve: every level one round after legacy's (the board and its pairs first). */
const LATE_LEVELS = Object.freeze([1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6]);

/** [CUSTOM 2026-12-04] (owner: "this way the bot's plan is visible") the points a level gives its 主盟约 star in its
 *  bond plan (bot.js bondPlan, botStar.js): it builds what its bookmark says. [ASSUMED] */
const STAR_FOCUS = 8;

/** Each level's dial overrides (bot.js BOT_DIALS) and the prep it runs on. */
const LEVELS = Object.freeze({
  recruit: {
    prep: LEGACY_BOT,
    dials: { rehearse: false, armorWeight: 0, tradeFrom: 99, engineUnit: 0, engineBuy: 0, maxRefreshes: 4, starFocus: STAR_FOCUS },
  },
  tactician: {
    prep: ADAPTIVE_BOT,
    dials: {
      learned: 1, learnedLayers: 1, layerValue: 0.5, tradeFrom: 2, taste: 2, bossLearned: 0.7, bossAhead: 0.5,
      levelTarget: LATE_LEVELS, starFocus: STAR_FOCUS,
    },
  },
});
const FROZEN = new Map(Object.entries(LEVELS).map(([id, l]) => [id, Object.freeze({ ...BOT_DIALS, ...l.dials, key: id })]));

/** Set the level's dials on `ps` for this decision (the same object every time). */
export function applyStyle(id, m, ps) {
  const d = FROZEN.get(id);
  if (ps.botDials !== d) ps.botDials = d;
  return d;
}

/** The tier of a core bond its 6 operators reach (the first threshold of 6 or more; the top one when every threshold is
 *  lower — 阿戈尔 [3, 5]). 1-based, like ps.bonds[id].tier. (tools/botbench.mjs `core6`) */
export function mainTier(bond) {
  const th = bond && Array.isArray(bond.thresholds) ? bond.thresholds : [];
  const i = th.findIndex((n) => n >= 6);
  return i >= 0 ? i + 1 : th.length;
}

/** A level: the legacy pickers and the level's prep (legacy or adaptive), each run with the level's dials. */
function leveled(id) {
  const prep = LEVELS[id].prep;
  return defineBotStrategy({
    id,
    pickBand(m, ps) { applyStyle(id, m, ps); return LEGACY_BOT.pickBand(m, ps); },
    pickCard(m, ps, cards, available) { applyStyle(id, m, ps); return LEGACY_BOT.pickCard(m, ps, cards, available); },
    *prepBegin(m, ps, opts) { applyStyle(id, m, ps); return yield* prep.prepBegin(m, ps, opts); },
    *prepEnd(m, ps, job) { applyStyle(id, m, ps); return yield* prep.prepEnd(m, ps, job); },
  });
}

export const RECRUIT_BOT = leveled('recruit');
export const TACTICIAN_BOT = leveled('tactician');
/** each level's full dials (botStar.js reads a seat's before its first decision) */
export const BOT_LEVEL_DIALS_FULL = Object.freeze(Object.fromEntries(FROZEN));
/** (tests) each level's dial overrides */
export const BOT_LEVEL_DIALS = Object.freeze(Object.fromEntries(Object.entries(LEVELS).map(([id, l]) => [id, Object.freeze({ ...l.dials })])));
