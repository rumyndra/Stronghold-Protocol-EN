// [CUSTOM 2026-12-20] (owner: "armor of the empire is sliding while doing someithing … same with enemy boss "opfor gun",
// hes calling his carts in sliding") an enemy stands while its skill clip plays (content/enemies/helpers.js standForClip)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle } from '../helpers/battleHarness.js';
import { standForClip } from '../../server/sim/content/enemies/helpers.js';

test('standForClip: stands for the clip, never shorter than a stand already running; a 「不停止移动」 one walks on', () => {
  const b = { time: 10 };
  const e = { atkStandUntil: -Infinity, def: {} };
  standForClip(b, e, 5);
  assert.equal(e.atkStandUntil, 15);
  standForClip(b, e, 2);
  assert.equal(e.atkStandUntil, 15);
  const m = { atkStandUntil: -Infinity, def: { attackMoves: true } };
  standForClip(b, m, 5);
  assert.equal(m.atkStandUntil, -Infinity);
});

test('“帝国的甲胄”: stands through its MultiCombat clip (Skill_2, 4.967 s), then walks on', () => {
  const h = makeBattle({ seed: 3, timeLimit: 300, autoFinish: false,
    units: [{ chessId: 'chess_char_3_19_b', row: 8, col: 4 }],
    enemies: [{ key: 'enemy_10027_vtsk', time: 0, pos: [10, 10], route: { motion: 'WALK', start: [10, 10], end: [10, 2], checkpoints: [] } }] });
  const e = () => h.enemies()[0];
  assert.ok(h.runUntil(() => h.eventsOf('cast').some((c) => c[1] === e().id && c[2] === 1), 60), 'MultiCombat cast');
  const x0 = e().x;
  h.run(4.5);
  assert.equal(e().x, x0, 'standing through the clip');
  h.run(1.5);
  assert.ok(e().x < x0, 'walking on after it');
});

test('假想敌：铳 末日布道: stands while it holds the call', () => {
  const src = readFileSync(new URL('../../server/sim/content/bosses.js', import.meta.url), 'utf8');
  assert.match(src, /key: 'boss:preach'[^\n]*\n[\s\S]{0,300}standForClip\(b2, e2, hold\);/);
});
