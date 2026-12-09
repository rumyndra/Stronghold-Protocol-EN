// test/sim/custom-hit-rounds.test.js — [CUSTOM] (user request 2026-10-17) an attack of several hits lands round by round
// at the official times (battle flag hitRounds; ai.js hitRounds from shared/allyAttackClips.js): 空弦 S3's 3 arrows
// `_triggerDelta` 0.18 s apart, each its own 'atk' (e[5] = the round) and projectile; 风笛 S3's 3 strikes on the
// Skill_2_Loop attack events. The harness default (hitRounds false) keeps every hit at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { hitRounds } from '../../server/sim/ai.js';

const ARCHET = 'chess_char_3_21_a', PIPER = 'chess_char_4_07_a';
const field = (chessId, col, flags = { hitRounds: true }, skillIndex = undefined) => makeBattle({
  defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, def: 0, res: 0 }) } },
  units: [{ chessId, row: 10, col, uid: 1, carryState: { sp: 99 }, ...(skillIndex != null ? { skillIndex } : null) }], enemies: [{ key: 'enemy_dummy', pos: [10, 6] }],
  autoFinish: false, timeLimit: 60, flags, hooks: ['damaged'], captureNoisy: true,
});

test('空弦 S3: three rounds 0.18 s apart, each its own atk event and hit', () => {
  const h = field(ARCHET, 3);
  const u = h.unit(1);
  assert.ok(h.runUntil(() => u.skill.active, 10), 'S3 cast');
  const offs = hitRounds(h.b, u, 3);
  assert.deepEqual(offs.map((x) => Math.round(x * 1000) / 1000), [0, 0.18, 0.36]);
  const hitsAt = [];
  h.b.on('damaged', (c) => { if (c.source === u && c.dmg?.isAttack) hitsAt.push(h.b.time); });
  h.run(3);
  const rounds = h.eventsOf('atk').filter((e) => e[1] === u.id && e.length > 5);
  assert.ok(rounds.some((e) => e[5] === 0) && rounds.some((e) => e[5] === 1) && rounds.some((e) => e[5] === 2), 'atk rounds 0, 1, 2');
  // the first volley's three hits: 0.18 s apart (a tick's rounding)
  assert.ok(hitsAt.length >= 3, `hits ${hitsAt.length}`);
  const g1 = hitsAt[1] - hitsAt[0], g2 = hitsAt[2] - hitsAt[1];
  assert.ok(Math.abs(g1 - 0.18) < 0.05 && Math.abs(g2 - 0.18) < 0.05, `gaps ${g1} ${g2}`);
});

test('风笛 S3: three strikes on the clip attack events', () => {
  const h = field(PIPER, 5, { hitRounds: true }, 2);
  const u = h.unit(1);
  assert.ok(h.runUntil(() => u.skill.active, 10), 'S3 cast');
  const offs = hitRounds(h.b, u, 3);
  assert.ok(offs && offs[1] > 0 && offs[2] > offs[1], `offsets ${offs}`);
  const iv = u.s.interval, ts = Math.min(4, Math.max(0.35, 1.7 / iv));
  assert.ok(Math.abs(offs[1] - 0.1 / ts) < 1e-6 && Math.abs(offs[2] - 0.2 / ts) < 1e-6, `offsets ${offs} at clip speed ${ts}`);
});

test('the same damage in total as all at once', () => {
  const total = (flags) => {
    const h = field(ARCHET, 3, flags);
    const u = h.unit(1);
    h.runUntil(() => u.skill.active, 10);
    h.run(4);
    return h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack).length;
  };
  const a = total({ hitRounds: true }), b = total({ hitRounds: false });
  assert.ok(Math.abs(a - b) <= 3, `instances ${a} vs ${b} (at most the last volley in flight)`);
});

test('harness default: no rounds', () => {
  const h = field(ARCHET, 3, {});
  const u = h.unit(1);
  h.runUntil(() => u.skill.active, 10);
  assert.equal(hitRounds(h.b, u, 3), null);
});
