// [CUSTOM 2026-11-27] (owner: "gnosis: yes. also make sure that the charged icon with N and a yellow animated circle is not
// visible on this archetype of charged effect, they are different from skills that can stack. charged is its own
// definition") 蓄力 (term ba.charged "技力达到上限可继续回复，回复至上限2倍时进入蓄力状态，此时开启技能会触发额外效果（任何时候开启均
// 消耗全部技力）"): the skills whose own text names it store 2× SP for a stronger cast, they do not stack casts.
// Sim: every cast of them empties the SP (卡涅利安: test/content/billro-charged-sp.test.js); simdata `chargedTerm` →
// snapshot unitInfo `chargedSkill`. Client: no stored-charges badge for them (the badge stays for 可充能 skills), the SP bar
// stays full past the cost with a second layer to 2×; the loadout card shows no 充能 N tag for them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { getDefaultSource } from '../../server/sim/simdata.js';
import { unitInfo, chargeView } from '../../server/sim/snapshot.js';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';

const ds = getDefaultSource();
const C = ds.raw.chess;
const dummy = () => enemyRec({ key: 'enemy_dummy', hp: 1e8, speed: 0 });
const one = (entry) => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, units: [{ row: 10, col: 4, ...entry }], timeLimit: 60, hooks: [] });
  h.step();
  return { h, u: h.allies()[0] };
};

/** The selectable 蓄力 skills of the shop chess (normal forms), from the data. */
const chessCharged = () => {
  const out = [];
  for (const c of Object.values(C)) {
    if (c.isGolden || !c.visible) continue;
    (c.skills || []).forEach((s, i) => { if (/ba\.charged/.test(s.descRaw || '')) out.push(`${c.chessId}:${i}:${s.skillId}`); });
  }
  return out.sort();
};

test('data: the shop chess 蓄力 skills are 卡涅利安 S1–S3, 灵知 S2 and 流明 S2', () => {
  assert.deepEqual(chessCharged(), [
    'chess_char_4_13_a:1:skchr_gnosis_2',
    'chess_char_4_24_a:0:skchr_billro_1', 'chess_char_4_24_a:1:skchr_billro_2', 'chess_char_4_24_a:2:skchr_billro_3',
    'chess_char_6_14_a:1:skchr_lumen_2',
  ]);
});

const ENTRIES = [
  ...['chess_char_4_13_a', 'chess_char_4_13_b'].map((chessId) => ({ chessId, skillIndex: 1 })),     // 灵知 S2
  ...['chess_char_6_14_a', 'chess_char_6_14_b'].map((chessId) => ({ chessId, skillIndex: 1 })),     // 流明 S2
  ...['chess_char_4_24_a', 'chess_char_4_24_b'].flatMap((chessId) => [0, 1, 2].map((skillIndex) => ({ chessId, skillIndex }))),
  { uid: 1, diy: { slot: 6, charId: 'char_4065_judge', skillIndex: 0 } },   // 斥罪 S1
  { uid: 1, diy: { slot: 6, charId: 'char_1013_chen2', skillIndex: 1 } },   // 假日威龙陈 S2
  { uid: 1, diy: { slot: 6, charId: 'char_4098_vvana', skillIndex: 0 } },   // 薇薇安娜 S1
];
const label = (e) => e.chessId ? `${e.chessId} S${e.skillIndex + 1}` : `${e.diy.charId} S${e.diy.skillIndex + 1}`;

test('sim: every 蓄力 skill is flagged (unitInfo chargedSkill) and a charged cast leaves no charge and no SP', () => {
  for (const e of ENTRIES) {
    const { u } = one(e);
    assert.equal(u.def.skill.chargedTerm, true, `${label(e)}: chargedTerm`);
    assert.equal(unitInfo(u).chargedSkill, true, `${label(e)}: unitInfo`);
    assert.equal(u.skill.maxCharges, 2);
    u.skill.addCharge(2);
    assert.deepEqual(chargeView(u), [2, 2], 'b.snap charges still sent (the official sand-armour / stock effects read it)');
    assert.ok(u.skill.activate('test'), `${label(e)}: cast`);
    assert.equal(u.skill.charges, 0, `${label(e)}: charges`);
    assert.equal(u.skill.sp, 0, `${label(e)}: SP`);
  }
});

test('sim: an uncharged cast empties the SP towards the next charge too (灵知 S2, 流明 S2, 卡涅利安, 斥罪 S1, 假日威龙陈 S2)', () => {
  // (EN client: each of these skills carries a during-skill <x>_enhance_judge / _checker buff whose ON_BUFF_START runs
  // ClearCharacterSp after its charged check, on both branches; 薇薇安娜 S1 is the exception — next test)
  for (const e of ENTRIES.filter((x) => x.diy?.charId !== 'char_4098_vvana')) {
    const { u } = one(e);
    u.skill.addCharge(1);
    u.skill.sp = 7;
    assert.ok(u.skill.activate('test'), `${label(e)}: cast`);
    assert.equal(u.skill.charges, 0, `${label(e)}: charges`);
    assert.equal(u.skill.sp, 0, `${label(e)}: the 7 SP towards the next charge are gone`);
  }
});

test('sim: 薇薇安娜 S1 is the exception — an uncharged cast spends only the cost (the SP past it is kept)', () => {
  // [CUSTOM 2026-11-27] (owner: "gnosis and viviana: audit the ambiguity against his code in game install") EN client: her
  // only ClearCharacterSp is vvana_s_1[mode]'s ON_SKILL_START, a buff toggled on at SP ratio 1 (SpRatioToggleChecker
  // min = max = 1.0); below that NextAttackOrCombatSkill.DoCast takes ReduceSp(SkillData.spCost) only
  const { u } = one({ uid: 1, diy: { slot: 6, charId: 'char_4098_vvana', skillIndex: 0 } });
  u.skill.addCharge(1);
  u.skill.sp = 7;
  assert.ok(u.skill.activate('test'));
  assert.equal(u.skill.charges, 0);
  assert.equal(u.skill.sp, 7, 'the 7 SP towards the next charge are kept');
});

test('sim: a stacking (可充能) skill is not flagged: 水月 S1', () => {
  const { u } = one({ chessId: 'chess_char_4_09_a', skillIndex: 0 });
  assert.equal(u.skill.maxCharges, 2);
  assert.equal(unitInfo(u).chargedSkill, undefined);
});

test('client info: renderInfo keeps chargedSkill', async () => {
  const { renderInfo } = await import('../../public/js/render/app/info.js');
  const { u } = one({ chessId: 'chess_char_4_24_a', skillIndex: 1 });
  assert.equal(renderInfo(unitInfo(u)).chargedSkill, true);
  assert.equal(renderInfo({ id: 1 }).chargedSkill, undefined);
});

test('loadout card: no 充能 N tag for a 蓄力 skill; kept for a stacking one', async () => {
  const { skillTags } = await import('../../public/js/ui/loadoutModel.js');
  assert.equal(skillTags(C.chess_char_4_24_a.skills[1]).charges, null, '卡涅利安 S2');
  assert.equal(skillTags(C.chess_char_4_13_a.skills[1]).charges, null, '灵知 S2');
  assert.equal(skillTags(C.chess_char_4_09_a.skills[0]).charges, 2, '水月 S1');
});

// ---- client HUD ----
let fake, UnitView, COLORS, savedImage;
before(async () => {
  fake = installFakePixi();
  // the badge's sprites load through Image: load at once
  savedImage = globalThis.Image;
  globalThis.Image = class { set src(v) { this._src = v; queueMicrotask(() => this.onload?.()); } get src() { return this._src; } };
  ({ UnitView } = await import('../../public/js/render/units.js'));
  ({ COLORS } = await import('../../public/js/render/style.js'));
});
after(() => { fake.restore(); if (savedImage === undefined) delete globalThis.Image; else globalThis.Image = savedImage; });

const cam = () => presetCamera('normal', { width: 1280, height: 720 });
const sample = (o = {}) => ({ x: 5, y: 10, hp: 1000, maxHp: 1000, sp: 0, spMax: 25, flags: 0, anim: 0, vx: 0, vy: 0, ...o });
const frames = (v) => { for (let i = 0; i < 3; i++) v.update(0.02, cam(), i * 0.02); };
const view = (info = {}) => new UnitView(fakeViewCtx(fake.P, { cam }), { id: 1, side: 'ally', kind: 'op', defId: 'char_x', tier: 4, x: 5, y: 10, maxHp: 1000, dir: 'RIGHT', ...info });
const badgeShown = (v) => !!(v.chargeHud && v.chargeHud.root.visible);

test('HUD: the stored-charges badge shows for a stacking skill, never for a 蓄力 one', async () => {
  const stack = view(), charged = view({ chargedSkill: true });
  try {
    for (const v of [stack, charged]) { v.sync(sample({ sp: 5, charges: [1, 2] }), 0); frames(v); }
    await new Promise((r) => setTimeout(r, 5)); // the sprites' onload
    for (const v of [stack, charged]) { v.sync(sample({ sp: 5, charges: [1, 2] }), 0); frames(v); }
    assert.equal(badgeShown(stack), true, 'stacking skill: badge');
    assert.equal(badgeShown(charged), false, '蓄力 skill: no badge');
    charged.sync(sample({ sp: 25, charges: [2, 2] }), 0); frames(charged);
    assert.equal(badgeShown(charged), false, '蓄力 state: still no badge');
  } finally { stack.destroy(); charged.destroy(); }
});

test('HUD: a 蓄力 SP bar — plain below the cost; full (ready) past it with a second layer to 2×', () => {
  const v = view({ chargedSkill: true });
  try {
    v.sync(sample({ sp: 10, charges: [0, 2] }), 0); frames(v);
    const bw = v.spBg.width - 2;
    assert.ok(Math.abs(v.spFill.width - bw * 0.4) < 1e-6, 'below the cost: SP / cost');
    assert.equal(v.spCharge.visible, false);
    v.sync(sample({ sp: 10, charges: [1, 2] }), 0); frames(v);
    assert.ok(Math.abs(v.spFill.width - bw) < 1e-6, 'past the cost: the bar stays full');
    assert.equal(v.spFill.tint, COLORS.spReady, 'ready');
    assert.equal(v.spCharge.visible, true);
    assert.equal(v.spCharge.tint, COLORS.spCharged);
    assert.ok(Math.abs(v.spCharge.width - bw * 0.4) < 1e-6, 'second layer: the SP past the cost');
    v.sync(sample({ sp: 25, charges: [2, 2] }), 0); frames(v);
    assert.ok(Math.abs(v.spCharge.width - bw) < 1e-6, '蓄力: the second layer full');
    v.sync(sample({ sp: 20, charges: [0, 2], flags: 0 }), 0); frames(v);
    assert.equal(v.spCharge.visible, false, 'spent: no second layer');
    // a stacking skill keeps its plain bar
    const s = view();
    try {
      s.sync(sample({ sp: 10, charges: [1, 2] }), 0); frames(s);
      assert.ok(Math.abs(s.spFill.width - bw * 0.4) < 1e-6);
      assert.equal(s.spCharge.visible, false);
    } finally { s.destroy(); }
  } finally { v.destroy(); }
});
