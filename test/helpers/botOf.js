// [CUSTOM 2026-12-03] Match.botOf (server/match/match/infra.js) on a bare object: the match's own strategy, legacy.
import { MatchInfra } from '../../server/match/match/infra.js';
import { getBotStrategy } from '../../server/match/botStrategies.js';

export function botOfForTest() {
  const match = { bot: getBotStrategy('legacy'), reportError() {} };
  return { match, botOf: (ps) => MatchInfra.prototype.botOf.call(match, ps) };
}
