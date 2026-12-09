// test/content/standin_acfend.test.js — [CUSTOM 2026-11-27] (owner: "fix the side bugs you found" — the 蒂比 audit's finding)
// the 补位 stand-in Mechanist (char_610_acfend, 铁卫; kit server/sim/content/kits/ops/standin-acfend.js): her battle
// prefab's only ability fires projectile_chr_acfend (bindings chars.char_610_acfend), so her attack is a shot ('atk' kind
// 'arrow', the client's official projectile) that lands when it arrives — not a melee strike ('none': nothing drawn, the
// damage at once). The attack shape only: she still hits no flyer, and the 远程干员 readers (蜜莓's talent, a 流形 copy) go
// by her MELEE deploy position.
// Run: node --test test/content/standin_acfend.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { loadData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const QUIET = Object.freeze({ warn() {}, error() {}, info() {} });
const load = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), 'utf8'));
const CHESS = load('chess');
const BACKUPS = load('backups');
const CHAR = 'char_610_acfend';
const UNIT = BACKUPS.units[CHAR];
const BIND = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
const dummy = (key, o = {}) => enemyRec({ key, hp: 1e9, speed: 0, atk: 0, ...o });
const ENEMIES = { enemy_dummy: dummy('enemy_dummy'), enemy_fly: dummy('enemy_fly', { motion: 'FLY' }) };

function battle(units) {
  return makeBattle({ defs: { enemies: ENEMIES }, units, timeLimit: 60, autoFinish: false, seed: 5, flags: { dpPerSec: 0 } });
}
const ids = () => UNIT.standsIn.flatMap((a) => [a, a.replace(/_a$/, '_b')]).filter((id) => CHESS[id]);

test('Mechanist: the official prefab fires a projectile — her Default attack is projectile_chr_acfend', () => {
  const ab = BIND.chars[CHAR].modes.Default.abilities;
  assert.equal(ab.length, 1);
  assert.equal(ab[0].proj, 'projectile_chr_acfend');
});

test('Mechanist on every chess she replaces: a shot (kind arrow) — her hit rides a projectile; no flyer; melee position', () => {
  assert.ok(ids().length >= 2);
  for (const id of ids()) {
    const h = battle([{ chessId: id, row: 10, col: 4, dir: 'RIGHT', standIn: true }]);
    h.step();
    const u = h.unit(1);
    assert.equal(u.def.charId, CHAR, id);
    assert.equal(u.def.position, 'MELEE', `${id}: a melee-position operator`);
    assert.deepEqual([u.profile.attack, u.profile.projectile, u.profile.canHitFly], ['ranged', 'arrow', false], `${id}: a shot, ground only`);
    h.b.addBuff(u, { key: 'test:noSkill', persist: true, flags: { silence: true } });
    // (her range is her own tile: the enemy she blocks — the shot's flight is short, but it is a projectile's)
    const add = h.b.addProjectile.bind(h.b);
    let shots = 0;
    h.b.addProjectile = (o) => { if (o.source === u) shots++; return add(o); };
    let landed = 0;
    h.b.on('damaged', (c) => { if (c.source === u && c.dmg?.isAttack) landed++; });
    const e = h.spawn('enemy_dummy', { pos: [10, 4] });
    h.runUntil(() => landed >= 2, 10);
    const atk = h.eventsOf('atk').find((a) => a[1] === u.id && a[2] === e.id);
    assert.ok(atk, `${id}: attacked`);
    assert.equal(atk[3], 'arrow', `${id}: a projectile attack`);
    assert.ok(landed >= 2 && shots >= landed, `${id}: every hit rode a projectile (${shots} shots, ${landed} hits)`);
    checkInvariants(h.b);
    assert.deepEqual(h.b.errors, []);
  }
});

test('Mechanist: still no attack on a flying enemy in her range', () => {
  const h = battle([{ chessId: ids()[0], row: 10, col: 4, dir: 'RIGHT', standIn: true }]);
  h.step();
  const u = h.unit(1);
  h.b.addBuff(u, { key: 'test:noSkill', persist: true, flags: { silence: true } });
  const f = h.spawn('enemy_fly', { pos: [10, 4] });
  h.run(5);
  assert.ok(!h.eventsOf('atk').some((a) => a[1] === u.id && a[2] === f.id), 'a 铁卫 hits no flyer');
});

test('Mechanist: 蜜莓\'s 远程干员 HP buff (第一期) reaches a ranged operator beside her, not her (deploy position MELEE)', (t) => {
  // 蜜莓 (ver-glider.js) is in 第一期's data only: that version's data, as test/content/kits_ver_m2.test.js
  const data = loadData(path.join(ROOT, 'data/versions/act1autochess'), { log: QUIET });
  setGameData(data);
  t.after(() => setGameData(null));
  const glider = Object.keys(data.chess).find((id) => data.chess[id].charId === 'char_449_glider' && id.endsWith('_a'));
  const mech = data.backups.units[CHAR].standsIn[0];
  assert.ok(glider && mech);
  const h = makeBattle({
    data: new DataSource(data), seed: 3, timeLimit: 20, autoFinish: false, flags: { dpPerSec: 0 },
    units: [
      { uid: 1, chessId: mech, row: 9, col: 4, dir: 'RIGHT', standIn: true },
      { uid: 2, chessId: glider, row: 9, col: 3, dir: 'RIGHT' },
      { uid: 3, chessId: 'chess_char_1_06_a', row: 10, col: 4, dir: 'RIGHT' },
    ],
  });
  h.run(2);
  const u = h.unit(1), r = h.unit(3);
  assert.equal(u.def.charId, CHAR);
  assert.equal(u.profile.attack, 'ranged');
  const has = (x) => x.buffs.some((b) => String(b.key).startsWith('glider:hp:'));
  assert.ok(has(r), 'the ranged control has it (in 蜜莓\'s range)');
  assert.ok(!has(u), 'Mechanist (MELEE) has none');
});
