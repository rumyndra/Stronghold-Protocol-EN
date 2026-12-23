// [CUSTOM 2026-12-23] (owner: "passenger s3 has no sound") 异客 S3 names its official banks: the cast's
// ON_ABILITY_START.skchr_pasngr_3 on the storm, the storm projectile's ON_PROJECTILE_HIT on each strike (its first hit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { PASNGR_S3_SFX } from '../../server/sim/content/kits/ops/chess_char_6_05-pasngr.js';

test('S3: the cast and every strike ring their banks; a strike rings once, not on each bounce', () => {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 200, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e8, speed: 0, atk: 0 }) } },
    units: [{ chessId: 'chess_char_6_05_a', row: 9, col: 4, carryState: { sp: 999 }, skillIndex: 2 }],
    enemies: [{ key: 'e', pos: [9, 6] }, { key: 'e', pos: [9, 7] }, { key: 'e', pos: [8, 6] }] });
  const ev = [];
  for (let i = 0; i < 30 * 8; i++) { h.step(); ev.push(...h.events.splice(0)); }
  const storms = ev.filter((e) => e[0] === 'fx' && e[1] === 'storm');
  assert.ok(storms.length >= 1, 'the storm was cast');
  assert.ok(storms.every((e) => e[4].sfx === PASNGR_S3_SFX.cast));
  const strikes = ev.filter((e) => e[0] === 'fx' && e[1] === 'lightning' && e[4]?.sfx === PASNGR_S3_SFX.strike);
  const bolts = ev.filter((e) => e[0] === 'fx' && e[1] === 'lightning' && e[4]?.src != null);
  assert.ok(strikes.length >= 4, `strikes rang: ${strikes.length}`);
  assert.ok(bolts.length > strikes.length, 'the bounces ring nothing more');
});

test('S3: each bounce names the target its bolt came from (the storm strike\'s chain line)', () => {
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 200, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e8, speed: 0, atk: 0 }) } },
    units: [{ chessId: 'chess_char_6_05_a', row: 9, col: 4, carryState: { sp: 999 }, skillIndex: 2 }],
    enemies: [{ key: 'e', pos: [9, 6] }, { key: 'e', pos: [9, 7] }, { key: 'e', pos: [8, 6] }] });
  const ev = [];
  for (let i = 0; i < 30 * 3; i++) { h.step(); ev.push(...h.events.splice(0)); }
  const bolts = ev.filter((e) => e[0] === 'fx' && e[1] === 'lightning');
  const firsts = bolts.filter((e) => e[4].sfx === PASNGR_S3_SFX.strike);
  assert.ok(firsts.length && firsts.every((e) => e[4].from == null), 'a strike\'s first target: no `from`');
  const after = bolts.filter((e) => e[4].sfx == null);
  assert.ok(after.length && after.every((e) => e[4].from != null && e[4].from !== e[4].id));
});
