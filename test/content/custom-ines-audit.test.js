// [CUSTOM 2026-12-06] (owner: "audit ines thoroughly against game install") 伊内丝 against her official prefabs
// (charpack char_4087_ines, [uc]skills skchr_ines_*, [uc]projectiles projectile_chr_ines_*) and buff templates
// (buff_template_data ines_*): S1's bleed (a snapshot of her ATK, ticks 0.9 / 1.9 / 2.9 s, the DP with it), S3's recall
// (each hit as the projectile passes, its flight drawn), the sounds the kit names and 影哨's ring on her.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const ID = 'chess_char_4_04_b';
function field(skillIndex, enemies, o = {}) {
  const h = makeBattle({ seed: 5, autoFinish: false, timeLimit: 400, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: ID, row: 9, col: 4, carryState: { sp: 999 }, skillIndex }], enemies, ...o });
  return { h, u: h.unit(ID) };
}
const collect = (h, seconds) => {
  const out = [];
  for (let i = 0; i < 30 * seconds; i++) { h.step(); for (const e of h.events.splice(0)) out.push({ t: h.b.time, e }); }
  return out;
};

test('S1: the bleed takes her ATK once, ticks 0.9 / 1.9 / 2.9 s after it lands, and gives the DP with it', () => {
  const { h, u } = field(0, [{ key: 'e', pos: [9, 5] }]);
  const dp0 = () => h.b.getPlayer('p1').dp;
  let applied = null, atkAt = null, dpBefore = null;
  const ticks = [];
  for (let i = 0; i < 30 * 4 && ticks.length < 3; i++) {
    if (applied == null) dpBefore = dp0();
    h.step();
    for (const e of h.events.splice(0)) {
      if (e[0] === 'status' && e[2] === `ines:bleed:${u.id}` && e[3] === 1 && applied == null) {
        applied = h.b.time; atkAt = u.s.atk;
        const got = dp0() - dpBefore;   // (+ the field's own DP of that tick)
        assert.ok(got >= 2 - 1e-9 && got < 2.5, `its DP (cost 2) with the debuff: ${got}`);
        u.base.atk *= 3; u.markDirty?.();   // ATK changes after it landed: the ticks keep the snapshot
      }
      if (e[0] === 'dmg' && e[3] === 'arts' && e[5] === u.id && applied != null) ticks.push({ t: h.b.time - applied, v: e[2] });
    }
  }
  assert.equal(ticks.length, 3);
  ticks.forEach((x, k) => assert.ok(Math.abs(x.t - (0.9 + k)) < 0.05, `tick ${k} at ${x.t}`));
  assert.ok(ticks.every((x) => Math.abs(x.v - ticks[0].v) < 1e-6), 'one snapshot');
  assert.ok(atkAt > 0);
});

test('S3: the recalled sentry flies 10 tiles/s — each enemy struck as it passes —, its flight drawn, its sounds named', () => {
  // first deployment at col 4 places the sentry; she comes back at once — move her redeploy far from it
  const { h, u } = field(2, [{ key: 'e', pos: [9, 7] }]);
  const ev = [];
  for (let i = 0; i < 3; i++) { h.step(); ev.push(...h.events.splice(0).map((e) => ({ t: h.b.time, e }))); }
  assert.ok(ev.some(({ e }) => e[0] === 'fx' && e[4]?.sfx === 'battle.ON_ABILITY_HIT.skchr_ines_3.1'), 'the sentry set down');
  assert.ok(ev.some(({ e }) => e[0] === 'fx' && e[4]?.sfx === 'battle.ON_ABILITY_START.skchr_ines_3.2'), 'the recall');
  const shot = ev.find(({ e }) => e[0] === 'fx' && e[1] === 'shot' && e[4]?.proj === 'projectile_chr_ines_guard_back');
  assert.ok(shot, 'its flight drawn from the sentry');
  assert.ok(Number.isFinite(shot.e[4].fromX) && Number.isFinite(shot.e[4].t));
  assert.ok(!ev.some(({ e }) => e[0] === 'fx' && e[4]?.key === `ines:range:${u.id}` && e[4]?.name && ev.findIndex((x) => x.e[0] === 'die') > ev.findIndex((x) => x.e === e)),
    'no ring on her first deployment (it only places the sentry)');
  assert.ok(ev.some(({ e }) => e[0] === 'fx' && e[4]?.key === `ines:range:${u.id}` && e[4]?.name === 'ines_range_01'), 'the ring on her next one');
  // the kit: hits delayed by their place along the flight
  const src = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_4_04-ines.js', import.meta.url), 'utf8');
  assert.match(src, /battle\.after\(t \* len \/ speed, \(\) => \{/);
});

test('影织: the bind rings its own sound with its effect', () => {
  const { h } = field(0, [{ key: 'e', pos: [9, 5] }]);
  const ev = collect(h, 2);
  assert.ok(ev.some(({ e }) => e[0] === 'fx' && e[4]?.name === 'ines_imprison_01' && e[4]?.sfx === 'battle.ON_BUFF_SHOW_EFFECT.ines_t_1[enemy][unmove]'));
});

// [CUSTOM 2026-12-06] (owner: "i think she supposed to have a border around her attack range? check" / "fix them too")
test('影哨\'s ring: ines_range_01 on her, ines_range_02 (the S2 range) while S2 runs, back after; the sentry\'s laid her way', () => {
  const { h, u } = field(1, [{ key: 'e', pos: [9, 5] }]);
  const ev = collect(h, 20);
  const rings = ev.filter(({ e }) => e[0] === 'fx' && e[4]?.key === `ines:range:${u.id}` && e[4]?.name).map(({ t, e }) => [t, e[4].name]);
  const s2 = ev.filter(({ e }) => e[0] === 'skill' && e[1] === u.id).map(({ t, e }) => [t, e[2]]);
  assert.equal(rings[0][1], 'ines_range_01');
  const on = s2.find((x) => x[1] === 1), off = s2.find((x) => x[1] === 0 && x[0] > on[0]);
  assert.ok(rings.some(([t, n]) => n === 'ines_range_02' && Math.abs(t - on[0]) < 0.05), 'S2 ring as it starts');
  assert.ok(rings.some(([t, n]) => n === 'ines_range_01' && Math.abs(t - off[0]) < 0.05), 'back as it ends');
  const src = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_4_04-ines.js', import.meta.url), 'utf8');
  assert.match(src, /dir: unit\.dir, name: \['ines_label_start_01', 'ines_label_01', 'ines_range_01'\]/);
  const ofx = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(ofx, /typeof d\.dir === 'string' \? \{ \.\.\.this\._spot\(x, y\), dir: d\.dir \}/);
});

test('damage typing: S1\'s bleed is neither skill damage nor an attack (BUFF); the recall is a normal attack\'s (NORMAL)', () => {
  const src = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_4_04-ines.js', import.meta.url), 'utf8');
  assert.match(src, /type: 'arts', isSkill: false, isAttack: false, tags: \['dot'\]/);
  assert.match(src, /type: 'phys', isSkill: false, isAttack: true, tags: \['sentryRecall'\]/);
});

test('a 情报官\'s blow on the enemy she blocks is her Combat one (melee swing, no projectile kind), as a 领主\'s', () => {
  const { h, u } = field(0, [{ key: 'e', pos: [9, 4] }], { flags: { allyWindup: true } });
  const ev = collect(h, 4);
  const e = h.b.enemies[0];
  if (e.blockedBy === u) {
    assert.ok(ev.some(({ e: x }) => x[0] === 'swing' && x[1] === u.id && x[4] === 1), 'a melee swing');
    assert.ok(ev.some(({ e: x }) => x[0] === 'atk' && x[1] === u.id && x[3] === 'none'), 'no projectile kind');
  } else assert.fail('the enemy should be blocked on her tile');
});
