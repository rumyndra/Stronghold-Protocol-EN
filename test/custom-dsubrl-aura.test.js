// [CUSTOM] (owner's report 2026-11-06: 富营养的巢涌者's blue aura was missing) the swarmcaller carries its talent buff by the
// game's key (battle prefab talent dsubrl_buff → effect enemy_dsubrl_buff): the sim reports it ('tfx'), the client loops
// that effect (ofx/battle.js talent(), bindings talentFx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from './helpers/battleHarness.js';
import * as enemiesMod from '../server/sim/content/enemies.js';

for (const key of ['enemy_1234_dsubrl', 'enemy_1234_dsubrl_2']) {
  test(`${key}: its talent buff dsubrl_buff is reported on spawn`, () => {
    const h = makeBattle({ content: 'generic', extraContent: [enemiesMod], seed: 7, autoFinish: false, timeLimit: 600, units: [] });
    h.step();
    const e = h.spawn(key, { routeIndex: 0 });
    h.step();
    assert.ok(h.eventsOf('tfx').some((ev) => ev[1] === e.id && ev[2] === 'dsubrl_buff' && ev[3] > 0));
  });
}

