// [CUSTOM 2026-12-10] (owner: "placing a melee defender in a fenced tile, they just spend the round not blocking or
// attacking") the bots' field model walks every ground route through the tiles enemies can enter — leg by leg through
// its checkpoints on the stage grid — so no blocker is planned on a 围栏 tile (bot.js fieldModel / walkPath).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldModel, planLayout } from '../../server/match/bot.js';
import { Grid } from '../../server/sim/grid.js';
import { DATA, makeMatch, give } from './harness.js';

const SEAT = [{ seat: 0, playerId: 'ai_0', name: 'AI', isBot: true, connected: true }];
const STAGES = Object.keys(DATA.stages).filter((k) => /autochess_m0/.test(k));

test('boss rounds: every ground route tile of the field model is one enemies can walk; no blocker on a fence', () => {
  const tank = Object.values(DATA.chess).find((c) => c.visible !== false && !c.isGolden && c.profession === 'TANK' && c.tier <= 2).chessId;
  let checked = 0;
  for (const stageId of STAGES) {
    const h = makeMatch({ mode: 'solo', difficulty: 'HARD', seats: SEAT, seed: 7 }).start().toPrep();
    const m = h.m;
    const ps = m.order[0];
    try {
      h.setStage(stageId);
      m.startRound(m.gd.bossRound);
      m._botPath = null;
      const st = m.stage;
      const grid = new Grid({ ...st, legend: st.tiles ?? st.legend }, { r0: 0, r1: 18, c0: 0, c1: 20 });
      const side = m.bossGroupOf(ps)?.side === 'R' ? 'R' : 'L';
      const stageTile = (k) => { const [r, c] = k.split(',').map(Number); return [r - 7, side === 'R' ? 20 - c : c]; };
      const model = fieldModel(m, ps);
      for (const rt of model.routes) {
        if (rt.fly) continue;
        for (const k of rt.tiles) { assert.ok(grid.groundPassable(...stageTile(k), true), `${stageId}: route tile ${k}`); checked++; }
      }
      for (const p of ps.allChess()) ps.returnCopies(p);
      const piece = give(m, ps, tank, 'hand');
      const at = planLayout(m, ps, [piece]).get(piece.uid);
      if (at) assert.ok(grid.groundPassable(...stageTile(at), true), `${stageId}: the blocker stands on ${at}`);
    } finally { m.dispose(); }
  }
  assert.ok(checked > 50);
});
