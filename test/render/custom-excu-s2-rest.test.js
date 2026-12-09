// [CUSTOM 2026-11-28] (owner: "executor s2 loops his attack animation instead of on attack") 送葬人 S2 最终旅程: the loop
// Skill_Right_Loop is his attack (two OnAttack: the shots), played once per attack and fitted to the interval; between
// attacks he holds its first frame (render/spine.js ROLE_FIX `restHold`), not the loop running on for the whole skill.
// [CUSTOM 2026-12-05] (owner: "in executor's s2, his pose when not attacking is still? not moving at all, fix") between
// attacks his breathing Idle plays instead of the held frame.
// His outfit's model has the same clips. 圣约送葬人 (char_1032_excu2) is another operator and keeps his own roles.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { installFakePixi } from './fakepixi.js';

const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
const localPath = new URL('../../data/local-assets.json', import.meta.url);
let fake, SpineActor;
before(async () => { fake = installFakePixi(); ({ SpineActor } = await import('../../public/js/render/spine.js')); });
after(() => fake.restore());

function actor(entry) {
  const a = new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
  a.setSkillIndex(1);
  a.log = [];
  const st = a.spine.state;
  const set = st.setAnimation, add = st.addAnimation;
  st.setAnimation = (i, n, l) => { const e = set(i, n, l); a.log.push(['set', n, !!l, () => e.timeScale]); return e; };
  st.addAnimation = (i, n, l, d) => { const e = add(i, n, l, d); a.log.push(['queue', n, !!l, () => e.timeScale]); return e; };
  return a;
}
const run = (a, s) => { for (let t = 0; t < s - 1e-9; t += 1 / 60) a.update(1 / 60); };
const last = (a) => { const [kind, name, loop, ts] = a.log[a.log.length - 1]; return { kind, name, loop, ts: ts() }; };

function checkModel(entry) {
  const a = actor(entry);
  assert.equal(a.roles.skill.loop, 'Skill_Right_Loop');
  assert.equal(a.roles.skill.restHold, true);
  assert.ok(!a.roles.skill.stance, 'not a stance');
  a.setSkill(true);
  assert.deepEqual(a.log.map(([k, n, l]) => [k, n, l]), [['set', 'Skill_Right_Begin', false], ['queue', 'Idle', true]]);
  assert.equal(last(a).ts, 1, 'after the Begin: his Idle, moving');
  run(a, 1.5);
  // an attack: the loop once, fitted to the 1.8 s interval (prefab limits [-1, -1])
  a.attack(1.8);
  const atk = last(a);
  assert.deepEqual([atk.name, atk.loop], ['Skill_Right_Loop', false]);
  assert.ok(Math.abs(atk.ts - a.dur('Skill_Right_Loop') / 1.8) < 1e-6, `fitted speed ${atk.ts}`);
  // no more attacks: his Idle, moving — not the loop running on, not a frame held still
  const n0 = a.log.length;
  run(a, 3);
  const rest = last(a);
  assert.deepEqual([rest.name, rest.loop, rest.ts], ['Idle', true, 1]);
  assert.ok(a.log.length - n0 <= 2, `set once, not every frame: ${a.log.length - n0}`);
  a.setSkill(false);
  assert.equal(a.current, 'Skill_Right_End');
}

test('送葬人 S2: the loop once per attack, his Idle between attacks (front and back models)', () => {
  checkModel(assets.chars.char_279_excu.spine.front);
  if (assets.chars.char_279_excu.spine.back) checkModel(assets.chars.char_279_excu.spine.back);
});

test('his outfit (boc#1) the same; 圣约送葬人 keeps his Skill_2_Idle between attacks', { skip: !existsSync(localPath) && 'no local manifest' }, () => {
  const l = JSON.parse(readFileSync(localPath, 'utf8'));
  const sk = l.chars?.char_279_excu?.skins?.['char_279_excu@boc#1']?.spine;
  if (sk?.front) checkModel(sk.front);
  const b = actor(assets.chars.char_1032_excu2.spine.front);
  assert.equal(b.roles.skill.idle, 'Skill_2_Idle');
  assert.equal(b.roles.skill.restHold, undefined);
});

// [CUSTOM 2026-12-01] (owner: "fix executor s2 animation timing") the sim winds his S2 attacks up on the same clip the
// client plays (Skill_Right_Loop: strike 0.1 s, the second shot 0.267 s — tools/gen-attack-clips.mjs), not on his plain
// Attack (strike 0.533 s): on that 0.59 s wind-up the client slowed the 2 s loop to 0.2×, out of time with the shots
test('送葬人 S2: the sim winds up on Skill_Right_Loop, its two shots on the clip\'s two OnAttack', async () => {
  const { ALLY_ATTACK_CLIPS } = await import('../../shared/allyAttackClips.js');
  const rec = ALLY_ATTACK_CLIPS.char_279_excu;
  assert.deepEqual(rec.s?.['1'], [2, 0.1, 0, [0.1, 0.267]]);
  assert.deepEqual(rec.k?.s?.['1'], [-1, -1], 'fills the interval (prefab limits)');
  const { makeBattle, enemyRec } = await import('../helpers/battleHarness.js');
  const id = 'chess_char_2_01_a';
  const h = makeBattle({ seed: 7, autoFinish: false, timeLimit: 60, hooks: ['attack', 'damaged'], captureNoisy: true,
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, speed: 0 }) } }, flags: { allyWindup: true, hitRounds: true },
    units: [{ chessId: id, row: 10, col: 4, carryState: { sp: 999 } }], enemies: [{ key: 'e', pos: [10, 5] }] });
  const u = h.unit(id);
  h.run(2);
  assert.ok(u.skill.active);
  const first = h.hooksOf('attack').find((c) => c.attacker === u);
  assert.ok(first && first.t < 0.2, `the shot ~0.09 s into the clip (was 0.59 s): ${first?.t}`);
  const hits = h.hooksOf('damaged').filter((c) => c.source === u && c.t < u.s.interval).map((c) => c.t);
  assert.equal(hits.length, 2);
  assert.ok(hits[1] - hits[0] > 0.1, `two shots apart: ${hits}`);
});
