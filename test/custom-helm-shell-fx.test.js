// [CUSTOM] (owner's report 2026-11-07: 假想敌：胄's missile was a stand-in) 刺胄之弹 is drawn as the game's effect only
// (EFFECT_BODY: no model — its battle prefab holds an EmptyAnimator): enemy_acstmr_move on it, turned toward its travel,
// enemy_acstmr_explode where it lands; its zone's pulses play enemy_acstmr_explode_range and the hit on the units there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle, EFFECT_BODY } from '../public/js/render/ofx/battle.js';

function fake() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key: 'enemy_9013_acstmk', prefabs: Object.fromEntries(Object.values(EFFECT_BODY.enemy_9016_acstmr).filter((n) => n !== 'enemy_9013_acstmk').map((n) => [n, {}])) };
  Object.assign(o, {
    enabled: true, pending: [], time: 0, _ts: () => 1, _spot: (x, y) => ({ x, y }),
    lib: { doc: () => doc, ready: () => true, load() {}, prepare() {} },
    playFx: (view, d, name, opts) => {
      const it = { opts: {}, dirs: [], setDir(dv) { this.dirs.push(dv); } };
      const g = { view, name, opts, insts: [it], stop() { g.stopped = true; } };
      played.push(g); return g;
    },
  });
  return { o, played };
}

test('the missile: its flight look on it, turned to its travel; its explosion where it goes', () => {
  const { o, played } = fake();
  const m = { id: 9, x: 10, y: 3, alive: true, info: { defId: 'enemy_9016_acstmr' } };
  o.effectBodies([m]);
  assert.equal(played[0].name, 'enemy_acstmr_move');
  assert.equal(m.ofxBody, true);
  m.x = 9.5; m.y = 3.5;
  o.effectBodies([m]);
  assert.deepEqual(played[0].insts[0].dirs.at(-1), [-0.5, 0.5, 0]);
  assert.equal(played[0].insts[0].opts.frame, 'dir');
  m.alive = false;
  o.effectBodies([m]);
  assert.equal(played[0].stopped, true);
  assert.equal(m.ofxBody, false);
  assert.equal(played[1].name, 'enemy_acstmr_explode');
  assert.deepEqual([played[1].view.x, played[1].view.y], [9.5, 3.5]);
});

test('the zone: its range effect once for the pulses\' span, the hit on each unit every pulse', () => {
  const { o, played } = fake();
  const a = { id: 1 }, b = { id: 2 };
  assert.equal(o.helmPulse(5, 6, 10, [a, b]), true);
  assert.equal(o.helmPulse(5, 6, 10, [a]), true);
  assert.deepEqual(played.map((g) => g.name), ['enemy_acstmr_explode_range', 'enemy_acstmr_explode_range_hit', 'enemy_acstmr_explode_range_hit', 'enemy_acstmr_explode_range_hit']);
  assert.equal(o.pending[0].t, 10);
});

test('wired: the frame loop, the pulse and no mortar; the units keep no diamond under it', () => {
  const app = readFileSync(new URL('../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /ofx\.effectBodies\(views\.values\(\)\);/);
  assert.match(app, /e\[1\] === 'shell' && e\[4\]\?\.kind === 'helmShell' && ofx\.enabled\) break;/);
  assert.match(readFileSync(new URL('../public/js/render/units.js', import.meta.url), 'utf8'), /if \(this\.ofxBody\) this\.fallback\.visible = false;/);
});

test('斩胄之剑 / 破胄之锤 at rest (invulnerable) wear the game\'s invincible ribbon; it goes with the flag', async () => {
  const { FLAG_FX } = await import('../public/js/render/ofx/battle.js');
  const { UF } = await import('../shared/constants.js');
  assert.deepEqual(FLAG_FX.enemy_9014_acstma.map((f) => f.name), ['enemy_acstma_invincible', 'enemy_acstma_dizzy_loop']);
  const { o, played } = fake();
  o.statusFx = new Map();
  o._doc = () => ({ key: 'enemy_9014_acstma', prefabs: { enemy_acstma_invincible: {}, enemy_acstma_dizzy_loop: {} } });
  const arm = { id: 4, alive: true, flags: UF.INVULN, info: { defId: 'enemy_9014_acstma' } };
  o.flagFx([arm]); o.flagFx([arm]);
  assert.deepEqual(played.map((g) => [g.name, g.opts.loop]), [['enemy_acstma_invincible', true]]);
  assert.ok(arm.ofxIcons.has('invuln'), 'our invulnerable icon steps aside');
  arm.flags = UF.STUNNED;   // 【瘫痪】
  o.flagFx([arm]);
  assert.equal(played[0].stopped, true);
  assert.equal(played[1].name, 'enemy_acstma_dizzy_loop');
  assert.equal(arm.ofxIcons.has('invuln'), false);
});

test('an arm thrown: its launch, the lock-on on its target tile until it lands', () => {
  const { o, played } = fake();
  o._doc = () => ({ key: 'enemy_9015_acstmb', prefabs: { enemy_acstmb_launch: {}, enemy_acstma_lockon: {} } });
  const arm = { id: 5, alive: true, info: { defId: 'enemy_9015_acstmb' } };
  assert.equal(o.armLaunch(arm, 15, 5), true);
  assert.deepEqual(played.map((g) => g.name), ['enemy_acstmb_launch', 'enemy_acstma_lockon']);
  assert.deepEqual([played[1].view.x, played[1].view.y], [15, 5]);
  arm.alive = false;
  o._updateArmMarks();
  assert.equal(played[1].stopped, true);
});

test('the other enemies whose invincibility the game draws: common_invincible_01 while invulnerable', async () => {
  const { FLAG_FX } = await import('../public/js/render/ofx/battle.js');
  const { UF } = await import('../shared/constants.js');
  for (const k of ['enemy_10098_crhro', 'enemy_1517_xi', 'enemy_1535_wlfmster']) assert.equal(FLAG_FX[k][0].name, 'common_invincible_01', k);
  const { o, played } = fake();
  o.statusFx = new Map();
  o._doc = () => ({ key: 'enemy_1517_xi', prefabs: { common_invincible_01: {} } });
  const xi = { id: 6, alive: true, flags: UF.INVULN, info: { defId: 'enemy_1517_xi' } };
  o.flagFx([xi]);
  assert.deepEqual(played.map((g) => g.name), ['common_invincible_01']);
  assert.ok(xi.ofxIcons.has('invuln'));
});
