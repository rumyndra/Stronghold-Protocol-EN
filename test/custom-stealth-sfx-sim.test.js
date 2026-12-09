// [CUSTOM 2026-11-26] (owner: "the clip I sent shows a dark fog over siracusa operators … every unit and token that has
// stealth plays a stealth effect") the sim names the official effect of a unit's shown 隐匿 / 迷彩 (snapshot.js
// stealthFxView → b.snap `sfx`), from the hiding buff's `data.stealthFx` (the game buff's overrideEffectKey)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stealthFxView } from '../server/sim/snapshot.js';

const unit = (buffs, side = 'ally') => ({
  side, blocking: [], blockedBy: null, motion: 'WALK', buffs,
  s: { flags: Object.assign({}, ...buffs.map((b) => b.flags || {})), shield: 0 },
});

test('the latest hiding buff that names an effect gives it; none named, or not hidden: null', () => {
  assert.equal(stealthFxView(unit([{ key: 'bond:siracusa:stealth', flags: { stealth: true }, data: { stealthFx: 'common_invisible' } }])), 'common_invisible');
  assert.equal(stealthFxView(unit([
    { key: 'a', flags: { stealth: true }, data: { stealthFx: 'common_invisible' } },
    { key: 'b', flags: { camou: true }, data: { stealthFx: 'zebra_buff_01' } },
  ])), 'zebra_buff_01');
  assert.equal(stealthFxView(unit([{ key: 'v', flags: { camou: true }, data: {} }])), null);
  assert.equal(stealthFxView(unit([{ key: 'x', flags: { atk: true }, data: { stealthFx: 'common_invisible' } }])), null);
});

test('each source tags its buff with the game\'s effect', () => {
  const src = (f) => readFileSync(new URL(`../server/sim/content/${f}`, import.meta.url), 'utf8');
  assert.match(src('bonds/core.js'), /key: 'bond:siracusa:stealth'[^\n]*stealthFx: 'common_invisible'/);
  assert.match(src('items/battle.js'), /tagStealthFx\(u, 'stealth', 'common_invisible'\)/);
  assert.match(src('items/battle.js'), /tagStealthFx\(u, 'camou', 'common_buff_micai_01'\)/);
  assert.match(src('enemies/times.js'), /'ab:veiled'[^\n]*stealthFx: 'common_invisible'/);
  assert.match(src('kits/ops/ver-zebra.js'), /const ZEBRA_CAMOU_FX = 'zebra_buff_01';/);
  assert.match(src('kits/ops/op-sleach.js'), /stealthFx: 'common_buff_micai_01'/);
  assert.match(src('kits/ops/op-mgllan.js'), /'mgllan:eHidden'[^\n]*stealthFx: 'common_invisible'/);
  const ev = readFileSync(new URL('../server/sim/battle/events.js', import.meta.url), 'utf8');
  assert.match(ev, /snap\.sfx \|\| \(snap\.sfx = \[\]\)\)\.push\(\[u\.id, sf\]\)/);
});

test('in a battle: six Siracusa hide a deployed member under the grey fog (snapshot sfx); five do not hide it', async () => {
  const { makeBattle, chessRec } = await import('./helpers/battleHarness.js');
  const make = (count) => makeBattle({
    defs: { chess: { sira_a: chessRec({ id: 'sira_a', bonds: ['siracusaShip'], skill: { duration: 1000, spCost: 10, initSp: 0 } }) } },
    units: [{ chessId: 'sira_a', row: 10, col: 4 }],
    bonds: { siracusaShip: { count, active: count >= 3, tier: count >= 6 ? 2 : 1, layers: 0 } }, autoFinish: false, timeLimit: 300,
  });
  const six = make(6); six.step(1);
  const id = six.unit('sira_a').id;
  assert.deepEqual(six.snapshot().sfx, [[id, 'common_invisible']]);
  six.b.removeBuff(six.unit('sira_a'), 'bond:siracusa:stealth');
  assert.equal(six.snapshot().sfx, undefined, 'out of hiding: no fog');
  const five = make(5); five.step(1);
  assert.equal(five.snapshot().sfx, undefined);
});
