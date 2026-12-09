// [CUSTOM] (user report 2026-10-23) A talent buff an operator's attack puts on an enemy ('tfx' with its source): the effect
// the game's talent shows on what it hits (bindings talentHitFx) — 深巡's 细胞活性抑制剂, the electric haze at its feet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const BIND = new URL('../../public/assets/ofx/_bindings.json', import.meta.url);
const bind = fs.existsSync(BIND) ? JSON.parse(fs.readFileSync(BIND)) : null;
const has = !!bind?.chars?.char_4137_udflow;

test('bindings: 深巡\'s talent udflow_t_1 shows udflow_debuff_01 on its targets (Others/Direction/Talents)', { skip: !has }, () => {
  assert.deepEqual(bind.chars.char_4137_udflow.talentHitFx, [['udflow_t_1', 'udflow_debuff_01']]);
});

test('talent(): an enemy\'s talent buff from her loops her haze at its feet, and stops at 0 stacks', () => {
  const o = Object.create(OfxBattle.prototype);
  const played = []; let stopped = 0;
  const rec = { talentHitFx: [['udflow_t_1', 'udflow_debuff_01']], talentFx: [] };
  Object.assign(o, { enabled: true, pending: [], statusFx: new Map(), _statusWait: new Set() });
  o.lib = { ready: () => true, prepare() {}, load() {} };
  o._rec = (v) => (v.id === 1 ? rec : null);
  o._doc = (v) => (v.id === 1 ? { key: 'udflow' } : null);
  o._docFor = (n, d) => d;
  o.playFx = (view, doc, name, c) => { played.push({ id: view.id, name, doc: doc.key, c }); return { stop() { stopped++; } }; };
  const src = { id: 1 }, enemy = { id: 9, alive: true };
  o.talent(enemy, 'udflow_t_1', 1, 1, src);
  o.talent(enemy, 'udflow_t_1', 1, 1, src);   // refreshed: still one
  assert.deepEqual(played, [{ id: 9, name: 'udflow_debuff_01', doc: 'udflow', c: { def: 'foot', loop: true } }]);
  o.talent(enemy, 'udflow_t_1', 0, 1, src);
  assert.equal(stopped, 1);
  assert.equal(o.statusFx.size, 0);
  o.talent(enemy, 'other_t_1', 1, 1, src);    // a buff her talent shows nothing for
  assert.equal(played.length, 1);
});
