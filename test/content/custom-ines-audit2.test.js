// [CUSTOM 2026-12-22] (owner: "audit ines everything") 伊内丝 against her buff templates (buff_template_data): S2's DP and
// ASPD steal come per damage she deals (ines_s_2 ON_OUTPUT_DAMAGE / ON_BEFORE_TARGET_APPLY_MODIFIER IsDamage), not per
// attack fired; S3 recalls its sentry 0.03 s into the deployment (ines_s_3 triggerInterval 0.03, once). And in her S2
// mode the effects player names the mode's own clips (charpack Modes/S2 _replaceAnimPairs Attack → Skill_2_Attack).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const ID = 'chess_char_4_04_b';
function field(skillIndex, enemies, o = {}) {
  const h = makeBattle({ seed: 5, autoFinish: false, timeLimit: 400, captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0 }) } },
    units: [{ chessId: ID, row: 9, col: 4, carryState: { sp: 999 }, skillIndex }], enemies, ...o });
  return { h, u: h.unit(ID) };
}

test('S2: +1 DP and the ASPD steal with each damage she deals while it runs, none for a shot that lands on nothing', () => {
  const { h, u } = field(1, [{ key: 'e', pos: [9, 6] }]);
  let hits = 0, dpGot = 0, shots = 0;
  const p = () => h.b.getPlayer('p1').dp;
  for (let i = 0; i < 30 * 10; i++) {
    const before = p();
    h.step();
    const evs = h.events.splice(0);
    const mine = evs.filter((e) => e[0] === 'dmg' && e[5] === u.id).length;
    if (u.skill.active) {
      hits += mine;
      shots += evs.filter((e) => e[0] === 'atk' && e[1] === u.id).length;
      // (the field's own DP regen is fractional; whole DP come from her)
      dpGot += Math.floor(p() - before + 1e-9);
      // the enemy's death mid-flight: none of her shots is in the air at the start of the test, so kill it once she fires
      if (shots === 3 && h.b.enemies[0]?.alive && evs.some((e) => e[0] === 'atk' && e[1] === u.id)) {
        h.b.enemies[0].hp = 0; h.b.enemies[0].alive = false;
      }
    }
  }
  assert.ok(shots >= 3, `shots: ${shots}`);
  assert.equal(dpGot, hits, 'one DP per damage dealt');
  assert.ok(shots > hits, 'the shot at the enemy that died gave none');
  const src = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_4_04-ines.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /onAttack\(\{ battle, unit \}\) \{ battle\.addDp/);
});

test('S3: the sentry is recalled 0.03 s after her deployment, not at it', () => {
  const { h } = field(2, [{ key: 'e', pos: [9, 7] }]);
  const ev = [];
  for (let i = 0; i < 30 * 2; i++) { h.step(); ev.push(...h.events.splice(0).map((e) => ({ t: h.b.time, e }))); }
  const recallSound = ev.filter(({ e }) => e[0] === 'fx' && e[4]?.sfx === 'battle.ON_ABILITY_START.skchr_ines_3.2');
  const shot = ev.find(({ e }) => e[0] === 'fx' && e[1] === 'shot' && e[4]?.proj === 'projectile_chr_ines_guard_back');
  assert.ok(recallSound.length && shot);
  const dt = shot.t - recallSound[0].t;
  assert.ok(dt >= 0.03 - 1e-6 && dt < 0.03 + 1 / 30 + 1e-6, `recall ${dt} s after the skill starts`);
});

test('ofx: the swing clip a mode swaps (S2: Skill_2_Attack / Skill_2_Combat) is the one named', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /meleeAnim\(src\) \{ return this\._swapAnim\(src, this\.meleeAbility\(src\)\?\.anim\); \}/);
  assert.match(src, /return mode\?\.swap\?\.\[anim\] \|\| anim;/);
  assert.match(src, /ab\.anim \? this\._swapAnim\(src, ab\.anim\) : null/);
});
