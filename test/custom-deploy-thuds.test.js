// [CUSTOM] (owner's reports 2026-11-06) the battle start's deploy sounds: the board comes in one piece at a time
// (sim DEPLOY_INTERVAL), each with its deploy sound; the generic sound was capped at two copies, so most of a board was
// silent. Now every deploy is heard (its own key, a priority sound), and deploys of one tick — two helpers' pieces in a
// 联防 — ring together, nothing queued.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../public/js/audio.js';
import { DEPLOY_INTERVAL } from '../server/sim/constants.js';

const SET = '/assets/audio/sfx/b_char_set.mp3';
const manifest = { audio: { sfx: { ui: {}, battle: { deploy: SET }, units: {} }, voice: {} } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function manager() {
  const a = new AudioManager({ win: null, getManifest: () => manifest });
  a.ctx = {};
  const played = [];
  // the limited path of _play, without decoding: the limiter decides; copies end only when popped (b_char_set is 1.41 s)
  a._play = (url, o) => {
    const now = performance.now();
    if (!a.limiter.tryAcquire(now, o.unitKey, url, a.limiter.maxPerUrl, { priority: o.priority, popOldest: () => { a.limiter.release(url); return true; } })) return;
    played.push({ url, key: o.unitKey, at: now });
  };
  return { a, played };
}

test('the owner\'s pace: 0.1 s between two pieces', () => assert.equal(DEPLOY_INTERVAL, 0.1));

test('eight operators at the sim\'s pace: eight deploy sounds, none refused while the earlier ones still ring', async () => {
  const { a, played } = manager();
  const ids = [1, 2, 3, 4, 5, 6, 7, 8];
  a.setFieldUnits(ids.map((id) => ({ id, side: 'ally', kind: 'op', spine: `char_x${id}`, defId: `chess_x${id}` })));
  for (const id of ids) { a.handleBattleEvents([['deploy', id]]); await sleep(DEPLOY_INTERVAL * 1000); }
  assert.deepEqual(played.map((p) => p.key), ids.map((id) => `born:${id}`));
});

test('two helpers\' pieces of one tick ring together', () => {
  const { a, played } = manager();
  a.setFieldUnits([{ id: 1, side: 'ally', kind: 'op', spine: 'char_a' }, { id: 2, side: 'ally', kind: 'op', spine: 'char_b' }]);
  a.handleBattleEvents([['deploy', 1], ['deploy', 2]]);
  assert.equal(played.length, 2);
  assert.ok(played[1].at - played[0].at < 20);
});
