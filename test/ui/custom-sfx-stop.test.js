// [CUSTOM] (owner's report 2026-11-15: 锏 S3's slashing loop rang on after the slashes) an fx's `sfxStop` ends the live
// sounds of the banks it names (audio.js), and 锏's S3 names its looping bank as the slashes end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../../public/js/audio.js';
import { S3_SFX } from '../../server/sim/content/kits/ops/chess_char_6_19-blkkgt.js';

test('sfxStop stops the live copies of the named bank', () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const a = new AudioManager({ win: null, getManifest: () => ({}) });
  a.ctx = {}; a.official = {};
  const url = '/assets/audio/sfx/player/p_atk/p_atk_blkswrdphyclp_s.mp3';
  a.namedBanks = { [S3_SFX.loop]: [[url, 1, 1, 0, 1, 1, 1.23]] };
  let stopped = 0;
  const stop = () => { stopped++; const l = a.liveByUrl.get(url); l.splice(l.indexOf(stop), 1); };
  a.liveByUrl = new Map([[url, [stop]]]);
  a.handleBattleEvents([['fx', 'ofx', 0, 0, { id: 1, sfxStop: S3_SFX.loop }]]);
  assert.equal(stopped, 1);
});
