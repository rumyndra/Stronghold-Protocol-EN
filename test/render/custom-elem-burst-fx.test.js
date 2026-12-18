// [CUSTOM 2026-12-05] (owner: "does the game have an elemental damage burst effect that we don't have" — "go ahead";
// "opfor: rebirth death effect also has generic ring"; "free revive also has the generic ring during his revive"; "check
// where else has this generic ring, and find the proper effect, or if you confirmed the game plays nothing there, remove
// it") the game's element-burst / 麻痹 effects, the rebirths and the enemy telegraphs drawn the game's way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { elementBurst, palsyBuff, PALSY_OFFICIAL } from '../../server/sim/attack/element.js';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const has = (p) => fs.existsSync(new URL('../../' + p, import.meta.url));
const doc = (k) => JSON.parse(read(`public/assets/ofx/${k}.json`));
const OFX = 'public/assets/ofx/common.json';

test('the burst / 麻痹 effects are installed where the client looks for them (common / buff documents)', { skip: !has(OFX) && 'no extracted effects' }, async () => {
  const { ELEM_BURST_HIT, ELEM_STATUS_FX, PALSY_FX, PALSY_HIT_FX } = await import('../../public/js/render/ofx/battle.js');
  const docs = { common: doc('common'), buff: doc('buff') };
  const names = new Set([PALSY_HIT_FX, ...PALSY_FX]);
  for (const sides of Object.values(ELEM_BURST_HIT)) for (const l of Object.values(sides)) l.forEach((n) => names.add(n));
  for (const sides of Object.values(ELEM_STATUS_FX)) Object.values(sides).forEach((n) => names.add(n));
  for (const n of names) assert.ok(docs[n.split('_')[0]]?.prefabs?.[n], `${n} installed`);
  // the looped ones loop, the hits do not
  assert.equal(docs.common.prefabs.common_darkdamage_debuff.fx.loop, 1);
  assert.equal(docs.common.prefabs.common_firedamage_hit.fx.loop, 0);
  for (const n of PALSY_FX) assert.equal(docs.common.prefabs[n].fx.loop, 1, n);
});

test('the enemy telegraphs replaced by the game\'s own effects find them in the enemy documents', { skip: !has(OFX) && 'no extracted effects' }, async () => {
  const { ENEMY_TELEGRAPH_FX, STATUS_MODE_FX, DOC_STATUS_FX } = await import('../../public/js/render/ofx/battle.js');
  const owner = { takeoff: 'enemy_2004_balloon', songOfWar: 'enemy_2010_csdcr', spin: 'enemy_10116_ymgtop', barrage: 'enemy_10027_vtsk',
    c4: 'enemy_1504_cqbw', 'explode:c4': 'enemy_1504_cqbw', royalDecree: 'enemy_9032_aclionk', 'explode:clearSp': 'enemy_1525_blkswb',
    'explode:selfBlast': 'enemy_1050_lslime', 'explode:wallHit': 'enemy_10138_xdsnow', 'explode:expose': 'enemy_1407_hummbd' };
  for (const [kind, rule] of Object.entries(ENEMY_TELEGRAPH_FX)) {
    if (rule.none) continue;
    assert.ok(owner[kind], `${kind}: an owner in this test`);
    const d = doc(owner[kind]);
    for (const n of rule.fx) assert.ok(d.prefabs[n], `${kind}: ${n} in ${owner[kind]}`);
  }
  for (const n of STATUS_MODE_FX['ab:takeoff'].end) assert.ok(doc('enemy_2004_balloon').prefabs[n], n);
  const [dk, nm] = DOC_STATUS_FX['ab:songOfWar'];
  assert.ok(doc(dk).prefabs[nm]);
  // every rebirth / telegraph rule is wired in the client
  const app = read('public/js/render/app.js');
  for (const s of ['ofx.enemyTelegraph?.(', 'ofx.elemBurst?.(', 'ofx.palsyHit?.(', "e[2] === 'palsy[stack]'", 'PULSE_OFFICIAL.has(', "ofx.enemyForm?.(views.get(e[4].id) || battleView(e[4].id), 'G'"]) assert.ok(app.includes(s), s);
});

test('rebirths: the Reborn mode\'s worn effects (not the ones FLAG_FX wears), a Reborn ability in another mode, the forms', { skip: !has(OFX) && 'no extracted effects' }, async () => {
  const { FORM_MODE, FORM_MODE_BY_ENEMY } = await import('../../public/js/render/ofx/battle.js');
  assert.deepEqual(FORM_MODE, { husk: 'Prop', revived: 'Default' });
  assert.equal(FORM_MODE_BY_ENEMY.enemy_1535_wlfmster.form2, 'M2');
  const src = read('public/js/render/ofx/battle.js');
  assert.match(src, /const h = \{ view, stop: \(\) => \{ for \(const g of live\) g\.stop\?\.\(\); \} \};/, 'the rebirth loops survive the frame sweep');
  const b = JSON.parse(read('public/assets/ofx/_bindings.json')).enemies;
  // ([CUSTOM 2026-12-18] its rebirth's buffs are its Talents/Reborn's — talentFx —; its Reborn mode is its second form's attack)
  assert.deepEqual(b.enemy_1517_xi.talentFx.filter((x) => /^reborn_/.test(x[0])).map((x) => x[1]), ['skulsr_buff_01_start', 'common_invincible_01']);
  assert.ok(b.enemy_1517_xi.modes.Reborn.abilities.some((a) => a.anim === 'Attack_02'));
  assert.ok(b.enemy_9010_acpupp.modes.Prop.buffs.some((x) => x[1] === 'enemy_duskls_idle_2'));
});

test('sim: 麻痹 reports its stacks (palsy[stack]) as they are given and spent', () => {
  assert.equal(palsyBuff(3).official, PALSY_OFFICIAL);
  const ENEMIES = { enemy_probe: enemyRec({ key: 'enemy_probe', hp: 1e9, speed: 0, atk: 10, def: 0, res: 0, range: 3 }) };
  const h = makeBattle({ defs: { enemies: ENEMIES }, units: [{ uid: 'a', chessId: 'chess_char_1_01_a', row: 10, col: 6 }], autoFinish: false, timeLimit: 60, captureNoisy: true });
  h.step();
  const e = h.spawn('enemy_probe', { pos: [10, 7] });
  h.events.splice(0);
  elementBurst(h.b, null, e, 'neural');
  h.run(8);
  const tfx = h.events.filter((x) => x[0] === 'tfx' && x[1] === e.id && x[2] === PALSY_OFFICIAL).map((x) => x[3]);
  assert.equal(tfx[0], 3, 'three stacks given');
  assert.ok(tfx.includes(2) && tfx.includes(1) && tfx.at(-1) === 0, `spent one by one: ${tfx}`);
});

test('sim: the display fields the client keys on (W\'s C4 owner, 水遁忍者\'s spin time)', () => {
  const lead = read('server/sim/content/enemies/leaders.js'), spec = read('server/sim/content/enemies/special.js');
  assert.match(lead, /kind: 'c4', id: e2\.id \}\);/);
  assert.match(lead, /b\.fx\('explode', \{ x, y, r: C4_RADIUS, kind: 'c4', id: e2\.id \}\)/);
  assert.match(spec, /kind: 'spin', id: e\.id, dur: a\.until - a\.from \}/);
});
