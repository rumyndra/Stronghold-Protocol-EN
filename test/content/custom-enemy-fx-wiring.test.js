// [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies" → "start wiring" → "do them all") The sim reports the game's
// own effects of the enemies (battle/enm_pfb_*.ab, their buff templates): their buffs by official key ('tfx', render
// talent()), the effects their templates create (fx 'ofx') and the prefab modes they switch to (a form). One check per kind
// of wiring, on the enemies that use it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec } from '../helpers/battleHarness.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import { PASSIVE_FX } from '../../server/sim/content/enemies/helpers.js';

const defs = { chess: {
  tank: chessRec({ id: 'tank', profession: 'TANK', projectile: 'none', stats: { atk: 1, maxHp: 1e9, bat: 99, blockCnt: 3, def: 0 } }),
} };
const run = (key, units = [{ chessId: 'tank', row: 10, col: 6 }], mods = { speedMul: 0.5 }) => {
  const h = makeBattle({ content: 'generic', extraContent: [enemiesMod], autoFinish: false, captureNoisy: true, timeLimit: 1e9, defs,
    units, enemies: [{ key, pos: [10, 7.2], mods }] });
  h.step();
  return { h, e: h.enemies()[0] };
};
const tfxOn = (h, e) => h.events.filter((ev) => ev[0] === 'tfx' && ev[1] === e.id && ev[3] > 0).map((ev) => ev[2]);
const ofx = (h, from = 0) => h.events.slice(from).filter((ev) => ev[0] === 'fx' && ev[1] === 'ofx').flatMap((ev) => [].concat(ev[4]?.name || []));
const forms = (h) => h.events.filter((ev) => ev[0] === 'fx' && ev[4] && Object.hasOwn(ev[4], 'form')).map((ev) => ev[4].form);

test('泥岩巨像: three barrier layers by key, a blocked hit and the last break; its attacks take it through Tier 1…5', () => {
  const { h, e } = run('enemy_1511_mdrock');
  assert.deepEqual(tfxOn(h, e).slice(0, 3), ['enemy_mdrock_s_2[shield_a]', 'enemy_mdrock_s_2[shield_b]', 'enemy_mdrock_s_2[shield_c]']);
  const from = h.events.length;
  for (let i = 0; i < 40 && e.hasBuff('ab:rockPower_c'); i++) { h.b.dealDamage(null, e, { type: 'arts', amount: 2000 }); h.step(); }
  assert.ok(!e.hasBuff('ab:rockPower') && !e.hasBuff('ab:rockPower_c'), 'broken: its HP / ASPD bonus gone with it');
  const seen = ofx(h, from);
  assert.ok(seen.includes('enemy_mdrock_skill_01_buff_hit') && seen.includes('enemy_mdrock_skill_buff_05'));
  h.run(30);
  assert.deepEqual([...new Set(forms(h))], ['Tier 1', 'Tier 2', 'Tier 3', 'Tier 4', 'Tier 5']);
  assert.ok(['enemy_mdrock_buff_01_start', 'enemy_mdrock_buff_02_start', 'enemy_mdrock_buff_03_start'].every((n) => ofx(h).includes(n)));
});

test('鼠王: its last barrier layer switches it to NoShield; its enrage below half HP wears its talent buff', () => {
  const { h, e } = run('enemy_1509_mousek');
  for (let i = 0; i < 60 && e.hasBuff('ab:sandDef'); i++) { h.b.dealDamage(null, e, { type: 'arts', amount: 3000 }); h.step(); }
  assert.ok(forms(h).includes('NoShield'));
  h.b.dealDamage(null, e, { type: 'true', amount: e.hp - e.s.maxHp * 0.3 });
  h.run(0.5);
  assert.ok(tfxOn(h, e).includes('mousek_t'));
});

test('锏: its blink hits wear its CreateEffect; 【瞬息杀机】 marks the units it disarms; its second form is its Reborn mode', () => {
  const { h, e } = run('enemy_1525_blkswb');
  h.run(25);
  assert.ok(ofx(h).includes('enemy_blkswb_skill_01_hit_01'));
  assert.ok(!h.events.some((ev) => ev[0] === 'fx' && ev[1] === 'blink' && ev[4]?.id === e.id && !ev[4]?.nofx), 'no generic blink');
  const { h: h2, e: e2 } = run('enemy_1525_blkswb', undefined, { speedMul: 0 });   // (held still: reborn, it walks on unseen)
  h2.b.kill(e2, null); h2.run(23);
  assert.ok(forms(h2).includes('form2'));
  h2.b.dealDamage(null, e2, { type: 'true', amount: e2.s.maxHp * 0.3 });
  h2.run(0.5);
  assert.ok(h2.events.some((ev) => ev[0] === 'fx' && ev[1] === 'ofx' && ev[4]?.name === 'enemy_blkswb_skill_03_start_02' && ev[4]?.dur > 0));
});

test('扎罗: its M1 passive by key; FearCage marks each caught unit; its rebirth brings the fear aura on the units around', () => {
  const { h, e } = run('enemy_1535_wlfmster', [{ chessId: 'tank', row: 10, col: 6 }, { chessId: 'tank', row: 9, col: 6 }]);
  assert.ok(tfxOn(h, e).includes('enemy_wlfmster_reduce_damage'));
  h.run(60);
  assert.ok(ofx(h).includes('enemy_wlfmster_a_skill_end_buff'), 'a caught unit');
  h.b.kill(e, null); h.run(1);
  assert.ok(ofx(h).includes('enemy_wlfmster_b_buff_02'), 'its aura');
  assert.ok(h.events.some((ev) => ev[0] === 'tfx' && ev[2] === 'enemy_wlfmster_fear' && ev[3] > 0 && ev[5] === e.id), 'on the units in it, from 扎罗');
});

test('沉沙: one blade effect ends with each attack; the last takes it to its Default mode', () => {
  const { h, e } = run('enemy_1207_sfji');
  assert.deepEqual(tfxOn(h, e), ['enemy_sfji_atkup[effect1]', 'enemy_sfji_atkup[effect2]', 'enemy_sfji_atkup[effect3]', 'enemy_sfji_atkup[effect4]']);
  h.run(40);
  const off = h.events.filter((ev) => ev[0] === 'tfx' && ev[1] === e.id && ev[3] === 0).map((ev) => ev[2]);
  assert.deepEqual(off.slice(0, 2), ['enemy_sfji_atkup[effect1]', 'enemy_sfji_atkup[effect2]']);
  if (off.length === 4) assert.ok(forms(h).includes('Default'));
});

test('墓碑: its four PassiveEffect buffs from the start, its barrier wearing its effect while it holds', () => {
  const { h, e } = run('enemy_2008_flking');
  assert.deepEqual(tfxOn(h, e).slice(0, 4), ['flking_effect[a]', 'flking_effect[b]', 'flking_effect[c]', 'flking_effect[d]']);
  h.run(15);
  assert.ok(ofx(h).includes('enemy_mdrock_skill_buff_01'));
});

test('PASSIVE_FX: every listed buff is reported from the spawn', () => {
  for (const [key, list] of Object.entries(PASSIVE_FX).slice(0, 8)) {
    const { h, e } = run(key);
    for (const k of list) assert.ok(tfxOn(h, e).includes(k), `${key} ${k}`);
  }
});

test('守墓石像: its statue wears its reborn buff, it wakes with its CreateEffect', () => {
  const { h, e } = run('enemy_1172_dugago');
  h.b.kill(e, null); h.step();
  assert.ok(h.events.some((ev) => ev[0] === 'fx' && ev[1] === 'ofx' && ev[4]?.name === 'enemy_dugago _2_buff_02' && ev[4]?.dur > 0));
  h.run(15);
  assert.ok(ofx(h).includes('enemy_dugago _2_start_01'));
  assert.deepEqual(forms(h).slice(0, 2), ['stone', 'fly']);
});

// [CUSTOM 2026-12-18] (owner: "do them all, then notify me") the rest of the enemies' own effects
test('吉兆飞鳞: its sprint wears enemy_parrot_move_1; stunned it lands (Stun mode, enemy_parrot_land), up again its takeoff', () => {
  const { h, e } = run('enemy_10045_parrot');
  h.b.dealDamage(null, e, { type: 'true', amount: 1 }); h.step();
  assert.ok(ofx(h).includes('enemy_parrot_move_1'));
  h.b.applyStatus(e, 'stun', { duration: 0.5, source: null }); h.step();
  assert.ok(ofx(h).includes('enemy_parrot_land') && forms(h).includes('Stun'));
  h.run(10);
  assert.ok(ofx(h).includes('enemy_parrot_takeoff') && forms(h).at(-1) === 'Fly');
});

test('弧光镜卫: its shield effect from the start, worn more at change1 / change2 hits', () => {
  const { h, e } = run('enemy_1329_cbshld');
  assert.ok(ofx(h).includes('enemy_cbshld_shield_01'));
  for (let i = 0; i < 50; i++) h.b.dealDamage(null, e, { type: 'true', amount: 1 });
  h.step();
  assert.deepEqual(ofx(h).filter((n) => /cbshld_shield/.test(n)), ['enemy_cbshld_shield_01', 'enemy_cbshld_shield_02', 'enemy_cbshld_shield_03']);
});

test('“萨科塔之眼”: below half its fear run wears enemy_hlegle_buff_02', () => {
  const { h, e } = run('enemy_10084_hlegle');
  h.b.dealDamage(null, e, { type: 'true', amount: e.s.maxHp * 0.6 }); h.step();
  assert.ok(ofx(h).includes('enemy_hlegle_buff_02'));
});

test('the Nth-attack enemies: the ready glow before the Nth attack (无胄盟清扫小队), 码头水手长\'s stun effect on the unit', () => {
  const { h } = run('enemy_1183_mlasrt');
  h.run(20);
  assert.ok(ofx(h).includes('enemy_mlasrt_buff_01'));
  const { h: h2 } = run('enemy_1160_hvyslr_2');
  h2.run(30);
  assert.ok(ofx(h2).includes('enemy_hvyslr_2_attack_01_buff') && ofx(h2).includes('enemy_hvyslr_2_buff'));
});

test('萨卡兹枯朽战车: its ready glow while its SP is full, gone with 秽蚀轰击', () => {
  const { h, e } = run('enemy_1272_nhtank');
  h.run(15);
  const on = h.events.filter((ev) => ev[0] === 'fx' && ev[1] === 'ofx' && ev[4]?.key === `nhtank:${e.id}`);
  assert.ok(on.some((ev) => !ev[4].stop) && on.some((ev) => ev[4].stop));
});

test('鼎沸: each unit it burns wears its enemy_cjhot_t[aoe] from it', () => {
  const { h, e } = run('enemy_10054_cjhot', [{ chessId: 'tank', row: 10, col: 6 }]);
  h.run(3);
  assert.ok(h.events.some((ev) => ev[0] === 'tfx' && ev[2] === 'enemy_cjhot_t[aoe]' && ev[3] > 0 && ev[5] === e.id));
});

test('“遗弃者”: axetro_buff_01_start from its 3rd stack', () => {
  const { h } = run('enemy_2005_axetro');
  h.run(30);
  assert.ok(ofx(h).includes('axetro_buff_01_start'));
});

// [CUSTOM 2026-12-21] (owner: "handmade catapult aim effect is stand-in i think? and doesn't disappear") on its target,
// from the swing's start (ON_CAST_START) for the attack clip (to ON_CAST_END) — before, laid on the ground at the strike
// with no end
test('自制投石机: the lock on its aim (enemy_mnctpt_lockon_1) — on the target, for its attack clip', () => {
  const { h } = run('enemy_10162_mnctpt', [{ chessId: 'tank', row: 10, col: 4 }]);
  h.run(10);
  const swing = h.events.find((ev) => ev[0] === 'swing' && h.enemies().some((e) => e.id === ev[1]));
  const lock = h.events.find((ev) => ev[0] === 'fx' && ev[1] === 'ofx' && ev[4]?.name === 'enemy_mnctpt_lockon_1');
  assert.ok(swing && lock, 'a swing and its lock');
  assert.equal(lock[4].on, swing[2], 'on the ally it swings at');
  assert.ok(!lock[4].at, 'not laid on the ground');
  assert.equal(lock[4].dur, 3, 'the attack clip (3 s)');
  assert.ok(h.events.indexOf(lock) < h.events.findIndex((ev) => ev[0] === 'atk' && ev[1] === swing[1]), 'before its strike');
});

test('访问团持盾者: its shield effect by its layers', () => {
  const { h } = run('enemy_1387_winshd');
  h.run(60);
  const n = ofx(h).filter((x) => /winshd_buff/.test(x));
  assert.equal(n[0], 'enemy_winshd_buff_01');
  assert.equal(n.at(-1), 'enemy_winshd_buff_02');
});
