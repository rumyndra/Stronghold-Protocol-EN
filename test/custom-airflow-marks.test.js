// [CUSTOM 2026-11-26] (owner, with a recording of the official game: "the operator facing away from wind has a atk up symbol
// on top of them, also one for facing wind decreasing") 气流: the snapshot says which way the airflow turns an operator's ATK
// (UF.AIR_UP / UF.AIR_DOWN) and the client loops the game's golden wind_buff_02 / red wind_buff_01 over its head.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UF } from '../shared/constants.js';
import { flagsOf } from '../server/sim/snapshot.js';
import { OfxBattle, AIRFLOW_FX } from '../public/js/render/ofx/battle.js';

const unit = (side, airAtk) => ({ side, motion: 'WALK', blocking: [], blockedBy: null, buffs: [], s: { flags: {}, shield: 0 }, mem: { airAtk } });

test('the snapshot carries the airflow buff\'s sign for operators', () => {
  assert.equal(UF.AIR_UP, 8192);
  assert.equal(UF.AIR_DOWN, 16384);
  assert.equal(flagsOf(unit('ally', 0.3)) & (UF.AIR_UP | UF.AIR_DOWN), UF.AIR_UP);
  assert.equal(flagsOf(unit('ally', -0.3)) & (UF.AIR_UP | UF.AIR_DOWN), UF.AIR_DOWN);
  assert.equal(flagsOf(unit('ally', 0)) & (UF.AIR_UP | UF.AIR_DOWN), 0);
  assert.equal(flagsOf(unit('ally', undefined)) & (UF.AIR_UP | UF.AIR_DOWN), 0);
  assert.equal(flagsOf(unit('enemy', 0.3)) & (UF.AIR_UP | UF.AIR_DOWN), 0, 'enemies get a speed change, no mark');
});

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key: 'wind', prefabs: { wind_buff_01: {}, wind_buff_02: {} } };
  Object.assign(o, {
    enabled: true, pending: [], statusFx: new Map(),
    lib: { doc: (k) => (k === 'wind' ? doc : null), ready: () => true, load() {}, prepare() {} },
    playFx: (view, d, name, opts) => { const g = { view, doc: d.key, name, opts, stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}

test('an operator in the airflow loops ATK up / down over its head; it swaps with the bit and ends without it', () => {
  assert.deepEqual({ ...AIRFLOW_FX }, { doc: 'wind', up: 'wind_buff_02', down: 'wind_buff_01' });
  const { o, played } = fake();
  const a = { id: 1, flags: UF.AIR_UP, isEnemy: false }, b = { id: 2, flags: UF.AIR_DOWN, isEnemy: false };
  const side = { id: 3, flags: 0, isEnemy: false }, foe = { id: 4, flags: UF.AIR_UP, isEnemy: true };
  o.airflowFx([a, b, side, foe]);
  o.airflowFx([a, b, side, foe]);
  assert.deepEqual(played.map((g) => [g.view.id, g.doc, g.name, g.opts.def, g.opts.loop]), [[1, 'wind', 'wind_buff_02', 'head', true], [2, 'wind', 'wind_buff_01', 'head', true]]);
  // [CUSTOM 2026-11-28] (owner: "atk up status on operators … seems kind of offset randomly") held on the unit in the status
  // mark slot (solved every frame, so a camera move cannot leave it beside the model) and never mirrored
  for (const g of played) assert.deepEqual([g.opts.icon, g.opts.hold, g.opts.noFlip], [true, true, true]);
  assert.ok(a.ofxIcons?.has('airflow') && b.ofxIcons?.has('airflow'), 'the status slot is solved while a mark stands there');
  a.flags = UF.AIR_DOWN;
  o.airflowFx([a, b]);
  assert.ok(played[0].stopped, 'turned round: the up mark ends');
  assert.equal(played[2].name, 'wind_buff_01');
  b.flags = 0;
  o.airflowFx([a, b]);
  assert.ok(played[1].stopped, 'out of the airflow: no mark');
  assert.ok(!b.ofxIcons.has('airflow'), 'and its slot released');
  o.enabled = false;
  o.airflowFx([a, b]);
  assert.ok(played[2].stopped, 'official effects off: none');
});

test('act2 m01: an operator in a lane facing down (with the flow) shows ATK up, facing up (into it) ATK down, sideways none', async (t) => {
  const { hasGeneratedData } = await import('../server/sim/simdata.js');
  if (!hasGeneratedData()) { t.skip('no generated data'); return; }
  const { makeBattle, chessRec } = await import('./helpers/battleHarness.js');
  const guard = chessRec({ id: 'test_guard', profession: 'WARRIOR', skill: null, stats: { atk: 100, maxHp: 4000, def: 0, blockCnt: 2 } });
  const bits = (dir) => {
    const h = makeBattle({ stageId: 'act2autochess_m01', defs: { chess: { test_guard: guard } }, units: [{ chessId: 'test_guard', row: 11, col: 5, dir }], autoFinish: false, timeLimit: 10 });
    h.step(3);
    return flagsOf(h.unit('test_guard')) & (UF.AIR_UP | UF.AIR_DOWN);
  };
  assert.equal(bits('DOWN'), UF.AIR_UP);
  assert.equal(bits('UP'), UF.AIR_DOWN);
  assert.equal(bits('RIGHT'), 0);
});

test('[CUSTOM 2026-11-28] a held head mark with `icon` follows the status slot point; `noFlip` keeps it unmirrored', () => {
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { _rec: () => null, _before: () => () => 0 });
  const pt = { x: 4.2, y: 10, z: 1.3 };
  const view = { id: 1, x: 4, y: 10, z: 0, hover: 0, facing: -1, statusIconLift: () => 1.3, statusIconPoint: () => pt };
  const doc = { key: 'wind', prefabs: { wind_buff_02: { fx: { fin: 0.5, loc: 4, rot: 0, hold: 0, loop: 1 } } } };
  const placed = o._placeFx(view, doc, 'wind_buff_02', { def: 'head', loop: true, icon: true, hold: true, noFlip: true });
  assert.equal(placed.follow, view);
  assert.equal(typeof placed.at, 'function');
  assert.deepEqual([placed.x, placed.y, placed.z], [4.2, 10, 1.3]);
  assert.equal(placed.flip, false, 'a facing-left operator: not mirrored');
  assert.equal(o._placeFx(view, doc, 'wind_buff_02', { def: 'head' }).flip, true, 'other effects still mirror with the model');
});
