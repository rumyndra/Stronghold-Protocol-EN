// [CUSTOM] (owner's report 2026-11-13: "the tilt is still not smooth" on a phone) the frame meter `?perf=1`
// (render/perfHud.js): on / off by the address and remembered; it keeps the last side-by turn's frames.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerfHud, perfHudWanted, diffKey } from '../../public/js/render/perfHud.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('?perf=1 turns it on and is remembered; ?perf=0 turns it off', () => {
  const st = mem();
  assert.equal(perfHudWanted({ search: '' }, st), false);
  assert.equal(perfHudWanted({ search: '?perf=1' }, st), true);
  assert.equal(perfHudWanted({ search: '' }, st), true);
  assert.equal(perfHudWanted({ search: '?perf=0' }, st), false);
  assert.equal(perfHudWanted({ search: '' }, st), false);
});

test('the last turn frames are kept until the next turn', () => {
  const h = new PerfHud(null);
  let at = 0;
  const f = (gap, sb) => { at += gap; h.frame({ at, gap, cpu: gap / 4, b3: 1, sb, units: 1, dpr: 2, w: 1, h: 1, load: 0 }); };
  f(16, 0); f(16, 0.3); f(90, 0.7); f(16, 0.95); f(16, 1); f(16, 1);
  assert.deepEqual(h.turn.map((x) => x.gap), [16, 90, 16, 16], 'the turn and the frame it ends on');
  f(16, 0.5); f(16, 0);
  assert.deepEqual(h.turn.map((x) => x.gap), [16, 16]);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(perfHudWanted\(\)\) \{ perfHud = new PerfHud\(\);(?: perfCount\(true\);)? \}|if \(perfHudWanted\(\)\) perfHud = new PerfHud\(\);/);
});

test('the settings switch (设置 → 高级 → 帧时间图, renamed 2026-11-19) turns it on and off at once', () => {
  const settings = readFileSync(new URL('../../public/js/ui/settings.js', import.meta.url), 'utf8');
  assert.match(settings, /<\$\{Toggle\} label=\$\{t\('帧时间图'\)\} value=\$\{meter\} onChange=\$\{\(v\) => \{ setPerfHud\(v\); setMeter\(!!v\); \}\} \/>/);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /globalThis\.addEventListener\?\.\('sp-perf', onPerf\);/);
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) {
    const d = JSON.parse(readFileSync(new URL(`../../public/i18n/${lang}.json`, import.meta.url), 'utf8'));
    assert.ok(d['帧时间图'], lang);
  }
});


// [CUSTOM 2026-12-01] (owner: "Doing in game analysis is much easier") the breakdown: the loop's parts, the work outside
// it (network, interface), what is left for the browser, the draw calls and uploads, the biggest share named
test('the breakdown: posing, the rest of the loop, network, interface, browser / wait, draws; the biggest share', async () => {
  const h = new PerfHud(null);
  let at = 0;
  for (let i = 0; i < 40; i++) { at += 25; h.frame({ at, gap: 25, cpu: 12, b3: 1, un: 6, fx: 3, bt: 1, pxNow: 4, pose: 5, poses: 400, net: 0.5, ui: 0.3, draws: 900, up: 300 * 1024, sb: 0, units: 420, dpr: 3, w: 10, h: 5 }); }
  h.el = {}; h.txt = {}; h.cv = { getContext: () => null, width: 240, height: 48 };
  h.draw({ units: 420, dpr: 3, w: 10, h: 5, sb: 0 });
  const t = h.txt.textContent;
  assert.match(t, /LOOP 16\.0 {2}pose 5\.0 \(400\) {2}units 1\.0 {2}fx 3\.0/);
  assert.match(t, /battle 1\.0 {2}board 1\.0 {2}rest 1\.0 {2}draw 4\.0/);
  assert.match(t, /OUT {2}net 0\.5 {2}ui 0\.3 {2}browser\/wait 8\.2/);
  assert.match(t, /GPU {2}900 draws {2}300 KB up \/frame/);
  assert.match(t, /most: browser \/ wait 8\.2 ms \(33%\)/);
  const { PERF, perfStatsOn, countGl, takePerf } = await import('../../public/js/render/perfStats.js');
  const gl = { drawElements() {}, bufferSubData() {}, texSubImage2D() {} };
  countGl(gl);
  assert.ok(!gl._spPerf, 'nothing counted while the meter is off');
  perfStatsOn(true);
  countGl(gl);
  gl.drawElements(); gl.drawElements(); gl.bufferSubData(0, 0, new Float32Array(4));
  gl.texSubImage2D(0, 0, 0, 0, 256, 2, 0, 0, new Float32Array(256 * 2 * 4), 0);
  const r = takePerf();
  assert.deepEqual([r.draws, r.up], [2, 16 + 256 * 2 * 4 * 4]);
  assert.equal(PERF.draws, 0, 'reset each frame');
  perfStatsOn(false);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'drawElements') && !gl._spPerf, 'the counting functions removed');
});

// [CUSTOM 2026-12-01] (owner: "does posing include l2d" — it did not) the animated illustrations' own line, only while
// one is mounted; their time is a named share, no longer part of "browser / wait"
test('the animated illustrations: an L2D line while one is mounted, their time out of browser / wait', async () => {
  const mk = (l2n) => {
    const h = new PerfHud(null);
    let at = 0;
    for (let i = 0; i < 40; i++) { at += 25; h.frame({ at, gap: 25, cpu: 12, b3: 1, un: 6, fx: 3, bt: 1, pxNow: 4, pose: 5, poses: 400, net: 0.5, ui: 0.3, draws: 900, up: 300 * 1024, sb: 0, units: 4, dpr: 3, w: 10, h: 5, l2p: l2n ? 2.5 : 0, l2f: l2n ? 1 : 0, l2d: l2n ? 1.5 : 0, l2n }); }
    h.el = {}; h.txt = {}; h.cv = { getContext: () => null, width: 240, height: 48 };
    h.draw({ units: 4, dpr: 3, w: 10, h: 5, sb: 0 });
    return h.txt.textContent;
  };
  assert.doesNotMatch(mk(0), /L2D/);
  const t = mk(1);
  assert.match(t, /L2D {2}pose 2\.5 {2}fx 1\.0 {2}draw 1\.5 {2}\(1\)/);
  assert.match(t, /browser\/wait 3\.2/, '8.2 less the illustrations\' 5');
  const { PERF, takePerf } = await import('../../public/js/render/perfStats.js');
  PERF.l2p = 2; PERF.l2f = 1; PERF.l2d = 3; PERF.l2n = 1;
  const r = takePerf();
  assert.deepEqual([r.l2p, r.l2f, r.l2d, r.l2n], [2, 1, 3, 1]);
  assert.deepEqual([PERF.l2p, PERF.l2f, PERF.l2d, PERF.l2n], [0, 0, 0, 0]);
  const dyn = readFileSync(new URL('../../public/js/render/dynIllust.js', import.meta.url), 'utf8');
  assert.match(dyn, /if \(pf\) \{ PERF\.l2p \+= t1 - t0; PERF\.l2f \+= t2 - t1; PERF\.l2d \+= performance\.now\(\) - t2; \}/);
});

// [CUSTOM 2026-12-02] (owner: "Was the next optimization draw?" … "Alright start") the draw calls per layer: a layer's
// render flushes the batch at its edges while the meter is on, and its draws / ms are kept under its name
test('countLayer: a layer\'s own draw calls and time, shown per frame on the DRAW line; removed with the meter', async () => {
  const { PERF, perfStatsOn, countLayer, takePerf } = await import('../../public/js/render/perfStats.js');
  perfStatsOn(true);
  let pending = 0;
  const r = { batch: { flush() { PERF.draws += pending; pending = 0; } } };
  const proto = { render() { pending += 3; } };
  const a = Object.assign(Object.create(proto), { visible: true, renderable: true });
  const b = Object.assign(Object.create(proto), { visible: true, renderable: true, render() { pending += 2; } });
  pending = 5;   // a batch left by the layer before: not this layer's
  countLayer(r, 'units', a); countLayer(r, 'fx', b);
  a.render(r); b.render(r);
  const t = takePerf();
  assert.deepEqual([t.lay.units[0], t.lay.fx[0]], [3, 2]);
  assert.equal(t.draws, 10);
  const h = new PerfHud(null);
  h.frame({ at: 1, gap: 16, cpu: 1, b3: 0, sb: 0, units: 1, dpr: 1, w: 1, h: 1, lay: t.lay });
  assert.match(h._layLines()[0], /^DRAW units 3\/\d\.\d  fx 2\/\d\.\d$/);
  perfStatsOn(false);
  assert.equal(Object.prototype.hasOwnProperty.call(a, 'render'), false, 'the prototype\'s render again');
  b.render(r);
  assert.equal(pending, 2, 'its own render back');
});

// [CUSTOM 2026-12-15] (owner, Samsung A34: "in prep, it struggles when clicking") the second after a tap, and the
// browser's own split of a slow frame (Long Animation Frames)
test('the frames of the second after a tap are kept; a slow frame is split into its parts', () => {
  const h = new PerfHud(null);
  h.tap = []; h.tapUntil = 0;
  let at = 0;
  const f = (gap) => { at += gap; h.frame({ at, gap, cpu: 2, ui: 1, b3: 1, sb: 0, units: 1, dpr: 2, w: 1, h: 1 }); };
  f(16);
  h.tapUntil = -1;    // a tap (pointerdown)
  f(72); f(30); f(400); f(700); f(16);
  assert.deepEqual(h.tap.map((x) => x.gap), [72, 30, 400], 'the frames up to a second after the first one');
  h.slow = []; h.slowN = 0;
  h._slowEntry({ startTime: 100, duration: 80, renderStart: 150, styleAndLayoutStart: 160,
    scripts: [{ duration: 30, invoker: 'TimerHandler:setTimeout', sourceURL: 'https://x.test/js/ui/shopBar.js?v=1', sourceFunctionName: 'tick', sourceCharPosition: 120, forcedStyleAndLayoutDuration: 5 },
      { duration: 10, invoker: 'FrameRequestCallback' }] });
  assert.deepEqual(h.slow[0], { ms: 80, js: 40, forced: 5, raf: 10, layout: 20, other: 20, top: 'TimerHandler:setTimeout @ ui/shopBar.js:120 tick', topMs: 30 });
});

// [CUSTOM 2026-12-15] the leak counters hand frame callbacks over unwrapped, so the browser names a slow one's own code
test('render/leakWatch.js counts frame callbacks without wrapping them', () => {
  const src = readFileSync(new URL('../../public/js/render/leakWatch.js', import.meta.url), 'utf8');
  assert.match(src, /G\.requestAnimationFrame = function \(fn\) \{\n\s+rate\.raf\+\+; rafFns\.add\(fn\); roll\(\);\n\s+return raf\.call\(G, fn\);\n\s+\};/);
});

// [CUSTOM 2026-12-16] the board's shader programs chosen again, counted with their reason (watchPrograms)
test('watchPrograms counts program lookups per material with the reason', () => {
  const h = new PerfHud(null);
  const props = new Map();
  const R = { outputColorSpace: 'srgb', toneMapping: 0, getRenderTarget: () => null, properties: { get(o) { if (!props.has(o)) props.set(o, { programs: new Map([['k', 1]]), outputColorSpace: 'srgb-linear' }); return props.get(o); } } };
  h.watchPrograms(R);
  const mat = { isMaterial: true, id: 7, type: 'MeshStandardMaterial', toneMapped: true };
  const p = R.properties.get(mat);
  assert.equal(p.programs.get('k'), 1);
  assert.equal(h.prog.n, 1);
  assert.deepEqual([...h.prog.why.keys()], ['MeshStandardMaterial#7: colour space srgb-linear→srgb']);
  // the version bumped between setProgram's read and the lookup
  p.outputColorSpace = 'srgb';
  p.__version = 1; R.properties.get(mat); p.__version = 2; R.properties.get(mat);
  p.programs.get('k');
  assert.ok([...h.prog.why.keys()].includes('MeshStandardMaterial#7: version 1→2'));
});

test('diffKey names the first differing field of two program keys', () => {
  assert.equal(diffKey('a,b,c', 'a,x,c'), '#1 b→x');
  assert.equal(diffKey(undefined, 'a'), '(first)');
  assert.equal(diffKey('a', 'a'), 'same');
});
