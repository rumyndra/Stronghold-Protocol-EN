// [CUSTOM 2026-12-08] (owner: "vetochki applies frighten with skill, find the status icon and put it in") 战栗 (Frighten,
// sim status 'tremble' — 折桠 S2, 锏's talent, …) wears the game's own mark: buff_table disarmed_combat
// overrideEffectKey common_buff_thrill (battle/prefabs/effects/common.ab), exported into the buff document.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { STATUS_FX } from '../../public/js/render/ofx/battle.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

test('the tremble status plays common_buff_thrill, which the buff document holds with its textures', () => {
  assert.equal(STATUS_FX.tremble, 'common_buff_thrill');
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/buff.json', import.meta.url), 'utf8'));
  const p = doc.prefabs.common_buff_thrill;
  assert.ok(p, 'exported');
  assert.equal(p.fx.loop, 1, 'a looping mark');
  const mats = new Set(p.nodes.flatMap((n) => n.pr?.mats || n.mr?.mats || []).filter((m) => m && doc.mats[m]));
  assert.ok(mats.size > 0);
  for (const m of mats) for (const t of Object.values(doc.mats[m].tex || {})) {
    if (t?.t) assert.ok(existsSync(new URL(`../../public/assets/ofx/tex/${t.t}.webp`, import.meta.url)), t.t);
  }
});

test('折桠 S2 sends the tremble status to the client for the enemies around her', () => {
  const h = makeBattle({
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e9, atk: 0, speed: 0 }) } }, autoFinish: false, timeLimit: 30,
    captureNoisy: true, units: [{ chessId: 'chess_char_2_17_a', row: 10, col: 4, skillIndex: 1 }], enemies: [{ key: 'dummy', pos: [10, 5] }],
  });
  h.step();
  const u = h.unit('chess_char_2_17_a');
  assert.ok(u.skill.activate('test', { free: true }));
  h.step();
  const e = h.enemies()[0];
  assert.ok(h.eventsOf('status').some((x) => x[1] === e.id && x[2] === 'tremble' && x[3] !== 0), 'a tremble status on the enemy');
});
