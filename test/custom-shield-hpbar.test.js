// [CUSTOM] (owner's request 2026-11-06, as the game) a 护盾 is drawn inside the HP bar, not as an icon: the official bar
// (UIHudCharHpSlider.UpdatePlugin) shows hp + shield over maxHp + shield — the green hp / (maxHp + shield), the shield
// right after it. Sim: b.snap `shield` [[id, hp]] (snapshot.js shieldView, the live sum of the buffs' shields); client:
// render/interp.js → sample().shield → UnitView.shieldBar. Shield-named statuses get no icon (style.js statusIconKey).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi, fakeViewCtx } from './render/fakepixi.js';
import { presetCamera } from '../public/js/render/projection.js';
import { SnapshotBuffer, normalizeSnapshot } from '../public/js/render/interp.js';
import { statusIconKey } from '../public/js/render/style.js';
import { shieldView } from '../server/sim/snapshot.js';

let fake, UnitView, COLORS;
before(async () => {
  fake = installFakePixi();
  ({ UnitView } = await import('../public/js/render/units.js'));
  ({ COLORS } = await import('../public/js/render/style.js'));
});
after(() => fake.restore());

const cam = () => presetCamera('normal', { width: 1280, height: 720 });
const tuple = (id, hp = 1000) => [id, 5, 10, hp, 1000, 0, 0, 0, 0];
const sample = (o = {}) => ({ x: 5, y: 10, hp: 1000, maxHp: 1000, sp: 0, spMax: 0, flags: 0, anim: 0, vx: 0, vy: 0, ...o });
const frames = (v) => { for (let i = 0; i < 3; i++) v.update(0.02, cam(), i * 0.02); };

test('sim: shieldView sums the live shields, rounded up; none ⇒ null', () => {
  assert.equal(shieldView({ buffs: [] }), null);
  assert.equal(shieldView({ buffs: [{ shield: 0 }, { mods: {} }] }), null);
  assert.equal(shieldView({ buffs: [{ shield: 120.2 }, { shield: 30 }] }), 151);
});

test('interp: b.snap shield is sampled per unit (malformed entries dropped), 0 when absent', () => {
  const n = normalizeSnapshot({ t: 0, units: [tuple(1), tuple(2)], shield: [[1, 300], [2, -1], [3, 50], [2, 'x']] });
  assert.deepEqual([...n.shield], [[1, 300]]);
  const b = new SnapshotBuffer();
  b.push({ t: 0, units: [tuple(1)], shield: [[1, 300]] });
  b.push({ t: 1, units: [tuple(1)] });
  assert.equal(b.sample(0).get(1).shield, 300);
  assert.equal(b.sample(1).get(1).shield, 0);
});

test('HUD: hp + shield over maxHp + shield — the green shrinks, the shield follows it, gone with the shield', () => {
  const v = new UnitView(fakeViewCtx(fake.P, { cam }), { id: 1, side: 'ally', kind: 'op', defId: 'char_x', tier: 3, x: 5, y: 10, maxHp: 1000, dir: 'RIGHT' });
  try {
    v.sync(sample({ hp: 600 }), 0); frames(v);
    const bw = v.hpBg.width - 2;
    assert.equal(v.shieldBar.visible, false);
    assert.ok(Math.abs(v.hpFill.width - bw * 0.6) < 1e-9);
    v.sync(sample({ hp: 600, shield: 1000 }), 0); frames(v);
    assert.equal(v.shieldBar.visible, true);
    assert.equal(v.shieldBar.tint, COLORS.shield);
    assert.ok(Math.abs(v.hpFill.width - bw * 600 / 2000) < 1e-9, 'green: hp / (maxHp + shield)');
    assert.ok(Math.abs(v.shieldBar.width - bw * 1000 / 2000) < 1e-9, 'shield: shield / (maxHp + shield)');
    assert.ok(Math.abs(v.shieldBar.position.x - (v.hpFill.position.x + v.hpFill.width)) < 1e-9, 'right after the HP');
    assert.equal(v.shieldBar.position.y, v.hpFill.position.y);
    assert.equal(v.shieldBar.height, v.hpFill.height, 'inside the bar, its full height');
    v.sync(sample({ hp: 600 }), 0); frames(v);
    assert.equal(v.shieldBar.visible, false);
  } finally { v.destroy(); }
});

test('no status icon for a shield; other icons unchanged', () => {
  for (const k of ['shield', 'angel2:barrier', 'shining:barrier', 'papyrs:shield', 'ab:xiShield_a', 'ab:xiShield_c', 'nasti:s2shield']) assert.equal(statusIconKey(k), null, k);
  assert.equal(statusIconKey('stun'), 'stun');
  assert.equal(statusIconKey('invulnerable'), 'invuln');
  assert.equal(statusIconKey('ab:resistUp'), 'shield', 'a RES buff keeps its glyph');
});
