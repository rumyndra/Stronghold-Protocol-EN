// [CUSTOM 2026-12-06] (owner: "blaze alter has a fireball drop whenever the elemental burst fire procs, i think during s3,
// is that the same in game?") no: 熔点引爆 (buff_template_data blaze2_t_1) deals its damage with no effect and rings its
// PlayAudio fire_ep_break; her S1 / S2 / S3 buff damage (blaze2_s_1[aura], _s_2[on_tile], _s_3[additional_damage]) has no
// hit effect either. Their 'dmg' events say so (7th 2: no ability hit — attack/health.js), so the client draws none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

test('烛煌 S3: a burn burst\'s 熔点引爆 hit draws no attack hit (no falling flare) and rings fire_ep_break', () => {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 400, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: 'chess_char_5_03_b', row: 9, col: 4, carryState: { sp: 999 }, skillIndex: 2 }], enemies: [{ key: 'e', pos: [9, 6] }] });
  h.step();
  const u = h.unit('chess_char_5_03_b');
  assert.ok(h.runUntil(() => u.skill.active, 10));
  h.events.splice(0);
  const e = h.b.enemies[0];
  h.b.dealDamage(null, e, { type: 'element', element: 'burn', amount: 1e6 });
  h.step();   // (the tick's events come out with the step)
  const ev = h.events.splice(0);
  const melt = ev.filter((x) => x[0] === 'dmg' && x[1] === e.id && x[5] === u.id && x[3] === 'burn');   // (her own shots are arts)
  assert.ok(melt.length >= 1, 'the meltdown damage');
  assert.ok(melt.every((x) => x[6] === 2), `no hit effect: ${JSON.stringify(melt)}`);
  assert.ok(ev.some((x) => x[0] === 'fx' && x[4]?.sfx === 'battle.ON_CUSTOM_TRIGGER.fire_ep_break'), 'its sound');
});
