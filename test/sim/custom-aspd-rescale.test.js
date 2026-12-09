// [CUSTOM 2026-12-06] (owner: "check the timing of the atk spd debuff of enemies entering deep water zone, sometimes
// enemies look like they still have the debuff after they exit the deep water zone, until the take their next swing that
// was affected by the debuff. is that how the game install does it?") GameAssembly AbstractAnimatedAbility
// .OnAttackTimeChanged: the attack cooldown keeps its progress on the new interval (PeriodicTimer.ResetButKeepProgress)
// and the clip playing is re-fitted at once (DoUpdatePlaybackSpeed FORCE_UPDATE) — Unit.markDirty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

function field() {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 400,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0 }) } },
    units: [], enemies: [{ key: 'e', pos: [9, 5] }] });
  h.step();
  return { h, e: h.b.enemies[0] };
}

test('an attack-speed change mid-cooldown keeps the cooldown\'s progress, at once (both ways)', () => {
  const { h, e } = field();
  const iv0 = e.s.interval;
  e.atkCd = iv0 * 0.5;   // halfway
  h.b.addBuff(e, { key: 'test:slow', mods: { aspd: -60 } });
  const iv1 = e.s.interval;
  assert.ok(iv1 > iv0 * 2);
  assert.ok(Math.abs(e.atkCd - iv1 * 0.5) < 1e-9, `still halfway on the slow interval: ${e.atkCd} / ${iv1}`);
  e.atkCd = iv1 * 0.25;   // three quarters through, then out of the water
  h.b.removeBuff(e, 'test:slow');
  assert.ok(Math.abs(e.atkCd - iv0 * 0.25) < 1e-9, `the rest on the normal interval at once: ${e.atkCd}`);
});

test("the 'rate' event carries the re-timing for the clip in progress; none when no attack is under way", () => {
  const { h, e } = field();
  e.atkCd = e.s.interval * 0.5;
  h.events.splice(0);
  h.b.addBuff(e, { key: 'test:slow', mods: { aspd: -60 } });
  h.step();
  const r = h.events.splice(0).find((x) => x[0] === 'rate' && x[1] === e.id);
  assert.ok(r && Math.abs(r[3] - 100 / 40) < 1e-3, JSON.stringify(r));
  e.atkCd = 0;
  h.b.removeBuff(e, 'test:slow');
  h.step();
  const r2 = h.events.splice(0).find((x) => x[0] === 'rate' && x[1] === e.id);
  assert.ok(r2 && r2[3] == null, JSON.stringify(r2));
});

test('a fixed-length hold (a clip at its own speed, a reload) is left as it is', () => {
  const { h, e } = field();
  e.atkCd = 1;
  e.atkCdFixed = true;
  h.b.addBuff(e, { key: 'test:slow', mods: { aspd: -60 } });
  assert.equal(e.atkCd, 1);
  for (const [f, re] of [
    ['../../server/sim/skills.js', /if \(u\.atkCd === dur\) u\.atkCdFixed = true/],
    ['../../server/sim/professions.js', /unit\.atkCd = hunterReloadTime\(unit\);\n  unit\.atkCdFixed = true/],
  ]) assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), re);
});

test('the client re-fits the clip playing (spine retime)', () => {
  const src = readFileSync(new URL('../../public/js/render/spine.js', import.meta.url), 'utf8');
  assert.match(src, /retime\(k\) \{/);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /v\.retimeAttack\?\.\(Number\(e\[3\]\)\)/);
});
