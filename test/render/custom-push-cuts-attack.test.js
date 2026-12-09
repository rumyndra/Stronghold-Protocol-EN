// [CUSTOM] (owner's report 2026-11-15) a push / pull (失衡) cuts an enemy's attack: the slide starts → its attack clip stops
// (render/units.js slideTo → SpineActor.cutAttack; the sim's battle/displacement.js _cutAttackStand).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';

let fake, UnitView, SpineActor;
before(async () => {
  fake = installFakePixi();
  ({ UnitView } = await import('../../public/js/render/units.js'));
  ({ SpineActor } = await import('../../public/js/render/spine.js'));
});
after(() => fake.restore());

const cam = () => presetCamera('prep', { width: 1280, height: 720 });
const tick = () => new Promise((r) => setImmediate(r));
const store = () => ({ picture: () => null, image: async () => null, spineEntry: () => null, spine: { acquire: async () => null, release() {} } });

test('an enemy pushed mid-swing: its attack clip is cut as it starts to slide', async () => {
  const v = new UnitView(fakeViewCtx(fake.P, { assets: store(), cam }), { id: 1, side: 'enemy', kind: 'enemy', defId: 'enemy_1007_slime', x: 5, y: 12, maxHp: 100 }, {});
  await tick();
  let cut = 0;
  v.actor = { cutAttack: () => { cut++; return true; } };
  v.slideTo(7, 12, { dur: 0.8 });
  assert.equal(cut, 1);
  v.actor = null;
});

test('SpineActor.cutAttack: attack mode → base, the resting clip plays', () => {
  const played = [];
  const a = Object.create(SpineActor.prototype);
  Object.assign(a, { dead: false, mode: 'attack', wound: true, windUntil: 3, clock: 1, attackUntil: 5, strike: {} });
  a._baseName = () => 'Idle';
  a._play = (n) => played.push(n);
  assert.equal(a.cutAttack(), true);
  assert.equal(a.mode, 'base');
  assert.equal(a.windUntil, null);
  assert.deepEqual(played, ['Idle']);
  a.mode = 'stun';
  assert.equal(a.cutAttack(), false, 'only an attack is cut');
});
