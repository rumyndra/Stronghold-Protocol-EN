// [CUSTOM 2026-12-04] (owner: "Audit gummy with game install thoroughly. Main issue is when she uses s1 and attacking,
// sometimes s1 animation has two animations") 古米 against the EN client (charpack/char_196_sunbr.ab, [uc]skills.ab
// skchr_sunbr_1 / skchr_sunbr_2, ofx _proj.json projectile_sunbr):
//   * the heal swing names its skill ('swing' e[5] 1) — the client pins the skill clip for it (render/app.js);
//   * S1's heal is a throw: an 'orb' shot, the heal landing when projectile_sunbr (5 tiles/s) reaches the ally;
//   * a pan swing already under way when S1 comes up still strikes as the pan ("下次攻击会恢复…": her NEXT attack heals).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';
import { getDefaultSource } from '../../server/sim/simdata.js';

const ds = getDefaultSource();
const raw = (id) => ds.rawChess(id);

function setup(id, off = 0) {
  const mate = chessRec({ id: 't_mate', profession: 'WARRIOR', skill: null, stats: { maxHp: 10000, atk: 0 } });
  const h = makeBattle({ seed: 3, autoFinish: false, timeLimit: 120, captureNoisy: true, hooks: ['heal', 'damaged'],
    flags: { allyWindup: true, startOpCooldown: 0 },
    defs: { enemies: { enemy_d: enemyRec({ key: 'enemy_d', hp: 1e7, speed: 0 }) }, chess: { [id]: { ...raw(id), garrisonIds: [] }, t_mate: mate } },
    units: [{ chessId: id, row: 10, col: 4 }, { chessId: 't_mate', row: 11, col: 4 }], enemies: [{ key: 'enemy_d', pos: [10, 4] }] });
  const u = h.unit(id), m = h.unit('t_mate');
  h.step();
  if (off) u.atkCd = off;
  const evs = [];
  const orig = h.b._ev.bind(h.b);
  h.b._ev = (e) => { if (Array.isArray(e) && (e[1] === u.id || e[1] === m.id)) evs.push([h.b.time, e]); return orig(e); };
  return { h, u, m, evs };
}

for (const id of ['chess_char_1_10_a', 'chess_char_1_10_b']) {
  test(`${id}: the heal swing names its skill, the heal flies (orb) and lands after the throw's flight; pan swings name none`, () => {
    const { h, u, m, evs } = setup(id);
    m.hp = 3000;
    assert.ok(h.runUntil(() => h.hooksOf('heal').some((c) => c.source === u && c.target === m), 12), 'healed');
    const heal = h.hooksOf('heal').find((c) => c.source === u && c.target === m);
    const swings = evs.filter(([, e]) => e[0] === 'swing');
    const healSwing = swings.find(([, e]) => e[2] === m.id);
    assert.ok(healSwing, 'a swing at the ally');
    assert.equal(healSwing[1][5], 1, 'it names its skill');
    assert.ok(swings.filter(([, e]) => e[2] !== m.id).every(([, e]) => e[5] == null), 'the pan swings do not');
    const atk = evs.find(([, e]) => e[0] === 'atk' && e[2] === m.id);
    assert.equal(atk[1][3], 'orb', 'a drawn shot (projectile_sunbr on the client)');
    const flight = h.b.time - atk[0];
    assert.ok(heal && flight >= 0, 'the heal after the strike');
    const landed = h.hooksOf('heal').indexOf(heal);
    assert.ok(landed >= 0);
  });
}

test('a pan swing under way when S1 comes up strikes the enemy as the pan; the throw is her next attack', () => {
  const { h, u, m, evs } = setup('chess_char_1_10_a', 0.8);
  const t0 = h.b.time;
  h.run(2.97 - t0);
  m.hp = 3000;
  assert.ok(h.runUntil(() => h.hooksOf('heal').some((c) => c.source === u && c.target === m), 12));
  const on = evs.find(([, e]) => e[0] === 'skill' && e[2] === 1);
  const before = evs.filter(([t, e]) => e[0] === 'swing' && t < on[0]).pop();
  const strike = evs.find(([t, e]) => e[0] === 'atk' && t >= on[0]);
  assert.ok(before && before[1][2] !== m.id, 'a pan swing started before S1');
  assert.notEqual(strike[1][2], m.id, 'its strike lands on the enemy');
  const throwSwing = evs.find(([t, e]) => e[0] === 'swing' && t > strike[0]);
  assert.equal(throwSwing[1][2], m.id, 'the next swing is the throw');
  assert.equal(throwSwing[1][5], 1);
});
