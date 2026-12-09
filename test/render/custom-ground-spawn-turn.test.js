// [CUSTOM 2026-12-02] (owner: "aroma … the bubbles and stream isn't coming out of her model, placement is offset by
// differing amounts … unsure if placement direction affects it as well") a ground-spawned effect takes no rotation from
// its unit (Effect._InitLocationFromEntity: the root's, none); only its rotate type turns it — FOUR_DIRECTION / ANY_DIR to
// the facing, FLIP_TWO_SIDE mirrored facing left, NONE never. 阿罗玛's side stream (FLIP_TWO_SIDE) was turned half round
// facing left and her up / down streams (NONE, laid along ±y already) a quarter more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const aroma = JSON.parse(readFileSync(new URL('../../public/assets/ofx/aroma.json', import.meta.url), 'utf8'));
const o = Object.create(OfxBattle.prototype);
o._flip = (v) => v.dir === 'LEFT';
o._before = () => 0;
const view = (dir) => ({ x: 3, y: 2, z: 0, dir, alive: true });

test('阿罗玛\'s attack stream: mirrored facing left, never turned; her up / down prefabs as authored', () => {
  const left = o._placeFx(view('LEFT'), aroma, 'aroma_attack_start_01');
  assert.equal(left.frame, 'char', 'in her own frame (BODY_GROUND)');
  assert.ok(!left.rot, 'not turned half round');
  assert.equal(left.flip, true, 'mirrored');
  assert.equal(left.faceFollow, true, 'held: mirrored with her as she turns');
  const right = o._placeFx(view('RIGHT'), aroma, 'aroma_attack_start_01');
  assert.ok(!right.rot); assert.equal(right.flip, false);
  for (const [dir, name] of [['UP', 'aroma_attack_start_up_01'], ['DOWN', 'aroma_attack_start_down_01']]) {
    const g = o._placeFx(view(dir), aroma, name);
    assert.ok(!g.rot, `${name}: not turned`); assert.equal(g.flip, false);
  }
});

test('FOUR_DIRECTION ground spawns still turn to the facing', () => {
  const doc = { prefabs: { p: { fx: { loc: 5, rot: 2 }, nodes: [] } } };
  assert.equal(o._placeFx(view('UP'), doc, 'p').rot, Math.PI / 2);
  assert.equal(o._placeFx(view('LEFT'), doc, 'p').rot, Math.PI);
});

test('another FLIP_TWO_SIDE ground spawn stays on the ground: mirrored facing left, not turned', () => {
  const doc = { prefabs: { p: { fx: { loc: 5, rot: 1, hold: 1 }, nodes: [] } } };
  const g = o._placeFx(view('LEFT'), doc, 'p');
  assert.equal(g.frame, 'map'); assert.equal(g.rot, 0); assert.equal(g.flip, true); assert.equal(g.faceFollow, true);
  const n = o._placeFx(view('DOWN'), { prefabs: { p: { fx: { loc: 5, rot: 0 }, nodes: [] } } }, 'p');
  assert.equal(n.rot, 0); assert.equal(n.flip, false);
});
