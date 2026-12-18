// [CUSTOM 2026-12-18] (owner: "do them all, then notify me") the client side of the enemies' own effects wired last: a
// kit's line effect (fx 'ofx' `line`), a freed prisoner's L mode, a skill cast of another mode (ENEMY_CAST_MODE_EXTRA), the
// explode kinds drawn by the enemy's own effect (ENEMY_TELEGRAPH_FX) and the forms that are modes (FORM_MODE_BY_ENEMY).
import test from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle, ENEMY_CAST_MODE_EXTRA, ENEMY_TELEGRAPH_FX, FORM_MODE_BY_ENEMY } from '../../public/js/render/ofx/battle.js';

function battle(rec, names) {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key: rec.fxDoc || 'doc', prefabs: Object.fromEntries(names.map((n) => [n, { fx: { loop: /buff|line/.test(n) } }])) };
  Object.assign(o, {
    enabled: true, statusFx: new Map(), pending: [], placed: new Map(), time: 0,
    lib: { ready: () => true, prepare() {}, doc: () => doc, load() {} },
    _rec: () => rec, _doc: () => doc, _face: () => 'RIGHT', _key: () => rec.fxDoc,
    _docFor: (n, d) => (d?.prefabs?.[n] ? d : null),
    _boneFn: () => () => null, _bodyZ: () => 0.5, _placeFx: () => ({}),
    player: { play: (k, name, opt) => { const g = { name, opt, stopped: false, stop() { this.stopped = true; } }; played.push(g); return g; } },
    playFx: (v, d, name, opt) => { const g = { name, opt, stopped: false, stop() { this.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}
const enemy = (id, defId) => ({ id, isEnemy: true, info: { defId, spine: defId }, alive: true, x: 0, y: 0 });

test('a line effect: drawn from the unit to the one it names, followed by both ends; its key ends it', () => {
  const { o, played } = battle({ fxDoc: 'enemy_9012_acloon' }, ['enemy_acloon_skill_loop_1_line']);
  const a = enemy(1, 'enemy_9012_acloon'), t = enemy(2, 'enemy_1007_slime');
  const views = new Map([[1, a], [2, t]]);
  assert.equal(o.place(0, 0, { id: 1, on: 2, line: true, name: 'enemy_acloon_skill_loop_1_line', dur: 20, key: 'L1' }, (id) => views.get(id)), true);
  assert.equal(played.length, 1);
  assert.equal(typeof played[0].opt.line, 'function', 'its two ends, each frame');
  assert.equal(played[0].opt.loop, true);
  o.place(0, 0, { id: 1, key: 'L1', stop: true }, (id) => views.get(id));
  assert.ok(played[0].stopped);
});

test('a freed prisoner is in its L mode: its attacks are that mode\'s, its looping buffs that mode\'s', () => {
  const rec = { fxDoc: 'enemy_1118_lidbox', modes: { Default: { abilities: [], buffs: [] }, L: { abilities: [{ name: 'Combat', cast: [[0, ['enemy_lidbox_attack_01_start'], 2, 3, 1]] }], buffs: [['enemy_liberty[state]', 'common_v015_ liberation_01_start']] } } };
  const { o } = battle(rec, ['common_v015_ liberation_01_start', 'enemy_lidbox_attack_01_start']);
  const v = enemy(3, 'enemy_1118_lidbox_2');
  assert.equal(o.liberate(v), true);
  assert.equal(o.modeFx.get(3).form, 'L');
  assert.equal(o._modeKey(v, rec, 0), 'L');
});

test('“自在” in its Reborn mode casts CrossAttack with enemy_xi_skill_01_start_02 too', () => {
  assert.deepEqual([...ENEMY_CAST_MODE_EXTRA.enemy_1517_xi.Reborn.CrossAttack], ['enemy_xi_skill_01_start_02']);
});

test('explode kinds the enemies\' own effects draw; forms that are modes', () => {
  assert.deepEqual([...ENEMY_TELEGRAPH_FX['explode:selfBlast'].fx], ['lslime_skill_01_range']);
  assert.deepEqual([...ENEMY_TELEGRAPH_FX['explode:wallHit'].fx], ['enemy_xdsnow_die_01']);
  assert.deepEqual([...ENEMY_TELEGRAPH_FX['explode:expose'].fx], ['enemy_hummbd_die_02']);
  assert.equal(FORM_MODE_BY_ENEMY.enemy_2001_duckmi.run, 'Run');
});
