// [CUSTOM 2026-12-21] (owner: "sarkaz royal court caster's skill supposed to have animation") 萨卡兹王庭军精锐术师's 死亡之眼
// and 节日爵士乐手's 狂欢式演奏 channels are drawn in the model's Skill_Begin → Skill_Loop → Skill_End: the client reads that
// from the snapshot's UF.SKILL (the channel buff's `skillAnim`), not from skillAnimUntil — he stood in his Idle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec } from '../helpers/battleHarness.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import { flagsOf } from '../../server/sim/snapshot.js';
import { UF } from '../../shared/constants.js';

for (const [key, name] of [['enemy_1275_dwlock_2', '萨卡兹王庭军精锐术师'], ['enemy_10034_cnvsax', '节日爵士乐手']]) {
  test(`${name}: UF.SKILL for its channel, off after it`, () => {
    const defs = { chess: { tank: chessRec({ id: 'tank', profession: 'TANK', projectile: 'none', stats: { atk: 1, maxHp: 1e9, bat: 99, blockCnt: 3, def: 0 } }) } };
    const h = makeBattle({ content: 'generic', extraContent: [enemiesMod], autoFinish: false, timeLimit: 1e9, defs,
      units: [{ chessId: 'tank', row: 10, col: 6 }], enemies: [{ key, pos: [10, 7.2], mods: { speedMul: 0.5 } }] });
    h.step();
    const e = h.enemies()[0];
    let on = 0, after = false;
    for (let i = 0; i < 40 * 30 && e.alive; i++) {
      h.step(1);
      const s = !!(flagsOf(e) & UF.SKILL);
      if (s) on++;
      if (on && !s) after = true;
      if (e.buffs.some((b) => b.key === 'ab:channel')) assert.ok(s, 'skill state while channelling');
    }
    assert.ok(on > 0, 'channelled');
    assert.ok(after, 'and back');
  });
}
