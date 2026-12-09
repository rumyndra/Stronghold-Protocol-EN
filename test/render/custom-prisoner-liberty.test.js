// [CUSTOM] (owner's report 2026-11-03: 重犯's aura as he is freed did not play) a freed prisoner plays its mode L buff
// effects: the liberation start once, its liberty aura looping; the field opener adds enemy_lifbos_open_start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function battle() {
  const o = Object.create(OfxBattle.prototype);
  const doc = { key: 'enemy_1121_lifbos', prefabs: {
    'common_v015_ liberation_02_start': { fx: { loop: 0 } }, enemy_vofsd_def_down_01: { fx: { loop: 1 } }, enemy_lifbos_open_start: { fx: { loop: 0 } } } };
  Object.assign(o, { enabled: true });
  o._rec = () => ({ modes: { L: {
    abilities: [{ name: 'Combat', cast: [[0, ['enemy_lifbos_attack_01_start'], 2, 3, 0]] }, { name: 'LibertyOthersAbility', cast: [[0, ['enemy_lifbos_open_start'], 2, 3, 1]] }],
    buffs: [['lifbos_liberty', 'enemy_vofsd_def_down_01'], ['enemy_liberty[state]', 'common_v015_ liberation_02_start'], ['lifbos_trigger_ability_once', '']] } } });
  o._doc = () => doc;
  o._docFor = (n) => (doc.prefabs[n] ? doc : null);
  const plays = [];
  o.playFx = (v, d, n, c) => { plays.push([n, c.loop]); return {}; };
  return { o, plays };
}

test('freed: its liberty aura loops on it, the liberation start plays once', () => {
  const { o, plays } = battle();
  assert.equal(o.liberate({ id: 3 }, {}), true);
  assert.deepEqual(plays, [['enemy_vofsd_def_down_01', true], ['common_v015_ liberation_02_start', false]]);
});

test('the liberation that frees the field adds its LibertyOthersAbility cast', () => {
  const { o, plays } = battle();
  o.liberate({ id: 3 }, { opener: 1 });
  assert.deepEqual(plays.map((p) => p[0]), ['enemy_vofsd_def_down_01', 'common_v015_ liberation_02_start', 'enemy_lifbos_open_start']);
});
