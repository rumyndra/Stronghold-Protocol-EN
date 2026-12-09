// [CUSTOM] (owner's report 2026-11-08: "civilight eterna orbs are not showing … I see a smudgy white thing, this thing orbits
// around her even after death. the real orbs should be ball shapes orbiting around her when she's alive, and gone when
// she dies") 魔王's 「微尘」 are her talent mote's flying body (projectile_chr_cetsyr_talent → cetsyr_trail_01), one per
// mote, circling her while she lives (ofx/battle.js moteFx); none once she is down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle, MOTE_FX } from '../public/js/render/ofx/battle.js';

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key: 'cetsyr', prefabs: { cetsyr_trail_01: {} } };
  Object.assign(o, {
    enabled: true, time: 0,
    lib: { doc: () => doc, ready: () => true, load() {}, prepare() {} },
    playFx: (view, d, name, opts) => { const it = { opts: {} }; const g = { name, opts, insts: [it], stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}

test('one official mote ball per mote, circling her; they go when she is down', () => {
  assert.deepEqual(MOTE_FX, { doc: 'cetsyr', name: 'cetsyr_trail_01' });
  const { o, played } = fake();
  const v = { id: 1, alive: true, motes: { n: 3, wide: 0 } };
  o.moteFx([v]);
  assert.equal(played.length, 3);
  assert.ok(played.every((g) => g.name === 'cetsyr_trail_01' && g.opts.loop && g.opts.track));
  const r0 = played.map((g) => Math.hypot(g.insts[0].opts.dx, g.insts[0].opts.dy));
  assert.ok(r0.every((r) => Math.abs(r - 1.15) < 1e-9), 'on the 1.15-tile orbit');
  const a0 = played[0].insts[0].opts.dx;
  o.time = 3; o.moteFx([v]);
  assert.ok(Math.abs(played[0].insts[0].opts.dx - a0) > 0.5, 'turning');
  v.motes = { n: 2, wide: 1 }; o.moteFx([v]);
  assert.equal(played.filter((g) => !g.stopped).length, 2, 'one used up: one fewer');
  assert.ok(Math.abs(Math.hypot(played[0].insts[0].opts.dx, played[0].insts[0].opts.dy) - 2) < 1e-9, 'S2: the wide orbit');
  v.alive = false; o.moteFx([v]);
  assert.equal(played.filter((g) => !g.stopped).length, 0, 'down: none');
});

test('the frame loop drives it; the moiré ring is no longer drawn', () => {
  const app = readFileSync(new URL('../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /ofx\.moteFx\(views\.values\(\)\);/);
  const units = readFileSync(new URL('../public/js/render/units.js', import.meta.url), 'utf8');
  assert.match(units, /_syncMotes\(dt\) \{[\s\S]{0,600}const st = null;/);
});
