// [CUSTOM 2026-11-27] (owner: "fix the side bugs you found" — the 雪猎 audit's finding) 莱伊's battle sounds, from a real
// sim battle (her 自选 kit, op-ray.js) fed through the client's audio manager with the shipped manifest (data/assets.json)
// and official table (public/assets/audio/_unitsfx.json). Her abilities sign their banks by their place (attack.<mode>.<n>,
// tools/assets/unitsfx.py PLACE_SIGNED): her normal attack is the shot ON_ABILITY_ON …attack.0.1 (p_atk_sndshotgun_n) and
// its impact (ON_PROJECTILE_HIT.projectile_chr_ray → p_imp_sndshotgun_n) — not the manifest's attack, her reload's
// ON_ABILITY_START …attack.0.3 (p_atk_sndshotgun_nreload), rung at every shot before. S2 shoots attack.1.1 (…_h), S3 its
// S3_Attack mode's attack.4.1 (…_s).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AudioManager } from '../../public/js/audio.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { TICK } from '../../server/sim/constants.js';

const ID = 'char_4117_ray';
const manifest = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
const table = JSON.parse(readFileSync(new URL('../../public/assets/audio/_unitsfx.json', import.meta.url), 'utf8'));
const file = (u) => String(u).split('/').pop();

/** A battle of hers (自选 tier-6 slot) on a still dummy, every tick's events through the audio manager → [game s, file]. */
function run(skillIndex, secs, cast = true) {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60, flags: { dpPerSec: 0 },
    units: [{ uid: 1, diy: { slot: 6, charId: ID, skillIndex, uniEquipId: null }, row: 9, col: 3, dir: 'RIGHT' }],
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e8, atk: 0, speed: 0.0001, def: 0, res: 0 }) } },
    enemies: [{ key: 'dummy', pos: [9, 6] }],
  });
  const a = new AudioManager({ win: null, getManifest: () => manifest, random: () => 0.5 });
  a.ctx = {};
  a.official = table.chars;
  a.namedBanks = table.named;
  a._bankOf = () => null;
  a.voice = () => false;
  let gt = 0, castAt = null;
  h.b.on('skillStart', (c) => { if (c.unit === h.unit(1) && castAt == null) castAt = h.b.time; });
  const played = [];
  a._play = (url) => { played.push([gt, file(url)]); };
  const perf = globalThis.performance;
  const now0 = perf.now.bind(perf);
  let clock = 0;
  perf.now = () => clock;
  try {
    let fired = false;
    for (let i = 0; i < Math.round(secs / TICK); i++) {
      const sk = h.unit(1).skill;
      if (cast && !fired && h.b.time > 2 && sk) { sk.manual = false; sk.sp = sk.spCost; sk.charges = Math.max(1, sk.maxCharges || 1); fired = true; }
      const n0 = h.events.length;
      h.step(1);
      gt = h.b.time;
      clock = gt * 1000;
      a.handleBattleEvents(h.events.slice(n0));
    }
  } finally { perf.now = now0; }
  return { played, h, castAt };
}

test('莱伊 official table row: her normal shot (attack.0.1) and impact, S2 / S3 modes\' shots', () => {
  const c = table.chars[ID];
  assert.match(c['0'].on[0][0], /p_atk_sndshotgun_n\.mp3$/);
  assert.match(c['0'].proj[0][0], /p_imp_sndshotgun_n\.mp3$/);
  assert.equal(c['0'].start, undefined, 'attack.0.1 has no ON_ABILITY_START bank (the reload\'s is attack.0.3)');
  assert.match(c['1'].on[0][0], /p_atk_sndshotgun_d\.mp3$/);
  assert.match(c['2'].on[0][0], /p_atk_sndshotgun_h\.mp3$/);
  assert.match(c['2'].proj[0][0], /p_imp_sndshotgun_h\.mp3$/);
  assert.match(c['3'].on[0][0], /p_atk_sndshotgun_s\.mp3$/);
  assert.match(c['3'].proj[0][0], /p_imp_sndshotgun_s\.mp3$/);
});

test('莱伊 normal attack: the shot and its impact — not the reload sound at every shot', () => {
  const { played, h } = run(1, 4, false);
  const shots = h.eventsOf('atk').filter((e) => e[1] === h.unit(1).id).length;
  assert.ok(shots >= 2, `she attacked (${shots})`);
  const files = played.map(([, f]) => f);
  const n = (f) => files.filter((x) => x === f).length;
  assert.equal(n('p_atk_sndshotgun_n.mp3'), shots, `one shot sound per attack — ${JSON.stringify(files)}`);
  assert.ok(n('p_imp_sndshotgun_n.mp3') >= 1, 'its impact');
  assert.equal(n('p_atk_sndshotgun_nreload.mp3'), 0, 'no reload sound on a shot');
  assert.ok(!files.some((f) => /sndshotgun_[dhs]\.mp3$/.test(f)), 'no skill shot without a cast');
});

test('莱伊 S2 / S3: the running mode\'s shot (…_h / …_s), not the normal one', () => {
  for (const [skill, suf] of [[1, 'h'], [2, 's']]) {
    const { played, h, castAt } = run(skill, 9);
    assert.ok(castAt != null, `S${skill + 1} cast`);
    // (the first tick after the cast: a shot already in flight lands its normal impact)
    const after = played.filter(([t]) => t > castAt + TICK / 2).map(([, f]) => f);
    assert.ok(after.includes(`p_atk_sndshotgun_${suf}.mp3`), `S${skill + 1}: its shot — ${JSON.stringify(after)}`);
    assert.ok(!after.includes('p_atk_sndshotgun_n.mp3') && !after.includes('p_atk_sndshotgun_nreload.mp3'), `S${skill + 1}: no normal shot while it runs — ${JSON.stringify(after)}`);
    assert.ok(h.unit(1).skill.active, `S${skill + 1} still running`);
  }
});
