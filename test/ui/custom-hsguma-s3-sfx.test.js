// [CUSTOM] (owner's report 2026-11-05: 星熊's S3 had no sound) her S3 shield-saw attacks ring the skill ability's own banks
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('星熊 S3: the running attack takes skchr_hsguma_3\'s ON / HIT banks, no normal swing', async () => {
  const src = readFileSync(new URL('../../public/js/audio.js', import.meta.url), 'utf8');
  assert.match(src, /char_136_hsguma: Object\.freeze\(\{ 3: Object\.freeze\(\{ start: null, on: 'battle\.ON_ABILITY_ON\.skchr_hsguma_3', hit: 'battle\.ON_ABILITY_HIT\.skchr_hsguma_3' \}\) \}\)/);
  const mod = await import('../../public/js/audio.js');
  const Cls = Object.values(mod).find((v) => typeof v === 'function' && v.prototype && typeof v.prototype._officialOf === 'function');
  assert.ok(Cls, 'the audio class');
  const a = Object.create(Cls.prototype);
  const ON = [['/x/p_aoe_shieldatk_n.mp3', 1, 1, 0, 1, 1, 1]], HIT = [['/x/p_imp_arrow_h.mp3', 1, 1, 0, 1, 1, 1]];
  a.official = { char_136_hsguma: { 3: { start: [['/x/p_atk_rebound_n.mp3']], hit: [['/x/p_imp_slice_n.mp3']], act: [['/x/b_char_atkboost.mp3']] }, 0: { start: [['/x/p_atk_rebound_n.mp3']] } } };
  a.namedBanks = { 'battle.ON_ABILITY_ON.skchr_hsguma_3': ON, 'battle.ON_ABILITY_HIT.skchr_hsguma_3': HIT };
  const o = a._officialOf('char_136_hsguma', 3);
  assert.deepEqual(o.on, ON);
  assert.deepEqual(o.hit, HIT);
  assert.equal(o.start, undefined);
  assert.deepEqual(o.act, [['/x/b_char_atkboost.mp3']], 'the activation stays');
  assert.deepEqual(a._officialOf('char_136_hsguma', 0).start, [['/x/p_atk_rebound_n.mp3']], 'normal attacks unchanged');
});
