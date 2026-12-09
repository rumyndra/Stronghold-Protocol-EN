// [CUSTOM] (owner 2026-11-03) 谢拉格's cold wind as the game shows it: map_snow_left_2_right unturned — its particles fly
// along +y, the rows, bottom to top on screen — and it waits for its files instead of falling back to the generic one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle, COLD_WIND_ROT } from '../../public/js/render/ofx/battle.js';

function rig(ready) {
  const o = Object.create(OfxBattle.prototype);
  const plays = [];
  let resolve;
  const doc = { key: 'map_snow', prefabs: { map_snow_left_2_right: {} } };
  Object.assign(o, { enabled: true, gen: 0, player: { play: (k, n, opts) => { plays.push(opts); return {}; } },
    lib: { doc: () => (ready.v ? doc : null), ready: () => ready.v, prepare: () => new Promise((r) => { resolve = r; }) } });
  return { o, plays, done: () => { ready.v = true; resolve(true); } };
}

test('unturned: +y (the rows) runs up the screen', async () => {
  const { o, plays } = rig({ v: true });
  assert.equal(o.coldWind(5, 3, 0), true);
  assert.equal(plays[0].rot, COLD_WIND_ROT);
  assert.equal(COLD_WIND_ROT, 0);
});

test('not loaded yet: it plays once its files are in (no generic blizzard meanwhile)', async () => {
  const r = rig({ v: false });
  assert.equal(r.o.coldWind(5, 3, 0), true);
  assert.equal(r.plays.length, 0);
  r.done();
  await new Promise((res) => setTimeout(res, 0));
  assert.equal(r.plays.length, 1);
});
