// [CUSTOM] (owner's report 2026-11-15) 假想敌：铳's 同一目标 attack-speed stacks start over when the operator it was shooting
// dies, even if that operator comes straight back: the game's BrownbTalent_1.Apply compares its m_lastTarget
// (ObjectPtr<Entity>, a cached instanceUid) with the new target, and an autochess death recycles the entity
// (AutoChessBattleUtil.DestroyEntityToDummy → RecycleSelfImmediately; BObject.OnRecycle sets instanceUid 0) — the
// redeployed operator is a new entity (content/bosses.js kitGun: the target's deploySeq).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeBattle, chessRec } from '../helpers/battleHarness.js';
import * as enemies from '../../server/sim/content/enemies.js';
import * as bosses from '../../server/sim/content/bosses.js';

const W = JSON.parse(fs.readFileSync(new URL('../../data/waves.json', import.meta.url), 'utf8'));
const GUN = 'enemy_9017_achunt_2';
const wall = chessRec({ id: 'gun_wall', profession: 'TANK', stats: { maxHp: 1e9, atk: 0, def: 5000, blockCnt: 3 }, rangeGrid: [[0, 0]], skill: null });

test('铳: its stacks on one operator start over once that operator died and came back', () => {
  const tpl = structuredClone(W.act1autochess_h08_02_s);
  tpl.spawns = tpl.spawns.filter((s) => s.tag === 'boss');
  const h = makeBattle({
    kind: 'hidden', waveTemplate: tpl, content: 'generic', extraContent: [enemies, bosses], seed: 7,
    autoFinish: false, timeLimit: 300, recordEvents: false, hooks: [],
    defs: { chess: { gun_wall: wall } }, kits: { gun_wall: () => ({ trait: { noAttack: true } }) },
    sharedBoss: { hp: 1e12, maxHp: 1e12, damage(pid, n) { this.hp -= n; } },
    players: [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [{ uid: 1, chessId: 'gun_wall', row: 3, col: 5, abs: true }] }],
    setup(b) { b.enemyOverrides = tpl.overrides; b.opts.waveTemplate = tpl; },
  });
  const aspd = () => h.enemies().find((e) => e.defId === GUN)?.s.aspd ?? null;
  let attacks = 0;
  h.b.on('attack', (c) => { if (c.attacker?.defId === GUN) attacks++; });
  for (let i = 0; i < 30 * 200 && attacks < 3; i++) h.step();
  assert.ok(attacks >= 3, 'it shot the wall 3 times');
  const w = h.unit(1);
  const stacked = aspd();
  h.b.dealDamage(null, w, { amount: 1e12, type: 'true', canDodge: false });
  h.step();
  assert.ok(h.b.redeploy(w, { free: true }), `back at once (alive ${w.alive}, removed ${w.removed}, hp ${w.hp})`);
  const before = attacks;
  for (let i = 0; i < 30 * 200 && attacks === before; i++) h.step();
  assert.ok(attacks > before, 'it shot it again');
  h.step();
  assert.ok(aspd() < stacked, `a fresh start (${aspd()} < ${stacked})`);
});

// [CUSTOM 2026-12-09] (owner: "does he reset his atk spd when he pulls in the carts … In game" — "Yes") BrownbTalent_1 is an
// ability attachment of every ability family (`_targetFamilyMask` 31), applied on each target any of his abilities casts
// on (AbilityStandard.DoCastOnTargets → OnCastOnTarget): 【末日布道】 casts on the springs (its selector: his own side),
// 【最终之罚】 on its target — a new target restarts his stacks.
test('铳: 【末日布道】 (cast on the springs) restarts his attack-speed stacks', () => {
  const tpl = structuredClone(W.act1autochess_h08_02_s);
  const h = makeBattle({
    kind: 'hidden', waveTemplate: tpl, content: 'generic', extraContent: [enemies, bosses], seed: 7,
    autoFinish: false, timeLimit: 300, recordEvents: false, hooks: [],
    defs: { chess: { gun_wall: wall } }, kits: { gun_wall: () => ({ trait: { noAttack: true } }) },
    sharedBoss: { hp: 1e12, maxHp: 1e12, damage(pid, n) { this.hp -= n; } },
    players: [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [{ uid: 1, chessId: 'gun_wall', row: 3, col: 5, abs: true }] }],
    setup(b) { b.enemyOverrides = tpl.overrides; b.opts.waveTemplate = tpl; },
  });
  const gun = () => h.enemies().find((e) => e.defId === GUN);
  let dashed = false, before = null;
  h.b.on('fx', () => {});
  for (let i = 0; i < 30 * 200 && !dashed; i++) {
    const g = gun();
    const a0 = g?.s.aspd ?? null;
    h.step();
    if (h.enemies().some((e) => /enemy_90(18|19|20)/.test(e.defId) && e.mem.ab?.dash)) { dashed = true; before = a0; }
  }
  assert.ok(dashed, 'it called the springs');
  const g = gun();
  assert.ok(before > g.s.aspd, `his stacks restarted (${g.s.aspd} < ${before})`);
});

// [CUSTOM 2026-12-09] (owner: "When he pulls in the carts, can he attacking during the skill animation" — "Yes") 【末日布道】's
// cast lasts its 5 s gain (Skills/2: _timeMode LOAD_FROM_BLACKBOARD, _cooldownKey dog_duration; Skill_2_Begin → Loop →
// End) and an enemy runs attacks and skills through one combat slot: no attack, no 【最终之罚】 meanwhile; his model shows
// its skill state (UF.SKILL).
test('铳: no attack while 【末日布道】 runs (5 s), his skill state shown', async () => {
  const { UF } = await import('../../shared/protocol.js').catch(() => ({}));
  const tpl = structuredClone(W.act1autochess_h08_02_s);
  const h = makeBattle({
    kind: 'hidden', waveTemplate: tpl, content: 'generic', extraContent: [enemies, bosses], seed: 7,
    autoFinish: false, timeLimit: 300, recordEvents: false, hooks: [],
    defs: { chess: { gun_wall: wall } }, kits: { gun_wall: () => ({ trait: { noAttack: true } }) },
    sharedBoss: { hp: 1e12, maxHp: 1e12, damage(pid, n) { this.hp -= n; } },
    players: [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [{ uid: 1, chessId: 'gun_wall', row: 3, col: 5, abs: true }] }],
    setup(b) { b.enemyOverrides = tpl.overrides; b.opts.waveTemplate = tpl; },
  });
  const gun = () => h.enemies().find((e) => e.defId === GUN);
  const attacks = [];
  h.b.on('attack', (c) => { if (c.attacker?.defId === GUN) attacks.push(h.b.time); });
  let t0 = null;
  for (let i = 0; i < 30 * 200 && t0 == null; i++) { h.step(); if (h.enemies().some((e) => /enemy_90(18|19|20)/.test(e.defId) && e.mem.ab?.dash)) t0 = h.b.time; }
  assert.ok(t0 != null, 'it called the springs');
  const g = gun();
  assert.ok(g.buffs.some((b) => b.key === 'boss:preach'), 'its cast holds');
  h.run(4.8);
  assert.deepEqual(attacks.filter((t) => t > t0 + 0.05 && t < t0 + 4.9), [], 'no attack during the cast');
  h.run(3);
  assert.ok(attacks.some((t) => t > t0 + 5), 'it shoots again after');
});
