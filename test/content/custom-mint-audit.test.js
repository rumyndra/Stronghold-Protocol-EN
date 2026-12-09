// [CUSTOM 2026-12-07] (owner: "Audit operator mint fully") 薄绿 against the game's own set-up (her charpack and
// battle/prefabs/[uc]skills.ab, buff_template_data):
//  - 聚能涡旋's end: FinalAttack strikes every enemy on her range and gives each mint_s_2[pull] (DragTowardSource, the
//    plain `force` key — absent, so 0: 小力) — the burst drags them too;
//  - 地质学者's DEF aura (Modes/Default/Talent/1, mint_t_1[ally]) is _selfOption EXCLUDE: never on herself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

for (const id of ['chess_char_3_08_a', 'chess_char_3_08_b']) {
  test(`${id}: the end burst drags every enemy it strikes towards her`, () => {
    // (two enemies that appear just after her last attack of the skill: no attack drags them before the burst — one
    // every 2 s)
    const h = makeBattle({ defs: { enemies: { enemy_d: enemyRec({ key: 'enemy_d', hp: 1e8, speed: 0, mass: 0 }) } }, timeLimit: 60,
      captureNoisy: true, hooks: ['damaged'], units: [{ chessId: id, row: 10, col: 4 }], enemies: [{ key: 'enemy_d', pos: [11, 5] }] });
    h.run(0.3);
    const u = h.unit(id);
    assert.ok(u.skill.activate('test', { free: true }));
    const atks = () => h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.isAttack).length;
    let late = null;
    for (let i = 0; i < 5000 && u.skill.active && !late; i++) {
      const n = atks();
      h.step();
      if (atks() > n && u.skill.timeLeft < 2.05) late = [h.spawn('enemy_d', { pos: [10, 6] }), h.spawn('enemy_d', { pos: [8, 4] })];
    }
    assert.ok(late, 'her last attack');
    const d0 = late.map((e) => Math.hypot(e.x - u.x, e.y - u.y));
    const pullsOn = () => h.eventsOf('fx').filter((e) => e[1] === 'pull' && e[4]?.src === u.id && late.some((x) => x.id === e[4].id)).length;
    assert.ok(h.runUntil(() => !u.skill.active, 3));
    const burst = h.hooksOf('damaged').filter((c) => c.source === u && late.includes(c.target));
    assert.deepEqual(burst.map((c) => c.dmg?.tags?.includes('burst')), [true, true], 'the burst is the only thing that struck them');
    assert.equal(pullsOn(), 2, 'a drag on each enemy the burst struck');
    late.forEach((e, i) => assert.ok(Math.hypot(e.x - u.x, e.y - u.y) < d0[i] - 0.1, 'nearer to her'));
  });

  test(`${id}: 地质学者's DEF aura is on the allies around her, never on her`, () => {
    const h = makeBattle({ timeLimit: 30, units: [{ chessId: id, row: 10, col: 4 }, { chessId: 'chess_char_3_16_a', row: 11, col: 4 }] });
    h.run(0.5);
    const u = h.unit(id), ally = h.unit('chess_char_3_16_a');
    assert.ok(ally.findBuff('talent:mint_geo'), 'the ally beside her');
    assert.equal(u.findBuff('talent:mint_geo'), null, 'not herself');
  });
}

test('the end burst\'s effects are the game\'s FinalAttack: its cast at her, its hit on each enemy struck; no generic aoe', () => {
  const id = 'chess_char_3_08_a';
  const h = makeBattle({ defs: { enemies: { enemy_d: enemyRec({ key: 'enemy_d', hp: 1e8, speed: 0, mass: 0 }) } }, timeLimit: 60,
    captureNoisy: true, hooks: ['damaged'], units: [{ chessId: id, row: 10, col: 4 }], enemies: [{ key: 'enemy_d', pos: [11, 5] }, { key: 'enemy_d', pos: [10, 6] }] });
  h.run(0.3);
  const u = h.unit(id);
  assert.ok(u.skill.activate('test', { free: true }));
  assert.ok(h.runUntil(() => !u.skill.active, 30));
  h.step();
  const ofx = h.eventsOf('fx').filter((e) => e[1] === 'ofx');
  const cast = ofx.filter((e) => e[4].name === 'mint_skill_02_range_02');
  assert.equal(cast.length, 1);
  assert.equal(cast[0][4].id, u.id);
  const hits = ofx.filter((e) => e[4].name === 'mint_skill_01_hit');
  const burst = h.hooksOf('damaged').filter((c) => c.source === u && c.dmg?.tags?.includes('burst'));
  assert.equal(hits.length, burst.length);
  assert.deepEqual(hits.map((e) => e[4].on).sort(), burst.map((c) => c.target.id).sort());
  assert.ok(hits.every((e) => e[4].src === u.id && e[4].mount === 'hit'));
  assert.ok(burst.every((c) => c.dmg.tags.includes('noHitFx')), 'the burst damage itself plays no hit (the client\'s would be a generic one)');
  assert.equal(h.eventsOf('fx').filter((e) => e[1] === 'aoe' && e[4]?.id === u.id).length, 0);
});
