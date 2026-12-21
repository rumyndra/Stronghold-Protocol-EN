// [CUSTOM] (owner's report 2026-11-14) 萨卡兹大剑手 / 组长's consecutive attacks: the Combat clip its 'swing' names
// (Attack_NoPre after the first draw, holding Attack_Idle) stays the clip at the attack's strike ('atk') — the default
// Attack replaced it there, so it drew the sword again every time and went back to Idle.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';

let fake, UnitView;
before(async () => { fake = installFakePixi(); ({ UnitView } = await import('../../public/js/render/units.js')); });
after(() => fake.restore());

test('the swing\'s Combat clip is kept for its strike, once', () => {
  const cam = () => presetCamera('normal', { width: 1280, height: 720 });
  const v = new UnitView(fakeViewCtx(fake.P, { cam }), { id: 3, side: 'enemy', kind: 'enemy', defId: 'enemy_1010_demon', x: 5, y: 5, maxHp: 1000, dir: 'LEFT' });
  try {
    const clip = { begin: null, loop: 'Attack_NoPre', end: 'Attack_Idle', holds: true };
    v.combatStrike = { clip, t: 10, lead: 0.5 };
    assert.equal(v._combatStrike(10.4), clip, 'before its strike');
    assert.equal(v._combatStrike(10.5, true), clip, 'at its strike');
    assert.equal(v._combatStrike(10.6), null, 'used once');
    v.combatStrike = { clip, t: 10, lead: 0.5 };
    assert.equal(v._combatStrike(11.2), null, 'stale after its strike');
  } finally { v.destroy(); }
});

test('app.js keeps the clip on the view and onAttack takes it', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes('src.combatStrike = { clip, t: now, lead: Number(e[3]) || 0 };'));
  const u = readFileSync(new URL('../../public/js/render/units.js', import.meta.url), 'utf8');
  // ([CUSTOM 2026-12-21] a ranged attack's shooting clip — _shotStrike, 号角's Attack_B — sits between the melee and the Combat clip)
  assert.ok(u.includes('this._takeStrike(now) || this._meleeStrike(kind) || this._shotStrike(kind) || this._combatStrike(now, true)'));
  assert.ok(u.includes('this._strikeClip(castSlot) || this._meleeStrike(kind) || this._shotStrike(kind) || this.combatStrike?.clip || null'), 'windUp keeps it too');
});
