// [CUSTOM 2026-11-26] (owner: "on battlefield #05, the tile that has wind coming out of it, the wind effect is missing, and
// this tile should be able to be clicked on and have a banner popup for tile description.")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deviceInfo } from '../../public/js/ui/gameLogic/terrain.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('a tap on a drawn blower outside the lit field still reaches the tile handler', () => {
  const app = read('public/js/render/app.js');
  assert.match(app, /const blower = !!d && tiles\.blowers\.some\(\(b\) => b\.row === d\.row && b\.col === d\.col && b\.visible !== false\);\n\s+if \(F && !blower && !\(d\.row >= F\.r0/);
});

test('act2 m01: every blower (rows 13 and 6) answers with its card', () => {
  const st = JSON.parse(read('data/stages.json')).act2autochess_m01;
  const blowers = st.devices.filter((d) => d.role === 'blower');
  assert.equal(blowers.length, 8);
  for (const d of blowers) {
    const c = deviceInfo(st, d.pos[0], d.pos[1]);
    assert.ok(c, d.alias);
    assert.equal(c.key, 'blower');
    assert.equal(c.name, '源石流发生装置');
  }
});

test('the airflow is drawn bright enough to see: 4 gusts a tile, a soft band under a bright core', () => {
  const tiles = read('public/js/render/tiles.js');
  const body = tiles.slice(tiles.indexOf('  _drawFlow() {'), tiles.indexOf('\n  destroy() {'));
  assert.match(body, /const LANES = 4, LEN = 0\.5;/);
  assert.match(body, /g\.lineStyle\(Math\.max\(2, p\.s \* 0\.07\), 0x9fe6ff, 0\.22 \* a\);/);
  assert.match(body, /g\.lineStyle\(Math\.max\(1, p\.s \* 0\.025\), 0xf0fcff, 0\.75 \* a\);/);
});

// [CUSTOM 2026-11-26] (owner: "For wind effect keep looking in other areas") the game's own airflow: sktok_blower's Ally range
// ability lists _effects ["tile_wind_01"] (battle/prefabs/[uc]skills.ab; the effect in battle/prefabs/effects/tile.ab)
test('each drawn blower loops the game\'s tile_wind_01 turned along its lane; our streaks step aside meanwhile', async () => {
  const { OfxBattle, BLOWER_FX, blowerWindRot } = await import('../../public/js/render/ofx/battle.js');
  assert.deepEqual({ ...BLOWER_FX }, { doc: 'tile_wind', name: 'tile_wind_01' });
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  // the prefab's −x (its streaming side) turned onto the lane: (−cos θ, −sin θ) = the blower's direction
  for (const [dir, v] of [['DOWN', [0, -1]], ['LEFT', [-1, 0]], ['RIGHT', [1, 0]], ['UP', [0, 1]]]) {
    const t = blowerWindRot(dir);
    assert.ok(near(-Math.cos(t), v[0]) && near(-Math.sin(t), v[1]), dir);
  }
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  Object.assign(o, {
    enabled: true, pending: [], gen: 0,
    lib: { doc: () => ({ prefabs: { tile_wind_01: {} } }), ready: () => true, load() {}, prepare() {} },
    player: { play: (doc, name, opts) => { const i = { doc, name, opts, stop() { i.stopped = true; } }; played.push(i); return i; } },
    _groundZ: () => 0.5, _depthAt: () => 0,
  });
  const b1 = { row: 13, col: 5, dir: 'DOWN' }, b2 = { row: 13, col: 9, dir: 'DOWN' };
  assert.equal(o.blowerWind([b1, b2]), true);
  assert.equal(o.blowerWind([b1, b2]), true);
  assert.deepEqual(played.map((i) => [i.doc, i.name, i.opts.x, i.opts.y, i.opts.frame, i.opts.loop]), [['tile_wind', 'tile_wind_01', 5, 13, 'map', true], ['tile_wind', 'tile_wind_01', 9, 13, 'map', true]]);
  assert.ok(near(played[0].opts.rot, Math.PI / 2));
  o.blowerWind([b1]);
  assert.ok(played[1].stopped, 'a blower no longer drawn: its airflow ends');
  o.enabled = false;
  assert.equal(o.blowerWind([b1]), false);
  assert.ok(played[0].stopped, 'official effects off: none (the stand-in streaks come back)');
  const tiles = read('public/js/render/tiles.js');
  assert.match(tiles, /if \(!cam \|\| !this\.blowers\.length \|\| this\.officialWind\) return;/);
  assert.match(read('public/js/render/app.js'), /tiles\.officialWind = ofx\.blowerWind\(/);
});

// [CUSTOM 2026-11-30] (owner: "Take a look at the wind and orange light that emits from the wind thing, I think placement is
// off. Camera perspective thing") down / up a lane every piece of tile_wind_01 sits on the lane's middle line, laid flat
test('laneWind lays a down-lane airflow flat: rotation_z unturned, its children centred at their heights', async () => {
  const { laneWind } = await import('../../public/js/render/ofx/battle.js');
  const doc = JSON.parse(read('public/assets/ofx/tile_wind.json'));
  const nodes = doc.prefabs.tile_wind_01.nodes.map((n) => ({ src: n, t: n.t.slice(), q: n.q.slice() }));
  laneWind({ nodes });
  const rz = nodes.findIndex((st) => st.src.n === 'rotation_z');
  // [CUSTOM 2026-12-06] (owner: "ours converges to a point at the end") the quarter turn undone: the ribbons' tall spawn
  // spread lies across the lane, not along it, where perspective pinched the streaks to one point
  assert.deepEqual(nodes[rz].q, [0, 0, 0, 1]);
  for (const st of nodes) {
    if (st.src.p !== rz) continue;
    assert.equal(st.t[1], 0, `${st.src.n} centred across the lane`);
    assert.equal(st.t[2], st.src.n === 'di' ? -0.01 : st.src.t[1], `${st.src.n} keeps its height`);
    assert.deepEqual(st.q, st.src.q, `${st.src.n} keeps its own turn`);
  }
  const src = read('public/js/render/ofx/battle.js');
  assert.match(src, /if \(inst\) \{ if \(b\.dir === 'UP' \|\| b\.dir === 'DOWN'\) laneWind\(inst\); st\.insts\.set\(k, inst\); \}/);
});
