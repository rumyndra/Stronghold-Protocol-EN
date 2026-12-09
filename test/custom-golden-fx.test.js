// [CUSTOM] (owner's report 2026-11-07) Elite pieces wear the game's elite shimmer in preparation (battle_misc_table
// effectConfig.goldenEffectId = trap_acgarm_buff_loop_01): on prep views only, on the field and the bench, never in battle;
// our own gold glow steps aside while it plays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle, GOLDEN_FX } from '../public/js/render/ofx/battle.js';

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key: 'trap', prefabs: { [GOLDEN_FX.name]: {} } };
  Object.assign(o, {
    enabled: true, statusFx: new Map(),
    lib: { doc: () => doc, ready: () => true, load() {}, prepare() {} },
    playFx: (view, d, name, opts) => { const g = { view, doc: d.key, name, opts, stop() { g.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}

test('looped on elite prep pieces only, once; stops when the piece is no longer one', () => {
  const { o, played } = fake();
  const elite = { id: 'p:1', prep: true, golden: true, alive: true };
  const plain = { id: 'p:2', prep: true, golden: false, alive: true };
  const fighting = { id: 7, prep: false, golden: true, alive: true };
  o.goldenFx([elite, plain, fighting]);
  o.goldenFx([elite, plain, fighting]);
  assert.deepEqual(played.map((g) => [g.view.id, g.doc, g.name, g.opts.loop]), [['p:1', 'trap', 'trap_acgarm_buff_loop_01', true]]);
  assert.equal(elite.ofxGolden, true);
  elite.destroyed = true;
  o.goldenFx([elite]);
  assert.equal(played[0].stopped, true);
  assert.equal(elite.ofxGolden, false);
});

test('the frame loop drives it and our glow yields to it', () => {
  assert.match(readFileSync(new URL('../public/js/render/app.js', import.meta.url), 'utf8'), /ofx\.goldenFx\(views\.values\(\)\);/);
  assert.match(readFileSync(new URL('../public/js/render/units.js', import.meta.url), 'utf8'), /this\.aura\.visible = !this\.ofxGolden;/);
});

// [CUSTOM] (owner's decision 2026-11-22) the elite shimmer stays on its piece: drawn in the model's plane (`planar`, every
// node's depth dropped) — the prefab's 0.43-tile step towards the camera made it drift outwards near the screen edges
test('the elite shimmer is drawn planar: no drift from the screen centre', async () => {
  const fs = await import('node:fs');
  const b = fs.readFileSync(new URL('../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  const p = fs.readFileSync(new URL('../public/js/render/ofx/player.js', import.meta.url), 'utf8');
  assert.ok(b.includes("{ def: 'foot', loop: true, atFeet: true, planar: true }"));
  assert.ok(b.includes('if (c.planar) o.planar = true;'));
  assert.ok(p.includes('opts.planar ? [n.t[0], n.t[1], 0]'));
});

// [CUSTOM 2026-11-30] (owner: "for equipment, theres an elite effect like operators, use that") an elite item on the bench
// wears the same shimmer: its ItemView carries `prep` and `golden`
test('an elite bench item gets the elite shimmer too', () => {
  const { o, played } = fake();
  const item = { id: 'i:1', prep: true, golden: true, isEnemy: false, alive: true, info: { kind: 'item' } };
  o.goldenFx([item]);
  assert.deepEqual(played.map((g) => g.view.id), ['i:1']);
  const units = readFileSync(new URL('../public/js/render/units.js', import.meta.url), 'utf8');
  // ([CUSTOM 2026-12-01] owner: "put back the border … a different color" — the plain plate, ELITE_ITEM_COLOR; the shimmer stays)
  assert.match(units, /this\.golden = !!info\.golden; this\.prep = true; this\.isEnemy = false;\n\s+this\._eo = undefined;/);
});
