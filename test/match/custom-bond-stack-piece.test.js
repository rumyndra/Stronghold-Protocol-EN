// [CUSTOM 2026-11-25] (owner: "when you buy or sell operators that give alliance stacks, missing sfx and vfx … check every
// time that sfx plays and correct it") the game plays the stack sound with its ball from a tile only (AutoChessEffectManager.
// _EmmitBoundEffect): a prep gain that comes from an operator names it (m.layer uid) — a garrison's owner, the operator an
// item is used on — and the client plays both once that operator is drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeMatch } from './harness.js';

const cues = (h) => h.sent.filter(([, msg]) => msg.t === 'm.layer').map(([, m]) => m);
const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('a bought garrison operator names itself; an item used on an operator names that operator', (t) => {
  const h = makeMatch({ mode: 'coop', humans: 2, fake: true }).start().toPrep(1);
  t.after(() => h.m.dispose());
  const ps = h.ps('p_0');
  ps.funds = 50;
  ps.shop.slots[0] = { kind: 'chess', id: 'chess_char_1_02_a', basePrice: 1, sold: false };
  h.sent.length = 0;
  assert.deepEqual(h.m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  const piece = ps.hand.find((p) => p && p.id === 'chess_char_1_02_a');
  assert.deepEqual(cues(h).map((m) => [m.bondId, m.add, m.uid]).sort(), [['kjeragShip', 2, piece.uid], ['steadShip', 2, piece.uid]]);
  // the m.layer frames go out before the state that puts the piece on the bench (the client waits for it)
  const idx = h.sent.findIndex(([, m]) => m.t === 'm.private');
  assert.ok(h.sent.findIndex(([, m]) => m.t === 'm.layer') < idx);
  const item = ps.acquireItem('chess_item_1_04_e_a', { silent: true, requirePool: false });
  assert.ok(item, 'the 随身身份牌 item');
  h.sent.length = 0;
  assert.ok(h.m.handle('p_0', { t: 'g.equip', itemUid: item.uid, targetUid: piece.uid }).ok);
  const got = cues(h);
  assert.ok(got.length >= 1 && got.every((m) => m.uid === piece.uid), JSON.stringify(got));
});

test('client: the stack sound goes with the ball, no activation cue, no sound for a gain without its piece', () => {
  const main = src('public/js/main.js'), game = src('public/js/screens/game.js'), app = src('public/js/render/app.js');
  const onLayer = main.slice(main.indexOf("net.on('m.layer'"), main.indexOf("net.on('m.field'"));
  assert.ok(!/audio\.layerGain/.test(onLayer), 'm.layer itself plays nothing');
  assert.match(onLayer, /if \(Number\.isInteger\(msg\.uid\)[^\n]*sp:bondfly[^\n]*add: msg\.add/);
  assert.match(game, /export const BOND_FLY_WAIT_MS = 2000;/);
  // [CUSTOM 2026-11-26] the sound now runs as the ball is created (render/app.js bondFly's onEmit: test/render/custom-bond-fly.test.js)
  assert.match(game, /const sound = \(\) => audio\.layerGain\(w\.bondId, w\.add\);/);
  assert.match(game, /fly\(w\.uid, sound\)/);
  assert.ok(!/activeBonds > prevActive/.test(game));
  assert.match(app, /ofx\.bondFly\(\{ x: v\.x, y: v\.y, z: v\.z \|\| 0 \}, bondAnchorBoard, onEmit\)/);
});
