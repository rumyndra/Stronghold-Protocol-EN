// test/content/custom-papyrs-audit.test.js — [CUSTOM 2026-11-27] (owner: "kit audit for papyrus, her s1 movement looks very
// slow on base atk spd, maybe the minimum speed is skipped on her by mistake somehow, and the heal arc looks like a
// fallback but i'm not sure")
//   1. 莎草's S1 clip Skill_1 (played by her skill prefab's ability: no limits extracted) takes her Attack's [0.1, 1] —
//      at her 2.85 s interval it plays at 1× (was the 0.35–4 display window: 0.55×) and her S1 wind-up is her attack's
//      0.5 s (was 0.909 s);
//   2. her chain heal's bounces draw her projectile's chain line papyrs_line_01 and hit papyrs_hit_01 (render/ofx
//      chainBounce), not the generic green arc; her S1 shot flies its own ability's projectile (projectile_chr_papyrs),
//      not her S2 mode's projectile_chr_papyrs_s1.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { hasGeneratedData } from '../../server/sim/simdata.js';
import { clipLimits, officialClipSpeed, CLIP_LIMITS_AS } from '../../shared/animScale.js';
import { ALLY_ATTACK_CLIPS } from '../../shared/allyAttackClips.js';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

test('clipLimits: a skill clip with no limits takes those CLIP_LIMITS_AS names; its own first', () => {
  const sc = { Attack: [0.1, 1] };
  assert.deepEqual(clipLimits(sc, 'char_4139_papyrs', 'Skill_1'), [0.1, 1]);
  assert.deepEqual(clipLimits({ ...sc, Skill_1: [0.1, 2] }, 'char_4139_papyrs', 'Skill_1'), [0.1, 2], 'its own limits win');
  assert.equal(clipLimits(sc, 'char_9999_other', 'Skill_1'), null, 'no entry: none');
  assert.equal(clipLimits({}, 'char_4139_papyrs', 'Skill_1'), null, 'the attack has none either');
  assert.deepEqual(clipLimits(sc, null, 'Attack'), [0.1, 1]);
  assert.equal(CLIP_LIMITS_AS.char_4139_papyrs.Skill_1, 'Attack');
  // at her 2.85 s interval the 1.567 s clip plays at its own speed (max scale 1), not stretched to 0.55×
  assert.equal(officialClipSpeed(clipLimits(sc, 'char_4139_papyrs', 'Skill_1'), 1.567, 2.85), 1);
});

test('shared/allyAttackClips.js: her S1 clip has her attack\'s limits (the sim\'s wind-up rule)', () => {
  const r = ALLY_ATTACK_CLIPS.char_4139_papyrs;
  assert.ok(r, 'record');
  assert.deepEqual(r.k?.s?.[0], r.k?.a, 'k.s[0] = k.a');
  assert.deepEqual(r.k.a, [0.1, 1]);
});

// [CUSTOM 2026-11-27] (owner: "same bug elsewhere, yes fix those too") the 36 skill-prefab clips with no extracted limits:
// 21 mirror their model's attack clip and take its limits, 15 kept the display window — [CUSTOM 2026-11-27] (owner: "For
// those 5 yes fix") none any more: the last five are FROM_ANIMATION one-shot casts (FROM_SKILL_PREFAB below)
const LEFT_DEFAULT = {};
// [CUSTOM 2026-11-27] (owner: "I think pinecone s1 also isn't using the lower limit for animation speed … Investigate") the
// clips that were left to the display window and now take their skill ability's own limits (shared/animScale.js
// SKILL_CLIP_LIMITS, read from battle/prefabs/[uc]skills.ab): FROM_ATTACK_SPEED → [0.1, _maxAnimScale]; 松果 S1's
// one-shot FROM_ANIMATION → 'fixed'
const FROM_SKILL_PREFAB = {
  'char_1045_svash2:1': [0.1, 1], 'char_206_gnosis:0': [0.1, 1], 'char_222_bpipe:1': [0.1, -1], 'char_294_ayer:0': [0.1, -1],
  'char_332_archet:1': [0.1, -1], 'char_4036_forcer:0': [0.1, -1], 'char_4039_horn:0': [0.1, 1], 'char_4042_lumen:1': [0.1, 1],
  'char_4116_blkkgt:1': [0.1, -1], 'char_4211_snhunt:0': [0.1, -1], 'char_440_pinecn:0': 'fixed',
  // [CUSTOM 2026-11-27] (owner: "For those 5 yes fix") the five left to the display window: FROM_ANIMATION one-shot casts
  'char_1016_agoat2:1': 'fixed', 'char_1020_reed2:1': 'fixed', 'char_102_texas:1': 'fixed', 'char_4026_vulpis:1': 'fixed',
  'char_4146_nymph:1': 'fixed',
};

test('skill-prefab clips mirroring the attack take its limits; the others keep the display window', () => {
  const A = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
  let borrowed = 0;
  for (const [model, map] of Object.entries(CLIP_LIMITS_AS)) {
    const e = A.chars?.[model]?.spine?.front;
    assert.ok(e, model);
    for (const [clip, from] of Object.entries(map)) {
      borrowed++;
      assert.equal(e.scales?.[clip], undefined, `${model} ${clip}: no limits of its own`);
      assert.ok(e.scales?.[from] != null, `${model} ${from} has limits`);
      assert.ok(Math.abs(e.animations[clip] - e.animations[from]) <= 0.05, `${model} ${clip}: the attack's length`);
      assert.ok(Math.abs((e.hits?.[clip]?.[0] ?? 0) - (e.hits?.[from]?.[0] ?? 0)) <= 0.15 + 1e-9, `${model} ${clip}: the attack's strike`);
      const i = Object.keys(e.anims.skills || {}).find((k) => e.anims.skills[k].loop === clip);
      assert.deepEqual(ALLY_ATTACK_CLIPS[model]?.k?.s?.[i], e.scales[from], `${model} skill ${i}: sim limits`);
    }
  }
  assert.equal(borrowed, 21);
  for (const [key, why] of Object.entries(LEFT_DEFAULT)) {
    const [model, i] = key.split(':');
    assert.ok(ALLY_ATTACK_CLIPS[model]?.s?.[i], `${key}: a skill clip (${why})`);
    assert.equal(ALLY_ATTACK_CLIPS[model]?.k?.s?.[i], undefined, `${key}: left to the display window (${why})`);
  }
  for (const [key, lim] of Object.entries(FROM_SKILL_PREFAB)) {
    const [model, i] = key.split(':');
    assert.deepEqual(ALLY_ATTACK_CLIPS[model]?.k?.s?.[i], lim, `${key}: its skill ability's limits`);
  }
});

test('松果 S1 (FROM_ANIMATION one-shot): Skill_1 winds up at its own speed, 0.467 s, not 0.826 s on her 2.3 s interval', { skip: !hasGeneratedData() }, () => {
  const h = makeBattle({ autoFinish: false, timeLimit: 60, flags: { allyWindup: true },
    units: [{ uid: 1, chessId: 'chess_char_3_10_a', row: 9, col: 4, dir: 'RIGHT', skillIndex: 0 }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 6] }] });
  h.step();
  assert.equal(h.unit(1).s.interval, 2.3);
  for (let i = 0; i < 600; i++) h.step();
  const winds = h.eventsOf('swing').filter((e) => e[1] === h.unit(1).id).map((e) => e[3]);
  assert.ok(winds.includes(0.4), 'her attack: Attack at 1× (its own [0.1, 1])');
  assert.ok(winds.includes(0.467), 'her S1: Skill_1 at 1×');
  assert.ok(!winds.some((w) => w > 0.7), 'never the stretched 0.826 s');
});

test('her client clip speed (render/spine.js _officialTs) reads the same rule', () => {
  const src = fs.readFileSync(new URL('../../public/js/render/spine.js', import.meta.url), 'utf8');
  assert.ok(src.includes('officialClipSpeed(clipLimits(this.entry?.scales, modelOfEntry(this.entry), anim), dur, interval)'));
});

test('莎草 S1: the 巧思乍现 heal winds up like her attack (0.5 s strike at 1×), not 0.909 s', { skip: !hasGeneratedData() }, () => {
  const h = makeBattle({ stageId: 'act2autochess_m01', autoFinish: false, timeLimit: 60, flags: { allyWindup: true, hitRounds: true },
    units: [{ chessId: 'chess_char_2_06_a', row: 10, col: 3 }, { chessId: 'chess_char_1_08_a', row: 10, col: 4 }] });
  h.step();
  const u = h.unit('chess_char_2_06_a'), ally = h.unit('chess_char_1_08_a');
  assert.equal(u.s.interval, 2.85);
  const swings = [];
  const orig = h.b._ev.bind(h.b);
  h.b._ev = (e) => { if (e[0] === 'swing' && e[1] === u.id) swings.push({ t: h.b.time, lead: e[3], skill: !!u.skill?.active }); return orig(e); };
  for (let i = 0; i < 20 * 30; i++) {
    if (i % 15 === 0 && ally.alive) ally.hp = Math.max(1, ally.hp - ally.s.maxHp * 0.1);
    h.step();
  }
  const s1 = swings.filter((s) => s.skill), plain = swings.filter((s) => !s.skill);
  assert.ok(s1.length >= 1 && plain.length >= 1, `S1 and plain heals (${s1.length} / ${plain.length})`);
  for (const s of [...s1, ...plain]) assert.ok(Math.abs(s.lead - 0.5) < 1e-6, `wind-up ${s.lead} at ${s.t.toFixed(2)} (S1 ${s.skill})`);
});

/** An OfxBattle with stubs: her document holds the line and hits, the projectile table is the official one. */
function fakeOfx(proj) {
  const o = Object.create(OfxBattle.prototype);
  const played = [], fx = [];
  const doc = { key: 'papyrs', prefabs: { papyrs_line_01: {}, papyrs_hit_01: {}, papyrs_skill2_hit_01: {}, papyrs_trail_01: {} } };
  Object.assign(o, {
    enabled: true, proj, gtime: 0, pending: [],
    ctx: { subProf: (v) => v.sub || null, projSpeed: () => 10, timeScale: () => 1 },
    lib: { ready: () => true, prepare() {} },
    player: { play: (key, name, opts) => { played.push({ key, name, line: opts.line?.() }); return {}; } },
    playFx: (view, d, name) => { fx.push([view.id, name]); return {}; },
    _docFor: (name) => (doc.prefabs[name] ? doc : null),
    _placeFx: () => ({}),
    _bodyZ: () => 0.5,
  });
  return { o, doc, played, fx };
}

test('ofx: her chain line is her projectile\'s second main effect; a bounce draws it and her hit, the heal no generic glow', () => {
  let proj;
  try { proj = JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/_proj.json', import.meta.url), 'utf8')); } catch { /* no assets */ }
  proj = proj?.projectile_chr_papyrs ? proj : {
    projectile_chr_papyrs: { hit: ['papyrs_hit_01'], main: ['papyrs_trail_01', 'papyrs_line_01'] },
    projectile_chr_papyrs_graphic: { main: ['papyrs_trail_01'] },
    projectile_chr_papyrs_s1: { hit: ['papyrs_skill2_hit_01'], main: ['papyrs_trail_01', 'papyrs_line_01'] },
    projectile_chr_papyrs_s1_graphic: { main: ['papyrs_trail_01'] },
  };
  const { o, doc, played, fx } = fakeOfx(proj);
  assert.equal(o._chainLine('projectile_chr_papyrs'), 'papyrs_line_01');
  assert.equal(o._chainLine('projectile_chr_papyrs_s1'), 'papyrs_line_01');
  assert.equal(o._chainLine('projectile_chr_nope'), null);
  const pap = { id: 1, x: 3, y: 10, sub: 'chainhealer', info: { spine: 'char_4139_papyrs' } };
  const a = { id: 2, x: 4, y: 10, info: {} }, b = { id: 3, x: 5, y: 10, info: {} }, c = { id: 4, x: 5, y: 11, info: {} };
  // no chain opened: the generic arc stays
  assert.equal(o.chainBounce(a, b, 'chainHeal'), false);
  o._openChain(pap, a, doc, 'projectile_chr_papyrs');
  // the main target's hit as her shot arrives (0.1 s at 10 tiles/s), its heal drawn by it
  assert.equal(o.pending.length, 1);
  assert.ok(Math.abs(o.pending[0].t - 0.1) < 1e-9);
  o.pending[0].fn();
  assert.deepEqual(fx, [[2, 'papyrs_hit_01']]);
  assert.equal(o.officialHeal(a), true);
  // the bounces a → b → c: her line between them and her hit on each
  assert.equal(o.chainBounce(a, b, 'chainHeal'), true);
  assert.equal(o.chainBounce(b, c, 'chainHeal'), true);
  assert.deepEqual(played.map((p) => p.name), ['papyrs_line_01', 'papyrs_line_01']);
  assert.deepEqual(played[0].line.map((p) => [p[0], p[1]]), [[4, 10], [5, 10]]);
  assert.deepEqual(fx.slice(1), [[3, 'papyrs_hit_01'], [4, 'papyrs_hit_01']]);
  assert.equal(o.officialHeal(c), true);
  // a later heal of another source on the ally gets the generic glow again
  o.gtime = 5;
  assert.equal(o.officialHeal(a), false);
  assert.equal(o.chainBounce(c, a, 'chainHeal'), false, 'the chain closed');
  // S2's shot: its own hit on the bounces
  o._openChain(pap, a, doc, 'projectile_chr_papyrs_s1');
  o.chainBounce(a, b, 'chainHeal');
  assert.deepEqual(fx[fx.length - 1], [3, 'papyrs_skill2_hit_01']);
  // a damage chain's bounce: the line only (its hit comes with its damage)
  const n = fx.length;
  o._openChain({ ...pap, sub: 'chain' }, { id: 9, x: 1, y: 1, isEnemy: true, info: {} }, doc, 'projectile_chr_papyrs');
  assert.equal(o.chainBounce({ id: 9, x: 1, y: 1, isEnemy: true }, { id: 10, x: 2, y: 1, isEnemy: true }, 'chain'), true);
  assert.equal(fx.length, n, 'no hit drawn by the bounce');
});

test('ofx: her S1 shot is her skill ability\'s projectile; render/app.js routes bounces and heals through ofx', () => {
  const { o } = fakeOfx({});
  const pap = { info: { spine: 'char_4139_papyrs' } };
  assert.equal(o._skillOwnProj(pap, 1), true);
  assert.equal(o._skillOwnProj(pap, 2), false, 'S2 switches to its mode (its own projectile)');
  assert.equal(o._skillOwnProj(pap, 0), false);
  assert.equal(o._skillOwnProj({ info: { spine: 'char_4139_papyrs', skillPrefab: 'skchr_papyrs_1' } }, 1), true);
  const B = (() => { try { return JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8')); } catch { return null; } })();
  if (B?.skills?.skchr_papyrs_1) assert.equal(B.skills.skchr_papyrs_1.abilities[0].proj, 'projectile_chr_papyrs');
  // [CUSTOM 2026-11-27] (owner: "same bug elsewhere, yes fix those too") the other instant skills whose ability's
  // projectile differs from the one named after the skill
  const own = { char_4042_lumen: [1, 'skchr_lumen_1', 'projectile_chr_lumen'], char_4054_malist: [2, 'skchr_malist_2', 'projectile_chr_malist_s1s2'],
    char_4194_rmixer: [1, 'skchr_rmixer_1', 'projectile_chr_rmixer_sk1'], char_4211_snhunt: [1, 'skchr_snhunt_1', 'projectile_chr_snhunt_01'] };
  for (const [spine, [num, sid, proj]] of Object.entries(own)) {
    assert.equal(o._skillOwnProj({ info: { spine } }, num), true, sid);
    if (B?.skills?.[sid]) assert.equal(B.skills[sid].abilities[0].proj, proj, sid);
  }
  // not: 雪猎 S2 (the kit's bullets), 苇草·焰影 S2 (her attacks keep her bolt), the melee 德克萨斯 S2 / 老鲤 S2 / 艾丽妮 S3
  for (const [spine, num] of [['char_4211_snhunt', 2], ['char_1020_reed2', 2], ['char_102_texas', 2], ['char_322_lmlee', 2], ['char_4009_irene', 3]]) {
    assert.equal(o._skillOwnProj({ info: { spine } }, num), false, `${spine} S${num}`);
  }
  assert.equal(o._skillOwnProj({ info: { spine: 'char_4054_malist', skillPrefab: 'skcom_quickattack[3]' } }, 1), false, 'a common skill');
  // her S1 cast (papyrs_attack_start_01) plays with the attack it replaces, not a second time at the skill's activation
  const ofx = fs.readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.ok(ofx.includes('for (const e of resume || shotCasts ? [] : sr?.cast || [])'));
  const app = fs.readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes('!!ofx.chainBounce?.(src, tgt, e[3])'));
  assert.ok(app.includes("ofx.officialHeal?.(v) ? { noSpark: true } : undefined"));
});

// [CUSTOM 2026-11-27] (owner: "For those 5 yes fix") a FROM_ANIMATION cast that is no attack lasts its clip at 1×: no swing
// of hers starts before the clip has played (server/sim/skills.js _holdForCast)
for (const [chessId, clip, label, allyCol, foeCol] of [
  ['chess_char_3_18_a', 1.2, '忍冬 S2 坠刃拷问', 3, 5], ['chess_char_6_20_a', 1, '纯烬艾雅法拉 S2 云霭荫佑', 5, 6],
  ['chess_char_6_08_a', 0.5, '焰影苇草 S2 枯荣共息', 5, 6],
]) {
  test(`${label}: no attack starts during its ${clip} s cast clip`, { skip: !hasGeneratedData() }, () => {
    const h = makeBattle({ stageId: 'act2autochess_m01', autoFinish: false, timeLimit: 90, flags: { allyWindup: true },
      units: [{ uid: 1, chessId, row: 9, col: 4, dir: 'RIGHT', skillIndex: 1 }, { uid: 2, chessId: 'chess_char_1_08_a', row: 9, col: allyCol }],
      defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 1, speed: 0.0001, def: 0, res: 0 }) } },
      enemies: [{ key: 'dummy', pos: [9, foeCol] }] });
    h.step();
    const u = h.unit(1);
    const casts = [], swings = [];
    const orig = h.b._ev.bind(h.b);
    h.b._ev = (e) => {
      if (e[0] === 'skill' && e[1] === u.id && e[2] === 1) casts.push(h.b.time);
      if (e[0] === 'swing' && e[1] === u.id) swings.push(h.b.time);
      return orig(e);
    };
    for (let i = 0; i < 80 * 30 && casts.length < 2; i++) {
      if (u.skill && !u.skill.active && u.skill.sp < u.skill.spCost) u.skill.sp = u.skill.spCost;
      const a = h.unit(2); if (a && a.alive) a.hp = Math.max(1, a.s.maxHp * 0.5);
      h.step();
    }
    assert.ok(casts.length >= 1, 'cast');
    // (the countdown starts in the cast's own tick: the next swing may start one tick, 1/30 s, before the clip's end)
    for (const t of casts) assert.ok(!swings.some((s) => s > t + 1e-6 && s < t + clip - 1 / 30 - 1e-6), `a swing inside the clip after ${t.toFixed(2)}: ${swings.map((s) => s.toFixed(2)).join(' ')}`);
    assert.ok(swings.some((s) => s >= casts[0] + clip - 1 / 30 - 1e-6), 'she attacks again after it');
  });
}

test('妮芙 S2 怵然震爆 (FROM_ANIMATION, an attack): Skill_2 winds up at 1× (0.267 s)', { skip: !hasGeneratedData() }, () => {
  const h = makeBattle({ autoFinish: false, timeLimit: 60, flags: { allyWindup: true },
    units: [{ uid: 1, chessId: 'chess_char_5_22_a', row: 9, col: 4, dir: 'RIGHT', skillIndex: 1 }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 6] }] });
  h.step();
  const u = h.unit(1);
  const winds = [];
  const orig = h.b._ev.bind(h.b);
  h.b._ev = (e) => { if (e[0] === 'swing' && e[1] === u.id) winds.push({ lead: e[3], skill: !!u.skill?.active }); return orig(e); };
  for (let i = 0; i < 60 * 30; i++) {
    if (u.skill && !u.skill.active && u.skill.sp < u.skill.spCost) u.skill.sp = u.skill.spCost;
    h.step();
  }
  const s2 = winds.filter((w) => w.skill);
  assert.ok(s2.length >= 1, 'an S2 shot');
  for (const w of s2) assert.ok(Math.abs(w.lead - 0.267) < 1e-6, `wind-up ${w.lead}`);
});

// [CUSTOM 2026-12-03] (owner: "leizi's outfit's attacks projectile lighting lingers … when it hops between enemies it stays
// for a long time") a chain's lines finish as its shot stops — just after its latest bounce — not after the line prefab's
// own 7 s looping holder
test('ofx: a chain\'s lines finish just after its latest bounce (the projectile stops), each fading on its own', () => {
  const proj = {
    projectile_leizi: { hit: ['leizi_attack_01_hit'], main: ['leizi_attack_01_trail', 'leizi_attack_02_line'] },
    projectile_leizi_graphic: { main: ['leizi_attack_01_trail'] },
  };
  const o = Object.create(OfxBattle.prototype);
  const lines = [];
  const doc = { key: 'leizi', prefabs: { leizi_attack_02_line: {}, leizi_attack_01_hit: {} } };
  Object.assign(o, {
    enabled: true, proj, gtime: 0, pending: [],
    ctx: { subProf: () => 'chain', projSpeed: () => 10, timeScale: () => 1 },
    lib: { ready: () => true, prepare() {} },
    player: { play: () => { const g = { stopped: false, stop() { this.stopped = true; } }; lines.push(g); return g; } },
    playFx: () => ({}), _docFor: (n) => (doc.prefabs[n] ? doc : null), _placeFx: () => ({}), _bodyZ: () => 0.5,
  });
  const lz = { id: 1, x: 3, y: 10, info: { spine: 'char_306_leizi' } };
  const e = (id, x) => ({ id, x, y: 10, isEnemy: true, info: {} });
  const [a, b, c] = [e(2, 5), e(3, 6), e(4, 7)];
  o._openChain(lz, a, doc, 'projectile_leizi');
  assert.equal(o.chainBounce(a, b, 'chain'), true);
  assert.equal(o.chainBounce(b, c, 'chain'), true);
  assert.equal(lines.length, 2);
  // the first bounce's end check finds a later bounce: nothing ends yet
  const due = o.pending.splice(0);
  assert.equal(due.length, 2);
  assert.ok(due.every((p) => p.t > 0 && p.t <= 0.2), 'a moment after the bounce');
  o.gtime = 0;
  due[0].fn();
  assert.ok(lines.every((g) => g.stopped), 'same tick: the latest bounce\'s check ends them all');
  const [l1] = lines;
  l1.stopped = false;
  o.gtime = 1;
  assert.equal(o.chainBounce(a, b, 'chain'), true);
  o.gtime = 1.05;
  assert.equal(o.chainBounce(b, c, 'chain'), true);
  const [first, second] = o.pending.splice(0);
  first.fn();
  assert.equal(lines[2].stopped, false, 'a later bounce came: the first check leaves them');
  second.fn();
  assert.ok(lines[2].stopped && lines[3].stopped, 'the latest bounce\'s check ends them');
});
