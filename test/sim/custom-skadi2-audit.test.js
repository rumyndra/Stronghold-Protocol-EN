// [CUSTOM 2026-12-04] (owner: "Audit skadi alter thoroughly") 浊心斯卡蒂 against the game install: S3's damage and drain
// on the skill's own clock (0.9 s / 0.85 s for a 海嗣 / 0.95 s, then every 1 s), the drain can knock her out
// (periodic_damage_by_hp_ratio `_isUndeadable: false`), and her 海嗣 leave with her (skadi2_c[die_to_kill_token]).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';

const SEABORN = 'token_10017_skadi2_dedant';

function arena({ skillIndex = 2, enemies = true } = {}) {
  const h = makeBattle({
    defs: { enemies: { enemy_probe: enemyRec({ key: 'enemy_probe', hp: 1e7, speed: 0, atk: 0, def: 0, res: 0 }) } },
    units: [{ uid: 'skadi', chessId: 'chess_char_6_04_a', row: 10, col: 4, skillIndex }],
    autoFinish: false, captureNoisy: true, timeLimit: 120,
  });
  h.step();
  const s = h.unit('skadi');
  const e = enemies ? h.spawn('enemy_probe', { pos: [10, 5] }) : null;
  return { h, b: h.b, s, e };
}

test('S3: damage from 0.9 s, drain from 0.95 s after the start, then every 1 s', () => {
  const { h, b, s, e } = arena();
  s.skill.sp = s.skill.spCost;
  assert.ok(h.runUntil(() => s.skill.active, 3));
  const t0 = s.skill.lastStart, hp0 = e.hp;
  const hits = [], drains = [];
  let last = e.hp, lastS = s.hp;
  h.runUntil(() => { if (e.hp < last) hits.push(b.time - t0); if (s.hp < lastS) drains.push(b.time - t0); last = e.hp; lastS = s.hp; return b.time - t0 > 3.2; }, 5);
  assert.ok(Math.abs(hits[0] - 0.9) < 0.05, `first hit at ${hits[0]}`);
  assert.ok(Math.abs(hits[1] - 1.9) < 0.05 && Math.abs(hits[2] - 2.9) < 0.05, `hits ${hits}`);
  assert.ok(Math.abs(drains[0] - 0.95) < 0.05, `first drain at ${drains[0]}`);
  const bb = s.def.skills?.[2]?.bb ?? { atk_scale: 0.4 };
  assert.ok(Math.abs((hp0 - e.hp) - 3 * s.s.atk * bb.atk_scale) < 1e-6);
  checkInvariants(b);
});

test('S3: unhealed, the drain knocks her out at the last tick (20 × 5 %)', () => {
  const { h, b, s } = arena({ enemies: false });
  s.skill.sp = s.skill.spCost;
  assert.ok(h.runUntil(() => s.skill.active, 3));
  const t0 = s.skill.lastStart;
  h.runUntil(() => !s.alive || !s.skill.active, 25);
  assert.equal(s.alive, false, 'knocked out by her own drain');
  assert.ok(b.time - t0 > 19.5 && b.time - t0 < 20.05, `at ${b.time - t0}`);
});

test('her 海嗣 retreats when she is knocked out', () => {
  const { h, b, s } = arena({ skillIndex: 1, enemies: false });
  const sea = b.spawnToken(s, SEABORN, 10, 6);
  assert.ok(sea && sea.alive);
  h.step();
  b.loseHp(s, s.hp + 10, { source: s, silent: true });
  h.step();
  assert.equal(s.alive, false);
  assert.equal(sea.alive, false, 'KillTokens on her finish');
  h.run(40);
  assert.equal(sea.alive, false, 'no redeploy without her');
  checkInvariants(b);
});

// ---- client cues (owner: "Not just server side, client vfx sfx timings")
const ofxOf = (h, pred) => h.eventsOf('fx').filter((e) => e[1] === 'ofx' && pred(e[4] || {})).map((e) => e[4]);

test('S1: each hit it splits shows skadi2_skill_01_hit on her and skadi2_skill_01_hit_02 on the ally', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_probe: enemyRec({ key: 'enemy_probe', hp: 1e7, speed: 0, atk: 0 }) } },
    units: [{ uid: 'skadi', chessId: 'chess_char_6_04_a', row: 10, col: 4, skillIndex: 0, carryState: { sp: 999 } },
      { uid: 'ally', chessId: 'chess_char_3_05_a', row: 10, col: 5 }],
    autoFinish: false, captureNoisy: true,
  });
  h.step();
  const s = h.unit('skadi'), a = h.unit('ally'), e = h.spawn('enemy_probe', { pos: [10, 9] });
  assert.ok(h.runUntil(() => s.skill.active, 5));
  h.b.dealDamage({ source: e, credit: null, target: a, amount: 100, type: 'phys' });
  assert.equal(ofxOf(h, (d) => d.name === 'skadi2_skill_01_hit' && d.id === s.id && d.on == null).length, 1);
  assert.equal(ofxOf(h, (d) => d.name === 'skadi2_skill_01_hit_02' && d.id === s.id && d.on === a.id).length, 1);
});

test('S3: the tide ticks carry no hit effect (noHitFx)', () => {
  const { h, b, s, e } = arena();
  const tags = [];
  b.on('damaged', (c) => { if (c.source === s && c.target === e) tags.push(c.dmg?.tags || []); });
  s.skill.sp = s.skill.spCost;
  assert.ok(h.runUntil(() => s.skill.active, 3));
  h.run(1.2);
  assert.ok(tags.length > 0 && tags.every((t) => t.includes('noHitFx') && t.includes('tide')));
});

test('talent 2: a 深海猎人 in her range shows skadi2_buff_01_eye (official skadi2_t_2[atk][2]) while it stays', () => {
  const h = makeBattle({ units: [{ uid: 'skadi', chessId: 'chess_char_6_04_a', row: 10, col: 4, skillIndex: 1 },
    { uid: 'hunter', chessId: 'chess_char_3_05_a', row: 10, col: 5 }], autoFinish: false, captureNoisy: true });
  h.step();
  h.run(1);
  const s = h.unit('skadi');
  const tfx = h.eventsOf('tfx').filter((e) => e[1] === s.id && e[2] === 'skadi2_t_2[atk][2]');
  assert.ok(tfx.length >= 1 && tfx[0][3] === 1, 'shown');
  h.b.retreat(h.unit('hunter'), { reason: 'retreat', permanent: true });
  h.run(1.5);
  const last = h.eventsOf('tfx').filter((e) => e[1] === s.id && e[2] === 'skadi2_t_2[atk][2]').pop();
  assert.equal(last[3], 0, 'gone once no 深海猎人 is covered');
});

test('her 海嗣 follows her skill: token_skadi2_skill_0N_buff + form S<N> from the start (or its deployment), stopped at the end', () => {
  const { h, b, s } = arena({ skillIndex: 0, enemies: false });
  const sea = b.spawnToken(s, SEABORN, 10, 6);
  h.step();
  assert.equal(ofxOf(h, (d) => d.id === sea.id).length, 0, 'nothing before her skill');
  s.skill.sp = s.skill.spCost;
  assert.ok(h.runUntil(() => s.skill.active, 3));
  const on = ofxOf(h, (d) => d.id === sea.id && d.name === 'token_skadi2_skill_01_buff');
  assert.equal(on.length, 1);
  assert.equal(on[0].form, 'S1');
  assert.equal(sea.form, 'S1');
  s.skill.timeLeft = 0.1; // (ended before the 海嗣's 25 s are up)
  h.runUntil(() => !s.skill.active, 2);
  const off = ofxOf(h, (d) => d.id === sea.id && d.stop);
  assert.equal(off.length, 1);
  assert.equal(off[0].form, null);
  assert.equal(sea.form, null);
  // deployed while her skill runs
  s.skill.sp = s.skill.spCost;
  assert.ok(h.runUntil(() => s.skill.active, 5));
  b.retreat(sea, { reason: 'expired', permanent: true });
  const sea2 = b.spawnToken(s, SEABORN, 11, 6);
  h.step(2);
  assert.ok(ofxOf(h, (d) => d.id === sea2.id && d.name === 'token_skadi2_skill_01_buff').length >= 1);
  checkInvariants(b);
});
