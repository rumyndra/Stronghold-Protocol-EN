// [CUSTOM 2026-11-27] (owner: "audit kjera her drone missing") 耶拉's token: outside S2 her Default mode's funnel ability has
// no _idleEffect, its look is the effect-only buff kjera_effect → kjera_token_default (docs/design/vfx-format.md, the funnel
// table) — funnelLooks took only effects named drone / funnel (至简's), so she showed no token. The funnel shot of such a mode
// (kjera_token_attack_start_01 on the token, projectile_chr_kjera_funnel from SPECIAL_0) flies with her attack, and the
// token stays home when the drone's hit lands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { funnelLooks, OfxBattle } from '../../public/js/render/ofx/battle.js';

const B = JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));

test('funnelLooks: the effect-only buff of a funnel shot mode is its look (耶拉 / 洛洛 / 澄闪 / 至简); skill modes with idles → none', () => {
  const kj = B.chars?.char_4013_kjera;
  if (kj) {
    assert.deepEqual(funnelLooks(kj.modes.Default), ['kjera_token_default']);
    assert.deepEqual(funnelLooks(kj.modes.S2), [], 'S2: Funnel_0 / Funnel_1 have their own idles');
  }
  if (B.chars?.char_4040_rockr) assert.deepEqual(funnelLooks(B.chars.char_4040_rockr.modes.Default), ['rockr_token_01']);
  if (B.chars?.char_377_gdglow) assert.deepEqual(funnelLooks(B.chars.char_377_gdglow.modes.Default), ['gdglow_token_01']);
  if (B.chars?.char_4054_malist) assert.deepEqual(funnelLooks(B.chars.char_4054_malist.modes.Default), ['malist_drone']);
  if (B.chars?.char_1038_whitw2) for (const m of Object.values(B.chars.char_1038_whitw2.modes)) assert.deepEqual(funnelLooks(m), [], 'no look buff in 荒芜拉普兰德\'s modes');
  // synthetic: an effect key ([effect] / _effect) counts, another buff of the mode does not
  const mode = { abilities: [{ proj: 'projectile_chr_x_funnel' }], buffs: [['x_effect', 'x_token_default'], ['x_tr', ''], ['x_heal', 'x_heal_01']] };
  assert.deepEqual(funnelLooks(mode), ['x_token_default']);
});

/** A stand-in OfxBattle `this` for the funnel-shot / drone-hit methods (no GL). */
function fakeOfx(log) {
  const doc = { key: 'kjera', prefabs: { kjera_token_default: { fx: { mp: 5 } }, kjera_token_attack_trail_01: { fx: {} }, kjera_token_hit_01: { fx: {} } } };
  const rec = B.chars?.char_4013_kjera || {
    modes: { Default: { abilities: [{ name: 'Attack', proj: 'projectile_chr_kjera' },
      { name: 'Funnel', proj: 'projectile_chr_kjera_funnel', cast: [[0, ['kjera_token_attack_start_01'], 2, 3, 0]] }],
    buffs: [['kjera_effect', 'kjera_token_default']] } },
  };
  const o = Object.create(OfxBattle.prototype);
  Object.assign(o, {
    enabled: true, time: 1, droneSeq: new Map(), turns: new Map(), funnels: new Map(), skills: new Map(),
    _docFor: (name, own) => (own?.prefabs?.[name] ? own : null),
    _projOf: (k) => ({ projectile_chr_kjera_funnel: { hit: 'kjera_token_hit_01', main: 'kjera_token_attack_trail_01', mv: [10, 0, 0.25, 1, 0] } })[k] || null,
    _casts: (src, tgt, d, ab, phase) => { log.push(['cast', ab.name, phase]); return 1; },
    _launch: (src, tgt, kind, d, name, reached, mv, arc, mount) => { log.push(['launch', name, mount]); return true; },
    _rec: () => rec, _doc: () => doc, _mode: (r) => r.modes.Default,
    playFx: (v, d, name) => { log.push(['fx', name]); return { insts: [], stopped: false }; },
  });
  return { o, doc, rec };
}

test('_funnelShot: 耶拉\'s Default funnel shot — the token\'s cast, then projectile_chr_kjera_funnel from SPECIAL_0 (sp0)', () => {
  const log = [];
  const { o, doc, rec } = fakeOfx(log);
  const src = { id: 1, x: 3, y: 10, info: { kind: 'op' } }, tgt = { id: 2, x: 5, y: 10 };
  assert.equal(o._funnelShot(src, tgt, 'bolt', doc, rec.modes.Default), true);
  assert.deepEqual(log, [['cast', 'Funnel', 'swing'], ['launch', 'kjera_token_attack_trail_01', 'sp0']]);
  log.length = 0;
  if (rec.modes.S2) assert.equal(o._funnelShot(src, tgt, 'bolt', doc, rec.modes.S2), false, 'S2: her released tokens hit on their own (droneHit)');
  assert.equal(o._funnelShot(src, null, 'bolt', doc, rec.modes.Default), false);
  assert.deepEqual(log, []);
});

test('droneHit: a passive look (kjera_token_default) stays home while its hit plays on the target', () => {
  const log = [];
  const { o } = fakeOfx(log);
  const src = { id: 1, x: 3, y: 10 }, tgt = { id: 2, x: 5, y: 10 };
  const slot = { ab: { idle: ['kjera_token_default'] }, inst: { stop() { log.push(['stop']); } }, away: null, awayAt: 0, look: true };
  o.funnels.set(1, { view: src, mode: null, slots: [slot] });
  assert.equal(o.droneHit(tgt, src), true);
  assert.deepEqual(log, [['fx', 'kjera_token_hit_01']]);
  assert.equal(slot.away, null, 'not sent away');
  assert.ok(slot.inst, 'its loop keeps running');
});
