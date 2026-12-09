// test/render/custom-mystic-charge.test.js — [CUSTOM] the 秘术师 charge action shown as the game does: the sim's 'chg'
// event per stored energy (server/sim/professions.js mystic), the mount points the energies are held at (render/ofx
// followMount: Entity.MountPointType, GROUND = 7 between SPECIAL_1 and SPECIAL_2) and the game's _UVTween scroll
// (render/ofx/player.js: the compiled Dissolve … UVTween / Disturb Anchor shaders).
// Run: node --test test/render/custom-mystic-charge.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { getDefaultSource } from '../../server/sim/simdata.js';
import { followMount, spawnMount } from '../../public/js/render/ofx/battle.js';
import { COSMETIC_EVENTS } from '../../public/js/render/interp.js';

const ds = getDefaultSource();
const ID = 'chess_char_1_17_a';   // 深靛

test('MountPointType → mount: SPECIAL_0 5, SPECIAL_1 6, GROUND 7 (none), SPECIAL_2… from 8', () => {
  assert.equal(followMount(0), 'foot');
  assert.equal(followMount(2), 'muzzle');
  assert.equal(followMount(5), 'sp0');
  assert.equal(followMount(6), 'sp1');
  assert.equal(followMount(7), null);
  assert.equal(followMount(8), 'sp2');   // 深靛's second energy (F_Charge_2), was sp3
  assert.equal(followMount(9), 'sp3');
  assert.equal(followMount(21), 'sp15');
  // the spawn locations agree (SpawnLocation 8–11 MP_SPECIAL_0–3)
  for (let i = 0; i < 4; i++) assert.equal(spawnMount(8 + i), 'sp' + i);
});

test("each stored energy sends 'chg' [unit, energies now, attack interval]; a full store sends none", () => {
  const r = ds.rawChess(ID);
  const h = makeBattle({
    seed: 3, autoFinish: false, timeLimit: 300,
    defs: { chess: { [ID]: { ...r, talents: r.talents.map((t) => ({ ...t, bb: { ...t.bb, prob: 0 } })) } }, enemies: { e: enemyRec({ key: 'e', hp: 1e9, speed: 0 }) } },
    units: [{ chessId: ID, row: 10, col: 4 }], enemies: [],
  });
  const u = h.unit(ID);
  h.run(u.s.interval * 6);
  const ev = h.eventsOf('chg').filter((e) => e[1] === u.id);
  assert.deepEqual(ev.map((e) => e[2]), [1, 2, 3]);
  for (const e of ev) assert.ok(Math.abs(e[3] - u.s.interval) < 1e-3, `interval ${e[3]}`);
  assert.ok(COSMETIC_EVENTS.has('chg'), 'cosmetic: a stale one may be dropped');
});

test("ofx: each 'chg' plays the charge action's spark, then holds energy n at its mount from the strike frame; the next attack fires one projectile from each and ends them", async () => {
  const fs = await import('node:fs');
  const { OfxBattle } = await import('../../public/js/render/ofx/battle.js');
  const bind = JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url)));
  if (!bind.chars?.char_469_indigo?.charge) return;   // (assets not installed: nothing to check)
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, { enabled: true, bind, orbs: new Map(), pending: [], skills: new Map(), time: 0 });
  const played = [], stopped = [], launched = [];
  o._doc = () => ({ key: 'indigo', prefabs: {} });
  o.playFx = (view, doc, name, c) => { const g = { name, c, stop() { stopped.push(name); } }; played.push(g); return g; };
  const view = { id: 7, info: { spine: 'char_469_indigo' }, alive: true };
  assert.equal(o.chargeAnim(view), 'Attack_Charge');
  for (let n = 1; n <= 3; n++) {
    assert.ok(o.charge(view, n, 0.5));
    assert.equal(played.at(-1).name, 'indigo_attack_charge_01_start', 'the cast spark at once');
    for (const p of o.pending.splice(0)) p.fn();   // the strike frame
    assert.equal(played.at(-1).name, ['indigo_attack_charge_02', 'indigo_attack_charge_03', 'indigo_attack_charge_04'][n - 1]);
    assert.equal(played.at(-1).c.loop, true, 'held');
  }
  o._releaseOrbs(view, (m) => launched.push(m));
  assert.deepEqual(launched, ['sp1', 'sp2', 'sp3'], '_mountPointForProjectiles 6, 8, 9');
  assert.deepEqual(stopped, ['indigo_attack_charge_02', 'indigo_attack_charge_03', 'indigo_attack_charge_04']);
  assert.equal(o.orbs.size, 0);
  // a pending energy cancelled by a release (or a redeployment) never shows
  o.charge(view, 1, 0.5);
  o._clearOrbs(view.id);
  const before = played.length;
  for (const p of o.pending.splice(0)) p.fn();
  assert.equal(played.length, before);
  // during a skill (S1 / S2 modes: no clip of their own) the energy shows after the action's _preDelay
  o.skills.set(view.id, { num: 2 });
  assert.equal(o.chargeAnim(view), null);
  o.charge(view, 1, null);
  assert.ok(Math.abs(o.pending[0].t - 0.4) < 1e-6);
});

test('exported game data the fixes read: the projectile glow switched off on arrival, the bind haze on the target', async () => {
  const fs = await import('node:fs');
  const read = (f) => { try { return JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/' + f, import.meta.url))); } catch { return null; } };
  const doc = read('indigo.json'), bind = read('_bindings.json');
  if (!doc?.prefabs?.indigo_attack_01_trail?.fx || !bind?.chars?.char_469_indigo) return;   // (assets not installed)
  // the projectile effect script: _inactiveOnFinish [star] (its 5 s glow), _delayToFinish 0.5
  assert.deepEqual(doc.prefabs.indigo_attack_01_trail.fx.off, ['star']);
  assert.equal(doc.prefabs.indigo_attack_01_trail.fx.fin, 0.5);
  // 柔光缚目: indigo_t[unmovable] puts indigo_buff_01_start on the bound target (reported as 'bind'), not on her
  const m = bind.chars.char_469_indigo.modes.Default_T1;
  assert.deepEqual(m.abilities[0].tbuffs, [['indigo_t[unmovable]', 'indigo_buff_01_start', 'bind', '']]);
  assert.ok(!(m.aura || []).includes('indigo_buff_01_start'));
});

test('playFx: an effect whose files are still loading waits for them and plays then (not dropped); a one-shot gives up after 1.5 s', async () => {
  const { OfxBattle } = await import('../../public/js/render/ofx/battle.js');
  const o = Object.create(OfxBattle.prototype);
  let ready = false;
  const played = [];
  Object.assign(o, { enabled: true, bind: { chars: {} }, pending: [], skills: new Map(), time: 0 });
  o.lib = { docs: new Map(), ready: () => ready, prepare: () => Promise.resolve(true), doc: () => null, load: () => Promise.resolve(null) };
  o.player = { play: (key, n) => { played.push(n); return { stop() {}, update() {} }; } };
  const doc = { key: 'x', prefabs: { x_fx: { fx: { loc: 1 } } } };
  const view = { id: 1, x: 0, y: 0, z: 0, info: {}, alive: true };
  const step = (dt) => { for (const p of o.pending.splice(0)) { p.t -= dt; if (p.t <= 1e-9) p.fn(); else o.pending.push(p); } };
  const g = o.playFx(view, doc, 'x_fx', { def: 'foot' });
  assert.ok(g, 'a handle while it waits');
  step(0.1); step(0.1);
  assert.deepEqual(played, []);
  ready = true;
  step(0.1);
  assert.deepEqual(played, ['x_fx'], 'played once its files are in');
  // a one-shot still not ready after FX_WAIT_ONESHOT is dropped (it would no longer belong to its moment)
  ready = false; played.length = 0;
  o.playFx(view, doc, 'x_fx', { def: 'foot' });
  for (let i = 0; i < 20; i++) step(0.1);
  ready = true;
  for (let i = 0; i < 5; i++) step(0.1);
  assert.deepEqual(played, []);
  // stopped while waiting: never starts
  ready = false;
  const g2 = o.playFx(view, doc, 'x_fx', { def: 'foot', loop: true });
  g2.stop(); ready = true; step(0.1);
  assert.deepEqual(played, []);
});
