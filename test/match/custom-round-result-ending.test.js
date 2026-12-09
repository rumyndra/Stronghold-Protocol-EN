// [CUSTOM 2026-12-08] (owner: "get the remaining banners like simulation interupted, or battle ended N lp lost from
// game's") The data the client's own round result and run-end dialogs read:
//   * m.public.roundResult.losses at SETTLE — every alive player's LP charge (AutoChessBattleUIViewModel
//     .GetBattleResultStatus reads every player's: the viewer's loss, and 全员 when nobody lost any);
//   * m.public.ending in the last pause before RESULT — the client's EndingStatus: 1 NORM_BOSS_WIN, 2 HIDE_BOSS_FAIL,
//     3 HIDE_BOSS_WIN, 4 GAME_OVER (server/match/match/settle.js, bossRounds.js, views.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHASE } from '../../shared/constants.js';
import { makeMatch, checkInvariants } from './harness.js';

test('SETTLE carries every alive player\'s charge; the next phase drops it', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 2, seed: 7071, fake: true, clientCombat: true, instant: false,
    script: (b) => (b.kind !== 'normal' ? { duration: 3, survivors: { p_0: 2 } }   // (a 联防 lets two of p_0's through)
      : b.players[0] === 'p_0' ? { duration: 2, leaks: { p_0: 2 } } : { duration: 3 }) }).start();
  const m = h.m;
  h.autoHumans();
  const lp = {};
  h.run(() => {
    if (m.phase === PHASE.COMBAT && !lp.p_0) for (const ps of m.players.values()) lp[ps.playerId] = ps.lp;
    return m.phase === PHASE.SETTLE || h.ended != null;
  }, { maxSteps: 5e6 });
  assert.equal(m.phase, PHASE.SETTLE);
  const v = m.publicView();
  assert.deepEqual(v.roundResult, { losses: { p_0: 2, p_1: 0 } });
  for (const ps of m.players.values()) assert.equal(lp[ps.playerId] - ps.lp, v.roundResult.losses[ps.playerId], `${ps.playerId}: the LP settled`);
  assert.equal(v.ending, undefined, 'the run goes on: no ending');
  checkInvariants(m);
  h.run(() => m.phase !== PHASE.SETTLE || h.ended != null, { maxSteps: 5e6 });
  assert.equal(m.publicView().roundResult, undefined, `no roundResult in ${m.phase}`);
  m.dispose();
});

test('the whole team out at a settlement: ending 4 (模拟中断) in the pause before RESULT', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 2, seed: 7072, fake: true, clientCombat: true, instant: false,
    script: (b) => ({ duration: 2, leaks: Object.fromEntries(b.players.map((p) => [p, 5])) }) }).start();
  const m = h.m;
  h.autoHumans();
  h.run(() => {
    if (m.phase === PHASE.COMBAT) for (const ps of m.players.values()) ps.lp = Math.min(ps.lp, 1);
    return m.phase === PHASE.SETTLE || h.ended != null;
  }, { maxSteps: 5e6 });
  assert.equal(m.phase, PHASE.SETTLE);
  assert.equal(m.alivePlayers().length, 0);
  assert.equal(m.publicView().ending, 4);
  m.dispose();
});

test('a boss round\'s end: 1 won with no hidden round, 4 lost; the hidden round 3 / 2', () => {
  const end = (hidden, cleared, eligible) => {
    const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 2, seed: 7073, fake: true }).start();
    const m = h.m;
    m.phase = hidden ? PHASE.HIDDEN_CORE : PHASE.FINAL_ASSAULT;
    m.fields = [];
    m._finalEnding = cleared ? 'cleared' : 'failed';
    m.hiddenBossId = eligible ? (m.hiddenBossId || 'boss_hidden') : null;
    if (eligible) m.gd.hiddenRound = m.gd.hiddenRound || 99;
    m._finishFinal(hidden, () => ({ perPlayer: {} }));
    const v = m.publicView();
    m.dispose();
    return v.ending;
  };
  assert.equal(end(false, true, false), 1, '最终攻势 won, no hidden round: 卫戍完成！');
  assert.equal(end(false, false, false), 4, '最终攻势 lost: 模拟中断');
  assert.equal(end(true, true, false), 3, 'the hidden leader down: 击败了全部领袖');
  assert.equal(end(true, false, false), 2, 'the hidden leader standing: 未能击破隐秘核心');
});
