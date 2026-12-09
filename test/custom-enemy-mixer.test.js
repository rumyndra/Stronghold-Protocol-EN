// [CUSTOM] (owner's report 2026-11-07: 强壮囚犯's hits wanted "a louder thud"; "something about sound effects sound off …
// match the game") a unit sound plays × its bank's mixer group (pool `mixer`, tools/assets/audio.mjs mixerGain over
// Battle_P_NAtk): an elite / boss impact (Battle_BE_NImp) 0.94, an ordinary enemy's (Battle_E_NImp) 0.59.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioManager } from '../public/js/audio.js';
import { mixerGain, bankPool } from '../tools/assets/audio.mjs';

const manifest = JSON.parse(readFileSync(new URL('../data/assets.json', import.meta.url), 'utf8'));

test('the mixer gains of the game\'s groups', () => {
  assert.equal(mixerGain('Battle_P_NAtk'), 1);
  assert.equal(mixerGain('Battle_BE_NImp'), 0.94);
  assert.equal(mixerGain('Battle_E_NImp'), 0.59);
  assert.equal(mixerGain('nope'), null);
  assert.equal(bankPool({ name: 'b', sounds: [], customMixerGroup: 'Battle_E_NAtk' }).mixer, 0.467);
  assert.equal('mixer' in bankPool({ name: 'b', sounds: [] }), false);
});

test('强壮囚犯\'s mace lands louder than 普通囚犯\'s rod, as in the game', () => {
  const a = new AudioManager({ win: null, getManifest: () => manifest, random: () => 0 });
  a.ctx = {};
  const played = [];
  a._play = (url, o) => played.push({ url, volume: o.volume });
  a.unit('enemy_1119_vofsd', 'hit', 'h1');
  a.unit('enemy_1116_liprr', 'hit', 'h2');
  assert.ok(Math.abs(played[0].volume - 0.55 * 0.94) < 1e-9, String(played[0].volume));
  assert.ok(Math.abs(played[1].volume - 0.55 * 0.59) < 1e-9, String(played[1].volume));
});
