// [CUSTOM 2026-12-06] (owner: "dublinn flamechaser soldier, when he dies he becomes an invisible enemy. and after a few
// seconds he transforms back. during this transform he has an animation. i think hes supposed to be stationary during
// it. check the game install") the battle prefab enemy_1288_duskls (enm_pfb_12): the knock-out's 重生 (Reborn = Die), the
// ember's BornAnim (Start, under 无敌 / 无法阻挡 / 失衡免疫), its way back a second 重生 (Prop mode Reborn → Revive) —
// standing through each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

function ember(key) {
  const h = makeBattle({ seed: 2, autoFinish: false, timeLimit: 400, units: [], enemies: [{ key, time: 0 }] });
  h.step();
  const e = h.b.enemies[0];
  h.b.dealDamage(null, e, { amount: 1e9, type: 'true' });
  const t0 = h.b.time;
  const log = [];
  for (let i = 0; i < 30 * 14; i++) {
    h.step();
    const f = e.s.flags || {};
    log.push({ t: h.b.time - t0, x: e.x, y: e.y, inv: !!f.invulnerable, untg: !!f.untargetable, still: !!f.noMove, max: e.s.maxHp,
      revived: h.events.splice(0).some((x) => x[0] === 'fx' && x[1] === 'revive') });
  }
  return { e, log };
}

for (const [key, rise] of [['enemy_1288_duskls', 1], ['enemy_1288_duskls_2', 1], ['enemy_1292_duskld', 1.2]]) {
  test(`${key}: 重生 1 s, then the ember's Start 1 s standing 无敌; back after 10 s through a ${rise} s 重生 standing`, () => {
    const { log } = ember(key);
    const at = (t) => log.find((r) => r.t >= t);
    // the 重生: unselectable, 无敌, standing
    assert.ok(at(0.5).inv && at(0.5).untg && at(0.5).still);
    // the ember's BornAnim: selectable, still 无敌 and standing
    assert.ok(at(1.5).inv && !at(1.5).untg && at(1.5).still);
    // walking as an ember
    assert.ok(!at(3).inv && !at(3).still);
    const up = log.findIndex((r) => r.revived);
    assert.ok(up > 0, 'it stands up');
    const tUp = log[up].t;
    assert.ok(Math.abs(tUp - (1 + 10 + rise)) < 0.1, `standing up at ${tUp}`);
    // the 重生 back: standing, 无敌, unselectable — no step during it
    const during = log.filter((r) => r.t > 11 + 0.05 && r.t < tUp - 0.02);
    assert.ok(during.length > 0 && during.every((r) => r.inv && r.untg && r.still));
    const moved = Math.hypot(during.at(-1).x - during[0].x, during.at(-1).y - during[0].y);
    assert.ok(moved < 0.02, `it stood still: ${moved}`);
    // no tick between the phases leaves it open
    assert.ok(log.filter((r) => r.t > 0.05 && r.t < 2 - 0.05).every((r) => r.inv && r.still), 'reborn → born seamless');
  });
}
