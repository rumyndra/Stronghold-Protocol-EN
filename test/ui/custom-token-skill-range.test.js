// [CUSTOM 2026-12-06] (owner: "i'm testing wang right now, with s2, his tokens only have one grid range? is that correct?
// if not check all custom operator's tokens") A summon's card and field range follow its owner's skill: the token skill of
// that skill (data `variants[owner].bySkill[i]`) — 望 S3's 棋子 天下劫 x-6 — and a 自选 owner's own variant key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tokenVariantFor } from '../../public/js/ui/gameLogic/loadout.js';
import { inspectRange } from '../../public/js/screens/game/range.js';

const backups = JSON.parse(readFileSync(new URL('../../data/backups.json', import.meta.url), 'utf8'));
const tokens = JSON.parse(readFileSync(new URL('../../data/tokens.json', import.meta.url), 'utf8'));
const wang = backups.tokens.token_10064_wang_stone1;
const owner = Object.keys(wang.variants).find((k) => k.endsWith('@2/60/7/1')) || Object.keys(wang.variants)[0];

test('望\'s 棋子: S1 / S2 no token-skill range (its own tile); S3 天下劫 x-6 — by the owner\'s skill or the battle\'s token skill', () => {
  assert.equal(tokenVariantFor(wang, 'chess_char_6_diy1_a', { diyOwner: owner, skillIndex: 0 }).skill.skillId, 'sktok_wang_1');
  const s2 = tokenVariantFor(wang, null, { diyOwner: owner, skillIndex: 1 });
  assert.equal(s2.skill.skillId, 'sktok_wang_2');
  assert.ok(!(s2.skill.rangeGrid?.length));
  const s3 = tokenVariantFor(wang, null, { diyOwner: owner, skillIndex: 2 });
  assert.equal(s3.skill.skillId, 'sktok_wang_3');
  assert.equal(s3.skill.rangeGrid.length, 9);
  assert.equal(tokenVariantFor(wang, null, { skillId: 'sktok_wang_3' }).skill.rangeGrid.length, 9);
  // the field range: its own tile, S3's cross on the card's skill-range toggle
  const unit = { side: 'ally', kind: 'token', x: 4, y: 9, dir: 'RIGHT' };
  const at = (pick) => inspectRange({ target: { kind: 'unit', unit }, detail: { type: 'token', token: wang, ownerId: 'chess_char_6_diy1_a', tokenPick: pick },
    showPrep: false, field: {}, snapshot: [1, 4, 9, 100], live: null });
  assert.equal(at({ diyOwner: owner, skillIndex: 1 }).skillGrid, undefined);
  assert.equal(at({ diyOwner: owner, skillIndex: 2 }).skillGrid.length, 9);
  assert.equal(at({ diyOwner: owner, skillIndex: 2 }).grid.length, 1);
});

test('every summon whose token skill differs by its owner\'s skill resolves to that skill\'s', () => {
  let n = 0;
  for (const T of [backups.tokens, tokens]) {
    for (const t of Object.values(T)) {
      for (const [vk, v] of Object.entries(t.variants || {})) {
        for (const [si, e] of Object.entries(v.bySkill || {})) {
          if (!e?.skill?.skillId) continue;
          const got = tokenVariantFor(t, vk, { diyOwner: vk, skillIndex: Number(si) });
          assert.equal(got.skill.skillId, e.skill.skillId, `${t.tokenId} ${vk} S${Number(si) + 1}`);
          assert.deepEqual(got.skill.rangeGrid ?? null, e.skill.rangeGrid ?? null);
          n++;
        }
      }
    }
  }
  assert.ok(n > 50, `${n} owner skills checked`);
});
