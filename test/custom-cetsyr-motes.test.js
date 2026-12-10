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
    enabled: true, time: 0, ctx: {},
    lib: { doc: () => doc, ready: () => true, load() {}, prepare() {} },
    playFx: (view, d, name, opts) => { const it = { opts: {} }; const g = { name, opts, insts: [it], stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}

test('one official mote ball per mote, circling her; they go when she is down', () => {
  assert.deepEqual(MOTE_FX, { doc: 'cetsyr', name: 'cetsyr_trail_01',
    bySkill: { 2: 'cetsyr_skill_02_trail_01', 3: 'cetsyr_skill_03_trail_01' } });
  const { o, played } = fake();
  const v = { id: 1, alive: true, motes: { n: 3, wide: 0 } };
  o.moteFx([v]);
  assert.equal(played.length, 3);
  assert.ok(played.every((g) => g.name === 'cetsyr_trail_01' && g.opts.loop && g.opts.track));
  const r0 = played.map((g) => Math.hypot(g.insts[0].opts.dx, g.insts[0].opts.dy));
  assert.ok(r0.every((r) => Math.abs(r - 1.15) < 1e-9), 'on the 1.15-tile orbit');
  const a0 = played[0].insts[0].opts.dx;
  o.time = 3; o.gtime = 3; o.moteFx([v]);
  assert.ok(Math.abs(played[0].insts[0].opts.dx - a0) > 0.5, 'turning');
  v.motes = { n: 2, wide: 1 }; o.moteFx([v]);
  assert.equal(played.filter((g) => !g.stopped).length, 2, 'one used up: one fewer');
  const live = played.filter((g) => !g.stopped)[0];
  assert.ok(Math.abs(Math.hypot(live.insts[0].opts.dx, live.insts[0].opts.dy) - 2) < 1e-9, 'S2: the wide orbit');
  v.alive = false; o.moteFx([v]);
  assert.equal(played.filter((g) => !g.stopped).length, 0, 'down: none');
});

test('the frame loop drives it; the moiré ring is no longer drawn', () => {
  const app = readFileSync(new URL('../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /ofx\.moteFx\(views\.values\(\)\);/);
  const units = readFileSync(new URL('../public/js/render/units.js', import.meta.url), 'utf8');
  assert.match(units, /_syncMotes\(dt\) \{[\s\S]{0,600}const st = null;/);
});

// [CUSTOM 2026-12-10] (owner: "ours still uses default outfit's orbs during s3") the running skill's mote, from her own
// (outfit) document; back to the talent's own ball once the skill ends
test('the running skill picks its mote, through her outfit document', () => {
  const { o, played } = fake();
  const own = { key: 'cetsyr@x', prefabs: { cetsyr_trail_01: {}, cetsyr_skill_03_trail_01: {} } };
  o._doc = () => own;
  o.skills = new Map();
  const v = { id: 1, alive: true, motes: { n: 2, wide: 0 } };
  o.moteFx([v]);
  assert.ok(played.every((g) => g.name === 'cetsyr_trail_01'));
  o.skills.set(1, { num: 3 }); o.moteFx([v]);
  const s3 = played.filter((g) => !g.stopped);
  assert.equal(s3.length, 2);
  assert.ok(s3.every((g) => g.name === 'cetsyr_skill_03_trail_01'), 'S3: its own ball');
  o.skills.delete(1); o.moteFx([v]);
  assert.ok(played.filter((g) => !g.stopped).every((g) => g.name === 'cetsyr_trail_01'), 'skill over: the talent ball');
});

// [CUSTOM 2026-12-10] (owner: "outfit orbits spin, the same side always faces her, like the moon orbits the earth") each
// orb turned to its travel along the ring (frame 'dir', the tangent the angle grows along)
test('each orb flies turned along her ring', () => {
  const { o, played } = fake();
  const v = { id: 1, alive: true, motes: { n: 3, wide: 0 } };
  const _play = o.playFx;
  o.playFx = (...a) => { const g = _play(...a); g.insts[0].setDir = (d) => { g.insts[0].dir = d; }; return g; };
  o.moteFx([v]);
  for (const g of played) {
    const it = g.insts[0];
    assert.equal(it.opts.frame, 'dir');
    assert.ok(Math.abs(it.dir[0] * it.opts.dx + it.dir[1] * it.opts.dy) < 1e-9, 'along the ring');
    assert.ok(it.opts.dx * it.dir[1] - it.opts.dy * it.dir[0] > 0, 'the way the angle grows');
  }
});
