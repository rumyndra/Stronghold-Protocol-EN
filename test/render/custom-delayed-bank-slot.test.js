// [CUSTOM] (owner's report 2026-11-13: "when there was 2 provence that attacks at the same time, the sfx only played every
// other shot") a bank sound with a start delay (p_atk_crossbow_n: 0.5 game s, maxSoundAllowed 2, no popOldest) takes its
// slot when it starts sounding: two shots waiting no longer hold both slots through their wait.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../../public/js/audio.js';

test('a delayed bank sound takes its slot only as it starts', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const a = new AudioManager({ win: null, getManifest: () => ({}) });
  a.ctx = { currentTime: 0 };
  a._buffer = () => new Promise(() => {});   // (never decoded: only the slots are looked at)
  const url = '/assets/audio/sfx/player/p_atk/p_atk_crossbow_n.mp3';
  const bank = { max: 2, pop: false, delay: 0.25, lo: 1, hi: 1 };
  const play = () => a._play(url, { limited: true, bank, noGap: true });
  play(); play();
  assert.equal(a.limiter.activeByUrl.get(url) || 0, 0, 'waiting: no slot taken');
  t.mock.timers.tick(250);
  assert.equal(a.limiter.activeByUrl.get(url), 2, 'sounding: both slots');
});
