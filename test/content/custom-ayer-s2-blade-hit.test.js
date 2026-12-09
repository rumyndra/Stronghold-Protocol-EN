// [CUSTOM 2026-12-07] (owner: "Ayerscarpes s2 is playing a generic effect on enemies hit … replace with games effect")
// 断崖 S2 浮游刃启动's blades on the enemies blocked around her: the game's own hit — skchr_ayer_2's HitBlockee ability
// (battle/prefabs/[uc]skills.ab) plays ayer_skill_02_hit_02 on each enemy it strikes — as sim fx 'ofx', never the
// generic 'strike'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const fx = (h, k) => h.eventsOf('fx').filter((e) => e[1] === k);

test('断崖 S2: each blade hit plays ayer_skill_02_hit_02 on the enemy struck, from her effects; no generic strike', () => {
  for (const id of ['chess_char_3_02_a', 'chess_char_3_02_b']) {
    const h = makeBattle({ defs: { enemies: { enemy_d: enemyRec({ key: 'enemy_d', hp: 1e7, speed: 0 }) } }, timeLimit: 60,
      captureNoisy: true, units: [{ chessId: id, row: 10, col: 4 }, { chessId: 'chess_char_3_16_a', row: 11, col: 4 }],
      enemies: [{ key: 'enemy_d', pos: [11, 4] }] });
    h.run(0.5);
    const u = h.unit(id), e = h.enemy('enemy_d');
    assert.ok(u.skill.activate('test', { free: true }));
    h.run(4);
    const hits = fx(h, 'ofx').filter((x) => x[4].name === 'ayer_skill_02_hit_02');
    assert.ok(hits.length >= 2, `${id}: one per blade`);
    for (const x of hits) {
      assert.equal(x[4].src, u.id, 'from her effect file');
      assert.equal(x[4].on, e.id, 'on the enemy struck');
      assert.equal(x[4].mount, 'hit');
    }
    assert.equal(fx(h, 'strike').filter((x) => x[4].src === u.id).length, 0, 'no generic strike');
  }
});

test('the effect is in her exported effects and the skill bindings name it on HitBlockee', () => {
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/ayer.json', import.meta.url), 'utf8'));
  assert.ok(doc.prefabs.ayer_skill_02_hit_02);
  const b = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  const ab = b.skills.skchr_ayer_2.abilities.find((a) => a.name === 'HitBlockee');
  assert.deepEqual(ab.hit[0][1], ['ayer_skill_02_hit_02']);
});
