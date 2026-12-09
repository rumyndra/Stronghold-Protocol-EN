// [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong sound") 雪猎's battle sounds, from a real sim battle
// fed through the client's audio manager with the shipped manifest (data/assets.json) and official table
// (public/assets/audio/_unitsfx.json): S2 风雪连弩 = its activation (ON_SKILL_START.skchr_snhunt_2 → b_char_atkboost), two
// special bullets each with its shot (ON_ABILITY_ON.skchr_snhunt_2 → p_atk_sncrbw_h) and impact
// (ON_PROJECTILE_HIT.projectile_chr_snhunt_02 → p_imp_sncrbw_h), the 裂云兽's impact (…projectile_chr_snhunt_animal →
// p_imp_cldltg) — no normal shot (p_atk_sncrbw_n / p_atk_sncrbwfr_n) in the cast. Her normal attack rings its wind-up AND
// its shot (attack.0.1: p_atk_sncrbw_n + p_atk_sncrbwfr_n) and its impact; S1 has no activation sound of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioManager } from '../../public/js/audio.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { TICK } from '../../server/sim/constants.js';
import { SNHUNT_S2 } from '../../server/sim/content/kits/ops/chess_char_3_11-snhunt.js';

const ID = 'char_4211_snhunt';
const manifest = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
const table = JSON.parse(readFileSync(new URL('../../public/assets/audio/_unitsfx.json', import.meta.url), 'utf8'));
const file = (u) => String(u).split('/').pop();

/** A battle of hers on a still dummy, every tick's events through the audio manager → [game s, file] played. */
function run(chessId, skillIndex, secs, cast = true) {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    units: [{ uid: 1, chessId, row: 9, col: 4, dir: 'RIGHT', skillIndex }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e8, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 6] }],
  });
  const a = new AudioManager({ win: null, getManifest: () => manifest, random: () => 0.5 });
  a.ctx = {};
  a.official = table.chars;
  a.namedBanks = table.named;
  a._bankOf = () => null;
  a.voice = () => false;
  let gt = 0;
  const played = [];
  a._play = (url) => { played.push([gt, file(url)]); };
  const perf = globalThis.performance;
  const now0 = perf.now.bind(perf);
  let clock = 0;
  perf.now = () => clock;
  try {
    let fired = false;
    for (let i = 0; i < Math.round(secs / TICK); i++) {
      const sk = h.unit(1).skill;
      if (cast && !fired && h.b.time > 2 && sk) { sk.manual = false; sk.sp = sk.spCost; sk.charges = Math.max(1, sk.maxCharges || 1); fired = true; }
      const n0 = h.events.length;
      h.step(1);
      gt = h.b.time;
      clock = gt * 1000;   // (real ms: impact windows / one-sound-per-attack keys follow the battle clock)
      a.handleBattleEvents(h.events.slice(n0));
    }
  } finally { perf.now = now0; }
  return { played, h };
}

test('雪猎 S2: activation, two special-bullet shots + impacts, the 裂云兽 impact — no normal shot in the cast', () => {
  for (const chessId of ['chess_char_3_11_a', 'chess_char_3_11_b']) {
    const { played, h } = run(chessId, 1, 5);
    const cast = h.events.findIndex((e) => e[0] === 'skill' && e[1] === 1 && e[2] === 1);
    assert.ok(cast >= 0, `${chessId}: S2 cast`);
    const at = played.find(([, f]) => f === 'b_char_atkboost.mp3');
    assert.ok(at, `${chessId}: the activation sound — ${JSON.stringify(played)}`);
    const t0 = at[0];
    const win = played.filter(([t]) => t >= t0 - 1e-9 && t <= t0 + SNHUNT_S2.clip);
    const n = (f) => win.filter(([, x]) => x === f).length;
    assert.equal(n('p_atk_sncrbw_h.mp3'), 2, `${chessId}: two S2 shots — ${JSON.stringify(win)}`);
    assert.equal(n('p_imp_sncrbw_h.mp3'), 2, `${chessId}: two S2 impacts — ${JSON.stringify(win)}`);
    assert.equal(n('p_imp_cldltg.mp3'), 1, `${chessId}: the 裂云兽 impact`);
    assert.equal(n('p_atk_sncrbw_n.mp3') + n('p_atk_sncrbwfr_n.mp3'), 0, `${chessId}: no normal shot during the cast — ${JSON.stringify(win)}`);
    // the shots ring at Skill_2_Loop's OnAttack events, not with the activation
    const shots = win.filter(([, x]) => x === 'p_atk_sncrbw_h.mp3').map(([t]) => t - t0);
    for (let i = 0; i < 2; i++) assert.ok(Math.abs(shots[i] - SNHUNT_S2.shots[i]) <= TICK + 1e-9, `${chessId}: shot ${i} at ${shots[i]}`);
  }
});

test('雪猎 normal attack: wind-up + shot (attack.0.1) and its impact; S1: no activation sound, its own _d banks', () => {
  const { played } = run('chess_char_3_11_a', 1, 2, false);
  const files = played.map(([, f]) => f);
  assert.ok(files.includes('p_atk_sncrbw_n.mp3'), JSON.stringify(files));
  assert.ok(files.includes('p_atk_sncrbwfr_n.mp3'), 'the shot going off (ON_ABILITY_ON …attack.0.1)');
  assert.ok(files.includes('p_imp_sncrbw_n.mp3'));
  assert.ok(!files.some((f) => /_h\.mp3$|atkboost/.test(f)), 'no skill sound without a cast');

  const s1 = run('chess_char_3_11_a', 0, 5);
  const f1 = s1.played.map(([, f]) => f);
  assert.ok(s1.h.events.some((e) => e[0] === 'skill' && e[2] === 1), 'S1 cast');
  assert.ok(!f1.includes('b_char_atkboost.mp3'), `S1 has no ON_SKILL_START bank — ${JSON.stringify(f1)}`);
  for (const f of ['p_atk_sncrbw_d.mp3', 'p_atk_sncrbwfr_d.mp3', 'p_imp_sncrbw_d.mp3', 'p_imp_cldltg.mp3']) assert.ok(f1.includes(f), `S1: ${f} — ${JSON.stringify(f1)}`);
  assert.ok(!f1.includes('p_atk_sncrbw_h.mp3'), 'no S2 file on S1');
});

test('雪猎 official table row: normal attack (attack.0.1) and the skills\' own banks', () => {
  const c = table.chars[ID];
  assert.match(c['0'].start[0][0], /p_atk_sncrbw_n\.mp3$/);
  assert.match(c['0'].on[0][0], /p_atk_sncrbwfr_n\.mp3$/);
  assert.match(c['0'].proj[0][0], /p_imp_sncrbw_n\.mp3$/);
  assert.match(c['2'].on[0][0], /p_atk_sncrbw_h\.mp3$/);
  assert.match(c['2'].proj[0][0], /p_imp_sncrbw_h\.mp3$/);
  assert.match(table.named['battle.ON_PROJECTILE_HIT.projectile_chr_snhunt_animal'][0][0], /p_imp_cldltg\.mp3$/);
});

// [CUSTOM 2026-11-27] (owner: "fix the side bugs you found" — the 雪猎 audit's finding) a skill hit whose impact the sim
// names itself (S2's special bullets, the 裂云兽: tag 'noHitFx' → 'dmg' 7th 2) takes no impact of a normal arrow still in
// flight: the arrow's impact rings when the arrow lands, once
test('雪猎: an S2 bullet landing while a normal arrow flies takes not that arrow\'s impact', () => {
  const a = new AudioManager({ win: null, getManifest: () => manifest, random: () => 0.5 });
  a.ctx = {};
  a.official = table.chars;
  a.namedBanks = table.named;
  a._bankOf = () => null;
  a.voice = () => false;
  const played = [];
  let clock = 0;
  a._play = (url) => { played.push([clock, file(url)]); };
  const perf = globalThis.performance;
  const now0 = perf.now.bind(perf);
  perf.now = () => clock;
  try {
    a.handleBattleEvents([['spawn', { id: 1, spine: ID, defId: 'chess_char_3_11_a', kind: 'op', side: 'ally', skillIndex: 1 }],
      ['spawn', { id: 2, spine: 'enemy_dummy', defId: 'enemy_dummy', kind: 'enemy', side: 'enemy' }]]);
    clock = 1000; a.handleBattleEvents([['atk', 1, 2, 'arrow']]);                        // a normal arrow leaves
    clock = 1100; a.handleBattleEvents([['skill', 1, 1], ['dmg', 2, 50, 'phys', null, 1, 2]]); // the 裂云兽 / an S2 bullet
    clock = 1250; a.handleBattleEvents([['dmg', 2, 80, 'phys', null, 1]]);               // the arrow lands
  } finally { perf.now = now0; }
  const imp = played.filter(([, f]) => /^p_imp_sncrbw_/.test(f));
  assert.deepEqual(imp, [[1250, 'p_imp_sncrbw_n.mp3']], JSON.stringify(played));
});

test('雪猎: the sim marks S2\'s bullets and the 裂云兽 as no ability hit of her attack (\'dmg\' 7th 2)', () => {
  const { h } = run('chess_char_3_11_a', 1, 5);
  const u = h.unit(1);
  const hits = h.eventsOf('dmg').filter((d) => d[5] === u.id);
  const skillHits = hits.filter((d) => d[6] === 2);
  assert.ok(skillHits.length >= 3, `2 bullets + the 裂云兽 — ${JSON.stringify(hits)}`);
  assert.ok(hits.some((d) => d[6] == null), 'her normal arrows stay ability hits');
});
