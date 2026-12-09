// [CUSTOM 2026-12-04] (owner: "If you found a rule that didn't read before, apply to all and not just the operator I
// pointed out") die_to_kill_token, found on 浊心斯卡蒂's 海嗣: every operator whose battle data carries it loses her
// standing summons when she leaves (content/tokens.js DIE_TO_KILL_TOKEN), and they do not come back while she is gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { DIE_TO_KILL_TOKEN } from '../../server/sim/content/tokens.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const B = load('backups'), CH = load('chess');
const ENEMIES = { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 }) };

function leave(who, skill, { piece = false } = {}) {
  const chess = who.startsWith('chess_');
  const toks = chess ? (CH[who]?.tokens || []) : Object.keys(B.tokens).filter((t) => Object.keys(B.tokens[t].variants || {}).some((k) => k.startsWith(who + '@')));
  const op = chess ? { uid: 1, chessId: who, skillIndex: skill, row: 10, col: 5 } : { uid: 1, diy: { slot: 'chess_char_6_diy1_a', charId: who, skillIndex: skill, uniEquipId: null }, elite: true, row: 10, col: 5 };
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 900, autoFinish: false, seed: 5, flags: { dpPerSec: 0, dpMax: 999 },
    units: [op, ...(piece && toks.length ? [{ uid: 2, kind: 'token', tokenId: toks[0], ownerUid: 1, row: 10, col: 6 }] : [])],
    enemies: [{ key: 'enemy_dummy', pos: [10, 7] }],
  });
  h.b.players[0].dp = 99;
  h.step();
  const u = h.unit(1);
  const mine = () => h.b.allyUnits.filter((a) => a !== u && a.ownerUnit === u && a.alive && a.deployed).length;
  h.runUntil(() => u.skill && u.skill.active, 120);
  h.run(1.5);
  const before = mine();
  h.b.retreat(u, { reason: 'killed' });
  h.run(0.5);
  const after = mine();
  h.run(30);
  return { before, after, later: mine() };
}

test('the scanned operators', () => {
  for (const c of ['char_1012_skadi2', 'char_2015_dusk', 'char_344_beewax', 'char_391_rosmon', 'char_400_weedy', 'char_4055_bgsnow', 'char_1035_wisdel', 'char_249_mlyss']) assert.ok(DIE_TO_KILL_TOKEN.has(c), c);
  assert.ok(!DIE_TO_KILL_TOKEN.has('char_4212_nasti'), '娜斯提: her own die_kill_token (some modes only)');
});

for (const [who, skill, piece] of [
  ['chess_char_5_12_a', 2, false], ['chess_char_4_05_a', 1, false], ['chess_char_6_12_a', 2, false], ['chess_char_6_11_a', 0, false],
  ['chess_char_4_11_a', 0, true], ['char_1035_wisdel', 2, false], ['char_400_weedy', 0, true], ['char_4055_bgsnow', 1, true],
]) {
  test(`${who}: her summons leave with her and stay gone`, () => {
    const r = leave(who, skill, { piece });
    assert.ok(r.before >= 1, `a summon stands first (${r.before})`);
    assert.equal(r.after, 0);
    assert.equal(r.later, 0);
  });
}

// [CUSTOM 2026-12-09] (owner: "swire the elegant wit's s2 is supposed to be gone once she is downed") the same template on a
// skill's prefab: skchr_swire2_2's ExtraAbility0 (battle/prefabs/[uc]skills.ab) — her 香槟炸弹 leave the field with her.
test('琳琅诗怀雅 S2: her champagne bombs go when she is knocked out; S1 / S3 are not listed', async () => {
  const { DIE_TO_KILL_TOKEN_SKILLS } = await import('../../server/sim/content/tokens.js');
  assert.ok(DIE_TO_KILL_TOKEN_SKILLS.has('skchr_swire2_2'));
  assert.ok(!DIE_TO_KILL_TOKEN.has('char_1033_swire2'), 'the operator herself does not carry it');
  const h = makeBattle({
    defs: { enemies: ENEMIES }, timeLimit: 120, autoFinish: false, seed: 5,
    units: [{ uid: 1, chessId: 'chess_char_3_04_a', skillIndex: 1, row: 10, col: 5 }],
    enemies: [{ key: 'enemy_dummy', pos: [12, 9] }],
  });
  h.step();
  const u = h.unit(1);
  const bombs = () => h.b.allyUnits.filter((t) => t.kind === 'token' && t.ownerUnit === u && t.alive).length;
  h.runUntil(() => { u.mem.coins = 3; return bombs() >= 2; }, 30);
  assert.ok(bombs() >= 2, 'she placed bombs');
  h.b.kill(u, null);
  h.run(0.2);
  assert.equal(bombs(), 0, 'gone with her');
});
