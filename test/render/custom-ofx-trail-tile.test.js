// [CUSTOM 2026-11-27] (owner: "minimalist has a yellow beam, it looks very low quality even on best settings. is
// antialiasing not applied or maybe the effect is low quality?") a trail / ribbon in texture mode Tile repeats its texture
// once per world unit (Unity), not once per point: 至简's bolt (a ribbon through particles 20 a tile) squeezed its
// lightning 20× and showed as a dotted, aliased streak
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxPlayer, trailTileU } from '../../public/js/render/ofx/player.js';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-4, `${msg}: ${a} vs ${b}`);

test('trailTileU: distance along the strip from its head, either end', () => {
  const ws = [[0, 0, 0], [3, 4, 0], [3, 4, 1]];
  assert.deepEqual([...trailTileU(ws, false)], [0, 5, 6]);
  assert.deepEqual([...trailTileU(ws, true)], [6, 1, 0]);
});

// an Instance with no nodes (OfxPlayer.play on a stub player), to reach its strip drawing
function instance() {
  const P = { Container: class { addChild() {} } };
  const doc = { meshes: {}, prefabs: { p: { nodes: [], _dur: 1, _tex: [] } } };
  const self = { P, char: { addChild() {} }, units: null, list: [], stackRule: false, lib: { doc: () => doc, ready: () => true } };
  return OfxPlayer.prototype.play.call(self, 'k', 'p', {});
}
function batch() {
  return { pos: [], uv: [], col: [], tris: 0, verts() { return 0; }, tri() { this.tris++; } };
}
const cam = { project: (x, y) =>({ x: x * 100, y: y * 100, s: 100 }) };
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

test('a Tile ribbon through particles 20 a tile: U runs 0 … 1.5 over its 1.5 tiles (it was 0 … 30)', () => {
  const inst = instance();
  const parts = [];
  for (let k = 0; k <= 30; k++) parts.push({ p: [k * 0.05, 0, 0], age: (30 - k) * 0.005 });   // newest (age 0) at x 1.5
  const b = batch();
  inst._drawRibbon(cam, { ribbon: { textureMode: 1, widthOverTrail: 0.3 }, em: { parts, prep: { world: true } }, W: I }, b);
  const us = []; for (let k = 0; k <= 30; k++) us.push(b.uv[k * 4]);
  near(us[30], 0, 'the head (newest particle)');
  near(us[0], 1.5, 'the tail, 1.5 tiles behind');
  near(us[10], 1.0, 'one tile behind the head');
  // Stretch keeps its once-over-the-length mapping
  const b2 = batch();
  inst._drawRibbon(cam, { ribbon: { textureMode: 0, widthOverTrail: 0.3 }, em: { parts, prep: { world: true } }, W: I }, b2);
  near(b2.uv[0], 0, 'stretch: oldest'); near(b2.uv[30 * 4], 1, 'stretch: newest');
});

test('a Tile Trail Renderer: U by world distance from the head too', () => {
  const inst = instance();
  const pts = [];
  for (let k = 0; k <= 20; k++) pts.push({ x: k * 0.1, y: 0, z: 0, age: (20 - k) * 0.01 });
  const b = batch();
  inst._drawTrail(cam, { src: { tr: { m_Time: 0.5, m_Parameters: { textureMode: 1 } } }, trail: { pts, emitting: false }, act: false, W: I }, b);
  near(b.uv[20 * 4], 0, 'the newest point');
  near(b.uv[0], 2, 'the oldest point, 2 tiles back');
});

test('至简: her bolts\' lightning ribbons are Tile mode (what the fix applies to)', () => {
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/malist.json', import.meta.url), 'utf8'));
  for (const name of ['malist_attack_trail', 'malist_skill_trail', 'malist_drone_trail']) {
    const n = doc.prefabs[name].nodes.find((x) => x.n === 'thundertrail_1');
    assert.equal(n.ps.TrailModule.mode, 1, `${name}: ribbon`);
    assert.equal(n.ps.TrailModule.textureMode, 1, `${name}: Tile`);
    assert.ok(n.ps.EmissionModule.rateOverDistance >= 10, `${name}: many particles a tile`);
  }
});
