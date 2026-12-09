// [CUSTOM 2026-11-29] (owner: "isn't it something about drawing units per unit that is really inefficient?") PIXI's
// batch geometry pool rotates over frames — a frame never rewrites a buffer the previous frame drew from; every device (owner:
// "if it simplifies the code go for it")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rotateBatchPools } from '../../public/js/render/app.js';

function fakePixi() {
  let made = 0;
  class Geo { constructor() { this.id = made++; this.dead = false; } destroy() { this.dead = true; } }
  class BatchRenderer {
    constructor() { this.geometryClass = Geo; this._packedGeometries = [new Geo(), new Geo()]; this._packedGeometryPoolSize = 2; this._flushId = 5; }
    onPrerender() { this._flushId = 0; }
    destroy() { for (let i = 0; i < this._packedGeometryPoolSize; i++) this._packedGeometries[i].destroy(); this.gone = true; }
  }
  return { BatchRenderer };
}

test('each frame draws from its own pool, three frames apart', () => {
  const P = fakePixi();
  assert.equal(rotateBatchPools(P), true);
  assert.equal(rotateBatchPools(P), false, 'installed once');
  const r = new P.BatchRenderer();
  const first = r._packedGeometries;
  const seen = [];
  for (let f = 0; f < 6; f++) { r.onPrerender(); assert.equal(r._flushId, 0); seen.push(r._packedGeometries); }
  assert.notEqual(seen[0], seen[1]); assert.notEqual(seen[1], seen[2]); assert.notEqual(seen[0], seen[2]);
  assert.equal(seen[3], seen[0]); assert.equal(seen[4], seen[1]); assert.equal(seen[2], first);
  // a pool grown during a frame keeps its size for its next turn
  r._packedGeometries.push(new r.geometryClass()); r._packedGeometryPoolSize = 3;
  const grown = r._packedGeometries;
  r.onPrerender(); r.onPrerender(); r.onPrerender();
  assert.equal(r._packedGeometries, grown); assert.equal(r._packedGeometryPoolSize, 3);
  // destroy frees every pool
  const all = seen.slice(0, 3).flat();
  r.destroy();
  assert.ok(r.gone); assert.ok(all.every((g) => g.dead));
});

test('on every device', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /\n  rotateBatchPools\(P\);/);
  assert.doesNotMatch(app, /if \(tiledGpu\) rotateBatchPools/);
});
