// test/render/custom-spine-event-sfx.test.js — [CUSTOM] (owner's report 2026-11-14: 杰斯顿·威廉姆斯's revive was silent)
// an enemy clip's OnPlayAudio Spine events ring the game's battle.ON_SPINE_EVENT_TRIGGER.<enemy>.<event> banks: 杰斯顿's
// C1_Die (stone_gather / sword_in / reborn_bomb), “自在”'s Revive_01 (xi_reborn), the 胄 trio's Revive (revive_start_*) …
// (render/spine.js SpineActor.onEvent → render/units.js → audio.js spineEventSfx; tools/assets/unitsfx.py SPINE_EV).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';
import { AudioManager } from '../../public/js/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SFX = JSON.parse(readFileSync(path.join(ROOT, 'public/assets/audio/_unitsfx.json'), 'utf8'));

let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());

test('the official table carries the revive banks of 杰斯顿 / 自在 / the 胄 trio', () => {
  const n = SFX.named;
  const url = (k) => n[`battle.ON_SPINE_EVENT_TRIGGER.${k}`]?.[0]?.[0];
  assert.equal(url('enemy_1516_jakill.stone_gather'), '/assets/audio/sfx/enemy/e_imp/e_imp_rockthrow.mp3');
  assert.equal(url('enemy_1516_jakill.sword_in'), '/assets/audio/sfx/enemy/e_skill/e_skill_hugeaxe_hit.mp3');
  assert.equal(url('enemy_1516_jakill.reborn_bomb'), '/assets/audio/sfx/enemy/e_imp/e_imp_explo.mp3');
  assert.equal(url('enemy_1517_xi.xi_reborn'), '/assets/audio/sfx/enemy/e_skill/e_skill_dragondeath.mp3');
  assert.equal(url('enemy_9013_acstmk.revive_start_mk_1'), '/assets/audio/sfx/enemy/e_atk/e_atk_lrgstchsmb_4_u.mp3');
});

test('an OnPlayAudio event is forwarded with its string; other events are not', () => {
  let listener = null;
  const data = { animations: [{ name: 'C1_Die' }, { name: 'Idle' }] };
  const P = globalThis.PIXI, Orig = P.spine.Spine;
  P.spine.Spine = class extends Orig { constructor(d) { super(d); this.state.addListener = (l) => { listener = l; }; } };
  try {
    const b = new SpineActor(data, { anims: { idle: 'Idle' }, animations: { C1_Die: 4, Idle: 1 } });
    const got = [];
    b.onEvent = (n, clip) => got.push([n, clip]);
    const tr = { animation: { name: 'C1_Die' } };
    listener.event(tr, { data: { name: 'OnPlayAudio', stringValue: '' }, stringValue: 'stone_gather' });
    listener.event(tr, { data: { name: 'OnAttack', stringValue: '' }, stringValue: '' });
    listener.event(tr, { data: { name: 'OnPlayAudio', stringValue: 'emit' }, stringValue: '' });
    listener.event(tr, { data: { name: 'OnPlayAudio', stringValue: '' }, stringValue: '' });
    assert.deepEqual(got, [['stone_gather', 'C1_Die'], ['emit', 'C1_Die']]);
  } finally { P.spine.Spine = Orig; }
});

test('spineEventSfx plays the enemy event bank', () => {
  const m = new AudioManager({ getManifest: () => ({}), random: () => 0.5 });
  m.ctx = {};
  m.namedBanks = SFX.named;
  const played = [];
  m._play = (url) => played.push(url);
  assert.equal(m.spineEventSfx('enemy_1516_jakill', 'reborn_bomb'), true);
  assert.equal(m.spineEventSfx('enemy_1516_jakill', 'nothing'), false);
  assert.deepEqual(played, ['/assets/audio/sfx/enemy/e_imp/e_imp_explo.mp3']);
});
