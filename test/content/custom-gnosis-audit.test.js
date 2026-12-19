// [CUSTOM 2026-12-17] (owner: "Find every gnosis vfx sfx that isn't wired, and audit against game") 灵知's effects and
// sounds the game's own data names (charpack char_206_gnosis.ab, battle/prefabs/[uc]skills.ab, buff templates) that the kit
// did not send: S2's hit sound, S3's FinalAttack sounds, 殊途同归's start (sound + held effect) and its mark on each 谢拉格
// operator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { getDefaultSource } from '../../server/sim/simdata.js';
import { S3_FINAL_AT } from '../../server/sim/content/kits/ops/chess_char_4_13-gnosis.js';

const ds = getDefaultSource();
const ID = 'chess_char_4_13_a', KJ = 'chess_char_1_02_a';
const dummy = () => enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0 });
const ofx = (h, pred, from = 0) => h.events.slice(from).filter((ev) => ev[0] === 'fx' && ev[1] === 'ofx' && pred(ev[4] || {}));

// ([CUSTOM 2026-12-19] (owner: "does gnosis s2 have a wind up?" → "yes") the burst is now the skill's own attack: its hit
// sound rings from the attack — public/js/audio.js OFFICIAL_SKILL_ATTACK char_206_gnosis 2 `hit`, on each 'atk' — not
// from a kit fx at the press)
test('灵知 S2: the burst is an attack on each enemy in range, rung with battle.ON_ABILITY_HIT.skchr_gnosis_2', async () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, units: [{ chessId: ID, row: 10, col: 3 }], timeLimit: 120, hooks: ['damaged'], captureNoisy: true });
  h.step();
  const u = h.unit(ID);
  h.spawn('enemy_dummy', { pos: [10, 4] }); h.spawn('enemy_dummy', { pos: [11, 4] });
  assert.ok(h.runUntil(() => u.skill.activations >= 1, 40));
  const burst = () => h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.tags?.includes('burst'));
  assert.ok(h.runUntil(() => burst().length >= 2, 3));
  const hits = burst();
  assert.equal(hits.length, 2);
  assert.ok(hits.every((c) => c.dmg.tags.includes('noHitFx') && c.dmg.isAttack), 'an attack, with no hit effect: the ability has none (not his normal attack\'s)');
  const atk = h.events.filter((e) => e[0] === 'atk' && e[1] === u.id && e[3] === 'none');
  assert.deepEqual(new Set(atk.map((e) => e[2])), new Set(hits.map((c) => c.target.id)), 'one shot-less attack per enemy');
  assert.equal(ofx(h, (x) => x.sfx === 'battle.ON_ABILITY_HIT.skchr_gnosis_2').length, 0, 'no kit sound at the press');
  const src = (await import('node:fs')).readFileSync(new URL('../../public/js/audio.js', import.meta.url), 'utf8');
  assert.match(src, /char_206_gnosis: Object\.freeze\(\{ 2: Object\.freeze\(\{ act: null, on: 'battle\.ON_ABILITY_ON\.skchr_gnosis_2', hit: 'battle\.ON_ABILITY_HIT\.skchr_gnosis_2' \}\) \}\)/);
  checkInvariants(h.b);
});

test('灵知 S3: FinalAttack rings its own sound once and gnosis_s_3_final_attack on each frozen enemy it shatters', () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, units: [{ chessId: ID, row: 10, col: 3, skillIndex: 2 }], timeLimit: 120 });
  h.step();
  const u = h.unit(ID);
  assert.equal(u.skill.id, 'skchr_gnosis_3');
  const a = h.spawn('enemy_dummy', { pos: [10, 4] }), b = h.spawn('enemy_dummy', { pos: [11, 4] });
  u.skill.activate('test', { free: true });
  h.run(0.2);
  h.b.applyStatus(a, 'freeze', { duration: 2 }); h.b.applyStatus(b, 'freeze', { duration: 2 });
  const from = h.events.length;
  assert.ok(h.runUntil(() => !u.skill.active, 60), 'the skill ends');
  const tEnd = h.b.time;
  // (FinalAttack strikes on Skill_4_End's attack event, S3_FINAL_AT after: nothing yet, the enemies still frozen)
  h.run(S3_FINAL_AT - 0.1);
  assert.equal(ofx(h, (x) => x.name === 'gnosis_skill_03_end', from).length, 0, 'not as the skill ends');
  assert.ok(a.s.flags.freeze && b.s.flags.freeze, 'held frozen until the strike');
  h.run(0.2);
  const end = ofx(h, (x) => x.name === 'gnosis_skill_03_end', from);
  assert.equal(end.length, 1);
  assert.equal(end[0][4].sfx, 'battle.ON_ABILITY_ON.skchr_gnosis_3.extra.0');
  const hits = ofx(h, (x) => x.name === 'gnosis_skill_03_end_hit', from);
  assert.deepEqual(hits.map((e) => e[4].on).sort(), [a.id, b.id].sort(), 'on each frozen enemy');
  assert.ok(hits.every((e) => e[4].sfx === 'battle.ON_BUFF_START.gnosis_s_3_final_attack'));
  // (gnosis_skill_03_end_hit is its only hit effect: the damage draws no other — the wire's 'dmg' 7th field 2)
  const shatter = h.events.map((ev, i) => [ev, h.events[i + 1]]).slice(from)
    .filter(([ev]) => ev[0] === 'fx' && ev[4]?.name === 'gnosis_skill_03_end_hit').map(([, next]) => next);
  assert.equal(shatter.length, 2);
  assert.ok(shatter.every((ev) => ev[0] === 'dmg' && ev[5] === u.id && ev[6] === 2), 'no other hit effect on the shattered enemies');
  checkInvariants(h.b);
});

test('灵知 殊途同归: at the interval its sound and gnosis_beidong_buff held on him; one mark per 谢拉格 operator for two 灵知, gone with the last', () => {
  const t1 = ds.getChess(ID).talents[1].bb;
  const h = makeBattle({ units: [{ chessId: ID, row: 10, col: 3 }, { chessId: 'chess_char_4_13_b', row: 11, col: 3 }, { chessId: KJ, row: 12, col: 3 }], timeLimit: 300, hooks: [] });
  h.step();
  const g1 = h.unit(ID), g2 = h.unit('chess_char_4_13_b'), kj = h.unit(KJ);
  h.run(t1.interval - 0.5);
  assert.equal(ofx(h, (x) => x.name === 'gnosis_beidong_buff').length, 0, 'nothing before the interval');
  h.run(1);
  const starts = ofx(h, (x) => x.name === 'gnosis_beidong_buff');
  assert.deepEqual(starts.map((e) => e[4].id).sort(), [g1.id, g2.id].sort(), 'each 灵知 once, on himself');
  assert.ok(starts.every((e) => e[4].sfx === 'battle.ON_ABILITY_START.char_206_gnosis.T.2' && e[4].key && !(e[4].dur > 0)), 'held, with its sound');
  h.run(3);
  assert.equal(ofx(h, (x) => x.name === 'gnosis_beidong_buff').length, 2, 'started once each');
  // every 谢拉格 operator — the two 灵知 are 谢拉格 too — one mark each, however many 灵知 reach it
  const marks = ofx(h, (x) => x.name === 'common_ resistance_01');
  assert.deepEqual(marks.map((e) => e[4].on).sort(), [g1.id, g2.id, kj.id].sort(), 'one mark per 谢拉格 operator');
  const key = marks.find((e) => e[4].on === kj.id)[4].key;
  // the first 灵知 leaves: the other still holds the mark; his own effect stops
  h.b.kill(g1);
  h.run(1);
  assert.equal(ofx(h, (x) => x.key === key && x.stop).length, 0, 'the mark stays');
  assert.equal(ofx(h, (x) => x.key === `gnosis:t2:${g1.id}` && x.stop).length, 1, 'his own effect ends with him');
  h.b.kill(g2);
  h.run(1);
  assert.equal(ofx(h, (x) => x.key === key && x.stop).length, 1, 'gone with the last');
  checkInvariants(h.b);
});
