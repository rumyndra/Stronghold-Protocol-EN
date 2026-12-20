// [CUSTOM 2026-12-20] (owner: "utage's effect also did not load on her first skill use when the round just started. I think
// there is a game wide bug where effects are not being preloaded") a prep piece's effects are loaded ahead of the battle
// (app.js: board / bench / a partner's board → ofx.prepare(view, true)) — the same files as the battle's prepare, none of
// the battle's per-unit state (held weapon, charge glow, stored-charge marks)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const prepared = [];
  const doc = { key: 'utage', prefabs: { utage_skill_02_buff: {}, utage_gather: {}, utage_held: {}, utage_kit_only: {} } };
  const rec = {
    heldSkin: ['utage_held'],
    modes: { Disarmed: { buffs: [[0, 'utage_gather']] } },
    skills: {},
  };
  Object.assign(o, {
    lib: { listed: () => true, prepare: (k, n) => prepared.push(`${k}/${n}`), doc: () => doc, load: () => Promise.resolve(doc) },
    held: new Map(), stock: new Map(), charges: new Map(), proj: {},
    projReady: null, bindReady: null,
    _key: () => 'utage', _docReady: () => Promise.resolve(doc), _rec: () => rec, _skillNum: () => 2,
    _skillRec: () => ({ buffs: [[0, 'utage_skill_02_buff']] }), _swapFx: (v, n) => n, _docFor: (n, d) => (d.prefabs[n] ? d : null),
    projectile: () => null, _projOf: () => null, _chainLine: () => null, _modeKey: () => 'Default',
  });
  return { o, prepared };
}

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

test('a warm prepare loads the files and sets up none of the battle\'s state', async () => {
  const { o, prepared } = fake();
  o.prepare({ id: 3, info: { spine: 'char_4105_utage', skillIndex: 1 } }, true);
  await flush();
  assert.ok(prepared.includes('utage/utage_skill_02_buff'), prepared.join());
  assert.equal(o.held.size, 0);
  assert.equal(o.charges.size, 0);
  assert.equal(o.stock.size, 0);
});

test('the battle\'s prepare still sets them up', async () => {
  const { o } = fake();
  o.prepare({ id: 3, info: { spine: 'char_4105_utage', skillIndex: 1 } });
  await flush();
  assert.equal(o.held.size, 1);
  assert.equal(o.charges.size, 1);
});

test('prep pieces (own board and bench, a partner\'s board) are warm-prepared', () => {
  const src = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.equal(src.match(/ofx\.prepare\?\.\(v, true\)/g)?.length, 2);
});

// [CUSTOM 2026-12-20] (owner: "the new imported ones were not wired up to the preload") an effect only a kit plays by name
// (no binding names it) is in the preload: every prefab of the unit's document is
test('every effect of the unit\'s document is prepared, the kits\' own too', async () => {
  const { o, prepared } = fake();
  o.prepare({ id: 3, info: { spine: 'char_4105_utage', skillIndex: 1 } }, true);
  await flush();
  assert.ok(prepared.includes('utage/utage_kit_only'), prepared.join());
});
