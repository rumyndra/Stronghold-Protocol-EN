// [CUSTOM 2026-12-23] (owner: "gummy's normal hit still has no sound if her s1 is ready" — "the SP gets consumed
// instantly when it's ready, while she waits for her current attack to finish before she can heal. but the sound engine
// treats this entire time as in the middle of s1 so it just gets muted") a strike rings as the skill its swing started
// under (_strikeSkillNo): 古米's pan swung before 备用军粮 turned on keeps its impact.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const POT = [['/x/p_imp_pot_n.mp3', 1, 1, 0, 1, 1, 1]], HEAL = [['/x/p_atk_heal_n.mp3', 1, 1, 0, 1, 1, 1]];

async function rig() {
  const mod = await import('../../public/js/audio.js');
  const Cls = Object.values(mod).find((v) => typeof v === 'function' && v.prototype && typeof v.prototype._strikeSkillNo === 'function');
  assert.ok(Cls, 'the audio class');
  const a = Object.create(Cls.prototype);
  a.official = { char_196_sunbr: { 0: { hit: POT }, 1: { on: HEAL, hit: POT } } };
  a.namedBanks = {};
  a._sound = () => null;
  return a;
}

test('a pan swung before S1 turned on rings as a normal attack; the heal swing (e[5] 1) as S1; later strikes follow the skill', async () => {
  const a = await rig();
  const u = { def: 'char_196_sunbr', skillIndex: 0, skillActive: false };
  // the pan's swing, then S1 turns on before it lands
  u.swingSkill = { at: 1000, used: null, n: a._skillNo(u) };
  u.skillActive = true;
  const n = a._strikeSkillNo(u, 1100);
  assert.equal(n, 0, 'the pan in flight is a normal attack');
  assert.deepEqual(a._officialOf('char_196_sunbr', n).hit, POT, 'its impact rings');
  assert.equal(a._officialOf('char_196_sunbr', a._skillNo(u)).hit, undefined, 'as the skill it would be silent (OFFICIAL_DROP)');
  assert.equal(a._strikeSkillNo(u, 1100), 0, 'every target of that strike alike');
  assert.equal(a._strikeSkillNo(u, 1500), 1, 'a later strike with no swing of its own follows the skill');
  // the heal's own swing (sim swing e[5] 1) before the skill's event reached the client
  const w = { def: 'char_196_sunbr', skillIndex: 0, skillActive: false };
  w.swingSkill = { at: 2000, used: null, n: 1 };
  assert.equal(a._strikeSkillNo(w, 2300), 1);
});

test('the swing handler records the swing\'s skill and the strike uses it', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../public/js/audio.js', import.meta.url), 'utf8');
  assert.match(src, /src\.swingSkill = \{ at: now, used: null, n: swingNo \}/);
  assert.match(src, /const strikeNo = this\._strikeSkillNo\(src, now\);/);
  assert.match(src, /let o0 = this\._officialOf\(sndOf\(src\), strikeNo\);/);
  assert.match(src, /skillActive: strikeNo > 0,/);
});
