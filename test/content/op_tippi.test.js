import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, checkInvariants } from '../helpers/battleHarness.js';
import { getDefaultSource } from '../../server/sim/simdata.js';

const ID = 'chess_char_2_13_a';
const stackTime = getDefaultSource().rawChess(ID).talents.find(t => t.index === 0).bb.stack_time;
function setup({ skill = false } = {}) {
  const h = makeBattle({ autoFinish: false,
    defs: { chess: { probe: chessRec({ id: 'probe', skill: null, stats: { atk: 0 } }) } },
    units: [{ uid: 'tippi', chessId: ID, row: 10, col: 5 }, { uid: 'source', chessId: 'probe', row: 12, col: 3 }] });
  h.step();
  const b = h.b, u = h.unit('tippi'), source = h.unit('source');
  u.profile.noAttack = source.profile.noAttack = true;
  if (!skill) b.addBuff(u, { key: 'test:noSkill', persist: true, flags: { silence: true } });
  return { h, b, u, source, hit: (opts = {}) => b.dealDamage({ target: u, amount: 10, type: 'arts', calculation: 'resolved', ...opts }) };
}
function done(b) { assert.deepEqual(b.errors, []); checkInvariants(b); }

test('Tippi: deployment waits for the native one-second stack timer; ready dodge persists until consumed', () => {
  const { h, b, u, hit } = setup();
  assert.equal(u.findBuff('tippi:evade'), null);
  assert.equal(hit(), 10);
  h.run(stackTime - 0.1);
  assert.equal(u.findBuff('tippi:evade'), null);
  h.run(0.2);
  const held = u.findBuff('tippi:evade');
  assert.ok(held);
  h.run(stackTime + 1);
  assert.equal(u.findBuff('tippi:evade'), held, 'waiting does not replace its acquisition position');
  const rng = b.rng.state();
  assert.equal(hit(), 0);
  assert.equal(b.rng.state(), rng, 'guaranteed native Evade has no probability roll');
  assert.equal(u.findBuff('tippi:evade'), null);
  assert.equal(hit(), 10);
  done(b);
});

test('Tippi: an earlier barrier preserves ready dodge; a later barrier is untouched by the dodge', () => {
  for (const earlier of [true, false]) {
    const { h, b, u, hit } = setup();
    if (earlier) b.addBuff(u, { key: 'test:barrier', shield: 100 });
    h.run(stackTime + 0.1);
    const held = u.findBuff('tippi:evade');
    if (!earlier) b.addBuff(u, { key: 'test:barrier', shield: 100 });
    assert.equal(hit(), 0);
    assert.equal(u.findBuff('test:barrier').shield, earlier ? 90 : 100);
    assert.equal(u.findBuff('tippi:evade'), earlier ? held : null);
    done(b);
  }
});

test('Tippi: cancelled injury restarts unready talent timing, HP loss and gauge intake do not', () => {
  for (const kind of ['barrier', 'hpLoss', 'gauge']) {
    const { h, b, u, hit } = setup();
    h.run(stackTime - 1);
    if (kind === 'barrier') { b.addBuff(u, { key: 'test:barrier', shield: 100 }); hit(); }
    if (kind === 'hpLoss') b.dealHPLose({ target: u, amount: 10 });
    if (kind === 'gauge') b.dealElementDamage({ target: u, amount: 10, element: 'burn' });
    h.run(1.1);
    assert.equal(!!u.findBuff('tippi:evade'), kind !== 'barrier');
    done(b);
  }
});

test('Tippi S2: target applying stage follows source output and suppresses all later injury effects on accepted dodge', () => {
  const { b, u, source, hit } = setup({ skill: true }), order = [];
  u.skill.gainSp(999);
  for (const event of ['damageCalculate', 'damageOutput', 'damageBeforeApply', 'damageApplying', 'dodge'])
    b.on(event, c => { if (c.target === u) order.push(event); }, { priority: 1000 });
  b.addBuff(u, { key: 'test:observer', observeInjury() { order.push('injury'); } });
  assert.equal(hit({ source, calculation: 'base' }), 0);
  assert.deepEqual(order, ['damageCalculate', 'damageOutput', 'damageBeforeApply', 'damageApplying', 'dodge']);
  assert.equal(u.skill.active, true);
  done(b);
});

test('Tippi S2: successful early dodge preserves both a ready talent and a running talent timer', () => {
  for (const ready of [false, true]) {
    const { h, b, u, hit } = setup({ skill: true });
    if (ready) h.run(stackTime + 0.1);
    else h.run(stackTime - 1);
    const held = u.findBuff('tippi:evade');
    u.skill.gainSp(999);
    assert.equal(hit(), 0);
    if (ready) assert.equal(u.findBuff('tippi:evade'), held);
    else { h.run(1.1); assert.ok(u.findBuff('tippi:evade'), 'the original deployment timer completes'); }
    done(b);
  }
});

test('Tippi: true damage and ignored dodge retain a ready charge; rejected dodge cancellation consumes it', () => {
  for (const kind of ['true', 'ignore', 'uncancellable']) {
    const { h, b, u, hit } = setup();
    h.run(stackTime + 0.1);
    const held = u.findBuff('tippi:evade');
    assert.equal(hit(kind === 'true' ? { type: 'true' } : { dodgeMode: kind }), 10);
    assert.equal(u.findBuff('tippi:evade'), kind === 'uncancellable' ? null : held);
    done(b);
  }
});

test('Tippi: death cancels pending talent acquisition and redeployment starts a fresh timer', () => {
  const { h, b, u } = setup();
  h.run(stackTime - 1);
  b.kill(u, null);
  h.run(1.1);
  assert.equal(u.findBuff('tippi:evade'), null);
  assert.equal(b.redeploy(u, { free: true }), true);
  b.addBuff(u, { key: 'test:noSkill', persist: true, flags: { silence: true } });
  h.run(stackTime - 0.1);
  assert.equal(u.findBuff('tippi:evade'), null);
  h.run(0.2);
  assert.ok(u.findBuff('tippi:evade'));
  done(b);
});

// [CUSTOM 2026-11-27] (owner: "audit tippi i think her projectile missing") every ability of her battle prefab fires a
// projectile (projectile_chr_tippi / _s1 / _s2): her attack is a shot ('atk' kind 'arrow', the client's official
// projectile) that lands when it arrives — not a melee strike ('none': nothing drawn, the damage at once)
test('Tippi: her attacks are shots that land on arrival, in both forms, with and without her skills', async () => {
  const { enemyRec } = await import('../helpers/battleHarness.js');
  for (const id of ['chess_char_2_13_a', 'chess_char_2_13_b']) {
    for (const skill of [null, 'skchr_tippi_1', 'skchr_tippi_2']) {
      const h = makeBattle({ autoFinish: false, defs: { enemies: { enemy_probe: enemyRec({ key: 'enemy_probe', hp: 1e6, speed: 0 }) } },
        units: [{ uid: 'tippi', chessId: id, row: 10, col: 3, dir: 'RIGHT', skillIndex: skill === 'skchr_tippi_1' ? 0 : 1 }] });
      h.step();
      const u = h.unit('tippi');
      assert.equal(u.profile.attack, 'ranged');
      if (skill) {
        assert.equal(u.skill.id, skill);
        assert.ok(u.skill.activate('test', { free: true }), `${id} ${skill}`);
      } else b0(h, u);
      const e = h.spawn('enemy_probe', { pos: [10, 5] });
      h.runUntil(() => h.eventsOf('dmg').some((d) => d[1] === e.id), 5);
      const atk = h.eventsOf('atk').find((a) => a[1] === u.id && a[2] === e.id);
      assert.ok(atk, `${id} ${skill}: attacked`);
      assert.equal(atk[3], 'arrow', `${id} ${skill}: a projectile attack`);
      if (skill === 'skchr_tippi_2') assert.equal(atk[4], 3, 'S2: 3连射');
      checkInvariants(h.b);
      assert.deepEqual(h.b.errors, []);
    }
  }
  function b0(h, u) { h.b.addBuff(u, { key: 'test:noSkill', persist: true, flags: { silence: true } }); }
});

test('Tippi: the shot lands after its flight, not as it is fired', async () => {
  const { enemyRec } = await import('../helpers/battleHarness.js');
  const h = makeBattle({ autoFinish: false, defs: { enemies: { enemy_probe: enemyRec({ key: 'enemy_probe', hp: 1e6, speed: 0 }) } },
    units: [{ uid: 'tippi', chessId: ID, row: 10, col: 3, dir: 'RIGHT' }] });
  h.step();
  const u = h.unit('tippi');
  h.b.addBuff(u, { key: 'test:noSkill', persist: true, flags: { silence: true } });
  let fired = null, landed = null;
  h.b.on('attack', (c) => { if (c.attacker === u && fired == null) fired = h.b.time; });
  h.b.on('damaged', (c) => { if (c.source === u && landed == null) landed = h.b.time; });
  const e = h.spawn('enemy_probe', { pos: [10, 5] });
  h.runUntil(() => landed != null, 5);
  assert.ok(e && fired != null && landed != null);
  assert.ok(landed - fired > 0.05, `flight ${landed - fired}`);
});

// [CUSTOM 2026-11-27] (owner: "audit tippi i think her projectile missing" — full kit audit) the held dodge of 片场工作指南
// shows its official effect (bindings talentFx tippi_t[evade] → tippi_buff_01) while it is held, gone as it is spent
test('Tippi: the held talent dodge shows tippi_buff_01 until it is spent', () => {
  const { h, b, u, hit } = setup();
  const fx = () => h.events.filter((e) => e[0] === 'fx' && e[1] === 'ofx' && e[4]?.key === `tippi:evade:${u.id}`).map((e) => e[4]);
  h.run(stackTime + 0.1);
  assert.ok(u.findBuff('tippi:evade'));
  assert.deepEqual(fx().map((d) => d.name ?? (d.stop ? 'stop' : '?')), ['tippi_buff_01']);
  assert.equal(fx()[0].id, u.id);
  assert.equal(hit(), 0);
  h.step();
  assert.deepEqual(fx().map((d) => d.name ?? (d.stop ? 'stop' : '?')), ['tippi_buff_01', 'stop']);
  done(b);
});
