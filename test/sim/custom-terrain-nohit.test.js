// [CUSTOM] (owner's report 2026-11-12: "the damage from the originium tile seems to be activating a sparkling white
// animation on the enemies that walk over it") a tile's tick (活性源石: tag 'terrain'; any 'periodic' one) is sent as damage
// no ability hit stands for (the 'dmg' event's 7th slot 2): the client plays no hit effect for it, the number stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

test('terrain and periodic ticks carry the no-hit flag; an attack does not', () => {
  const h = makeBattle({ autoFinish: false, timeLimit: 99, units: [{ chessId: 'chess_char_4_16_a', row: 10, col: 3 }],
    enemies: [{ key: 'enemy_1119_vofsd', time: 0.5, count: 1, pos: [10, 5], route: { motion: 'WALK', start: [10, 5], end: [10, 3], checkpoints: [] } }] });
  h.run(1);
  const e = h.b.units.find((u) => u.side === 'enemy');
  h.events.length = 0;
  h.b.dealDamage(null, e, { amount: 70, type: 'true', canDodge: false, tags: ['terrain'] });
  h.b.dealDamage(null, e, { amount: 40, type: 'true', canDodge: false, sourceless: true, tags: ['periodic'] });
  h.step();
  const ev = h.events.filter((x) => x[0] === 'dmg' && x[1] === e.id);
  assert.ok(ev.length >= 2);
  ev.length = 2;
  for (const x of ev) assert.equal(x[6], 2, JSON.stringify(x));
  h.run(15);
  const hits = h.events.filter((x) => x[0] === 'dmg' && x[1] === e.id && x[5] != null && x[6] !== 2);
  assert.ok(hits.length > 0, 'her attacks still play their hit');
});
