// [CUSTOM] (user report 2026-10-24) Official projectile effects the attack / sim names: a projectile's effects on its
// target as it is fired (溯光星源 S3's falling star), 蕾缪安 S3's lock marks and shells, a named effect ('ofx').
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const PROJ = new URL('../../public/assets/ofx/_proj.json', import.meta.url);
const proj = fs.existsSync(PROJ) ? JSON.parse(fs.readFileSync(PROJ)) : null;

function battle(fx = {}) {
  const o = Object.create(OfxBattle.prototype);
  const played = []; let stopped = 0;
  Object.assign(o, { enabled: true, proj, pending: [], time: 0, statusFx: new Map(), marks: new Map(), shells: [], skills: new Map() });
  o.ctx = {};
  const doc = { key: 'x', prefabs: new Proxy({}, { get: (_, n) => (typeof n === 'string' ? { fx: fx[n] || {} } : undefined), has: () => true }) };
  o._doc = () => doc;
  o._rec = () => ({});
  o._docFor = () => doc;
  o.playFx = (view, d, name, c) => { played.push({ at: view.id, x: view.x, name, c }); return { stop() { stopped++; } }; };
  return { o, played, stopped: () => stopped };
}

test('a projectile\'s target-start effects play on the target as it is fired (溯光星源 S3)', { skip: !proj }, () => {
  const { o, played } = battle();
  const pj = o._projOf('projectile_chr_halo2_s3');
  assert.deepEqual(pj.tstarts, ['halo2_skill_03_trail_01']);
  assert.equal(o._targetStart({ id: 1 }, { id: 9 }, {}, pj), 1);
  assert.deepEqual(played.map((p) => [p.at, p.name]), [[9, 'halo2_skill_03_trail_01']]);
});

test('蕾缪安 S3: lock beam + crosshair once, the ground mark held until her skill ends; shell, then its hit at the impact', { skip: !proj }, () => {
  const { o, played, stopped } = battle();
  const src = { id: 1 }, tgt = { id: 9, x: 3, y: 4 };
  assert.ok(o.lockOn(src, tgt, { proj: 'projectile_chr_lemuen_s3_aim', fx: ['lemuen_skill_03_crosshair_01'] }));
  assert.deepEqual(played.map((p) => p.name), ['lemuen_skill_03_trail_01', 'lemuen_skill_03_crosshair_01', 'lemuen_skill_03_crosshair_range']);
  assert.equal(played[2].c.hold, true);
  assert.equal(played[2].c.loop, true);
  o.skill(src, false);
  assert.equal(stopped(), 1, 'the mark ends with the skill');
  played.length = 0;
  assert.ok(o.shell(src, 3.1, 4.2, { proj: 'projectile_chr_lemuen_s3_attack' }));
  assert.deepEqual(played.map((p) => [p.name, p.x]), [['lemuen_skill_03_trail_02', 3.1]]);
  assert.equal(o.landed({ id: 2 }, 3.1, 4.2), false, 'another shooter\'s impact');
  assert.ok(o.landed(src, 3.1, 4.2));
  assert.deepEqual(played.map((p) => p.name).slice(-1), ['lemuen_skill_03_hit_01']);
  assert.equal(o.landed(src, 3.1, 4.2), false, 'once');
  assert.ok(o.named(src, 'lemuen_skill_03_start_01'));
});
