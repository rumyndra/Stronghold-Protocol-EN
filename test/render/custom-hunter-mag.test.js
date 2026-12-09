// [CUSTOM] (owner's report 2026-11-03) a 猎手's magazine (b.snap `mag`) reaches the view and draws its bullet bar.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { normalizeSnapshot } from '../../public/js/render/interp.js';

let fake, UnitView;
before(async () => { fake = installFakePixi(); ({ UnitView } = await import('../../public/js/render/units.js')); });
after(() => fake.restore());
const cam = () => presetCamera('normal', { width: 1280, height: 720 });

test('mag parsed and drawn: lit width = left / held of the bar', () => {
  const n = normalizeSnapshot({ t: 1, units: [[1, 4, 10, 100, 100, 0, 10, 0, 0]], mag: [[1, 3, 8], [1, 9, 8]] });
  assert.deepEqual(n.mag.get(1), [3, 8]);
  const v = new UnitView(fakeViewCtx(fake.P, { cam }), { id: 1, side: 'ally', kind: 'chess', defId: 'char_4211_snhunt', tier: 3, x: 4, y: 10, maxHp: 100, dir: 'RIGHT' });
  v.sync({ x: 4, y: 10, hp: 100, maxHp: 100, sp: 0, spMax: 10, flags: 0, anim: 0, vx: 0, vy: 0, mag: [3, 8] }, 1);
  for (let i = 0; i < 3; i++) v.update(1 / 60, cam(), i / 60);
  // (2026-11-04) the game's vertical battery at the HP bar's right end: one cell per round from the bottom, the 3 left lit
  const r = v._magBar;
  assert.ok(r && r.root.visible);
  const cells = r.cells.filter((c) => c.visible);
  assert.equal(cells.length, 8);
  assert.deepEqual(cells.map((c) => c.alpha), [0.6, 0.6, 0.6, 0.58, 0.58, 0.58, 0.58, 0.58]);
  assert.ok(cells[0].y > cells[7].y, 'stacked from the bottom');
  assert.ok(r.frame.height > r.frame.width, 'vertical');
  assert.ok(r.frame.x > v.hpBg.x + v.hpBg.width / 2, 'right of the HP bar centre');
  v.sync({ x: 4, y: 10, hp: 100, maxHp: 100, sp: 0, spMax: 10, flags: 0, anim: 0, vx: 0, vy: 0, mag: null }, 2);
  v.update(1 / 60, cam(), 1);
  assert.equal(r.root.visible, false);
  v.destroy();
});

test('(2026-11-04) a round added plays the battery flash (common_hunter_bullet_01); the reload flag reaches the actor', () => {
  const n = normalizeSnapshot({ t: 1, units: [[1, 4, 10, 100, 100, 0, 10, 0, 0]], mag: [[1, 3, 8, 1]] });
  assert.deepEqual(n.mag.get(1), [3, 8, 1], 'the 4th field: reloading');
  const v = new UnitView(fakeViewCtx(fake.P, { cam }), { id: 1, side: 'ally', kind: 'chess', defId: 'char_4211_snhunt', tier: 3, x: 4, y: 10, maxHp: 100, dir: 'RIGHT' });
  const calls = [];
  v.actor = new Proxy({ setReload: (on, full) => calls.push([on, full]) }, { get: (o, k) => (k in o ? o[k] : () => {}) });
  const at = (mag, i) => { v.sync({ x: 4, y: 10, hp: 100, maxHp: 100, sp: 0, spMax: 10, flags: 0, anim: 0, vx: 0, vy: 0, mag }, i); };
  at([3, 8, 1], 1);
  at([4, 8, 1], 2);
  assert.ok(v._magFlash, 'flash on the added round');
  at([8, 8], 3);
  assert.deepEqual(calls, [[true, false], [false, true]], 'reload on, then off with a full magazine (Reload_End)');
  v.actor = null;
  v.destroy();
});

// [CUSTOM] (owner's report 2026-11-05: 雪猎 looped her reload at a full magazine) a Reload_Loop queued after an attack's
// end clip (the resting clip then) still closes when the reload stops
test('reload off closes a Reload_Loop queued behind an attack end clip', async () => {
  const { SpineActor } = await import('../../public/js/render/spine.js');
  const plays = [];
  const a = Object.create(SpineActor.prototype);
  const names = new Set(['Idle', 'Attack_End', 'Reload_Begin', 'Reload_Loop', 'Reload_End', 'Reload_Break']);
  Object.assign(a, {
    names, mode: 'base', dead: false, reloading: true, current: 'Attack_End', roles: { idle: 'Idle' }, base: 'idle', skillOn: false,
    spine: { state: { tracks: [{ animation: { name: 'Attack_End' }, next: { animation: { name: 'Reload_Loop' } } }] } },
    has: (n) => names.has(n),
    _play(n) { plays.push(['play', n]); this.current = n; return true; },
    _queue(n) { plays.push(['queue', n]); return true; },
    _baseName() { return 'Idle'; },
  });
  a.setReload(false, true);
  assert.deepEqual(plays, [['play', 'Reload_End'], ['queue', 'Idle']]);
});
