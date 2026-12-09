// [CUSTOM] (owner's report 2026-11-15: 萨卡兹骸骨拷打者's ranged attack looked like its melee one) its battle prefab has
// two attack abilities: Combat (clip Attack) on its blocker and Attack (clip Attack_2, no projectile, half damage —
// attack@ranged_atk_scale) on the others in range. Each swing names its clip (sim ai.js ENEMY_ATTACK_SPLIT: 'swing' e[4],
// e[6] 1 for the melee one) and winds up on that clip's strike; its sound table rings the matching banks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle, chessRec } from '../helpers/battleHarness.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import { ENEMY_ATTACK_SPLIT } from '../../server/sim/ai.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SFX = JSON.parse(readFileSync(path.join(ROOT, 'public/assets/audio/_unitsfx.json'), 'utf8'));
const WALL = (id, blockCnt) => chessRec({ id, profession: 'TANK', stats: { maxHp: 1e9, atk: 0, def: 0, blockCnt }, rangeGrid: [[0, 0]], skill: null });
const KEY = 'enemy_1364_spnaxe_2';

function arena(units) {
  return makeBattle({ content: 'generic', extraContent: [enemiesMod], seed: 7, autoFinish: false, timeLimit: 600,
    defs: { chess: { w_block: WALL('w_block', 3), w_side: WALL('w_side', 0) } },
    kits: { w_block: () => ({ trait: { noAttack: true } }), w_side: () => ({ trait: { noAttack: true } }) }, units, enemies: [] });
}
const swings = (h, e) => h.eventsOf('swing').filter((s) => s[1] === e.id);

test('骸骨拷打者 unblocked: Attack_2 on an operator in range, at once, no projectile', () => {
  const h = arena([{ chessId: 'w_side', row: 9, col: 6 }]);
  h.step();
  const e = h.spawn(KEY, { pos: [10, 6], routeIndex: 0, mods: { speedMul: 0 } });
  h.run(6);
  const s = swings(h, e);
  assert.ok(s.length > 0, 'it swings');
  assert.equal(s[0][4], 'Attack_2');
  assert.equal(s[0][6], 0);
  assert.ok(h.eventsOf('atk').filter((a) => a[1] === e.id).every((a) => a[3] === 'none'), 'no projectile');
  assert.ok(Math.abs(s[0][3] - ENEMY_ATTACK_SPLIT[KEY].ranged.hit / 1) < 0.5);
});

test('骸骨拷打者 blocked: Attack (Combat) on its blocker; its table: whip for the ranged, chopper for the melee', () => {
  const h = arena([{ chessId: 'w_block', row: 10, col: 5 }]);
  h.step();
  const e = h.spawn(KEY, { pos: [10, 6], routeIndex: 0, mods: { speedMul: 1 } });
  for (let i = 0; i < 30 * 15 && !e.blockedBy; i++) h.step();
  assert.ok(e.blockedBy, 'blocked');
  h.events.splice(0);
  h.run(8);
  const s = swings(h, e);
  assert.ok(s.length > 0);
  assert.equal(s[0][4], 'Attack');
  assert.equal(s[0][6], 1);
  const t = SFX.chars[KEY]['0'];
  assert.match(t.start[0][0], /e_atk_szspnwhp/);
  assert.match(t.melee.start[0][0], /e_atk_szspnchpr/);
  assert.match(t.melee.hit[0][0], /e_imp_szspnchpr/);
});
