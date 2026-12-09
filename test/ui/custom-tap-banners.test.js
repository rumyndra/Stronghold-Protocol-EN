// [CUSTOM 2026-11-26] Tapping things on the battlefield and the banners they open (the owner's fix list, on a phone):
//  * "remove the x for tile banners since tapping outside already closes it" — terrain / device cards have no close X;
//  * "make tap banner hitbox priority operator, token, enemies (by rank like boss leader normal …), tile" — render/pick.js
//    pickPriority + the `prio` rule of pickOnTile / pickBattle;
//  * "when I view enemies upcoming, sometimes the banner not opening? See video" (recording 21615) — the pen's figures are
//    picked by their drawn body (not only the tile under the finger), and a field press closes the open card only after
//    the press's own handlers ran (gameLogic closeAfterFieldPress), so a tap on another enemy swaps the card in place
//    instead of unmounting / re-mounting it (its fade-in replayed: the flicker).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickPriority, PICK_PRIO, pickBattle, pickOnTile, ENEMY_REACH, bodyBox, BODY_HALF_W } from '../../public/js/render/pick.js';
import { closeAfterFieldPress } from '../../public/js/ui/gameLogic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = (f) => readFileSync(path.join(ROOT, f), 'utf8');

describe('tap priority (render/pick.js)', () => {
  test('classes: operator > token > item > boss > elite > normal enemy; devices have none', () => {
    const op = pickPriority({ kind: 'op', side: 'ally' });
    const token = pickPriority({ kind: 'token', side: 'ally' });
    const item = pickPriority({ kind: 'item', side: 'ally' });
    const boss = pickPriority({ kind: 'enemy', side: 'enemy' }, 'BOSS');
    const elite = pickPriority({ kind: 'enemy', side: 'enemy' }, 'ELITE');
    const normal = pickPriority({ kind: 'enemy', side: 'enemy' }, 'NORMAL');
    assert.ok(op > token && token > item && item > boss && boss > elite && elite > normal && normal > 0);
    assert.equal(pickPriority({ kind: 'enemy', side: 'enemy', boss: true }), PICK_PRIO.boss, 'a pen boss flag');
    assert.equal(pickPriority({ kind: 'enemy', side: 'enemy', elite: true }), PICK_PRIO.elite, 'a pen elite flag');
    assert.equal(pickPriority({ kind: 'device', side: 'enemy' }), 0);
    assert.equal(pickPriority(null), 0);
  });

  const G = { row: 5, col: 5, x: 5, y: 5 };   // the pressed tile and the pointer's point on it
  const ally = (kind, extra = {}) => ({ tile: { row: 5, col: 5 }, x: 5.3, y: 5.3, prio: pickPriority({ kind, side: 'ally' }), ...extra });
  // [CUSTOM 2026-11-27] an enemy is pressed only inside its drawn box (owner: "Decrease to 1x"): the screen here is the
  // ground at 100 px a tile with the pointer (0, 0) at G's point, the feet at ((x − 5)·100, (y − 5)·100), a model 1.2
  // tiles tall and 1 tile wide
  const drawn = (x, y) => {
    const fx = (x - 5) * 100, fy = (y - 5) * 100;
    return { x: fx, top: fy - 120, feet: fy, s: 100, box: { x0: fx - 50, x1: fx + 50, y0: fy - 120, y1: fy } };
  };
  const enemy = (rank, x, y, extra = {}) => ({ tile: null, x, y, body: drawn(x, y), prio: pickPriority({ kind: 'enemy', side: 'enemy' }, rank), ...extra });

  test('battle: the operator on the pressed tile beats a nearer enemy (it used to be the nearer one)', () => {
    const op = ally('op');
    const foe = enemy('NORMAL', 5.02, 5.02);
    assert.equal(pickBattle([foe, op], G, 0, 0), op);
    // without classes the old nearest-wins rule still holds
    assert.equal(pickBattle([{ ...foe, prio: 0 }, { ...op, prio: 0 }], G, 0, 0).tile, null);
  });

  test('battle: a summon beats an enemy, an operator beats a summon on the same tile', () => {
    const tk = ally('token', { x: 5.01, y: 5.01 });
    assert.equal(pickBattle([enemy('BOSS', 5, 5), tk], G, 0, 0), tk);
    const op = ally('op', { x: 5.4, y: 5.4 });
    assert.equal(pickBattle([tk, op], G, 0, 0), op);
  });

  test('battle: among enemies the boss, then the elite, then the normal one — distance only inside a class', () => {
    const n = enemy('NORMAL', 5, 5);
    const e = enemy('ELITE', 5.4, 5.1);
    const b = enemy('BOSS', 4.6, 5.3);
    assert.equal(pickBattle([n, e, b], G, 0, 0), b);
    assert.equal(pickBattle([n, e], G, 0, 0), e);
    const n2 = enemy('NORMAL', 5.3, 5);
    assert.equal(pickBattle([n2, n], G, 0, 0), n, 'same class: the nearer');
    // a press outside its drawing does not qualify, whatever its class
    assert.equal(pickBattle([n, enemy('BOSS', 5.6, 5)], G, 0, 0), n);
  });

  test('a huge boss pressed on its drawn box away from its feet still beats a normal enemy (rank first), not an operator', () => {
    const area = { x0: 3, x1: 8, y0: 4, y1: 7 };
    // its feet 2.5 tiles right and 1.5 down; the model drawn 5 tiles wide and 4 tall over the pointer
    const big = enemy('BOSS', 7.5, 6.5, { area, body: { x: 250, top: -250, feet: 150, s: 100, hw: 2.5, box: { x0: -10, x1: 510, y0: -250, y1: 150 } } });
    const n = enemy('NORMAL', 5, 5);
    assert.equal(pickBattle([n, big], G, 0, 0), big);
    const op = ally('op');
    assert.equal(pickBattle([n, big, op], G, 0, 0), op);
    // without classes: the AREA_PICK tie rule — the normal enemy pressed on its body wins over the far boss body
    const n0 = { ...n, prio: 0 };
    assert.equal(pickBattle([n0, { ...big, prio: 0 }], G, 0, 0), n0);
    // its ground hit area alone no longer picks it: the press is not on its drawing
    const off = { ...big, body: { ...big.body, box: { x0: 20, x1: 510, y0: -250, y1: 150 } } };
    assert.equal(pickBattle([off], G, 0, 0), null);
  });

  test('prep / on one tile: the operator before the summon before the item', () => {
    const it = { tile: { row: 5, col: 5 }, x: 5, y: 5, prio: PICK_PRIO.item };
    const tk = { tile: { row: 5, col: 5 }, x: 5.2, y: 5.2, prio: PICK_PRIO.token };
    const op = { tile: { row: 5, col: 5 }, x: 5.4, y: 5.4, prio: PICK_PRIO.op };
    assert.equal(pickOnTile([it, tk], G), tk);
    assert.equal(pickOnTile([it, op, tk], G), op);
    assert.equal(pickOnTile([{ ...it, prio: 0 }, { ...op, prio: 0 }], G).x, 5, 'without classes: the nearest');
  });

  test('the views carry their class into the pick records (render/app.js)', () => {
    const app = src('public/js/render/app.js');
    assert.match(src('public/js/render/app/pick.js'), /function pickUnitOf\(v, walks = false, hitArea = null, prio = 0(?:, pt = null)?\)/);
    const battle = app.slice(app.indexOf('function battleUnitAt('), app.indexOf('function emitTileClick('));
    assert.match(battle, /pickPriority\(\{ kind: 'enemy', side: 'enemy', boss: v\.info\.boss, elite: v\.info\.elite \}, rec\?\.rank\)/);
    assert.match(battle, /pickUnitOf\(v, enemy, enemy \? rec\?\.hitArea \?\? null : null, prio(?:, \{ x, y \})?\)/);
    const piece = app.slice(app.indexOf('function pieceAt('), app.indexOf('function mapCharAt('));
    assert.match(piece, /pickPriority\(\{ kind: e\.piece\?\.kind === 'chess' \? 'op' : e\.piece\?\.kind, side: 'ally' \}\)/);
  });
});

describe('upcoming enemies (the pen): a tap on a figure opens its card', () => {
  test('pen figures are picked by their drawn body, like battle enemies — not by the tile under the finger only', () => {
    const app = src('public/js/render/app.js');
    const pen = app.slice(app.indexOf('function penUnitAt('), app.indexOf('function emitPenClick('));
    assert.match(pen, /pickUnitOf\(v, true, null, pickPriority\(v\.info, data\.enemy\(v\.info\?\.defId\)\?\.rank\)\)/);
    assert.match(pen, /pickBattle\(units, groundTile\(x, y\), x, y\)/);
    assert.doesNotMatch(pen, /pickOnTile/);
  });

  test('a press on a figure\'s head (drawn over the empty tile behind it) picks it', () => {
    // a front-row figure standing at (8, 14): feet at y=500 on screen, head at y=380 (≈ 1 tile of 120 px up), drawn over
    // the tile behind it (row 15) — the pointer's ground point there is a tile away from its feet
    const fig = { tile: null, x: 8, y: 14, body: { x: 435, top: 380, feet: 500, s: 120 }, prio: PICK_PRIO.enemy };
    const groundBehind = { row: 15, col: 8, x: 8, y: 15 };
    assert.equal(pickOnTile([{ ...fig, tile: { row: 14, col: 8 } }], groundBehind), null, 'the old tile rule found nothing');
    assert.equal(pickBattle([fig], groundBehind, 440, 395), fig);
    // empty ground between the rows still picks nothing (the card closes)
    assert.equal(pickBattle([fig], { row: 16, col: 11, x: 11, y: 16 }, 800, 300), null);
    // [CUSTOM 2026-11-27] with its drawn box (as render/app/pick.js hands it): on the drawing yes, a pixel beside it no —
    // even standing on its own feet tile
    const boxed = { ...fig, body: { ...fig.body, box: { x0: 410, x1: 462, y0: 372, y1: 503 } } };
    assert.equal(pickBattle([boxed], groundBehind, 440, 395), boxed);
    assert.equal(pickBattle([boxed], { row: 14, col: 8, x: 8, y: 14 }, 409, 495), null, 'just left of the drawing, at its feet');
    assert.equal(pickBattle([boxed], groundBehind, 440, 371), null, 'just above its head');
  });

  test('a field press closes the open card only after the press\'s handlers ran, and only if they opened nothing else', () => {
    const queue = [];
    const defer = (fn) => queue.push(fn);
    let state = { kind: 'enemy', id: 'a' };
    const setDetail = (fn) => { state = typeof fn === 'function' ? fn(state) : fn; };
    const live = { current: { detail: state } };
    // a tap on another enemy: the canvas's pieceClick sets the new card during the same press
    closeAfterFieldPress(live, setDetail, defer);
    assert.deepEqual(state, { kind: 'enemy', id: 'a' }, 'not closed at once (the card would unmount and fade in again)');
    const next = { kind: 'enemy', id: 'b' };
    setDetail(() => next);
    queue.shift()();
    assert.equal(state, next, 'the new card stays');
    // a tap on empty ground: nothing else opened → closed
    live.current.detail = state;
    closeAfterFieldPress(live, setDetail, defer);
    queue.shift()();
    assert.equal(state, null);
    // nothing open: nothing scheduled
    live.current.detail = null;
    closeAfterFieldPress(live, setDetail, defer);
    assert.equal(queue.length, 0);
  });

  test('the screen wires it: the field listener defers, the screen listener leaves field presses to it', () => {
    const g = src('public/js/screens/game.js');
    const field = g.slice(g.indexOf("if (e?.target?.closest?.('.uframe')) return;"), g.indexOf("host.addEventListener('pointerdown', onDown, true)"));
    assert.match(field, /closeAfterFieldPress\(live, setDetail\);/);
    assert.doesNotMatch(field, /setDetail\(\(d\) => \(closesOnFieldPress\(d\) \? null : d\)\)/);
    const start = g.indexOf('// Detail cards can also be opened');
    const screen = g.slice(start, g.indexOf("screen.addEventListener('pointerdown', onDown, true)", start));
    assert.match(screen, /if \(e\.target\?\.closest\?\.\('\.gm__field'\)\) return;\s+setDetail\(null\);/);
  });
});

// [CUSTOM 2026-11-27] (owner: "I remember enemy tap hitbox is a little bit bigger than their drawings? I'm not sure why.
// Decrease to 1x") an enemy's tap area is its drawn model's screen box — no ENEMY_REACH capsule, no ground radius
describe('enemy tap area = its drawing at 1×', () => {
  const G = { row: 5, col: 5, x: 5, y: 5 };
  const box = { x0: 100, x1: 160, y0: 200, y1: 330 };
  const foe = (extra = {}) => ({ tile: null, x: 5, y: 5, body: { x: 130, top: 210, feet: 330, s: 100, box }, prio: PICK_PRIO.enemy, ...extra });

  test('inside the box (edges included) picks it; one pixel outside on any side does not', () => {
    const f = foe();
    for (const [x, y] of [[130, 260], [100, 200], [160, 330], [100, 330]]) assert.equal(pickBattle([f], G, x, y), f, `(${x}, ${y})`);
    for (const [x, y] of [[99, 260], [161, 260], [130, 199], [130, 331]]) assert.equal(pickBattle([f], G, x, y), null, `(${x}, ${y})`);
  });

  test('the old reach is gone: its feet under the pointer on the ground, or 0.5 tile beside its body line, is not a press on it', () => {
    const f = foe();
    // the pointer's ground point right on its feet, but the screen point off the drawing
    assert.equal(pickBattle([f], G, 170, 335), null);
    // within the old ENEMY_REACH of the feet → head line (0.4 tile right of it), outside the drawn box
    assert.ok(0.4 < ENEMY_REACH);
    assert.equal(pickBattle([f], { row: 9, col: 9, x: 9, y: 9 }, 170, 260), null);
  });

  test('flying enemies by their drawn box; their ground position never counts', () => {
    const fly = foe({ fly: true, x: 5, y: 5 });
    assert.equal(pickBattle([fly], G, 130, 250), fly);
    assert.equal(pickBattle([fly], G, 130, 340), null);
  });

  test('overlapping drawings: the higher class, then the nearer, then the front-most', () => {
    const a = foe({ x: 5, y: 5, depth: 1 });
    const b = foe({ x: 5.2, y: 5.4, depth: 2, body: { x: 150, top: 210, feet: 330, s: 100, box: { x0: 120, x1: 180, y0: 200, y1: 330 } } });
    assert.equal(pickBattle([a, b], G, 125, 260), a, 'the nearer (its feet on the ground, its body line on screen)');
    assert.equal(pickBattle([b, a], G, 140, 260), a, 'a tie on the screen: the feet nearer on the ground');
    const elite = { ...b, prio: PICK_PRIO.elite };
    assert.equal(pickBattle([a, elite], G, 125, 260), elite, 'the elite first');
    const c = { ...a, depth: 3 };
    assert.equal(pickBattle([a, c], G, 130, 260), c, 'identical: the front-most');
  });

  test('no measured drawing yet: the feet → head line ± BODY_HALF_W (hw for a huge body)', () => {
    assert.deepEqual(bodyBox({ x: 130, top: 210, feet: 330, s: 100 }), { x0: 130 - BODY_HALF_W * 100, x1: 130 + BODY_HALF_W * 100, y0: 210, y1: 330 });
    assert.deepEqual(bodyBox({ x: 0, top: -300, feet: 0, s: 50, hw: 2 }), { x0: -100, x1: 100, y0: -300, y1: 0 });
    assert.equal(bodyBox({ x: 0, top: -300, feet: 0, s: 50, box }), box);
    assert.equal(bodyBox(null), null);
    const f = foe({ body: { x: 130, top: 210, feet: 330, s: 100 } });
    assert.equal(pickBattle([f], G, 130 + BODY_HALF_W * 100 + 1, 260), null);
    assert.equal(pickBattle([f], G, 130 + BODY_HALF_W * 100 - 1, 260), f);
    assert.equal(pickBattle([foe({ body: null })], G, 130, 260), null, 'nothing drawn: nothing to press');
  });

  test('every enemy pick path carries the drawn box (render/app/pick.js ← units.js UnitView.drawnBox ← spine.js poseRect)', () => {
    assert.match(src('public/js/render/app/pick.js'), /body\.box = near \? v\.drawnBox\(\) \|\| null : L;/);
    const units = src('public/js/render/units.js');
    assert.match(units, /\n {2}drawnBox\((?:loose = false)?\) \{/);
    assert.match(units, /const r = a\.poseRect\(\);/);
    assert.match(src('public/js/render/spine.js'), /\n {2}poseRect\(\) \{/);
    const app = src('public/js/render/app.js');
    // battle enemies, the pen's figures and the Final Assault leader are all walkers (pickUnitOf(v, true …))
    assert.match(app.slice(app.indexOf('function leaderAt('), app.indexOf('function penUnitAt(')), /pickUnitOf\(leader\.view, true, leader\.area\)/);
    assert.ok(!/inBox|inArea/.test(src('public/js/render/pick.js')), 'no upright hit-area box nor ground hit area');
  });
});

describe('tile banners have no close X', () => {
  test('terrain and device cards (opened by a tap on a tile) render without the close button; other cards keep it', async () => {
    const dp = src('public/js/ui/detailPanel.js');
    assert.match(dp, /export const TILE_CARDS = Object\.freeze\(new Set\(\['terrain', 'device'\]\)\);/);
    assert.match(dp, /export const NO_CLOSE_CARDS = Object\.freeze\(new Set\(\[\.\.\.TILE_CARDS, 'enemy'\]\)\);/);
    assert.match(dp, /\$\{passive \|\| NO_CLOSE_CARDS\.has\(detail\.type\) \? null : html`<button type="button" class="dpanel__close"/);
    const { NO_CLOSE_CARDS } = await import('../../public/js/ui/detailPanel.js');
    // [CUSTOM 2026-11-27] (owner: "Remove the x from enemy banners") enemy cards too; other cards keep it
    assert.ok(NO_CLOSE_CARDS.has('enemy') && NO_CLOSE_CARDS.has('terrain') && NO_CLOSE_CARDS.has('device'));
    assert.ok(!NO_CLOSE_CARDS.has('item') && !NO_CLOSE_CARDS.has('chess'));
    // a tap outside still closes them: every card closes on a field press
    const { closesOnFieldPress } = await import('../../public/js/ui/gameLogic.js');
    assert.equal(closesOnFieldPress({ kind: 'terrain', terrain: {} }), true);
    assert.equal(closesOnFieldPress({ kind: 'device', device: {} }), true);
  });
});
