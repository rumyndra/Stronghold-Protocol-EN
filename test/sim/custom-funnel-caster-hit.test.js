// test/sim/custom-funnel-caster-hit.test.js — [CUSTOM] a drone caster (驭械术师) attacks with her own hit (ATK × 100 %,
// arts) and her drone hits in tandem (20 % → +15 % → 110 % on the same target); 荒芜拉普兰德 keeps attacking during S3
// with her own hit only, while the S3 drones hunt. (0.3.3 merge: upstream's attached-funnel model — the drone hits are
// additions on the caster's attack, isAttack false, tagged funnel — with our noDrone and 'drone' tag on top.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const field = (id, extra = {}) => makeBattle({
  defs: { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, res: 0 }) } },
  units: [{ chessId: id, row: 10, col: 5, uid: 1 }], enemies: [{ key: 'enemy_dummy', pos: [10, 7] }],
  autoFinish: false, timeLimit: 120, hooks: ['damaged'], captureNoisy: true, ...extra,
});
const tagged = (c, t) => !!c.dmg?.tags?.includes(t);

test('洛洛: every attack = her own 100 % hit + the drone hit ramping 0.2 → +0.15 → cap', () => {
  const h = field('chess_char_2_10_a');
  h.run(15);
  const u = h.unit(1);
  const L = h.hooksOf('damaged').filter((c) => c.source === u && (c.dmg?.isAttack || tagged(c, 'funnel')));
  const own = L.filter((c) => tagged(c, 'casterHit')), drone = L.filter((c) => !tagged(c, 'casterHit'));
  assert.ok(own.length >= 5 && Math.abs(own.length - drone.length) <= 1, `one of each per attack (${own.length} / ${drone.length})`);
  for (const c of own) assert.ok(Math.abs(c.amount / u.s.atk - 1) < 0.02, 'own hit = ATK');
  const r = drone.map((c) => c.amount / u.s.atk);
  assert.ok(Math.abs(r[0] - 0.2) < 0.02 && r[1] > r[0] && r[r.length - 1] <= 1.1 + 1e-6, `ramp ${r.map((x) => x.toFixed(2)).join(' ')}`);
});

test('荒芜拉普兰德 S3: her own hits go on (no drone ramp), the S3 drones and the area damage too', () => {
  const h = field('chess_char_6_18_a');
  const u = () => h.unit(1);
  assert.ok(h.runUntil(() => u().skill.active, 90), 'S3');
  const n0 = h.hooksOf('damaged').length;
  h.run(8);
  const L = h.hooksOf('damaged').slice(n0).filter((c) => c.source === u());
  const own = L.filter((c) => tagged(c, 'casterHit'));
  assert.ok(own.length >= 3, `she attacks (${own.length})`);
  assert.ok(L.some((c) => tagged(c, 'droneAttack')), 'the S3 drones hit');
  assert.ok(!L.some((c) => tagged(c, 'funnel')), 'no funnel drone hit on her own attacks');
});

test('[CUSTOM] (user report 2026-10-25) the drone hits are flagged for the client (dmg 8th \'d\': the drone\'s own hit sound), her own hit is not; S3\'s drones name their banks', () => {
  const h = field('chess_char_6_18_a');
  h.run(12);
  const u = h.unit(1);
  const dmg = h.eventsOf('dmg').filter((e) => e[5] === u.id);
  assert.ok(dmg.some((e) => e[7] === 'd'), 'drone hits flagged');
  assert.ok(dmg.some((e) => e[7] !== 'd'), 'her own hit unflagged');
  assert.ok(h.runUntil(() => u.skill.active, 90), 'S3');
  h.run(8);
  const sfx = new Set(h.eventsOf('fx').map((e) => e[4]?.sfx).filter(Boolean));
  for (const n of ['battle.ON_PROJECTILE_BORN.projectile_chr_whitw2_funnel_s3', 'battle.ON_PROJECTILE_HIT.projectile_chr_whitw2_funnel_s3', 'battle.ON_PROJECTILE_HIT.projectile_chr_whitw2_funnel_s3_attach']) assert.ok(sfx.has(n), n);
});
