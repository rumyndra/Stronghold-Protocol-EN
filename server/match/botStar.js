// [CUSTOM 2026-12-04] (owner: "in the lobby, when the enemy page shows up, each player can star the main alliance they
// plan to go for. the bots can also do this, but will change what alliance they star to not overlap with another
// player's or bot's. this way the bot's plan is visible.") The 主盟约 star: one core bond per player (PlayerState.star,
// m.public players[].star), set by a human with g.star in INFO_CHECK and by the match for every AI seat.
//
//   * starable — a core bond this match can activate (not off in the mode); a drawn-incomplete bond (disabledBonds) can
//     still be starred by a human, a bot avoids it while it has another choice.
//   * restarBots — every AI seat (seat order) keeps its star while nobody before it holds that bond, else stars the best
//     free one: a human's star (humans may share one) and every earlier AI seat's are taken. Run when INFO_CHECK starts
//     (a setup reroll included) and after a human's g.star.
//   * botStarScore — what a bond is worth to that bot: its 6 best operators the shared pool still has (bot.js power: the
//     level's learned values or the tier constants), the bond's learned active points (botRatings.js BOND_FX) and the
//     level's taste per bond and match (bot.js unitTaste, the same hash a level's operator taste uses — no rng drawn).
//   * followBotStar — after an AI seat's prep: once it has committed to another core bond (3 counted members, its
//     bondPlan focus) that nobody else stars, the star moves there, so the bookmark shows what it builds.
// A level plays toward its star with the `starFocus` dial (bot.js bondPlan: the star may be the focus before a member is
// owned, + starFocus points, the other players' stars count as taken); legacy's dial is 0 — its star is display only and
// its decisions are unchanged.
import { BOT_DIALS, power, unitTaste } from './bot.js';
import { BOT_LEVEL_DIALS_FULL } from './botStyles.js';
import { BOND_FX } from './botRatings.js';

/** Whether `id` is a core bond this match can activate. */
export function starable(m, id) {
  if (typeof id !== 'string' || !id) return false;
  const b = m.gd.bond(id);
  if (!b || !b.isCore) return false;
  if (m.gd.modeInactiveBonds && m.gd.modeInactiveBonds.has(id)) return false;
  if (Array.isArray(m.staticInactiveBonds) && m.staticInactiveBonds.includes(id)) return false;
  return true;
}

/** The dials a seat plays with (its level's, else what it last decided with, else legacy's). */
function seatDials(m, ps) {
  const id = typeof m.botOf === 'function' ? m.botOf(ps)?.id : null;
  return (id && BOT_LEVEL_DIALS_FULL[id]) || ps.botDials || BOT_DIALS;
}

/** What starring `id` is worth to the bot `ps` (higher is better). */
export function botStarScore(m, ps, id, d = seatDials(m, ps)) {
  const best = new Map();
  for (const [cid, e] of m.pool.entries) {
    if (!(e.left > 0)) continue;
    const c = m.gd.chess(cid);
    if (!c || c.isGolden || !Array.isArray(c.bonds) || !c.bonds.includes(id)) continue;
    const base = m.gd.baseIdOf(cid);
    const v = power(c, d);
    if (!(best.get(base) >= v)) best.set(base, v);
  }
  const top = [...best.values()].sort((a, b) => b - a).slice(0, 6);
  let s = top.reduce((a, v) => a + v, 0) - (6 - top.length) * 10;
  if (d.learned > 0 && BOND_FX[id]) s += BOND_FX[id][0] * d.learned;
  if (d.taste > 0) s += d.taste * 3 * unitTaste(m, ps, `star:${id}`);
  return s;
}

/** The best free core bond for the bot `ps`, or null. */
function bestFree(m, ps, taken) {
  const drawn = new Set(Array.isArray(m.disabledBonds) ? m.disabledBonds : []);
  const d = seatDials(m, ps);
  let pick = null;
  let bestS = -Infinity;
  for (const id of m.gd.bondIds) {
    if (!starable(m, id) || taken.has(id)) continue;
    const s = botStarScore(m, ps, id, d) - (drawn.has(id) ? 1000 : 0);
    if (s > bestS) { bestS = s; pick = id; }
  }
  return pick;
}

/** Re-star the AI seats so none shares a bond with another player. Returns whether a star changed. */
export function restarBots(m) {
  const taken = new Set();
  for (const ps of m.order) if (!ps.isBot && ps.star) taken.add(ps.star);
  const drawn = new Set(Array.isArray(m.disabledBonds) ? m.disabledBonds : []);
  let changed = false;
  for (const ps of m.order) {
    if (!ps.isBot) continue;
    const keep = ps.star && starable(m, ps.star) && !taken.has(ps.star) && !drawn.has(ps.star);
    const next = keep ? ps.star : bestFree(m, ps, taken);
    if (next !== ps.star) { ps.star = next; changed = true; }
    if (next) taken.add(next);
  }
  return changed;
}

/** After an AI seat's prep: move its star to the core bond it has committed to (see the header). */
export function followBotStar(m, ps) {
  if (!ps.isBot || !ps.alive) return false;
  const f = ps._botFocus && ps._botFocus.focus;
  if (!f || f === ps.star || !starable(m, f)) return false;
  if (!((ps.bonds && ps.bonds[f] && ps.bonds[f].count) >= 3)) return false;
  if (m.order.some((p) => p !== ps && p.alive && p.star === f)) return false;
  ps.star = f;
  return true;
}
