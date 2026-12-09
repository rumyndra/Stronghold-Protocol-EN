// [CUSTOM 2026-12-06] (owner: "lappland the decadenza s2 should not send multiple streaks to every enemy her drones hit … that
// streak is her attack, not the drones attack. she herself still only attacks one enemy at a time, its her drones attacking
// more enemies") the board keeps one 'atk' of hers a volley (render/app/volley.js); her drones' strikes stay
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { unitInfo } from '../../server/sim/snapshot.js';
import { oneAttackPerVolley } from '../../public/js/render/app/volley.js';

const dummy = () => enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0 });

// ([CUSTOM 2026-12-06] owner: "her attacks are separate from the drones": the sim now names her own shot itself — one
// 'atk' a volley, at an enemy of her range — and the drones' strikes are their 'dmg' 'd'; the board filter stays as a guard)
test('S2: the sim sends one atk of hers a volley at several enemies; the drones\' hits strike every locked enemy', () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, units: [{ uid: 1, row: 10, col: 4, chessId: 'chess_char_6_18_a', skillIndex: 1 }],
    enemies: [0, 1, 2, 3].map((i) => ({ key: 'enemy_dummy', time: 0, pos: [9 + Math.floor(i / 2) * 2, 6 + (i % 2)] })), timeLimit: 60, hooks: [], autoFinish: false });
  h.step();
  const u = h.allies()[0];
  const info = unitInfo(u);
  assert.match(String(info.spine ?? info.defId), /whitw2/);
  u.skill.sp = u.skill.spCost ?? u.skill.maxSp ?? 999;
  let volley = null;
  for (let i = 0; i < 1800 && !volley; i++) {
    const before = h.events.length;
    h.step();
    if (!u.skill.active) continue;
    const evs = h.events.slice(before);
    const hit = new Set(evs.filter((e) => e[0] === 'dmg' && e[5] === u.id && e[7] === 'd').map((e) => e[1]));
    if (hit.size > 1) volley = { evs, hit };
  }
  assert.ok(volley, 'drones striking several enemies at once');
  // (her shot left with the volley's attack a moment before the drones' hits landed: the shots of the whole skill so far)
  const shots = h.events.filter((e) => e[0] === 'atk' && e[1] === u.id && !(Number(e[5]) > 0));
  assert.ok(shots.length >= 1, 'her own shots');
  const list = volley.evs.map((e) => e.slice());
  const n = list.length;
  oneAttackPerVolley(list, (id) => (id === u.id ? info : null));
  assert.equal(list.length, n, 'nothing to drop: one atk of hers at most a batch');
});

test('others: every atk stays; a later round or a chain bounce of hers is not a second attack', () => {
  const list = [['atk', 5, 7, 'bullet'], ['atk', 5, 8, 'bullet'], ['atk', 9, 7, 'drone'], ['atk', 9, 7, 'drone', 3, 1], ['atk', 9, 8, 'chain'], ['atk', 9, 8, 'drone']];
  oneAttackPerVolley(list, (id) => (id === 9 ? { spine: 'char_1038_whitw2' } : { spine: 'char_002_amiya' }));
  assert.deepEqual(list, [['atk', 5, 7, 'bullet'], ['atk', 5, 8, 'bullet'], ['atk', 9, 7, 'drone'], ['atk', 9, 7, 'drone', 3, 1], ['atk', 9, 8, 'chain']]);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /interp\.takeEvents\(renderT, EVS, renderT - 1\.5, LATE\);\n\s+oneAttackPerVolley\(EVS, \(id\) => infos\.get\(id\)\);/, 'before the sounds and the board see them');
});
