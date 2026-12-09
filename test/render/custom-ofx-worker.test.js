// [CUSTOM 2026-12-02] (owner: "the plan is for battle effects, posing, move to separate cores") the battle's official
// effects simulated in a worker (render/ofx/fxWorker.js runs player.js's own player on stand-ins for PIXI; the page —
// render/ofx/remote.js — keeps where an effect is and draws what the worker wrote). Here: the page's stand-in of an
// instance (Front) — what of it goes to the worker and when —, and the wiring. That the worker's pictures are the
// page's own is the picture check's to say (every prefab of every effect document on both, compared pixel by pixel:
// docs/design/client.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Front, RemotePlayer, OFX_WORKER, ofxWorkerUsable } from '../../public/js/render/ofx/remote.js';
import { OfxInstance, skinDocOf, placedLike } from '../../public/js/render/ofx/player.js';
import { placedLike as battlePlacedLike } from '../../public/js/render/ofx/battle.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

function fakePlayer() {
  const layer = (name) => ({ name, kids: [], addChild(c) { this.kids.push(c); c.layer = name; } });
  const node = () => ({ batches: [], sorted: true, zIndex: 0, destroyed: false, destroy() { this.destroyed = true; } });
  return { cmds: [], stream: { node }, char: layer('char'), ground: layer('ground'), units: layer('units') };
}
const PF = { nodes: [{ n: 'root', t: [1, 2, 3], q: [0, 0, 0, 1], s: [1, 1, 1] }, { n: 'wind', t: [0, 0, 5], q: [0, 0, 0, 1], s: [1, 1, 1] }] };

test('a Front follows its unit on the page and tells the worker only what changed', () => {
  const player = fakePlayer();
  const unit = { x: 3, y: 4, z: 0.5, hover: 0.25, alive: true, facing: 1, fxAlpha: 1 };
  let depth = 12.5;
  const fr = new Front(player, 7, {}, PF, { x: 3, y: 4, z: 0, follow: unit, depth: () => depth, loop: true });
  // its layer and its part behind the unit, as an instance's (it sorts with the units)
  assert.deepEqual([fr.container.layer, fr.back.layer, fr.container.zIndex, +fr.back.zIndex.toFixed(2)], ['units', 'units', 12.5, 12.48]);
  assert.equal(Front.prototype._follow, OfxInstance.prototype._follow, 'the instance\'s own follow, run on the page');
  assert.equal(Front.prototype._depth, OfxInstance.prototype._depth);
  // the first frame: the unit's place (its height and hover) differs from where it was started
  fr.step(1 / 30);
  assert.equal(player.cmds.length, 1);
  const [t, id, s, line] = player.cmds[0];
  assert.deepEqual([t, id, s.slice(0, 3), s[4], s[5], s[8], s[12], line], ['set', 7, [3, 4, 0.75], 0, 1, 0, 1, null]);
  assert.ok(Number.isNaN(s[9]), 'no direction');
  // nothing moved: nothing said
  fr.step(1 / 30);
  assert.equal(player.cmds.length, 1);
  // the unit moves, turns transparent; the depth changes (the page's own display objects — the worker is not told)
  unit.x = 3.5; unit.fxAlpha = 0.4; depth = 9;
  fr.step(1 / 30);
  assert.equal(player.cmds.length, 2);
  assert.deepEqual([player.cmds[1][2][0], player.cmds[1][2][12], fr.container.zIndex], [3.5, 0.4, 9]);
  assert.ok(Math.abs(fr.t - 0.1) < 1e-9);
  // what the battle changes on the handle afterwards goes along: scale, the frame and direction, a world-space line
  fr.opts.scale = 2; fr.opts.frame = 'dir'; fr.setDir([1, 0, 0]);
  fr.opts.line = () => [{ 0: 1, 1: 2, 2: 3 }, [4, 5, 6]];
  fr.step(1 / 30);
  const c = player.cmds[2];
  assert.deepEqual([c[2][5], c[2][8], c[2].slice(9, 12), c[3]], [2, 2, [1, 0, 0], [[1, 2, 3], [4, 5, 6]]]);
  fr.step(1 / 30);
  assert.equal(player.cmds.length, 3, 'the same line: nothing said');
  // the unit is gone: the effect stops — once
  unit.destroyed = true;
  fr.step(1 / 30); fr.step(1 / 30);
  assert.deepEqual(player.cmds.slice(3).map((x) => x[0]), ['stop']);
  assert.equal(fr.stopping, true);
});

test('what the battle does with a handle: stop, release, kill, the stack rule\'s fade, held trails, a late start, node transforms', () => {
  const player = fakePlayer();
  const fr = new Front(player, 3, {}, PF, { x: 1, y: 1, frame: 'map' });
  assert.deepEqual([fr.container.layer, fr.back], ['ground', null], 'a map-frame effect lies on the ground');
  fr.release(); fr.stop();
  fr.fade = 0.2; fr.holdTrail = true;
  fr.update(0.1);
  assert.deepEqual(player.cmds, [['release', 3], ['fade', 3, 0.2], ['hold', 3, true], ['advance', 3, 0.1]]);
  assert.deepEqual([fr.released, fr.fade, fr.holdTrail, +fr.t.toFixed(2)], [true, 0.2, true, 0.1]);
  // (battle.js laneWind sets nodes' own transforms after the start: written through to the worker's instance)
  player.cmds.length = 0;
  const nodes = fr.nodes;
  assert.equal(nodes[1].src, PF.nodes[1]);
  nodes[1].t[2] = 0; nodes[1].q[3] = 0.5;
  assert.deepEqual(player.cmds, [['node', 3, 1, 't', 2, 0], ['node', 3, 1, 'q', 3, 0.5]]);
  assert.deepEqual([nodes[1].t[2], PF.nodes[1].t[2]], [0, 5], 'the prefab itself is not written');
  // destroyed by the page: the worker's instance is ended — not when the worker ended it itself
  player.cmds.length = 0;
  fr.destroy(); fr.destroy();
  assert.deepEqual([player.cmds, fr.dead, fr.container.destroyed], [[['kill', 3]], true, true]);
  const own = new Front(player, 4, {}, PF, { x: 0, y: 0 });
  player.cmds.length = 0;
  own._ended = true; own.destroy();
  assert.deepEqual(player.cmds, []);
});

// (owner 2026-12-02: "i'm not seeing any effects from thorns atler, civilight eterna, suzuran, vigil. all have outfit")
test('an outfit\'s effect document is made on the page, not loaded: the worker is told how and makes its own', () => {
  const sent = [];
  const pl = { remote: true, told: new Set(), recipes: new Map(), worker: { postMessage: (m) => sent.push(m) } };
  const tell = (k) => RemotePlayer.prototype._tell.call(pl, k);
  pl._tell = tell;
  tell('vigil'); tell('vigil');
  assert.deepEqual(sent, [{ t: 'doc', key: 'vigil' }], 'a document with a file: the worker loads it, asked once');
  // no file of that name: not asked for (it would only fail) until the page says how it is made
  tell('vigil@char_427_vigil@epoque#27');
  assert.equal(sent.length, 1);
  const map = { vigil_attack_hit: 'vigil_attack_hit_epoque#27' };
  RemotePlayer.prototype.docRecipe.call(pl, 'vigil@char_427_vigil@epoque#27', 'vigil', 'sk_vigil', map);
  RemotePlayer.prototype.docRecipe.call(pl, 'vigil@char_427_vigil@epoque#27', 'vigil', 'sk_vigil', map);
  assert.deepEqual(sent.slice(1), [{ t: 'doc', key: 'vigil@char_427_vigil@epoque#27', base: 'vigil', sk: 'sk_vigil', map }]);
  // the worker failed to make it (its own documents were not in yet): asked again at the next play
  pl.told.delete('vigil@char_427_vigil@epoque#27');
  tell('vigil@char_427_vigil@epoque#27');
  assert.equal(sent.length, 3);
  assert.equal(sent[2].base, 'vigil');
  // the making itself: one function for the page (battle.js _skinDoc) and the worker
  const base = { key: 'vigil', prefabs: { vigil_attack_hit: { nodes: [{ p: -1, t: [0, 0, 0] }] }, other: { nodes: [] } }, mats: { a: 1 }, meshes: { m: 1 }, clips: {} };
  const sd = { key: 'sk_vigil', prefabs: { 'vigil_attack_hit_epoque#27': { nodes: [{ p: -1, t: [2, 0, 0] }, { p: 0 }] } }, mats: { b: 2 }, meshes: {}, clips: { c: 3 } };
  const out = skinDocOf(base, sd, map, 'vigil@x');
  assert.deepEqual([out.key, Object.keys(out.prefabs).sort(), out.mats, out.clips], ['vigil@x', ['other', 'vigil_attack_hit', 'vigil_attack_hit_epoque#27'], { a: 1, b: 2 }, { c: 3 }]);
  assert.equal(out.prefabs.vigil_attack_hit, out.prefabs['vigil_attack_hit_epoque#27'], 'the operator\'s name gets the outfit\'s prefab');
  assert.deepEqual(out.prefabs.vigil_attack_hit.nodes[0].t, [0, 0, 0], 'put at the operator\'s root (placedLike)');
  assert.equal(skinDocOf(base, null, map, 'vigil@x'), base, 'no swapped-effects document: the operator\'s own');
  assert.equal(skinDocOf(base, sd, { nope: 'missing' }, 'vigil@x'), base);
  assert.equal(battlePlacedLike, placedLike, 'battle.js still exports it');
  const battle = read('public/js/render/ofx/battle.js'), worker = read('public/js/render/ofx/fxWorker.js');
  assert.match(battle, /const out = skinDocOf\(base, sd, map, ck\);\s*this\.lib\.docs\.set\(ck, out\);[\s\S]{0,400}if \(out !== base\) this\.player\?\.docRecipe\?\.\(ck, base\.key, sk, map\);/);
  // (a document made in an earlier battle view is the page's still: the new view's worker is told too)
  assert.match(battle, /if \(made && !\(made instanceof Promise\)\) \{ if \(made !== base\) this\.player\?\.docRecipe\?\.\(ck, base\.key, sk, map\); return made; \}/);
  assert.match(worker, /else if \(m\.t === 'doc' && m\.base\) Promise\.all\(\[loadDoc\(m\.base\), m\.sk \? loadDoc\(m\.sk\) : null\]\)\.then\(\(\[b, s\]\) => \{ if \(b\) lib\.docs\.set\(m\.key, skinDocOf\(b, s \|\| null, m\.map \|\| \{\}, m\.key\)\);/);
});

test('wired: the battle\'s player, the worker on stand-ins, the stream of two users, the switch', () => {
  const remote = read('public/js/render/ofx/remote.js'), worker = read('public/js/render/ofx/fxWorker.js'), player = read('public/js/render/ofx/player.js');
  assert.equal(ofxWorkerUsable({}, {}), false, 'no Worker here (Node): the plain player');
  assert.deepEqual([OFX_WORKER.enabled, OFX_WORKER.broken], [true, false]);
  // the page: a module worker; an effect starts when the page AND the worker have its document; the newest frame only
  assert.match(remote, /new Worker\(new URL\('\.\/fxWorker\.js', import\.meta\.url\), \{ type: 'module' \}\)/);
  assert.match(remote, /lib\.load = \(key\) => \{ this\._tell\(key\); return load\.call\(lib, key\); \};/);
  assert.match(remote, /if \(!this\.have\.has\(key\)\) return null;/);
  assert.match(remote, /if \(this\.inflight < MAX_AHEAD\) \{/);
  assert.match(remote, /if \(this\.packet\) this\.spare\.push\(bufs\(this\.packet\)\);\s*this\.packet = m;/);
  // the worker gone: the plain player from then on (it IS one); the page standing still is not the worker being late
  assert.match(remote, /export class RemotePlayer extends OfxPlayer \{/);
  assert.match(remote, /if \(!this\.remote\) \{ super\.update\(dt, cam\); return; \}/);
  assert.match(remote, /if \(now - this\.lastUpdate > 500\) this\.lastAnswer = now;/);
  assert.match(remote, /else if \(now - this\.lastAnswer > \(this\.ready \? STALL_MS : BOOT_MS\)\) this\._lost\(/);
  // the worker: player.js's own player, nothing drawn; textures are names, the stream's arrays are handed over
  assert.match(worker, /import \{ OfxLibrary, OfxPlayer, OFX_INST, OFX_FAST, GROUND_N, skinDocOf \} from '\.\/player\.js';/);
  assert.match(worker, /const player = new OfxPlayer\(P, lib, layers, \{ stream: true \}\);\s*player\.stackRule = false;/);
  assert.match(worker, /player\.update\(m\.dt, cam\);/);
  assert.match(worker, /post\(m, \[m\.pos, m\.uv, m\.col, m\.c1, m\.c2, m\.idx, m\.rec, ri\.buffer, rf\.buffer, rp\.buffer, rb\.buffer\]\);/);
  assert.doesNotMatch(worker, /document\.|window\./);
  // player.js: update() in its two parts (the first is the Front's too)
  assert.match(player, /update\(dt\) \{\s*dt = this\._follow\(dt\);[\s\S]{0,420}this\._sim\(dt\);\s*\}/);
  // two streams on one renderer share PIXI's program: what one remembers of its uniforms holds only while it was last
  assert.match(read('public/js/render/ofx/stream.js'), /if \(p && p\.glp === glp && glp\._ofxUser !== this\) \{ p\.block = null; p\.ver = -1;/);
  // ([CUSTOM 2026-12-05] (owner: "one toggle for CPU Multi-Threading")) the switch: 画面预设 CPU多线程, on in every preset, live
  const gfx = read('public/js/graphics.js');
  assert.match(gfx, /cpuThreads: Object\.freeze\(\[false, true\]\)/);
  // ([CUSTOM 2026-12-06] no presets any more: on unless switched off — graphics.js gfxFeatures)
  assert.match(gfx, /export function gfxFeatures\(\{ powerSaver = false, hudAnim = true, gpuAccel = true, cpuThreads = true, liteFx = false \} = \{\}\)/);
  assert.match(read('public/js/render/app.js'), /OFX_WORKER\.enabled = g\.cpuThreads !== false;/);
  // the frame meter: the worker's own time a frame, or why it is off
  assert.match(read('public/js/render/perfHud.js'), /FX {3}worker \$\{d1\(this\.fxw\)\} ms/);
});
