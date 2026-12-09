// [CUSTOM] (owner's report 2026-11-13: "Defender-4 is a drone type, should have an aura for boosting enemies defence, and
// enemies that have their defence boosted have an effect") 御4 (enemy_1017_defdrn): its DEF aura buff carries the game's
// talent buff key defdrn_t_defup with the drone as its source ('tfx' unit, key, stacks, max, source), so the client shows
// the drone's effect for it (bindings talentFx defdrn_buff_01_self) on each enemy it boosts — and ends it with the buff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

test('御4: boosted enemies get its talent buff (tfx from the drone); it ends when the drone is gone', () => {
  const DEFS = { enemies: { enemy_dummy: enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0 }) } };
  const h = makeBattle({ defs: DEFS, autoFinish: false, timeLimit: 400, seed: 2, units: [],
    enemies: [{ key: 'enemy_dummy', pos: [5, 5] }] });
  h.step();
  const d = h.spawn('enemy_1017_defdrn', { pos: [5, 6] });
  const e = h.b.units.find((u) => u.defId === 'enemy_dummy');
  const ev = [];
  for (let i = 0; i < 30; i++) { h.step(1); ev.push(...h.events.splice(0)); }
  const on = ev.find((x) => x[0] === 'tfx' && x[1] === e.id && x[2] === 'defdrn_t_defup');
  assert.ok(on && on[3] > 0 && on[5] === d.id, 'its talent buff, from the drone');
  assert.ok(!ev.some((x) => x[0] === 'tfx' && x[1] === d.id), 'not on the drone itself');
  h.b.kill?.(d) ?? (d.hp = 0, d.alive = false);
  for (let i = 0; i < 40; i++) { h.step(1); ev.push(...h.events.splice(0)); }
  assert.ok(ev.some((x) => x[0] === 'tfx' && x[1] === e.id && x[2] === 'defdrn_t_defup' && x[3] === 0), 'gone with the drone');
});

test('client: an enemy source shows its own talentFx effect for it; the end stops it without the source', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /\?\? \(isEnemyView\(src\) \? \(rec\.talentFx \|\| \[\]\)\.find\(\(x\) => x\[0\] === key\)\?\.\[1\] : null\)/);
  assert.match(src, /if \(!\(stacks > 0\)\) \{ const hk = view\.id \+ ':h:' \+ key/);
});
