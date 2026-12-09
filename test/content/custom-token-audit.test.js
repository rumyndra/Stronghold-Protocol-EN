// [CUSTOM 2026-12-09] (owner: "Audit every token against game install and wiki" — "Ok" to its fixes) The summons whose
// flags differed from the game's token prefabs (pkgrps/btl_pfb_tokens: their always-on buffs' abnormal flags):
// 乌尔比安's 从不混淆的方向 (ulpia_block_passive: INVINCIBLE + ALLY_TARGET_FREE) and 安洁莉娜·遥音's 投递坐标
// (token_angel2_inv: INVINCIBLE + BLOCK_FREE) take no damage; 爬行号·防护单元 (catsld_t_1[inv]: INVINCIBLE + HEAL_FREE)
// takes no heal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle } from '../helpers/battleHarness.js';

function put(owner, id) {
  for (const si of [0, 1, 2]) {
    const h = makeBattle({ timeLimit: 10, autoFinish: false, units: [{ uid: 1, chessId: owner, row: 9, col: 5, skillIndex: si }, { uid: 2, chessId: 'chess_char_1_02_a', row: 10, col: 5 }] });
    h.step();
    for (const [r, c] of [[9, 6], [10, 6], [9, 4], [11, 6], [10, 7], [9, 7]]) {
      const t = h.b.spawnToken(h.unit(1), id, r, c);
      if (t) { h.step(); return { h, t }; }
    }
  }
  return null;
}

test('从不混淆的方向 and 投递坐标: no damage; still 不可选中 / 孤立 as before', () => {
  for (const [owner, id] of [['chess_char_5_05_a', 'token_10039_ulpia_block'], ['chess_char_6_13_a', 'token_10056_angel2_target']]) {
    const p = put(owner, id);
    assert.ok(p, id);
    const hp = p.t.hp;
    p.h.b.dealDamage(null, p.t, { amount: 500, type: 'true', tags: ['test'] });
    assert.equal(p.t.hp, hp, `${id}: no damage`);
    assert.ok(p.t.s.flags.untargetable);
  }
  // 乌尔比安's own kit puts the marker down itself (S3 【移动】): it holds the same
  const k = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_5_05-ulpia.js', import.meta.url), 'utf8');
  assert.match(k, /if \(marker\) battle\.addBuff\(marker, \{ key: 'token:ulpiaBlock', flags: \{ invulnerable: true \}/);
});

test('爬行号·防护单元: no heal reaches it', () => {
  const p = put('chess_char_4_11_a', 'token_10041_cathy_catsld');
  assert.ok(p);
  p.t.hp = p.t.s.maxHp / 2;
  assert.equal(p.h.b.heal(p.h.unit(2), p.t, 100), 0);
  assert.ok(p.t.s.flags.invulnerable);
});
