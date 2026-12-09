// [CUSTOM 2026-12-02] (owner: "vigil outfits … his projectiles looking off from the games video") a ribbon-mode Trails
// module whose size affects width is as wide as its particles (Unity), as the Particles mode already was: 伺夜's
// 叙拉古的彼面 shot is a ribbon through 0.07-sized particles; drawn 1 wide, its streak texture was a slab a tile across
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxPlayer } from '../../public/js/render/ofx/player.js';

function instance() {
  const P = { Container: class { addChild() {} } };
  const doc = { meshes: {}, prefabs: { p: { nodes: [], _dur: 1, _tex: [] } } };
  const self = { P, char: { addChild() {} }, units: null, list: [], stackRule: false, lib: { doc: () => doc, ready: () => true } };
  return OfxPlayer.prototype.play.call(self, 'k', 'p', {});
}
function batch() {
  return { pos: [], uv: [], col: [], verts() { return 0; }, tri() {} };
}
const cam = { project: (x, y) => ({ x: x * 100, y: y * 100, s: 100 }) };
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const parts = () => [0, 1, 2].map((k) => ({ p: [k * 0.5, 0, 0], age: (2 - k) * 0.05, life: 0.2, c: [1, 1, 1, 1], sz: [0.07, 0.07, 0.07] }));
// the width across the strip at its newest point (screen units: 100 a tile)
const width = (b) => Math.hypot(b.pos[8] - b.pos[10], b.pos[9] - b.pos[11]);

test('ribbon: size affects width → particle size × widthOverTrail; off → widthOverTrail alone', () => {
  const inst = instance();
  const on = batch();
  inst._drawRibbon(cam, { ribbon: { textureMode: 0, widthOverTrail: 1, sizeAffectsWidth: 1 }, em: { parts: parts(), prep: { world: true } }, W: I }, on);
  assert.ok(Math.abs(width(on) - 7) < 1e-6, `0.07 of a tile: ${width(on)}`);
  const off = batch();
  inst._drawRibbon(cam, { ribbon: { textureMode: 0, widthOverTrail: 1, sizeAffectsWidth: 0 }, em: { parts: parts(), prep: { world: true } }, W: I }, off);
  assert.ok(Math.abs(width(off) - 100) < 1e-6, `a whole tile: ${width(off)}`);
});

test('伺夜 叙拉古的彼面: the shot is a ribbon (render mode None) through 0.07-sized particles, size affecting width', () => {
  const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/sk_vigil.json', import.meta.url), 'utf8'));
  const n = doc.prefabs['vigil_attack_trail_epoque#27'].nodes.find((x) => x.n === 't');
  assert.equal(n.pr.m_RenderMode, 5);
  assert.equal(n.ps.TrailModule.mode, 1);
  assert.equal(n.ps.TrailModule.sizeAffectsWidth, 1);
  assert.equal(n.ps.InitialModule.startSize, 0.07);
});
