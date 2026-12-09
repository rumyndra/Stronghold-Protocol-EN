// [CUSTOM] (user report 2026-10-24) An official sound bank a sim fx names (`sfx`): 蕾缪安 S3's shells landing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../../public/js/audio.js';

test('fx `sfx`: the named official bank plays (one name or a list); an unknown name plays nothing', () => {
  const a = new AudioManager({ win: null, getManifest: () => ({ audio: { sfx: { ui: {}, battle: {}, units: {} } } }) });
  a.ctx = {};
  a.official = {};
  a.namedBanks = { 'battle.ON_PROJECTILE_REACH.p': [['/x/imp.mp3', 1, 1, 0, 1, 1]], 'battle.ON_BUFF_START.b': [['/x/b.mp3', 1, 1, 0, 1, 1]] };
  const played = [];
  a._play = (url) => { played.push(url); };
  a._bankOf = () => null;
  a.handleBattleEvents([['fx', 'bombard', 1, 2, { id: 3, sfx: 'battle.ON_PROJECTILE_REACH.p' }]]);
  a.handleBattleEvents([['fx', 'lock', 1, 2, { id: 3, sfx: ['battle.ON_BUFF_START.b', 'nope'] }]]);
  a.handleBattleEvents([['fx', 'lock', 1, 2, { id: 3 }]]);
  assert.deepEqual(played, ['/x/imp.mp3', '/x/b.mp3']);
});

test('帝国炮火先兆者: its shot rings its ON_ABILITY_HIT file with the attack (not the generic enemy hit)', () => {
  const a = new AudioManager({ win: null, getManifest: () => ({ audio: { sfx: { ui: {}, battle: { enemyHit: '/x/generic.mp3' }, units: {
    enemy_1112_emppnt: { hit: '/assets/audio/sfx/enemy/e_atk/e_atk_energyshotcast.mp3' } } } } }) });
  a.ctx = {};
  a.official = {};
  const played = [];
  a._play = (url) => { played.push(url); };
  a._playUnitUrl = (url) => { played.push(url); };
  a._bankOf = () => null;
  a.handleBattleEvents([['spawn', 7, 'enemy_1112_emppnt', 'enemy']]);
  a.units.set(7, a.units.get(7) || { def: 'enemy_1112_emppnt', side: 'enemy' });
  a.handleBattleEvents([['atk', 7, 1, 'mortar', 1]]);
  assert.ok(played.some((u) => /e_atk_energyshotcast/.test(u)), JSON.stringify(played));
  assert.ok(!played.includes('/x/generic.mp3'));
});
