// [CUSTOM 2026-12-31] (owner: "Does it need to be once per frame? Or can it be say, half …" → "cap the rate to 60" → "What
// about half rate for effects too?" → "Yes all of these go into the power saving suite") 省电模式's half rate: the units'
// poses and the effects' frames worked out at most every other frame and at most 60 times a second (render/animRate.js);
// the effects' frames between carried on (render/ofx/remote.js _coast).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { POSE_RATE, poseTick, askNow } from '../../public/js/render/animRate.js';
import { POWER_SAVER } from '../../public/js/graphics.js';

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const pick = (dt, frames) => { poseTick(0, false); const out = []; for (let i = 0; i < frames; i++) { poseTick(dt, true); out.push(POSE_RATE.now ? 1 : 0); } poseTick(0, false); return out; };
const share = (a) => a.reduce((x, y) => x + y, 0) / a.length;

test('poseTick: off — every frame; 60 fps — every other frame; 120 — every other; 240 — every fourth (60 a second)', () => {
  poseTick(1 / 240, false);
  assert.equal(POSE_RATE.now, true);
  assert.equal(POSE_RATE.half, false);
  const f60 = pick(1 / 60, 120), f120 = pick(1 / 120, 240), f240 = pick(1 / 240, 480), f30 = pick(1 / 30, 60);
  assert.equal(share(f60), 0.5);
  for (let i = 1; i < f60.length; i++) assert.ok(!(f60[i] && f60[i - 1]), 'never two frames in a row');
  assert.equal(share(f120), 0.5);
  assert.equal(share(f240), 0.25);
  assert.equal(share(f30), 0.5, 'at 30 fps: every other frame (15 a second)');
});

test('the switch: 省电模式 on — animHalf; off — not; the frame asks before the units and effects update', () => {
  assert.equal(POWER_SAVER.on.gfx.animHalf, true);
  assert.equal(POWER_SAVER.off.gfx.animHalf, false);
  const app = src('public/js/render/app.js');
  assert.match(app, /poseTick\(dtRaw, gfxOf\(settings\)\.animHalf === true\);/);
  assert.ok(app.indexOf('poseTick(dtRaw') < app.indexOf('tiles.project(cam);'), 'chosen early in the frame');
});

test('_coast: the last frame\'s batches carried on — clock by its rate, particles\' seconds where the records carry velocity', async () => {
  const { RemotePlayer } = await import('../../public/js/render/ofx/remote.js');
  const mk = (o) => ({ frame: 7, time: 2, time0: 2, rate: 1, pn: 0, pp: new Float32Array(24), ...o });
  const a = mk({ pn: 3 }), b = mk({ pn: 3, rate: 0.5 }), c = mk({ pn: 2 }), d = mk({ frame: 6 }), e = mk({ vn: 6 });
  c.pp[23] = -1;
  const me = { stream: { frame: 7 }, sinceShow: 0.01, list: [{ batches: [a, b, undefined, c, d, e] }] };
  RemotePlayer.prototype._coast.call(me);
  assert.ok(Math.abs(a.time - 2.01) < 1e-9 && Math.abs(a.pp[23] - 0.01) < 1e-7);
  assert.ok(Math.abs(b.time - 2.005) < 1e-9 && Math.abs(b.pp[23] - 0.005) < 1e-7, 'its own clock rate');
  assert.equal(c.pp[23], -1, 'no velocity in its records: not moved');
  assert.ok(Math.abs(c.time - 2.01) < 1e-9, 'its clock moves on still');
  assert.equal(d.time, 2, 'not drawn in the last frame');
  assert.ok(Math.abs(e.time - 2.01) < 1e-9);
  // a later frame between: from the frame shown, not added up
  me.sinceShow = 0.02;
  RemotePlayer.prototype._coast.call(me);
  assert.ok(Math.abs(a.time - 2.02) < 1e-9 && Math.abs(a.pp[23] - 0.02) < 1e-7);
});

test('the worker is asked only on the frames that work the effects out; the request says to carry velocity', () => {
  const r = src('public/js/render/ofx/remote.js');
  assert.match(r, /if \(POSE_RATE\.half\) \{ this\._coast\(\); if \(!POSE_RATE\.now\) return; \}/);
  assert.match(r, /coast: POSE_RATE\.half \}/);
  assert.match(src('public/js/render/ofx/fxWorker.js'), /player\.coast = !!f\.coast;/);
  assert.match(src('public/js/render/ofx/stream.js'), /if \(uP\[5\]\.w > 0\.0\) C \+= rec\(r \+ int\(uP\[5\]\.z\)\)\.xyz \* uP\[5\]\.w;/);
});

test('askNow: a model updated only on the frames between asks too — every other of its updates at most, 60 a second at most', () => {
  const run = (dt, frames, updatesOn) => {
    poseTick(0, false);
    const m = { askSeq: -9, askT: -1 };
    let asks = 0, upd = 0;
    for (let i = 0; i < frames; i++) {
      poseTick(dt, true);
      if (!updatesOn(i)) continue;
      upd++;
      if (askNow(m)) { asks++; m.askSeq = POSE_RATE.seq; m.askT = POSE_RATE.t; }
    }
    poseTick(0, false);
    return { asks, upd, perSec: asks / (frames * dt) };
  };
  // updated every frame at 60: every other frame (30 a second)
  assert.ok(Math.abs(run(1 / 60, 600, () => true).perSec - 30) < 0.5);
  // updated on the odd frames only (the off beat) at 60: each of its updates (30 a second) — never left unposed
  const odd = run(1 / 60, 600, (i) => i % 2 === 1);
  assert.equal(odd.asks, odd.upd);
  // … and on the even ones
  const even = run(1 / 60, 600, (i) => i % 2 === 0);
  assert.equal(even.asks, even.upd);
  // at 240: 60 a second, either way
  assert.ok(Math.abs(run(1 / 240, 2400, () => true).perSec - 60) < 1);
  assert.ok(Math.abs(run(1 / 240, 2400, (i) => i % 2 === 1).perSec - 60) < 1);
  // off: every update
  poseTick(1 / 60, false);
  assert.equal(askNow({ askSeq: POSE_RATE.seq, askT: POSE_RATE.t }), true);
});
