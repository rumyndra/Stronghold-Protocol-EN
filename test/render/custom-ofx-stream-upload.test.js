// [CUSTOM 2026-12-31] (owner: "what tricks can we do to optimize it better, generate less heat and use less battery while
// maintaining quality and performance" → "1 and 2") the effects' vertex stream uploads less: custom 1 / 2 (half of each
// vertex's 64 bytes) only on frames whose drawn batches read them (a `cs` material: both; a ground-clip batch: custom 2
// on the vertices its indices reach) —
// the air vents' wind streaks read neither and were ~600 KB a frame with the indices —, their buffers grown (zeroed) to
// the stream's length when skipped so no draw reads past their end; the indices as 16-bit while the stream has at most
// 65,535 vertices. The fragment shader reads vC1 / vC2 only for those materials: the picture is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxStream, vertexSpans } from '../../public/js/render/ofx/stream.js';

function fakeGl() {
  const calls = [];
  let bound = null;
  const gl = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2, STREAM_DRAW: 3, UNSIGNED_SHORT: 5123, UNSIGNED_INT: 5125,
    bindBuffer(t, b) { if (t === 1) bound = b; },
    bindVertexArray() {},
    bufferSubData(t, dst, data, off, len) { calls.push({ t, buf: bound, sub: true, dst, off, len }); },
    bufferData(t, data, usage, off, len) {
      const bytes = typeof data === 'number' ? data : (len ?? data.length) * data.BYTES_PER_ELEMENT;
      calls.push({ t, buf: t === 1 ? bound : 'idx', bytes, zero: typeof data === 'number', type: typeof data === 'number' ? null : data.constructor.name, data: typeof data === 'number' ? null : data.slice(0, len ?? data.length) });
    },
  };
  return { gl, calls };
}

function stream(nv, ni, { c1, c2 }) {
  const s = Object.create(OfxStream.prototype);
  const { gl, calls } = fakeGl();
  Object.assign(s, {
    gl, nv, ni, nrec: 0, svao: 'svao', vao: null, bufs: ['pos', 'uv', 'col', 'c1', 'c2'], bufLen: [0, 0, 0, 0, 0], idxType: 0, idxB: 4,
    pos: new Float32Array(nv * 2), uv: new Float32Array(nv * 2), col: new Float32Array(nv * 4), c1: new Float32Array(nv * 4), c2: new Float32Array(nv * 4),
    idx: new Uint32Array(ni), idx16: new Uint16Array(4), stats: { uploads: 0 }, recTex: [], useC1: c1, useC2: c2, c2R: [],
  });
  for (let i = 0; i < ni; i++) s.idx[i] = i % nv;
  return { s, calls };
}

test('a frame reading no custom stream: position, uv and colour go up; custom 1 / 2 only grown, zeroed, once', () => {
  const { s, calls } = stream(100, 300, { c1: false, c2: false });
  s._upload();
  const by = Object.fromEntries(calls.filter((c) => c.t === 1).map((c) => [c.buf, c]));
  assert.equal(by.pos.bytes, 100 * 2 * 4);
  assert.equal(by.col.bytes, 100 * 4 * 4);
  assert.equal(by.c1.zero, true, 'custom 1 allocated, not filled');
  assert.equal(by.c2.zero, true);
  assert.ok(by.c1.bytes >= 100 * 16);
  calls.length = 0;
  s._upload();
  assert.deepEqual(calls.filter((c) => c.t === 1).map((c) => c.buf), ['pos', 'uv', 'col'], 'the next frame: nothing for them at all');
  // the stream grows past what they hold: grown again before a draw could read past their end
  calls.length = 0;
  Object.assign(s, { nv: 5000, pos: new Float32Array(10000), uv: new Float32Array(10000), col: new Float32Array(20000), c1: new Float32Array(20000), c2: new Float32Array(20000) });
  s._upload();
  const g = calls.filter((c) => c.buf === 'c1' || c.buf === 'c2');
  assert.equal(g.length, 2);
  assert.ok(g.every((c) => c.zero && c.bytes >= 5000 * 16));
});

test('a cs material: both; the ground clip alone: custom 2 only', () => {
  const a = stream(10, 30, { c1: true, c2: true });
  a.s._upload();
  assert.deepEqual(a.calls.filter((c) => c.t === 1 && !c.zero).map((c) => c.buf), ['pos', 'uv', 'col', 'c1', 'c2']);
  const b = stream(10, 30, { c1: false, c2: false });
  b.s.c2R.push(6, 6);   // a ground-clip batch: indices 6–11 → vertices 6–9 and 0–1 (i % 10)
  b.s._upload();
  assert.deepEqual(b.calls.filter((c) => c.t === 1 && !c.zero && !c.sub).map((c) => c.buf), ['pos', 'uv', 'col']);
  const sub = b.calls.filter((c) => c.sub);
  assert.deepEqual(sub.map((c) => [c.buf, c.dst, c.off, c.len]), [['c2', 0, 0, 40]], 'custom 2 of vertices 0–9 (the lowest to the highest it reaches)');
});

test('vertexSpans: each range\'s lowest to highest vertex, merged where they meet', () => {
  const idx = new Uint32Array([0, 1, 2, 10, 11, 12, 3, 4, 5, 40, 41, 42]);
  assert.deepEqual(vertexSpans(idx, [0, 3, 3, 3], 100), [[0, 3], [10, 13]]);
  assert.deepEqual(vertexSpans(idx, [0, 3, 6, 3], 100), [[0, 6]], 'touching: one');
  assert.deepEqual(vertexSpans(idx, [9, 3], 41), [[40, 41]], 'past nv ignored');
  assert.deepEqual(vertexSpans(idx, [], 100), []);
});

test('indices: 16-bit with the same values up to 65,535 vertices, 32-bit past it', () => {
  const a = stream(65535, 12, { c1: false, c2: false });
  for (let i = 0; i < 12; i++) a.s.idx[i] = 65534 - i;
  a.s._upload();
  const ia = a.calls.find((c) => c.buf === 'idx');
  assert.equal(ia.type, 'Uint16Array');
  assert.deepEqual([...ia.data], [...a.s.idx]);
  assert.equal(a.s.idxType, a.s.gl.UNSIGNED_SHORT);
  assert.equal(a.s.idxB, 2);
  const b = stream(65536, 6, { c1: false, c2: false });
  b.s.idx[0] = 65535;
  b.s._upload();
  const ib = b.calls.find((c) => c.buf === 'idx');
  assert.equal(ib.type, 'Uint32Array');
  assert.equal(b.s.idxType, b.s.gl.UNSIGNED_INT);
  assert.equal(b.s.idxB, 4);
});

test('the batches say what they need; the worker tells the page; the draw uses the index size', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/stream.js', import.meta.url), 'utf8');
  assert.match(src, /if \(this\.vn > 0\) \{ if \(this\.cs\) s\.useC1 = s\.useC2 = true; else if \(this\.clip\) s\.c2R\.push\(this\.i0, this\.vn\); \}/);
  assert.match(src, /this\.useC1 = false; this\.useC2 = false; this\.c2R\.length = 0;/, 'reset as a frame begins');
  assert.match(src, /gl\.drawElements\(gl\.TRIANGLES, b\.vn, this\.idxType \|\| gl\.UNSIGNED_INT, b\.i0 \* this\.idxB\)/);
  const w = readFileSync(new URL('../../public/js/render/ofx/fxWorker.js', import.meta.url), 'utf8');
  assert.match(w, /uc: \(s\.useC1 \? 1 : 0\) \| \(s\.useC2 \? 2 : 0\)/);
  const r = readFileSync(new URL('../../public/js/render/ofx/remote.js', import.meta.url), 'utf8');
  assert.match(r, /s\.useC1 = m\.uc === undefined \|\| \(m\.uc & 1\) !== 0; s\.useC2 = m\.uc === undefined \|\| \(m\.uc & 2\) !== 0;/);
  assert.match(r, /if \(b\.clip && b\.vn > 0\) s\.c2R\.push\(b\.i0, b\.vn\);/, 'the page takes the clip ranges from the rows');
});
