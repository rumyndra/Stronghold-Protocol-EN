// [CUSTOM 2026-12-08] (owner: "Swires champagne bomb shouldnt be able to receive buff or debuff") 琳琅诗怀雅's 香槟炸弹
// takes no buff nor debuff — a 灵巧 neighbour's ASPD (the aura that showed its icon on her bombs), any bond's or
// operator's buff, a status — and keeps only its own (tokens.js champagneHold: `buffImmune`, battle/status.js addBuff).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

const TRAP = 'token_10031_swire2_gdtrap';

test('香槟炸弹: no buff, no debuff, no status — its own hold only', () => {
  const h = makeBattle({ timeLimit: 30, autoFinish: false, units: [{ uid: 1, chessId: 'chess_char_3_04_a', row: 9, col: 5 }] });
  h.step();
  const bomb = h.b.spawnToken(h.unit(1), TRAP, 9, 6);
  assert.ok(bomb);
  const own = bomb.buffs.map((b) => b.key);
  assert.deepEqual(own, ['trait:untargetable', 'token:champagneHold'], 'its own: its trait, its hold');
  assert.equal(h.b.addBuff(bomb, { key: 'bond:skillfulShip', mods: { aspd: 30 } }), null, '灵巧\'s aura');
  assert.equal(h.b.addBuff(bomb, { key: 'test:debuff', mods: { atkMul: 0.5 }, duration: 5 }), null);
  assert.equal(h.b.applyStatus(bomb, 'stun', { duration: 3 }), false);
  assert.equal(h.b.applyStatus(bomb, 'slow', { duration: 3 }), false);
  assert.deepEqual(bomb.buffs.map((b) => b.key), own);
  assert.equal(bomb.s.aspd, bomb.base.aspd);
  // an ordinary unit still takes them
  assert.ok(h.b.addBuff(h.unit(1), { key: 'bond:skillfulShip', mods: { aspd: 30 } }));
});
