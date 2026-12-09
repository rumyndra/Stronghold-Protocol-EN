// [CUSTOM 2026-12-04] the bots' learned operator table (server/match/botRatings.js), stacking model (botLayers.js)
// and taste (bot.js unitTaste) — owner: "teaching them how to stack alliances effectively while clearing the waves".
import test from 'node:test';
import assert from 'node:assert/strict';
import { getData } from '../server/data.js';
import { GameData } from '../server/match/gamedata.js';
import { layerIncome, gainLayers, gainMult } from '../server/match/botLayers.js';
import { BOT_DIALS, unitTaste, power } from '../server/match/bot.js';
import { UNIT_VALUES, TIER_VALUES, BOND_FX, BOSS_VALUES, BOSS_TIER_VALUES } from '../server/match/botRatings.js';
import { applyStyle } from '../server/match/botStyles.js';

const data = getData({ log: { warn() {}, info() {} } });
const gd = new GameData(data, 'coop');
const all = Object.values(data.chess.chess || data.chess).map((x) => gd.chess(x.chessId || x.id)).filter(Boolean);
const byName = (name) => all.find((c) => c.name === name && !c.isGolden);

test('stacking model: the layers a 特质 adds per round, from the game data', () => {
  assert.deepEqual(layerIncome(gd, byName('小满')), [['yanShip', 2.5]], '本回合每获得过1名干员 +1 炎 (the assumed 2.5 a prep)');
  assert.deepEqual(layerIncome(gd, byName('调香师')), [['top', 2]], '当前激活且层数最多的盟约 +2');
  assert.deepEqual(layerIncome(gd, byName('调香师'), { onBoard: false }), [['top', 2]], '此干员在整备区时也有效');
  assert.deepEqual(layerIncome(gd, byName('折桠')), [['steadShip', 4]]);
  assert.deepEqual(layerIncome(gd, byName('折桠'), { onBoard: false }), [], 'a board-only 特质 on the bench');
  const cliff = layerIncome(gd, byName('断崖'));
  assert.ok(cliff.some(([t, n]) => t === 'behind' && n === 3) && cliff.some(([t, n]) => t === 'skillfulShip' && n === 3), JSON.stringify(cliff));
  assert.deepEqual(layerIncome(gd, byName('星熊')), [], '获得时 is no income');
  assert.deepEqual(gainLayers(gd, byName('星熊')), [['yanShip', 8]]);
  assert.deepEqual(gainLayers(gd, byName('惊蛰'), 4), [['yanShip', 4]], '获得等于当前调度中心等级的层数');
  assert.equal(gainMult({ bonds: {}, layers: {} }), 1);
  assert.equal(gainMult({ bonds: { investShip: { active: true } }, layers: { investShip: 20 } }), 2);
  assert.equal(gainMult({ bonds: { investShip: { active: true } }, layers: { investShip: 100 } }), 3);
});

test('taste: fixed for a match and a seat, different between seats; legacy has none, the tactician does', () => {
  const m = { seed: 4242 };
  const a = unitTaste(m, { playerId: 'ai_0' }, 'chess_char_1_01_a');
  assert.equal(a, unitTaste(m, { playerId: 'ai_0' }, 'chess_char_1_01_a'));
  assert.ok(a >= -1 && a <= 1);
  const vals = ['ai_0', 'ai_1', 'ai_2', 'ai_3'].map((pid) => unitTaste(m, { playerId: pid }, 'chess_char_1_01_a'));
  assert.ok(new Set(vals).size === 4, vals.join());
  assert.equal(BOT_DIALS.taste, 0);
  assert.equal(BOT_DIALS.learnedLayers, 0);
  assert.equal(BOT_DIALS.layerValue, 0);
  assert.equal(BOT_DIALS.levelCap, 6);
  const ps = { playerId: 'ai_0', shop: { level: 1 }, bonds: {}, botStrategyState: null, botDials: null };
  const d = applyStyle('tactician', { round: 1 }, ps);
  assert.ok(d.learned > 0 && d.taste > 0, 'the tactician plays with the learned operator table and a taste');
  assert.equal(BOT_DIALS.learned, 0);
});

test('learned table: generated values for known operators, on the tier constants\' scale', () => {
  const ids = Object.keys(UNIT_VALUES);
  assert.ok(ids.length >= 150, `${ids.length} operators rated`);
  for (const id of ids) {
    assert.ok(gd.chess(id), `${id} is a chess of the default version`);
    assert.ok(Number.isFinite(UNIT_VALUES[id]) && UNIT_VALUES[id] > -30 && UNIT_VALUES[id] < 120, `${id}: ${UNIT_VALUES[id]}`);
  }
  for (const t of [1, 2, 3, 4, 5, 6]) for (const k of [`${t}`, `${t}e`]) {
    assert.ok(Number.isFinite(TIER_VALUES[k]), `tier ${k}`);
    assert.ok(Number.isFinite(BOSS_TIER_VALUES[k]), `boss tier ${k}`);
  }
  assert.equal(TIER_VALUES['1'], 10, 'a tier-1 operator = 10, TIER_POWER\'s scale');
  assert.ok(TIER_VALUES['1e'] > TIER_VALUES['1'] && TIER_VALUES['6'] > TIER_VALUES['1'], 'elites and high tiers are worth more');
  for (const [id, fx] of Object.entries(BOND_FX)) assert.ok(gd.bond(id) && fx.length === 2 && fx.every(Number.isFinite), id);
  for (const id of Object.keys(BOSS_VALUES)) assert.ok(gd.chess(id) && BOSS_VALUES[id] >= 0 && BOSS_VALUES[id] <= 150, id);
});

test('learned table: an operator\'s power is the tier constant for legacy and its learned value for a style', () => {
  const c = all.find((x) => UNIT_VALUES[x.chessId] != null && !x.isGolden && x.tier === 4);
  const legacy = power(c);
  assert.equal(legacy, 18, 'TIER_POWER[4], whatever the table says');
  assert.equal(power(c, { ...BOT_DIALS, learned: 1 }), UNIT_VALUES[c.chessId]);
  assert.ok(Math.abs(power(c, { ...BOT_DIALS, learned: 0.5 }) - (18 + UNIT_VALUES[c.chessId]) / 2) < 1e-9);
  // an operator the table does not know falls back to its tier's learned mean
  assert.equal(power({ chessId: 'chess_unknown_a', tier: 3, isGolden: true }, { ...BOT_DIALS, learned: 1 }), TIER_VALUES['3e']);
  assert.equal(power({ chessId: 'chess_unknown_a', tier: 3, isGolden: true }), 15 * 1.9);
});
