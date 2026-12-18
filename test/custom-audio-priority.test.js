// test/custom-audio-priority.test.js — [CUSTOM] priority battle sounds (an operator knocked out, a skill, a deploy)
// are not swallowed by a crowded fight: beyond the 8 normal voices, past the per-sound copy cap and the per-URL gap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SfxLimiter } from '../public/js/audio.js';

test('32 attack sounds playing (the limit, user request 2026-10-13; was 8): a 33rd attack is dropped, an operator death still plays', () => {
  const l = new SfxLimiter();
  for (let i = 0; i < 32; i++) assert.ok(l.tryAcquire(0, `u${i}:attack`, `atk${i}.mp3`));
  assert.equal(l.tryAcquire(1, 'u33:attack', 'atk33.mp3'), false);
  assert.ok(l.tryAcquire(1, 'die:7', 'b_char_dead.mp3', undefined, { priority: true }));
});

test('two operators knocked out in the same tick both play (no per-URL gap for priority)', () => {
  const l = new SfxLimiter();
  assert.ok(l.tryAcquire(0, 'die:1', 'b_char_dead.mp3', undefined, { priority: true }));
  assert.ok(l.tryAcquire(0, 'die:2', 'b_char_dead.mp3', undefined, { priority: true }));
  assert.ok(l.tryAcquire(0, 'die:3', 'b_char_dead.mp3', undefined, { priority: true }), 'a third copy too (cap 4)');
  assert.equal(l.tryAcquire(10, 'atk:1', 'b_char_dead.mp3'), false, 'a normal sound keeps the old caps');
});

test('sound fixes: 缄默德克萨斯 swings with her swing file; 德克萨斯 S2 gets her official 剑雨 start sound; 溯光星源 S2 not her S3 sound', async () => {
  const { readFileSync } = await import('node:fs');
  const assets = JSON.parse(readFileSync(new URL('../data/assets.json', import.meta.url), 'utf8'));
  const { AudioManager } = await import('../public/js/audio.js');
  const played = [];
  const a = Object.create(AudioManager.prototype);
  a.getManifest = () => assets;
  a.random = () => 0;
  a._play = (url) => played.push(url);
  played.length = 0; a.unit('char_1028_texas2', 'attack', 1, 2, false); assert.match(played[0] || '', /p_atk_reticentsword_n/);
  played.length = 0; a.unit('char_1028_texas2', 'hit', 1, 2, false); assert.equal(played.length, 0, 'no swing file at the impact');
  played.length = 0; a.unit('char_102_texas', 'skill', 2, 1); assert.match(played[0] || '', /p_skill_swordrain/);
  // [CUSTOM] 小满 S2 starts with her flute (ON_ABILITY_START.skchr_grabds_2) and hits with her S2 impact
  played.length = 0; a.unit('char_4122_grabds', 'skill', 4, 1); assert.match(played[0] || '', /p_skill_ctefltpn/);
  played.length = 0; a.unit('char_4122_grabds', 'hit', 4, 1, true); assert.match(played[0] || '', /p_imp_cteflt_h/);
  played.length = 0; a.unit('char_4122_grabds', 'hit', 4, 1, false); assert.match(played[0] || '', /p_imp_cteflt_n/);
  // [CUSTOM] 宴 S2 hits with her S2 impact; outside it her normal one
  played.length = 0; a.unit('char_337_utage', 'hit', 5, 1, true); assert.match(played[0] || '', /p_imp_darksword_n/);
  played.length = 0; a.unit('char_337_utage', 'hit', 5, 1, false); assert.match(played[0] || '', /p_imp_sword_n/);
  played.length = 0; a.unit('char_1047_halo2', 'skill', 3, 1); assert.doesNotMatch(played[0] || '', /strbsvr_s/);
  played.length = 0; a.unit('char_1047_halo2', 'skill', 3, 2); assert.match(played[0] || '', /p_skill_strbsvr_s/, 'her S3 keeps its own');
});

test('空弦 S3: her rapid-fire file is her S3 swing; her S3 impacts are her normal ones', async () => {
  const { readFileSync } = await import('node:fs');
  const assets = JSON.parse(readFileSync(new URL('../data/assets.json', import.meta.url), 'utf8'));
  const { AudioManager } = await import('../public/js/audio.js');
  const played = [];
  const a = Object.create(AudioManager.prototype);
  a.getManifest = () => assets; a.random = () => 0; a._play = (url) => played.push(url);
  a.unit('char_332_archet', 'attack', 1, 2, true); assert.match(played.at(-1), /p_atk_archet_s/);
  a.unit('char_332_archet', 'hit', 1, 2, true); assert.match(played.at(-1), /p_imp_archet_n/);
  a.unit('char_332_archet', 'attack', 1, 2, false); assert.match(played.at(-1), /p_atk_archet_n/, 'outside S3: her normal swing');
});

test('popOldest (official maxSoundAllowed 2 + popOldest, user report 2026-10-14): a third copy of an impact stops the oldest instead of being dropped', () => {
  const l = new SfxLimiter();
  assert.ok(l.tryAcquire(0, 'a:hit', 'imp.mp3'));
  assert.ok(l.tryAcquire(200, 'a:hit', 'imp.mp3'));
  assert.equal(l.tryAcquire(400, 'a:hit', 'imp.mp3'), false);          // no popper: dropped, as before
  let popped = 0;
  const pop = () => { popped++; l.release('imp.mp3'); return true; };
  assert.ok(l.tryAcquire(600, 'a:hit', 'imp.mp3', undefined, { popOldest: pop }));
  assert.equal(popped, 1);
  assert.equal(l.activeByUrl.get('imp.mp3'), 2);
  assert.equal(l.tryAcquire(650, 'a:hit', 'imp.mp3', undefined, { popOldest: pop }), false);   // the unit cooldown still holds: nothing popped
  assert.equal(popped, 1);
});

test('attack / impact sounds skip the per-URL gap (user request 2026-10-15): 30 hits 30 ms apart all start, two copies at most', () => {
  const l = new SfxLimiter();
  const live = [];
  const pop = () => { if (!live.length) return false; live.shift(); l.release('imp.mp3'); return true; };
  let started = 0;
  for (let i = 0; i < 30; i++) {
    if (l.tryAcquire(i * 30, null, 'imp.mp3', undefined, { popOldest: pop, skipGap: true })) { started++; live.push(i); }
    assert.ok((l.activeByUrl.get('imp.mp3') || 0) <= 2);
  }
  assert.equal(started, 30);
  assert.equal(l.tryAcquire(905, null, 'imp.mp3'), false, 'without noGap the 45 ms gap still applies (other sounds)');
});

// [CUSTOM 2026-12-18] (owner: "do them all, then notify me") an enemy's skill cast rings that skill's own bank (the
// tables' `casts`, tools/assets/unitsfx.py add_enemy); the table names one for the skills that have one
test('an enemy skill cast: the bank its data slot names, once; an operator\'s or a slot without one: nothing', async () => {
  const { readFileSync } = await import('node:fs');
  const table = JSON.parse(readFileSync(new URL('../tools/assets/tables/_unitsfx.json', import.meta.url), 'utf8'));
  assert.equal(table.casts.enemy_2052_smgia[0].start, 'battle.ON_ABILITY_START.enemy_2052_smgia.StunAttack');
  assert.equal(table.casts.enemy_2052_smgia[0].hit, 'battle.ON_ABILITY_HIT.enemy_2052_smgia.StunAttack');
  assert.ok(Array.isArray(table.named['battle.ON_ABILITY_START.enemy_2052_smgia.StunAttack']));
  const { AudioManager } = await import('../public/js/audio.js');
  const played = [];
  const a = Object.create(AudioManager.prototype);
  Object.assign(a, { ctx: {}, units: new Map(), official: table.chars, namedBanks: table.named, enemyCasts: table.casts,
    _warmTables() {}, _sound: () => null, random: () => 0 });
  a._playBank = (list) => { played.push(list?.[0]?.[0]); return true; };
  a.units.set(5, { def: 'enemy_2052_smgia', defId: 'enemy_2052_smgia', snd: 'enemy_2052_smgia', side: 'enemy' });
  a.units.set(6, { def: 'char_102_texas', defId: 'char_102_texas', snd: 'char_102_texas', side: 'ally' });
  a.handleBattleEvents([['cast', 5, 0], ['cast', 6, 0], ['cast', 5, 3]]);
  assert.equal(played.length, 1);
  assert.match(played[0], /\/assets\/audio\/sfx\/enemy\//);
});

// [CUSTOM 2026-12-18] (owner: "the water splash caster bounty enemy has no splash sound on attack, same with the water aoe
// crab") an enemy's projectile landing rings its own bank (the tables' `projs`)
test('控潮术师 / 术师快艇: the splash (ON_PROJECTILE_HIT) as their shot lands', async () => {
  const { readFileSync } = await import('node:fs');
  const table = JSON.parse(readFileSync(new URL('../tools/assets/tables/_unitsfx.json', import.meta.url), 'utf8'));
  assert.deepEqual(table.projs.enemy_1161_tidmag, ['battle.ON_PROJECTILE_HIT.projectile_enemy_tidmag']);
  assert.deepEqual(table.projs.enemy_1162_magmot, ['battle.ON_PROJECTILE_HIT.projectile_enemy_magmot']);
  const { AudioManager } = await import('../public/js/audio.js');
  const played = [];
  const a = new AudioManager();
  Object.assign(a, { ctx: {}, _warmTables() {}, official: table.chars, namedBanks: table.named, enemyCasts: table.casts, enemyProjs: table.projs,
    _sound: () => null, random: () => 0, unit: () => false, battle: () => false, getManifest: () => ({}) });
  a._playBank = (list) => { if (list) played.push(list[0][0]); return !!list; };
  a.units.set(5, { def: 'enemy_1161_tidmag', defId: 'enemy_1161_tidmag', snd: 'enemy_1161_tidmag', side: 'enemy' });
  a.units.set(6, { def: 'char_102_texas', defId: 'char_102_texas', snd: 'char_102_texas', side: 'ally' });
  a.handleBattleEvents([['atk', 5, 6, 'enemy', 1], ['dmg', 6, 100, 'arts', 0, 5]]);
  assert.ok(played.some((u) => /e_imp/.test(u)), played.join());
});

// [CUSTOM 2026-12-18] (owner: "anything else that isn't wired properly?") a skill's strike rings the skill's hit bank,
// not the normal attack's impact; the next normal attack its own again
test('纠缠藤蔓\'s StunAttack: its START at the cast, its HIT on the strike\'s impact; the next attack\'s impact is not the skill\'s', async () => {
  const { readFileSync } = await import('node:fs');
  const table = JSON.parse(readFileSync(new URL('../tools/assets/tables/_unitsfx.json', import.meta.url), 'utf8'));
  const { AudioManager } = await import('../public/js/audio.js');
  const played = [];
  const a = new AudioManager();
  Object.assign(a, { ctx: {}, _warmTables() {}, official: table.chars, namedBanks: table.named, enemyCasts: table.casts, enemyProjs: table.projs,
    _sound: () => null, random: () => 0, unit: () => { played.push('unit'); return true; }, battle: () => false, getManifest: () => ({}) });
  a._playBank = (list) => { if (list) played.push(list[0][0]); return !!list; };
  a.units.set(5, { def: 'enemy_2052_smgia', defId: 'enemy_2052_smgia', snd: 'enemy_2052_smgia', side: 'enemy' });
  a.units.set(6, { def: 'char_102_texas', defId: 'char_102_texas', snd: 'char_102_texas', side: 'ally' });
  const hitUrl = table.named[table.casts.enemy_2052_smgia[0].hit][0][0];
  a.handleBattleEvents([['cast', 5, 0]]);
  a.handleBattleEvents([['atk', 5, 6, 'none', 1]]);
  a.handleBattleEvents([['dmg', 6, 10, 'phys', 0, 5]]);
  assert.equal(played.filter((u) => u === hitUrl).length, 1);
  played.length = 0;
  await new Promise((r) => setTimeout(r, 5));
  a.handleBattleEvents([['atk', 5, 6, 'none', 1]]);
  a.handleBattleEvents([['dmg', 6, 10, 'phys', 0, 5]]);
  assert.ok(!played.includes(hitUrl));
});
