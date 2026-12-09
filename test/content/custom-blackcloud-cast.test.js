// [CUSTOM 2026-12-06] (owner: "opfor: blackcloud shouldn't be able to attack or move while using skill, maybe it has a
// skill animation but unsure, check") 假想敌：黑云's skills are abilities cast in its attack state: 抓取 (KillOthers, 4 s)
// holds its attacks and its walking for the skill's time and shows its skill state (Skill_1_Begin → Loop → End), its
// attack cooldown running on; 全弹发射 (FireWeapon, Skill_2 2 s) holds its walking for the clip
// (server/sim/content/enemies/fly.js kitBlackCloud, content/enemies.js castNow).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec } from '../helpers/battleHarness.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import * as bossesMod from '../../server/sim/content/bosses.js';
import { flagsOf } from '../../server/sim/snapshot.js';
import { UF } from '../../shared/constants.js';

const WALL = (id) => chessRec({ id, profession: 'TANK', stats: { atk: 0, maxHp: 1e7, def: 0, res: 0, blockCnt: 3 }, rangeGrid: [[0, 0]], skill: null });
const NOATK = () => ({ trait: { noAttack: true } });

test('黑云: no attack and no walking through 抓取 (drawn in its skill state), none through 全弹发射\'s clip', () => {
  const h = makeBattle({ content: 'generic', extraContent: [enemiesMod, bossesMod], seed: 7, autoFinish: false, timeLimit: 600,
    defs: { chess: { t_wall: WALL('t_wall'), t_wall2: WALL('t_wall2') } }, kits: { t_wall: NOATK, t_wall2: NOATK },
    units: [{ chessId: 't_wall', row: 10, col: 5 }, { chessId: 't_wall2', row: 12, col: 2 }], captureNoisy: true });
  h.step();
  const put = (key, pos, move) => h.spawn(key, { pos, routeIndex: 0, mods: { speedMul: move ? 1 : 0 }, route: 2 });
  const e = put('enemy_9009_acfort', [10, 7], true);
  for (const p of [[10, 7], [11, 7], [10, 9]]) put('enemy_1005_yokai', p, false);
  let grabbed = 0, grabAtk = 0, grabMove = 0, flagOff = 0, fired = null, fireMove = 0, atkAfter = null;
  for (let i = 0; i < 30 * 16; i++) {
    const x = e.x, y = e.y, atks = e.stats.attacks, was = !!e.findBuff('ab:grabbing');
    h.step();
    const ev = h.events.splice(0);
    if (e.findBuff('ab:grabbing')) {
      grabbed++;
      if (e.stats.attacks > atks || ev.some((v) => v[0] === 'swing' && v[1] === e.id)) grabAtk++;
      if (was && (x !== e.x || y !== e.y)) grabMove++;   // (the cast's own tick walked before it)
      if (!(flagsOf(e) & UF.SKILL)) flagOff++;
    } else if (grabbed && atkAfter == null && ev.some((v) => v[0] === 'swing' && v[1] === e.id)) atkAfter = h.b.time;
    if (fired == null && ev.some((v) => v[0] === 'fx' && v[1] === 'beam' && v[4]?.kind === 'fireWeapon')) fired = h.b.time;
    if (fired != null && h.b.time < fired + 2 - 1e-6 && (x !== e.x || y !== e.y)) fireMove++;
  }
  assert.ok(grabbed >= 30 * 4 - 2, `抓取 held for its 4 s (${grabbed} ticks)`);
  assert.equal(grabAtk, 0, 'no swing or attack while 抓取 runs');
  assert.equal(grabMove, 0, 'no walking while 抓取 runs');
  assert.equal(flagOff, 0, 'its skill state shown the whole time');
  assert.ok(atkAfter != null, 'it attacks again as 抓取 ends (the cooldown ran on)');
  assert.ok(fired != null, '全弹发射 fired with the ammo');
  assert.equal(fireMove, 0, 'no walking through 全弹发射\'s 2 s clip');
});
